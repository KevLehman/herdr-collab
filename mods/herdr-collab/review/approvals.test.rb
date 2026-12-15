require 'minitest/autorun'
require_relative 'context'

class ApprovalsTest < Minitest::Test
  def setup
    @dir=Dir.mktmpdir
    @agent=AgentContext.new('t2',@dir)
    @queue=Approvals.new(@dir)
    @source=ENV['HC_TERMINAL_ID']
    ENV['HC_TERMINAL_ID']='t1'
    @sent=[]
    @term=%w[t1 t2].to_h{|id|[id,{'address'=>id,'turn'=>2,'state'=>'live','created_ms'=>1,
      'status'=>{'app'=>'codex','state'=>id=='t1' ? 'working' : 'idle'},
      'foreground'=>{'pid'=>id=='t1' ? 4 : 5,'argv'=>['codex'],'cwd'=>@dir}}]}
  end
  def teardown
    ENV['HC_TERMINAL_ID']=@source
    FileUtils.remove_entry_secure(@dir)
  end
  def exercise(decision)
    core=lambda do |cmd,addr,*args|
      next @term.fetch(addr) if cmd=='get'
      assert_equal 'send',cmd
      @sent<<args.first
      @term[addr]['turn']+=1
      {'started'=>true,'turn'=>2,'wait'=>{'terminal'=>'t2','ended'=>true,'reason'=>'status','turn'=>3}}
    end
    @agent.stub(:hc,core) do
      question='Is empty input valid?'
      ticket=@agent.call(%w[preview t2],question)['ticket']
      @agent.stub(:sleep,lambda{|_|
        row=@queue.current.fetch(0)
        assert_equal ['t1','t2',question], row.values_at('source','address','question')
        assert_empty @sent
        @queue.decide(row['id'],decision)
        assert_raises(Peer::Problem){@queue.decide(row['id'],'approve')}
        yield if block_given?
      }) do
        @agent.stub(:tagged_reply,'Yes'){@agent.call(['queue','t2',ticket],question)}
      end
    end
  end
  def test_approved_once
    assert_equal 'Yes',exercise('approve')['answer']
    assert_equal 1,@sent.length
    assert_empty @queue.current
  end
  def test_declined
    assert_equal 'declined',exercise('decline')['phase']
    assert_empty @sent
    assert_empty @queue.current
  end
  def test_changed_turn_or_sender
    assert_raises(Peer::Problem){exercise('approve'){@term['t2']['turn']+=1}}
    assert_raises(Peer::Problem){exercise('approve'){@term['t1']['foreground']['pid']+=1}}
    assert_empty @sent
  end
  def test_expiry_and_independent_requests
    @queue.add({'id'=>'one','expires'=>Time.now.to_i+30})
    @queue.add({'id'=>'two','expires'=>Time.now.to_i+30})
    @queue.add({'id'=>'old','expires'=>Time.now.to_i-1})
    assert_raises(Peer::Problem){@queue.decide('old','approve')}
    @queue.decide('two','decline')
    assert_equal [nil,'decline'],@queue.current.map{|r|r['decision']}
  end
end
