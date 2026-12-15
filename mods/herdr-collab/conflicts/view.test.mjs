import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("./main.js",import.meta.url),"utf8")
  .replace(/^import .*;$/gm,"").replace("export default class","class");
const notes = [], labels = [], clicks = {}, actions = [], tips = [];
function element() {
  let id;
  const el = new Proxy({}, {get:(_,key)=> (...args)=>{
    if (key==="id") id=args[0];
    if (key==="tooltip") tips.push(args[0]);
    if (key==="on_click") clicks[id]=args[0];
    if (key==="child" && typeof args[0]==="string") labels.push(args[0]);
    if (key==="when" && args[0]) args[1](el);
    return el;
  }});
  return el;
}
let scans=0, task, hidden=false, p={button:true};
const cx={timer:{every(){}},spawn:fn=>{task=fn(cx)},notify(){}};
const files={"/repo/index.js":["t1x","t9"]};
let result = {files,missing:[]};
const view=vm.runInNewContext(source+";new Conflicts()",{
  checking:()=>false,View:class {},div:element,svg:element,h_flex:element,v_flex:element,theme:()=>({}),props:()=>p,
  appHome:()=>"/demo",agents:()=>[{address:"t1x",title:"Task"},{address:"t9"}],
  exec:async()=>{scans++;return {code:0,stdout:JSON.stringify(result)}},
  notify:n=>notes.push(n),shared:()=>hidden,closeOverlay:id=>actions.push(id),
  run:(name,args)=>actions.push([name,args.terminal])
});
for(let i=0;i<2;i++){view.scan(cx);await task;}
assert.equal(notes.length,1);
assert.equal(notes[0].action.args.name,"herdr-collab");
view.render();
assert.ok(labels.includes("1"));
p={overlay:"popup"};
view.render();
assert.ok(labels.includes("index.js"));
clicks["focus-0-t9"]();
assert.deepEqual(actions,["popup",["agent.focus","t9"]]);
hidden=true; labels.length=0; view.render();
assert.doesNotMatch(labels.join(" "),/repo|index.js|Task/);
p={button:true};
result={files:{},missing:["t9"]};
view.scan(cx); await task;
labels.length=0; view.render();
assert.deepEqual(labels,["Conflicts"]);
assert.match(tips.at(-1),/unavailable/i);
p={overlay:"popup"}; view.render();
assert.ok(labels.includes("No edit data for t9"));

const before=scans;
view.init(p,cx);await task;
assert.equal(scans,before,"Opening a fresh popup should reuse the sidebar scan");
view.render();
clicks.refresh({},cx);await task;
assert.equal(scans,before+1);
result={files:{},missing:[]};view.scan(cx);await task;
labels.length=0;view.render();
assert.match(labels.join(" "),/no overlapping edits/i);
