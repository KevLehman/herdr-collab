import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8')
  .replace(/^import .*;$/gm,'').replace('export default class','class').replace(/^export /gm,'');

let renderingRows=false, clickItem;
let clicks={},task,timer, query='', labels=[], renders=0, reads=0;
const input={on(){},value:()=>query,set_value:v=>query=v};
function element(){
  let id;
  const el=new Proxy({},{get:(_,key)=>(a,b)=>{
    if(key==='child' && typeof a==='string')labels.push(a);
    if(key==='id')id=a;
    if(key==='on_click'){assert.ok(!renderingRows,'Row handlers must be on the list'); clicks[id]=a;}
    if(key==='on_item_click')clickItem=a;
    if(key==='when' && a)b(el);
    return el;
  }});
  return el;
}
const cx={notify(){renders++},spawn:f=>{task=f(cx);},timer:{every:(_,f)=>timer=f}};
const commands=[];
const info={provider:'Claude',project:'demo',key:'hash',scope:'changes',paths:['a','b'],tracked:1,session:[0],state:'idle',owner:'p'};
let job=null, pending;
const ui=vm.runInNewContext(read('./main.js')+';new PeerReview()',{
  InputState:{new:()=>input},Input:{new:element},agents:()=>[],
  uniform_list:(_,n,key,render)=>{
    renderingRows=true;
    render({start:0,end:Math.min(n,10)});
    renderingRows=false;
    for(let i=0;i<n;i++) clicks['file-'+info.paths.indexOf(key(i))]=(_,cx)=>clickItem(key(i),cx);
    return element();
  },
  View:class {},div:element,h_flex:element,v_flex:element,props:()=>({}),theme:()=>({}),
  checking:()=>false,appHome:()=>'/demo',closeOverlay(){},readTextFile:async()=>{reads++;return JSON.stringify(job)},
  shared:()=>pending,setShared:(_,v)=>pending=v,
  exec:async (_,args)=>{
    const [,cmd,addr]=args;
    commands.push(cmd);assert.equal(addr,'t1h');
    if(cmd==='start'){
      assert.equal(args[5],'[0]');
      job={...info,id:'abc',phase:'running',at:Date.now()/1000};
    }
    if(cmd==='approve'){assert.equal(args[3],job.id);job.phase='sent';}
    return {code:0,stdout:JSON.stringify(cmd==='preview'?info:job)};
  }
});
function render(){clicks={};labels=[];ui.render();}
ui.init({address:"t1h"},cx); await task;render();
assert.equal(clicks.approve,undefined);
clicks.start({},cx);await task;render();
assert.equal(pending.t1h,'abc');
assert.equal(clicks.approve,undefined);
job={...job,phase:'ready',report:'Fix this'};
timer(cx);await task;render();
assert.deepEqual(commands,['preview','start']);
const notes=[];
const check=vm.runInNewContext(read('./notifications.js')+';reviewNotifications',{
  WorkspaceStatus:class {},shared:k=>k==='herdr-collab.pending'?pending:null,setShared:(_,v)=>pending=v,
  readTextFile:async()=>JSON.stringify(job),appHome:()=>'/demo',agents:()=>[{address:'t1h',pane_name:'Test task'}],
  notify:n=>notes.push(n)
});
await check(); await check();
assert.equal(notes.length,1);
assert.equal(notes[0].action.args.terminal,'t1h');
assert.equal(notes[0].body,'Test task · t1h');
clicks.approve({},cx);await task;render();
assert.deepEqual(commands,['preview','start','approve']);
assert.equal(clicks.approve,undefined);

job=null;
ui.init({address:"t1h"},cx); await task; render();
clicks.changes({},cx);render();
clicks["file-0"]({},cx);
clicks["file-1"]({},cx);
info.paths=["added","a","b"];
info.tracked=2;info.session=[1];
clicks.refresh({},cx);await task;render();
assert.deepEqual([...ui.selected],[2],"Refresh must retain explicit choices by path and leave additions unchecked");
query="added"; render();
assert.equal(clicks["file-2"],undefined);
clicks.toggle({},cx);render();
assert.deepEqual([...ui.selected].sort(),[0,2]);
query="";render();
assert.ok(clicks["file-2"]);
info.blocked=[0];
clicks.refresh({},cx);await task;render();
clicks["file-0"]({},cx);
assert.deepEqual([...ui.selected],[2]);
assert.equal(clicks.changes,undefined,"Active scope cannot reset the selection");
job={...info,id:"slow",phase:"running",at:Date.now()/1000};
ui.init({address:"t1h"},cx);await task;render();
const before=renders, count=reads;
timer(cx); timer(cx);await task;
assert.equal(reads,count+1,"Do not overlap disk reads");
assert.equal(renders,before,"Do not repaint an unchanged job");
job.at-=601;
timer(cx);await task;render();
assert.ok(clicks.again,"An interrupted review must offer a way back");
assert.equal(clicks.approve,undefined);
assert.match(labels.join(" "),/timed out/i);
clicks.again({},cx);await task;render();
clicks.refresh({},cx);await task;render();
assert.ok(clicks["file-1"],"Refresh should stay in the chooser after New review");

job=null;
info.session=[0,2];
ui.init({address:"t1h"},cx);await task;render();
assert.deepEqual([...ui.selected],[2],"Select session changes including new files, excluding private paths");
assert.equal(clicks["file-1"],undefined);
clicks.changes({},cx); render();
assert.ok(clicks["file-1"]);
assert.deepEqual([...ui.selected],[2]);
info.session=null;
ui.init({address:"t1h"},cx);await task;render();
assert.equal(ui.selected.size,0,"Unknown session must never preselect unrelated work");
assert.equal(clicks.start,undefined);
assert.ok(clicks["file-1"]);

// Herdr initializes View subclasses on construction. The outer Collab view
// also calls init with the requested address, which may differ from focus.
for (const [file,name] of [['./main.js','PeerReview'],['../conflicts/main.js','Conflicts']]) {
  let starts=0;
  const Part=vm.runInNewContext(read(file)+';'+name,{
    View:class {constructor(){this.init({},cx)}}
  });
  Part.prototype.init=()=>starts++;
  const part=new Part();
  part.init({address:'t1h'},cx);
  assert.equal(starts,1,name+' must initialize only once');
}

info.session=[1,2];
ui.init({address:"t1h"},cx);await task;render();
clicks["file-1"]({},cx);render();
clicks.changes({},cx);render();
clicks.session({},cx);render();
assert.deepEqual([...ui.selected],[2],"Changing the view must not reselect excluded files");
assert.equal(ui.error,null,"An empty job must not produce an error");
