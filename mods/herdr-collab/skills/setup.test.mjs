import test from "node:test";
import assert from "node:assert/strict";
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import vm from "node:vm";

const bundled = readFileSync(new URL("herdr-collab/SKILL.md",import.meta.url));
function fixture(t) {
  const home=mkdtempSync(join(tmpdir(),"collab-skill-"));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const env={HOME:home};
  const run=action=>{
    const r=spawnSync("/usr/bin/ruby",[fileURLToPath(new URL("setup.rb",import.meta.url)),action],{env,encoding:"utf8"});
    assert.equal(r.status,0,r.stderr);
    return JSON.parse(r.stdout);
  };
  return {home,env,run};
}
test("status is read-only and each provider installs only the reviewed copy on request",t=>{
  const {home,run}=fixture(t);
  assert.deepEqual(run("status"),{codex:"available",claude:"available"});
  assert.ok(!existsSync(join(home,".codex")));
  assert.deepEqual(run("codex"),{codex:"installed",claude:"available"});
  assert.ok(!existsSync(join(home,".claude")));
  assert.deepEqual(run("claude"),{codex:"installed",claude:"installed"});
  for (const dir of [".codex",".claude"]) assert.deepEqual(readFileSync(join(home,dir,"skills/herdr-collab/SKILL.md")),bundled);
  assert.deepEqual(run("status"),{codex:"installed",claude:"installed"});
});
test("custom provider homes, existing skills and dangling links are respected",t=>{
  const {home,env,run}=fixture(t);
  env.CODEX_HOME=join(home,"codex folder");
  env.CLAUDE_CONFIG_DIR=join(home,"claude folder");
  const dir=join(env.CODEX_HOME,"skills/herdr-collab");
  assert.equal(run("codex").codex,"installed");
  writeFileSync(join(dir,"SKILL.md"),"local edits");
  assert.equal(run("codex").codex,"existing");
  assert.equal(readFileSync(join(dir,"SKILL.md"),"utf8"),"local edits");
  mkdirSync(join(env.CLAUDE_CONFIG_DIR,"skills"),{recursive:true});
  symlinkSync(join(home,"missing"),join(env.CLAUDE_CONFIG_DIR,"skills/herdr-collab"));
  assert.equal(run("claude").claude,"existing");
  assert.ok(!existsSync(join(home,"missing")));
});
test("the sidebar suggests missing providers once and waits for an explicit click",async ()=>{
  const source=readFileSync(new URL("main.js",import.meta.url),"utf8")
    .replace(/^import .*;$/gm,"").replace(/export (default )?/g,"");
  let seen=false, calls=[],notes=[],task,clicks={},states={codex:"installed",claude:"available"};
  const cx={spawn:fn=>task=fn(cx),notify(){}};
  const element=()=>{
    let id;
    const el=new Proxy({},{get:(_,key)=>(a,b)=>{
      if(key==="when" && a)b(el);
      if(key==="id")id=a;
      if(key==="on_click")clicks[id]=a;
      return el;
    }});
    return el;
  };
  const {suggest,view}=vm.runInNewContext(source+";({suggest:suggestSkill,view:new SkillSetup()})",{
    appHome:()=>"/demo",shared:()=>seen,setShared:(_,v)=>seen=v,notify:note=>notes.push(note),
    theme:()=>({}),div:element,h_flex:element,v_flex:element,
    exec:async(_,args)=>{
      calls.push(args[1]);
      if(args[1]==="claude")states.claude="installed";
      return {code:0,stdout:JSON.stringify(states)};
    }
  });
  await Promise.all([suggest(),suggest()]);
  await suggest();
  assert.equal(notes.length,1);
  assert.equal(notes[0].action.name,"herdr-collab.skills");
  assert.match(notes[0].body,/Claude Code/);
  assert.doesNotMatch(notes[0].body,/Codex/);
  view.init({},cx);await task;view.render();
  assert.ok(calls.every(x=>x==="status"));
  assert.ok(!clicks.codex);
  clicks.claude({},cx);clicks.claude({},cx);await task;
  assert.equal(calls.filter(x=>x==="claude").length,1);
  seen=false;
  await suggest();
  assert.equal(notes.length,1);
});
