require_relative 'approvals'

# Direct questions use the same turn checks as reviews, with a separate approval.
class AgentContext < Peer
  def agents(source)
    hc('ls').fetch('terminals').select do |t|
      t['state']=='live' && APPS.key?(t['agent']) && ADDRESS.match?(t['address'].to_s) && t['address']!=source
    end
  end

  def peers(source,files)
    @cwd=Dir.pwd
    root=git('rev-parse','--show-toplevel').chomp
    paths=files.uniq.map do |file|
      path=File.absolute_path(file)
      raise Problem,'Choose files inside this checkout.' unless path.start_with?(root+'/')
      [path,file]
    end.to_h
    agents(source).each_with_object([]) do |candidate,rows|
      addr=candidate['address']
      next unless %w[idle done].include?(candidate['status'])
      next unless (File.realpath(candidate['cwd'].to_s)+'/').start_with?(root+'/')
      t=hc('get',addr)
      folder=File.realpath(t.dig('foreground','cwd').to_s)
      next unless t['address']==addr && t['state']=='live' && t.dig('status','app')==candidate['agent']
      next unless %w[idle done].include?(t.dig('status','state')) && (folder+'/').start_with?(root+'/')
      next unless folder==root || git('-C',folder,'rev-parse','--show-toplevel').chomp==root
      row={'address'=>addr,'agent'=>candidate['agent'],'name'=>t['name']}
      file=Edits.session_transcript(t) unless paths.empty?
      if file
        edits=Edits.paths(file,folder,Time.now-Edits::WINDOW)
        row['recent_edits']=edits.map{|path|paths[path]}.compact
      end
      rows << row
    rescue Problem, SystemCallError
      next
    end
  end

  def sender(source)
    s=hc('get',source)
    pid=s.dig('foreground','pid')
    unless s['state']=='live' && s['address']==source && APPS.key?(s.dig('status','app')) &&
        pid.is_a?(Integer) && s['turn'].is_a?(Integer)
      raise Problem,'Cannot identify the asking agent.'
    end
    {'source'=>source,'pid'=>pid,'created'=>s['created_ms'],'sourceTurn'=>s['turn']}
  end

  def wait_for_approval(source,t,question,expires)
    queue=Approvals.new(File.dirname(@file))
    origin=sender(source)
    row=origin.merge('id'=>SecureRandom.hex(12),'address'=>@addr,'agent'=>@terminal.dig('status','app'),
      'project'=>@cwd,'expires'=>expires,'question'=>question)
    queue.add(row)
    begin
      while Time.now.to_i<expires
        sleep(0.5)
        saved=queue.current.find{|r|r['id']==row['id']}
        break unless saved && saved.reject{|k,_|k=='decision'}==row && Time.now.to_i<expires
        next unless saved['decision']
        return 'declined' if saved['decision']=='decline'
        break unless saved['decision']=='approve'
        fresh=target
        unless sender(source)==origin && fresh['owner']==t['owner'] && fresh['turn']==t['turn'] &&
            %w[idle done].include?(fresh['state'])
          raise Problem,'Agent changed while waiting. Nothing sent.'
        end
        return 'approved'
      end
      'expired'
    ensure
      queue.update{|rows|rows.delete_if{|r|r['id']==row['id']}}
    end
  end

  def call(args,question)
    source=ENV['HC_TERMINAL_ID']
    raise Problem,'Run this from a local Herdr agent.' unless ADDRESS.match?(source.to_s)
    return peers(source,args.drop(1)) if args.first=='peers'
    if args==['agents']
      return agents(source).map{|t| t.slice('address','agent','status').merge('project'=>File.basename(t['cwd'].to_s))}
    end
    raise Problem,'Choose another local agent.' if source==@addr || args[1]!=@addr
    raise Problem,'Ask one question on one line, up to 400 characters.' unless single_line?(question,400)
    t=target
    unless %w[idle done].include?(t['state']) && t['turn'].is_a?(Integer)
      raise Problem,'Wait until the agent is idle or done.'
    end
    path=@file+".#{source}.question"
    signature=Digest::SHA256.hexdigest([source,t['owner'],t['turn'],question].to_json)
    if args==['preview',@addr]
      ticket=SecureRandom.hex(12)
      # Retain only a digest. A new preview supersedes the previous ticket.
      locked { File.write(path,Digest::SHA256.hexdigest(ticket+signature),mode:'w',perm:0600) }
      return {'address'=>@addr,'agent'=>@terminal.dig('status','app'),'project'=>@cwd,
        'question'=>question,'ticket'=>ticket}
    end
    queued=args.first=='queue'
    ticket=args[queued ? 2 : 3]
    expected=queued ? ['queue',@addr,ticket] : ['ask',@addr,'--approved',ticket]
    unless args==expected && /\A[a-f0-9]{24}\z/.match?(ticket.to_s)
      raise Problem,'Preview the question and obtain approval first.'
    end
    expires=locked do
      unless File.file?(path) && Time.now-File.mtime(path)<600 &&
          File.read(path)==Digest::SHA256.hexdigest(ticket+signature)
        raise Problem,'Question, agent or approval changed or expired. Do not retry a possible delivery.'
      end
      deadline=File.mtime(path).to_i+600
      File.unlink(path)
      deadline
    end
    if queued
      phase=wait_for_approval(source,t,question,expires)
      return {'phase'=>phase} unless phase=='approved'
    end
    id=SecureRandom.hex(12)
    failure=deliver_question({'turn'=>t['turn'],'id'=>id,'question'=>{'question'=>question}})
    return failure if failure
    fresh=target
    unless fresh['owner']==t['owner'] && fresh['turn']==t['turn']+1 && %w[idle done].include?(fresh['state'])
      raise Problem,'Agent changed after delivery. Check the tab before asking again.'
    end
    answer=tagged_reply(id)
    {'phase'=>answer ? 'answered' : 'unmatched','address'=>@addr,'answer'=>answer}
  end
end

if __FILE__==$0
  begin
    discovery=%w[agents peers].include?(ARGV.first)
    address=discovery ? ENV['HC_TERMINAL_ID'] : ARGV[1]
    question=discovery ? nil : STDIN.read(1602).to_s.force_encoding('UTF-8').chomp
    puts JSON.generate(AgentContext.new(address).call(ARGV,question))
  rescue StandardError => e
    puts JSON.generate(error:e.is_a?(Peer::Problem) ? e.message : 'Context unavailable. Check the agent before retrying.')
    exit 1
  end
end
