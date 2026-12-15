require 'minitest/autorun'
require_relative 'context'

class ContextTest < Minitest::Test
  def setup
    @dir=Dir.mktmpdir
    @sent=[]
    @agent=AgentContext.new('t2',@dir)
    @peer={'address'=>'t2','state'=>'live','created_ms'=>1,'turn'=>3,
      'status'=>{'app'=>'claude-code','state'=>'idle'},
      'foreground'=>{'pid'=>42,'cwd'=>@dir,'argv'=>['claude']}}
    @question='Is empty input valid?'
    @source=ENV['HC_TERMINAL_ID']
    ENV['HC_TERMINAL_ID']='t1'
    @core=lambda do |action,*args|
      case action
      when 'get' then @peer
      when 'ls'
        {'terminals'=>%w[t1 t2 t3].map{|addr|{'address'=>addr,'state'=>'live','agent'=>addr=='t3' ? 'zsh' : 'claude-code','cwd'=>@dir,'status'=>'idle'}}}
      when 'send'
        @sent << args
        raise Peer::Problem if @timeout
        @peer['turn']+=1
        @peer['foreground']['pid']+=1 if @replace
        id=args[1][/COLLAB-([0-9a-f]+)/,1]
        File.write(@dir+'/reply',JSON.generate(type:'event_msg',payload:{type:'task_complete',last_agent_message:"COLLAB-#{id} Use defaults."}))
        {'started'=>true,'turn'=>3,'wait'=>{'terminal'=>'t2','ended'=>true,'reason'=>'status','turn'=>4}}
      else flunk action
      end
    end
  end
  def teardown
    ENV['HC_TERMINAL_ID']=@source
    FileUtils.remove_entry_secure(@dir)
  end
  def invoke(*args)
    @agent.stub(:hc,@core){@agent.call(args,@question)}
  end
  def test_peers_only_lists_available_agents_in_this_checkout
    git=File.join(@dir,'project')
    other=File.join(@dir,'other','project')
    [git,other].each{|path| FileUtils.mkdir_p(path); system('/usr/bin/git','init','-q',path) || raise}
    @peer['foreground']['cwd']=git
    @peer['name']='refund-policy'
    file=File.join(@dir,'edits.jsonl')
    File.write(file,JSON.generate(timestamp:Time.now.iso8601,type:'user',
      toolUseResult:{type:'update',filePath:File.join(git,'refund.cjs')}))
    File.write(File.join(git,'refund.cjs'),'')
    @core=lambda do |action,addr=nil|
      if action=='ls'
        {'terminals'=>%w[t1 t2 t3 t4].map{|id|{'address'=>id,'state'=>'live','agent'=>'claude-code',
          'cwd'=>id=='t3' ? other : git,'status'=>id=='t4' ? 'working' : 'idle'}}}
      else
        assert_equal ['get','t2'],[action,addr]
        @peer
      end
    end
    Dir.chdir(git) do
      Edits.stub(:session_transcript,file) do
        rows=invoke('peers','refund.cjs','missing.txt')
        assert_equal ['t2'],rows.map{|r|r['address']}
        assert_equal 'refund-policy',rows.first['name']
        assert_equal ['refund.cjs'],rows.first['recent_edits']
        refute_includes rows.to_json,@dir
        assert_raises(Peer::Problem){invoke('peers','../edits.jsonl')}
        @peer['status']['state']='working'
        assert_empty invoke('peers')
      end
    end
    assert_empty @sent
  end
  def test_preview_and_one_approved_delivery
    assert_equal ['t2'],invoke('agents').map{|a|a['address']}
    p=invoke('preview','t2')
    assert_equal @question,p['question']
    assert_raises(Peer::Problem){invoke('ask','t2',p['ticket'])}
    assert_empty @sent
    args=['ask','t2','--approved',p['ticket']]
    r=Edits.stub(:session_transcript,@dir+'/reply'){invoke(*args)}
    assert_equal 'Use defaults.',r['answer']
    assert_equal ['--if','idle'],@sent.first.last(2)
    assert_includes @sent.first[1],@question
    refute_includes @sent.first[1],@dir
    assert_raises(Peer::Problem){invoke(*args)}
    assert_equal 1,@sent.length
  end
  def test_claude_flushes_reply_after_core_reports_done
    args=['ask','t2','--approved',invoke('preview','t2')['ticket']]
    path=@dir+'/claude.jsonl'
    File.write(path,"")
    reads=0
    transcript=lambda do |_terminal|
      reads+=1
      if reads==2
        tag=@sent.first[1][/COLLAB-[a-f0-9]+/]
        message={stop_reason:'end_turn',content:[{type:'text',text:"#{tag} Use defaults."}]}
        File.open(path,'a'){|f| f.puts(JSON.generate(type:'assistant',message:message))}
      end
      path
    end
    result=Edits.stub(:session_transcript,transcript){invoke(*args)}
    assert_equal 'answered',result['phase']
    assert_equal 'Use defaults.',result['answer']
    assert_equal 1,@sent.length
  end
  def test_stale_or_changed_request
    ticket=invoke('preview','t2')['ticket']
    args=['ask','t2','--approved',ticket]
    @question='A different request'
    assert_raises(Peer::Problem){invoke(*args)}
    @question='Is empty input valid?'
    @peer['turn']+=1
    assert_raises(Peer::Problem){invoke(*args)}
    @peer['status']['state']='working'
    assert_raises(Peer::Problem){invoke('preview','t2')}
    @peer['status']['state']='idle'
    ENV['HC_TERMINAL_ID']='t2'
    assert_raises(Peer::Problem){invoke('preview','t2')}
    assert_empty @sent
  end
  def test_independent_senders_and_expiry
    first=invoke('preview','t2')['ticket']
    ENV['HC_TERMINAL_ID']='t3'
    other=invoke('preview','t2')['ticket']
    ENV['HC_TERMINAL_ID']='t1'
    assert_raises(Peer::Problem){invoke('ask','t2','--approved',other)}
    Time.stub(:now,Time.now+601){assert_raises(Peer::Problem){invoke('ask','t2','--approved',first)}}
    assert_empty @sent
    Edits.stub(:session_transcript,nil) do
      assert_equal 'unmatched',invoke('ask','t2','--approved',first)['phase']
    end
    assert_equal 1,@sent.size
  end
  def test_uncertain_is_consumed
    args=['ask','t2','--approved',invoke('preview','t2')['ticket']]
    @timeout=true
    assert_equal 'uncertain',invoke(*args)['phase']
    assert_raises(Peer::Problem){invoke(*args)}
    assert_equal 1,@sent.length
  end
  def test_replaced_agent_cannot_answer
    args=['ask','t2','--approved',invoke('preview','t2')['ticket']]
    @replace=true
    assert_raises(Peer::Problem){invoke(*args)}
    assert_equal 1,@sent.length
  end
end
