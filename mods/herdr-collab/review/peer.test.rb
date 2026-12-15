require 'minitest/autorun'
require "time"
require_relative 'peer'

class DemoPeer < Peer
  attr_accessor :state,:pid,:turn,:body,:up,:fail_send
  attr_reader :calls,:patch,:context
  attr_accessor :extra_turn
  def initialize(folder)
    super('t1x',folder+'/.git/peer')
    @folder=folder
    @calls=[]
    @pid=16
    @turn=1
    @state='idle'
    @up='codex'
    @body=JSON.generate([{file:'a.txt',line:1,impact:'Crash on empty input',fix:'Check for empty input'}])
  end
  def hc(*args)
    @calls << args
    return {'address'=>'t1x','state'=>'live','status'=>{'app'=>@up,'state'=>@state},'turn'=>@turn,
      'foreground'=>{'pid'=>@pid,'cwd'=>@folder,'argv'=>[@up=='codex' ? 'codex' : 'claude']}} if args.first=='get'
    raise Problem,'timeout' if args.first=='send' && @fail_send
    if args.include?('--wait')
      from=@turn
      @turn+=1+(@extra_turn || 0)
      return {'started'=>true,'turn'=>from,'wait'=>{'ended'=>true,'reason'=>'status','terminal'=>'t1x','turn'=>@turn}}
    end
    {'started'=>true}
  end
  def review(provider,diff,paths,context=nil)
    @context=context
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
  def test_both_provider_prompts
    peer=Peer.new('t1x',@dir+'/.git/peer')
    %w[Claude Codex].each do |provider|
      context=nil
      capture=lambda do |env,cli,*args|
        opts=args.pop
        assert_equal provider.downcase,cli
        assert_nil env['HC_TERMINAL_ID']
        refute_equal @dir,opts[:chdir]
        assert File.directory?(opts[:chdir])
        assert_includes args,provider=='Claude' ? '--restricted' : 'read-only'
        prompt=opts[:stdin_data]
        assert_includes prompt,'NO_FINDINGS'
        assert_includes prompt,'JSON array'
        if context
          assert_includes prompt,'Do not ask another question'
          assert_includes prompt,JSON.generate(context)
          refute_includes prompt,'If a material issue'
        else
          assert_includes prompt,'If a material issue'
        end
        assert prompt.end_with?("Selected files\n[\"a.txt\"]\nPatch follows\n+change\n")
        ["NO_FINDINGS\n",'',Struct.new(:success?).new(true)]
      end
      Open3.stub(:capture3,capture) do
        assert_equal 'NO_FINDINGS',peer.review(provider,'+change',['a.txt'])
        context={question:{file:'a.txt',question:'Empty input?'},answer:'Use defaults.'}
        assert_equal 'NO_FINDINGS',peer.review(provider,'+change',['a.txt'],context)
      end
    end
  end
  def question
    @p.body=JSON.generate(file:'a.txt',question:'Is empty input valid?')
    j=run_review
    assert_equal 'question',j['phase']
    refute @p.calls.any?{|a|a.first=='send'}
    assert_raises(Peer::Problem){@p.approve(j['id'])}
    j
  end
  def test_question_requires_consent_in_each_direction
    j=question
    task=@p.context_step(j['id'])
    assert_raises(Peer::Problem){@p.context_step(j['id'])}
    file=@dir+'/.git/reply.jsonl'
    reply="COLLAB-#{task['id']} Empty input is valid."
    File.write(file,JSON.generate(type:'event_msg',payload:{type:'task_complete',last_agent_message:reply}))
    Edits.stub(:session_transcript,file){@p.worker(task['id'])}
    @p.worker(task['id'])
    a=@p.current
    assert_equal 'answer',a['phase']
    assert_equal 'Empty input is valid.',a['answer']
    assert_nil @p.context
    assert_raises(Peer::Problem){@p.context_step(task['id'])}
    sends=@p.calls.select{|args|args.first=='send'}
    assert_equal 1,sends.size
    assert_includes sends.first[2],'Is empty input valid?'
    assert_includes sends.first[2],"COLLAB-#{task['id']}"
    assert_includes sends.first,'--wait'
    assert_raises(Peer::Problem){@p.approve(a['id'])}
    @p.body=JSON.generate([{file:'a.txt',line:1,impact:'Crash',fix:'Allow empty input'}])
    follow=@p.context_step(a['id'],a['answer'])
    @p.worker(follow['id'])
    assert_equal 'ready',@p.current['phase']
    assert_equal a['answer'],@p.context['answer']
    assert_equal j['question'],@p.context['question']
    assert_equal 'sent',@p.approve(follow['id'])['phase']
  end
  def test_context_cannot_repeat_or_capture_unrelated_turn
    j=question
    task=@p.context_step(j['id'])
    @p.extra_turn=1
    @p.worker(task['id'])
    assert_equal 'error',@p.current['phase']
  end
  def test_manual_reply_and_one_round_limit
    j=question
    task=@p.context_step(j['id'])
    Edits.stub(:session_transcript,nil){@p.worker(task['id'])}
    assert_equal 'answer',@p.current['phase']
    assert_nil @p.current['answer']
    assert_raises(Peer::Problem){@p.context_step(task['id'],' ')}
    follow=@p.context_step(task['id'],'Empty input is valid.')
    @p.worker(follow['id'])
    assert_equal 'error',@p.current['phase']
  end
  def test_only_matching_final_replies_can_be_shared
    file=@dir+'/.git/transcript.jsonl'
    claude={type:'assistant',message:{stop_reason:'end_turn',content:[{type:'text',text:'COLLAB-abc No drafts.'}]}}
    codex={type:'response_item',payload:{role:'assistant',phase:'final_answer',content:[{type:'output_text',text:'COLLAB-abc Allow drafts.'}]}}
    ignored=[claude.merge(isSidechain:true),codex.merge(payload:codex[:payload].merge(phase:'commentary')),
      {type:'event_msg',payload:{type:'user_message',message:'COLLAB-abc private'}},
      {type:'event_msg',payload:{type:'task_complete',last_agent_message:'COLLAB-another private'}}]
    Edits.stub(:session_transcript,file) do
      File.write(file,ignored.map(&:to_json).join("\n")+"\n")
      assert_nil @p.tagged_reply('abc')
      File.open(file,'a'){|f| f.puts(claude.to_json)}
      assert_equal 'No drafts.',@p.tagged_reply('abc')
      File.write(file,codex.to_json)
      assert_equal 'Allow drafts.',@p.tagged_reply('abc')
    end
  end
  def test_uncertain_question_is_never_resent
    task=@p.context_step(question['id'])
    @p.fail_send=true
    2.times{@p.worker(task['id'])}
    assert_equal 'uncertain',@p.current['phase']
    assert_equal 1,@p.calls.count{|a|a.first=='send'}
    assert_raises(Peer::Problem){@p.context_step(task['id'])}
  end
  def test_question_rejects_stale_patch_and_wrong_file
    @p.body=JSON.generate(file:'b.txt',question:'Why?')
    assert_rejected_reply
    j=question
    write('a.txt','different')
    assert_raises(Peer::Problem){@p.context_step(j['id'])}
    refute @p.calls.any?{|a|a.first=='send'}
  end
  def test_refusal_is_not_a_finding
    @p.body="I cannot review this patch."
    assert_rejected_reply
  end
  def test_other_files_cannot_be_sent_for_fixes
    @p.body=JSON.generate([{file:'b.txt',line:1,impact:'Bad input',fix:'Validate'}])
    assert_rejected_reply
  end
  def test_reject_incomplete_or_oversized_answers
    ['[]','[{}]',JSON.generate([{file:'a.txt',line:0,impact:'Bad input',fix:'Validate'}]),
      JSON.generate([{file:'a.txt',line:1,impact:'Bad input',fix:' '}]),
      JSON.generate([{file:'a.txt',line:1,impact:'Bad input',fix:'x'*4000}])].each do |body|
      @p.body=body
      assert_rejected_reply
    end
  end
  def assert_rejected_reply
    job=run_review
    assert_equal 'error',job['phase']
    assert_raises(Peer::Problem){@p.approve(job['id'])}
    refute @p.calls.any?{|args|args.first=='send'}
  end
  def test_worker_keeps_result_during_lock_contention
    job=@p.start('changes',@p.preview('changes')['key'],[0])
    File.open(@dir+'/.git/peer/t1x.json.lock','r+') do |lock|
      release=nil
      finish=lambda do |*args|
        lock.flock(File::LOCK_EX)
        release=Thread.new {sleep 0.05; lock.flock(File::LOCK_UN)}
        'NO_FINDINGS'
      end
      @p.stub(:review,finish){@p.worker(job['id'])}
      release.join
    end
    assert_equal 'clear',@p.current['phase']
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
    msg=sent[0][2]
    assert_includes msg,'Do not commit, push or approve a PR.'
    assert_equal({'files'=>['a.txt'],'findings'=>JSON.parse(@p.body)},JSON.parse(msg[msg.index('{')..-1]))
  end
  def test_legacy_free_text_cannot_be_approved
    j=run_review
    assert_equal 'ready',j['phase']
    @p.save(j.merge('report'=>'Legacy report'))
    assert_raises(Peer::Problem){@p.approve(j['id'])}
    refute @p.calls.any?{|args|args.first=='send'}
  end
  def test_discard_during_review_wins
    j=@p.start('changes',@p.preview('changes')['key'],[0])
    @p.stub(:review,lambda{|*args| @p.dismiss(j['id']); 'NO_FINDINGS'}) { @p.worker(j['id']) }
    assert_equal 'dismissed',@p.current['phase']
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
    @p.body='NO_FINDINGS'
    assert_equal 'clear',run_review('changes',['brand new.txt'])['phase']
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
