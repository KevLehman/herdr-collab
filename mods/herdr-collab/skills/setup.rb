require 'fileutils'
require 'json'

def skill_home(variable, default)
  path=ENV[variable].to_s
  File.join(path.start_with?('/') ? path : File.join(Dir.home,default),'skills','herdr-collab')
end

homes={'codex'=>skill_home('CODEX_HOME','.codex'),'claude'=>skill_home('CLAUDE_CONFIG_DIR','.claude')}
action=ARGV.fetch(0)
abort 'Unknown skill target' unless action=='status' || homes.key?(action)
skill=File.binread(File.join(__dir__,'herdr-collab','SKILL.md'))
abort 'Empty skill' if skill.empty?

states={}
homes.each do |agent,dir|
  path=File.join(dir,'SKILL.md')
  if File.symlink?(dir) || File.exist?(dir)
    same=!File.symlink?(dir) && !File.symlink?(path) && File.file?(path) &&
      File.size(path)==skill.bytesize && File.binread(path)==skill
    states[agent]=same ? 'installed' : 'existing'
  elsif action==agent
    FileUtils.mkdir_p(File.dirname(dir))
    Dir.mkdir(dir,0700)
    File.open(path,'wx',0600){|f| f.write(skill)}
    states[agent]='installed'
  else
    states[agent]='available'
  end
rescue SystemCallError
  states[agent]='error'
end
puts JSON.generate(states)
