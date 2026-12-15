require 'minitest/autorun'
require "time"
require_relative 'peer'

class DemoPeer < Peer
  attr_accessor :state,:pid,:turn,:body,:up,:fail_send
  attr_reader :calls,:patch
  def initialize(folder)
    super('t1x',folder+'/.git/peer')
    @folder=folder
    @calls=[]
    @pid=16
    @turn=1
    @state='idle'
    @up='codex'
    @body='a.txt line 1: handle empty input'
  end
  def hc(*args)
    @calls << args
    return {'address'=>'t1x','state'=>'live','status'=>{'app'=>@up,'state'=>@state},'turn'=>@turn,
      'foreground'=>{'pid'=>@pid,'cwd'=>@folder,'argv'=>[@up=='codex' ? 'codex' : 'claude']}} if args.first=='get'
    raise Problem,'timeout' if args.first=='send' && @fail_send
    {'started'=>true}
  end
  def review(provider,diff)
    @patch=diff
    @body
  end
end

class PeerTest < Minitest::Test
  def test_no_extra_cli_options_passed_to_worker
    capture=lambda do |env,hc,*args|
      assert_equal %w[worker t1x abc],args.last(3)
      ['{}','',Struct.new(:success?).new(true)]
    end
    Open3.stub(:capture3,capture){Peer.new('t1x',@dir).hc('run','--bg','--','ruby','peer.rb','worker','t1x','abc')}
  end
  def setup
    @dir=Dir.mktmpdir
    git('init','-q')
    write('a.txt','before')
    write('b.txt','other')
    git('add','.')
    git('-c','user.name=Test','-c','user.email=test@example.org','-c','commit.gpgsign=false','commit','-qm','base')
    write('a.txt','after')
    write('b.txt','unrelated')
    write('brand new.txt','brand new')
    @p=DemoPeer.new(@dir)
  end
  def teardown
    FileUtils.remove_entry_secure(@dir)
  end
  def git(*args)
    raise unless system('/usr/bin/git','-C',@dir,*args)
  end
  def write(name,text)
    File.write(File.join(@dir,name),text)
  end
  def run_review(scope='changes',files=['a.txt'])
    v=@p.preview(scope)
    j=@p.start(scope,v['key'],files.map{|f|v['paths'].index(f)})
    @p.worker(j['id'])
    @p.current
  end
  def test_explicit_approval_only
    j=run_review
    assert_equal 'ready',j['phase']
    assert_equal 'Claude',j['provider']
    refute_match(/unrelated|brand new/,@p.patch)
    assert_includes @p.calls.detect{|args|args.first=='run'},'--no-notify'
    refute @p.calls.any?{|args|args.first=='send'}
    assert_raises(Peer::Problem){@p.approve('unseen')}
    assert_equal 'sent',@p.approve(j['id'])['phase']
    assert_raises(Peer::Problem){@p.approve(j['id'])}
    sent=@p.calls.select{|args|args.first=='send'}
    assert_equal 1,sent.length
    assert_equal ['--if','idle'],sent[0].last(2)
    assert_includes sent[0][2],@p.body
  end
  def test_reject_changed_work_or_agent
    j=run_review
    @p.pid+=1
    assert_raises(Peer::Problem){@p.approve(j['id'])}
    @p.pid-=1
    @p.state='blocked'
    assert_raises(Peer::Problem){@p.approve(j['id'])}
    @p.state='done'
    @p.turn+=1
    assert_raises(Peer::Problem){@p.approve(j['id'])}
    @p.turn-=1
    write('a.txt','changed')
    assert_raises(Peer::Problem){@p.approve(j['id'])}
    refute @p.calls.any?{|args|args.first=='send'}
  end
  def test_no_findings
    @p.up='claude-code'
    @p.body='NO_FINDINGS'
    j=run_review('commit')
    assert_equal 'Codex',j['provider']
    assert_equal 'clear',j['phase']
    assert_match(/before/,@p.patch)
    assert_raises(Peer::Problem){@p.approve(j['id'])}
  end
  def test_dismiss_does_not_send
    j=run_review
    @p.dismiss(j['id'])
    assert_nil @p.current['report']
    assert_raises(Peer::Problem){@p.approve(j['id'])}
    refute @p.calls.any?{|args|args.first=='send'}
  end
  def test_new_files_and_invalid_scope
    assert_raises(Peer::Problem){Peer.new('../x')}
    assert_equal 2,@p.preview('changes')['tracked']
    run_review('changes',['brand new.txt'])
    assert_includes @p.patch,'brand new'
    write('.env','demo')
    assert_raises(Peer::Problem){run_review('changes',['.env'])}
  end
  def test_preview_marks_private_paths_before_start
    write(".env.local","sample")
    write("example.key","sample")
    p=@p.preview("changes")
    assert_equal [".env.local","example.key"],p.fetch("blocked").map{|i|p["paths"][i]}
    assert_raises(Peer::Problem){@p.start("changes",p["key"],p["blocked"])}
  end
  def test_delivery_failure_cannot_resend
    j=run_review
    @p.fail_send=true
    assert_raises(Peer::Problem){@p.approve(j['id'])}
    assert_equal 'uncertain',@p.current['phase']
    assert_raises(Peer::Problem){@p.approve(j['id'])}
    assert_equal 1,@p.calls.count{|args|args.first=='send'}
  end

  def test_prefill_matches_only_this_live_session_across_its_whole_history
    old=ENV['HOME']
    ENV['HOME']=@dir+'/.git/home'
    id='01234567-0000-0000-0000-000000000000'
    core=File.expand_path('~/.local/state/herdr-core/default/terminals.json')
    file=File.expand_path("~/.codex/sessions/2026/12/13/test-#{id}.jsonl")
    claude=File.expand_path("~/.claude/projects/demo/#{id}.jsonl")
    meta=File.expand_path('~/.claude/sessions/16.json')
    [core,file,claude,meta].each{|f| FileUtils.mkdir_p(File.dirname(f))}
    t=@p.hc('get')
    record={'owner'=>{'pid'=>16},'argv'=>['codex','resume',id]}
    t['resume']={'words'=>{'one'=>{'record'=>record}}}
    File.write(core,JSON.generate(terminals:{one:t}))
    old_stamp=(Time.now-7200).iso8601
    File.write(file,JSON.generate(timestamp:old_stamp,payload:{type:'patch_apply_end',success:true,
      changes:{'a.txt'=>{},'brand new.txt'=>{},'gone.txt'=>{}}})+"\n")
    File.open(file,'a'){|f| f.puts(JSON.generate(message:'x'*(4*1024*1024)))}
    selected=lambda do
      p=@p.preview('changes')
      p.fetch('session')&.map{|i|p['paths'][i]}
    end
    assert_equal ['a.txt','brand new.txt'],selected.call
    @p.pid=17
    assert_nil selected.call
    @p.pid=16
    @p.up='claude-code'
    File.write(meta,JSON.generate(pid:16,sessionId:id))
    File.write(claude,JSON.generate(timestamp:old_stamp,type:'user',toolUseResult:{filePath:File.join(@dir,'b.txt'),structuredPatch:[]}))
    assert_equal ['b.txt'],selected.call
    write('b.txt','other')
    assert_empty selected.call
  ensure
    ENV['HOME']=old
  end
end
