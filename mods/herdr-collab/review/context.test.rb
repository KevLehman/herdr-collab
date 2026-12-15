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
