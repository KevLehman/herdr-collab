require 'json'
require 'time'

module Edits
  extend self
  UUID = /\A[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\z/i
  WINDOW = 15 * 60

  def transcript(t)
    pid = t.dig('foreground','pid')
    return unless pid.is_a?(Integer)
    if t.dig('status','app') == 'claude-code'
      session = JSON.parse(File.read(File.expand_path("~/.claude/sessions/#{pid}.json")))
      id = session['sessionId'] if session['pid'] == pid
      pattern = "~/.claude/projects/*/#{id}.jsonl"
    else
      records = t.dig('resume','words').to_h.values.map { |v| v['record'] }.compact
      record = records.detect do |r|
        !r['gone_since'] && File.basename(r.dig('argv',0).to_s) == 'codex' &&
          ([r['owner']] + Array(r['ancestors'])).compact.any? { |p| p['pid'] == pid }
      end
      args = (record || t['foreground'])['argv'] || []
      index = args.index('resume')
      id = args[index+1] if index
      pattern = "~/.codex/sessions/*/*/*/*-#{id}.jsonl"
    end
    Dir.glob(File.expand_path(pattern)).first if UUID.match?(id.to_s)
  rescue SystemCallError, JSON::ParserError
    nil
  end

  def paths(file, folder, cutoff)
    return [] if File.mtime(file) < cutoff
    files = []
    pending = {}
    File.open(file) do |f|
      # Bound work on long conversations. Skip any partial first record.
      if f.size > 4*1024*1024
        f.seek(-4*1024*1024, IO::SEEK_END)
        f.gets
      end
      f.each_line do |line|
        next unless line.match?(/toolUseResult|patch_apply_end|apply_patch|custom_tool_call_output/)
        j = JSON.parse(line)
        at = Time.iso8601(j.fetch('timestamp','').to_s)
        next if at < cutoff
        d = j['payload'] || {}
        names = []
        if j['type'] == 'user'
          result = j['toolUseResult']
          next unless result.is_a?(Hash) && (result['structuredPatch'] || %w[create update].include?(result['type']))
          names << result['filePath']
        elsif d['type'] == 'patch_apply_end' && d['success'] == true
          names = d.fetch('changes',{}).keys
        elsif d['type'] == 'custom_tool_call'
          input = d['input'].to_s
          next unless d['name'] == 'apply_patch' || (d['name'] == 'exec' && input.include?('tools.apply_patch'))
          pending[d['call_id']] = input.scan(/^\*\*\* (?:Update File|Delete File|Add File|Move to): (.+)$/).flatten
        elsif d['type'] == 'custom_tool_call_output'
          names = pending.delete(d['call_id'])
          next unless names && d['output'].to_s.match?(/\{\}|Success\. Updated the following files/i)
        end
        names.compact.each do |name|
          next unless name.is_a?(String) && !name.empty? && !name.match?(/[[:cntrl:]]/)
          path = File.absolute_path(name,j['cwd'] || folder)
          if File.exist?(path)
            next if File.mtime(path) < cutoff
            path = File.realpath(path)
          end
          files << path
        end
      rescue JSON::ParserError, ArgumentError, SystemCallError, TypeError
        next
      end
    end
    files.uniq
  end

  def scan(terminals, now=Time.now)
    owners = Hash.new { |h,k| h[k] = [] }
    missing = []
    terminals.each do |t|
      addr = t['address']
      next unless t['state'] == 'live' && %w[codex claude-code].include?(t.dig('status','app'))
      file = transcript(t)
      folder = t.dig('foreground','cwd')
      unless file && folder.to_s.start_with?('/')
        missing << addr
        next
      end
      paths(file,folder,now-WINDOW).each { |path| owners[path] << addr }
    rescue SystemCallError
      missing << addr
    end
    {files:owners.select { |_,ids| ids.size > 1 }, missing:missing}
  end
end

if __FILE__ == $0
  state = JSON.parse(File.read(File.expand_path('~/.local/state/herdr-core/default/terminals.json')))
  puts JSON.generate(Edits.scan(state.fetch('terminals').values))
end
