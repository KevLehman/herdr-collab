import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8')
  .replace(/^import .*;$/gm,'').replace('export default class','class').replace(/^export /gm,'');

let clicks={},task,timer;
function element(){
  let id;
  const el=new Proxy({},{get:(_,key)=>(a,b)=>{
    if(key==='id')id=a;
    if(key==='on_click') clicks[id]=a;
    if(key==='when' && a)b(el);
    return el;
  }});
  return el;
}
const cx={notify(){},spawn:f=>{task=f(cx);},timer:{every:(_,f)=>timer=f}};
const commands=[];
const info={provider:'Claude',project:'demo',key:'hash',scope:'changes',paths:['a','b'],tracked:1,state:'idle',owner:'p'};
let job=null, pending;
const ui=vm.runInNewContext(read('./main.js')+';new PeerReview()',{
  View:class {},div:element,h_flex:element,v_flex:element,props:()=>({}),theme:()=>({}),
  checking:()=>false,appHome:()=>'/demo',closeOverlay(){},readTextFile:async()=>JSON.stringify(job),
  shared:()=>pending,setShared:(_,v)=>pending=v,
  exec:async (_,args)=>{
    const [,cmd,addr]=args;
    commands.push(cmd);assert.equal(addr,'t1h');
    if(cmd==='start'){
      assert.equal(args[5],'[0]');
      job={...info,id:'abc',phase:'running'};
    }
    if(cmd==='approve'){assert.equal(args[3],job.id);job.phase='sent';}
    return {code:0,stdout:JSON.stringify(cmd==='preview'?info:job)};
  }
});
function render(){clicks={};ui.render();}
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
