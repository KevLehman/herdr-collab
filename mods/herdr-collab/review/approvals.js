import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, appHome, checking, closeOverlay, exec, notify, props, readTextFile, setShared, shared, theme } from "herdr";

const KEY="herdr-collab.approvals";
const text=(s,color,size=12)=>div().text_color(color).text_size(size).child(s);

async function questions() {
  const raw=await readTextFile(appHome()+"/data/herdr-collab/approvals.json");
  return JSON.parse(raw || "[]").filter(q=>!q.decision && q.expires>Date.now()/1000);
}

// Shared state persists. Keep the question, project and recipient out of it.
export async function syncApprovals() {
  const before=shared(KEY) || [];
  const rows=await questions().catch(()=>[]);
  const next=rows.map(({id,source,pid,expires})=>({id,source,pid,expires}));
  if(JSON.stringify(before)===JSON.stringify(next))return;
  setShared(KEY,next);
  if(next.some(q=>!before.some(old=>old.id===q.id))){
    notify({title:"Agent question awaiting approval",body:"Review in Collab",level:"warning",
      action:{name:"herdr-collab.approvals"}});
  }
}

export default class Approvals {
  init(p,cx) {
    this.source=p.source;
    if(checking())return;
    this.refresh(cx);
    cx.timer.every(2000,cx=>this.refresh(cx));
  }
  refresh(cx) {
    if(this.loading || this.busy)return;
    this.loading=true;
    cx.spawn(async cx=>{
      try {
        const rows=await questions();
        this.rows=rows.filter(q=>!this.source || this.source===q.source);
        this.failed=false;
      } catch { this.failed=true; this.rows=[]; }
      finally { this.loading=false; cx.notify(); }
    });
  }
  decide(q,decision,cx) {
    if(this.busy || shared("names.hidden") || q.expires<=Date.now()/1000)return;
    this.busy=q.id; this.error=null; cx.notify();
    cx.spawn(async cx=>{
      try {
        const result=await exec("/usr/bin/ruby",[appHome()+"/mods/herdr-collab/review/approvals.rb",q.id,decision],{timeout:5000});
        if(result.code)this.error=JSON.parse(result.stdout).error;
        else this.rows=this.rows.filter(r=>r.id!==q.id);
        await syncApprovals();
      } catch {this.error="Couldn’t confirm the decision. Check the requesting agent.";}
      finally { this.busy=null; this.refresh(cx); cx.notify(); }
    });
  }
  render() {
    const t=theme(), hidden=shared("names.hidden"), rows=this.rows || [];
    const names=shared("agent.taskNames") || {};
    const labels=new Map(agents().map(a=>[a.address,a.pane_name || names[a.pane] || a.title || a.program?.name]));
    const label=id=>[labels.get(id),id].filter(Boolean).join(" · ");
    const button=(id,title,action,primary=false)=>h_flex().id(id).h(30).px(10).items_center().rounded(6)
      .bg(primary?t.accent:t.raised).cursor_pointer().hover(s=>s.opacity(0.85)).on_click(action)
      .child(text(title,primary?t.accent_foreground:t.foreground).font_medium());
    return v_flex().size_full().p(16).gap(12).bg(t.popover)
      .child(h_flex().items_center().gap(8).flex_none()
        .child(text("Question approvals",t.foreground,16).font_semibold())
        .child(text(String(rows.length),t.muted)).child(div().flex_1())
        .child(button("close","Close",()=>closeOverlay(props().overlay))))
      .when(Boolean(this.error),el=>el.child(text(this.error,t.blocked)))
      .when(hidden || !rows.length,el=>el.child(text(hidden?"Show names to review questions.":this.failed?
        "Couldn’t load requests.":!this.rows?"Loading…":"No questions waiting for approval.",t.muted)))
      .when(!hidden && rows.length>0,el=>el.child(v_flex().id("questions").flex_1().min_h(0).gap(10).overflow_y_scrollbar()
        .children(rows.map(q=>v_flex().flex_none().rounded(9).bg(t.surface).p(12).gap(7)
          .child(text("From "+label(q.source),t.muted).truncate())
          .child(text("To "+label(q.address)+" · "+(q.agent==="claude-code"?"Claude Code":"Codex"),t.accent,13).font_semibold().whitespace_normal())
          .child(text(q.project,t.muted,11).truncate().tooltip(q.project))
          .child(text(q.question,t.foreground,14).whitespace_normal())
          .child(h_flex().items_center().gap(8).mt(4)
            .child(text(this.busy===q.id?"Saving…":"Expires in "+Math.max(0,Math.ceil((q.expires-Date.now()/1000)/60))+" min",t.muted))
            .child(div().flex_1())
            .child(button("decline-"+q.id,"Decline",(_,cx)=>this.decide(q,"decline",cx)))
            .child(button("approve-"+q.id,"Approve & send",(_,cx)=>this.decide(q,"approve",cx),true)))))));
  }
}
