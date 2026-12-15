import { agents, appHome, notify, readTextFile, setShared, shared } from "herdr";

async function reviewStatus(addr) {
  if(!/^t[1-9][0-9bcdfghjkmnpqrstvwxyz]*$/.test(addr))return null;
  try {return JSON.parse(await readTextFile(appHome()+'/data/herdr-collab/'+addr+'.json'));} catch {return null;}
}

export async function reviewNotifications() {
  for(const [addr,id] of Object.entries(shared('herdr-collab.pending') || {})){
    const job=await reviewStatus(addr);
    const pending={...shared('herdr-collab.pending')};
    if(pending[addr]!==id || (job?.id===id && job.phase==='running' && Date.now()/1000-job.at<600))continue;
    delete pending[addr];
    setShared('herdr-collab.pending',pending);
    const title=({question:'Peer reviewer needs context',answer:'Review the agent’s reply',ready:'Peer review ready for approval',clear:'Peer review found no issues',error:'Peer review failed'})[job?.phase];
    const agent=agents().find(a=>a.address===addr);
    if(!title || job.id!==id || !agent)continue;
    const task=!shared('names.hidden') && (agent.pane_name || shared('agent.taskNames')?.[agent.pane]);
    notify({title,body:[task || agent.program?.name,addr].join(' · '),level:job.phase==='clear'?'success':'warning',
      action:{name:'agent.focus',args:{terminal:addr}}});
  }
}
