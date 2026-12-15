require_relative 'peer'

# Direct questions use the same turn checks as reviews, with a separate approval.
class AgentContext < Peer
  def call(args,question)
    source=ENV['HC_TERMINAL_ID']
    raise Problem,'Run this from a local Herdr agent.' unless ADDRESS.match?(source.to_s)
    if args==['agents']
      return hc('ls').fetch('terminals').select{|t|
        t['state']=='live' && APPS.key?(t['agent']) && ADDRESS.match?(t['address'].to_s) && t['address']!=source
      }.map{|t| t.slice('address','agent','status').merge('project'=>File.basename(t['cwd'].to_s))}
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
    ticket=args[3]
    unless args==['ask',@addr,'--approved',ticket] && /\A[a-f0-9]{24}\z/.match?(ticket.to_s)
      raise Problem,'Preview the question and obtain approval first.'
    end
    locked do
      unless File.file?(path) && Time.now-File.mtime(path)<600 &&
          File.read(path)==Digest::SHA256.hexdigest(ticket+signature)
        raise Problem,'Question, agent or approval changed or expired. Do not retry a possible delivery.'
      end
      File.unlink(path)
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
    address=ARGV==['agents'] ? ENV['HC_TERMINAL_ID'] : ARGV[1]
    question=ARGV==['agents'] ? nil : STDIN.read(1602).to_s.force_encoding('UTF-8').chomp
    puts JSON.generate(AgentContext.new(address).call(ARGV,question))
  rescue StandardError => e
    puts JSON.generate(error:e.is_a?(Peer::Problem) ? e.message : 'Context unavailable. Check the agent before retrying.')
    exit 1
  end
end
