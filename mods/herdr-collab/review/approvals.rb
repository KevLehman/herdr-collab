require_relative 'peer'

# Use the same file lock and atomic replacement as peer reviews. Only the
# waiting caller can consume a decision and deliver its original question.
class Approvals < Peer
  def initialize(dir=STORE)
    @file=File.join(dir,'approvals.json')
  end

  def update
    locked(wait:true) do
      rows=(current || []).select{|r| r['expires']>Time.now.to_i}
      yield rows
      save(rows)
    end
  end

  def add(request)
    update{|rows| rows << request}
  end

  def decide(id,decision)
    raise Problem,'Invalid decision.' unless %w[approve decline].include?(decision)
    update do |rows|
      row=rows.find{|r| r['id']==id && !r['decision']}
      raise Problem,'Question expired or already handled.' unless row
      row['decision']=decision
    end
  end
end

if __FILE__==$0
  begin
    Approvals.new.decide(*ARGV)
    puts JSON.generate(ok:true)
  rescue StandardError => e
    puts JSON.generate(error:e.is_a?(Peer::Problem) ? e.message : 'Could not save decision.')
    exit 1
  end
end
