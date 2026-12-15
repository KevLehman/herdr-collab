import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const code=readFileSync(new URL('approvals.js',import.meta.url),'utf8')
  .replace(/^import .*;$/gm,'').replace(/export (default )?/g,'');
const expiration=Date.now()/1000+300;
const q={id:'abc',source:'t1',pid:42,expires:expiration,address:'t2',agent:'claude-code',project:'/repo',question:'Which label?'};
let data=[q,{...q,id:'b',source:'t3',question:'Different?'},{...q,id:'expired',expires:0}];
let state,hidden=false,task,notes=0,decisions=[],labels=[],clicks={};
const cx={timer:{every(){}},notify(){},spawn(fn){task=fn(cx);}};
function element(){
  let id;
  const el=new Proxy({},{get:(_,key)=>(a,b)=>{
    if(key==='id')id=a;
    if(key==='when' && a)b(el);
    if(key==='child' && typeof a==='string')labels.push(a);
    if(key==='on_click')clicks[id]=a;
    return el;
  }});
  return el;
}
const {view,sync}=vm.runInNewContext(code+';({view:new Approvals(),sync:syncApprovals})',{
  checking:()=>false, theme:()=>({}), agents:()=>[],appHome:()=>'/home',readTextFile:async()=>JSON.stringify(data),
  shared:k=>k==='names.hidden'?hidden:k==='herdr-collab.approvals'?state:null,setShared:(_,v)=>state=v,
  notify(){notes++;},div:element,v_flex:element,h_flex:element,
  exec:async (cmd,args)=>{
    assert.equal(cmd,'/usr/bin/ruby');
    decisions.push(args.slice(1).join(' '));
    data=data.filter(row=>row.id!==args[1]);
    return {code:0};
  }
});
await sync();await sync();
assert.equal(notes,1);
assert.equal(state.length,2);
assert.doesNotMatch(JSON.stringify(state),/label|repo|t2|claude/);
view.init({source:'t1'},cx);await task;
hidden=true;view.render();
assert.ok(!labels.includes(q.question) && !clicks['approve-abc']);
hidden=false;view.render();
assert.ok(labels.includes(q.question) && !labels.includes('Different?'));
clicks['approve-abc']({},cx);clicks['decline-abc']({},cx);
await task;
assert.deepEqual(decisions,['abc approve']);
assert.equal(state.length,1);
