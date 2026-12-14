require 'minitest/autorun'
require 'tmpdir'
require 'fileutils'
require_relative 'scan'

class ConflictTest < Minitest::Test
  def test_cross_provider_edits_in_one_checkout
    old = ENV['HOME']
    Dir.mktmpdir do |dir|
      ENV['HOME'] = dir
      dir = File.realpath(dir)
      id = '01234567-0000-0000-0000-000000000000'
      codex = "#{dir}/.codex/sessions/2026/12/13/rollout-test-#{id}.jsonl"
      claude = "#{dir}/.claude/projects/test/#{id}.jsonl"
      meta = "#{dir}/.claude/sessions/5.json"
      [codex,claude,meta].each { |path| FileUtils.mkdir_p(File.dirname(path)) }
      File.write(meta, JSON.generate(pid:5,sessionId:id))
      now = Time.now
      write = lambda { |path,*rows| File.write(path,rows.map { |r| JSON.generate({timestamp:now.iso8601}.merge(r)) }.join("\n")) }
      event = {type:'custom_tool_call',name:'exec',call_id:'a',input:"tools.apply_patch(\x60*** Begin Patch\n*** Update File: x.js\n*** End Patch\x60)"}
      output = {type:'custom_tool_call_output',call_id:'a',output:[{text:'{}'}]}
      write.call(codex,{payload:event},{payload:output})
      write.call(claude,{type:'user',toolUseResult:{filePath:"#{dir}/x.js",structuredPatch:[]}})
      t = {'state'=>'live','foreground'=>{'pid'=>5,'cwd'=>dir}}
      record = {'ancestors'=>[{'pid'=>5}],'argv'=>['/bin/codex','resume',id]}
      a = t.merge('address'=>'t1x','status'=>{'app'=>'codex'},'resume'=>{'words'=>{'one'=>{'record'=>record}}})
      b = t.merge('address'=>'t9','status'=>{'app'=>'claude-code'})
      both = [a,b]
      assert_equal({files:{"#{dir}/x.js"=>%w[t1x t9]},missing:[]},Edits.scan(both,now))
      assert_empty Edits.scan([a],now)[:files]
      assert_empty Edits.scan(both,now+901)[:files]
      assert_empty Edits.scan([a,b.merge('state'=>'exited')],now)[:files]
      other = a.merge('foreground'=>{'pid'=>5,'cwd'=>"#{dir}/other"})
      assert_empty Edits.scan([other,b],now)[:files]
      write.call(codex,{payload:event},{payload:output.merge(output:'failed')})
      assert_empty Edits.scan(both,now)[:files]
      write.call(codex,{payload:{type:'patch_apply_end',success:true,changes:{'x.js'=>{}}}})
      assert_equal 1,Edits.scan(both,now)[:files].size
      record['gone_since'] = 1
      assert_equal ['t1x'],Edits.scan(both,now)[:missing]
    end
  ensure
    ENV['HOME'] = old
  end
end
