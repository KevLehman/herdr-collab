import {View, div} from "gpui-kit";
import {h_flex, v_flex} from "gpui-base";
import {appHome, checking, closeOverlay, exec, focused, props, readTextFile, setShared, shared, theme} from "herdr";

const text = (s,color,size=13) => div().text_size(size).text_color(color).child(s);
const actions = () => h_flex().gap(8).items_center().flex_none();

export default class PeerReview extends View {
  init(p,cx) {
    this.address=p?.address || focused()?.terminal;
    this.selected=new Set();
    if (checking()) return;
    if(!/^t[1-9][0-9bcdfghjkmnpqrstvwxyz]*$/.test(this.address)){
      this.error="Choose a local Codex or Claude agent.";return;
    }
    this.preview("changes",cx,true);
    cx.timer.every(1500,cx=>{
      if(!this.busy && this.job?.phase==="running") this.poll(cx);
    });
  }
  async read() {
    const file=appHome()+"/data/herdr-collab/"+this.address+".json";
    const contents=await readTextFile(file).catch(()=>null);
    return contents ? JSON.parse(contents) : null;
  }
  poll(cx) {
    const id=this.job.id;
    cx.spawn(async cx=>{
      const job=await this.read();
      if(job?.id===id && this.job?.id===id && !this.busy) {
        this.job=job; cx.notify();
      }
    });
  }
  call(action,args,cx,apply) {
    if(this.busy) return;
    this.busy=action; this.error=null; cx.notify();
    cx.spawn(async cx=>{
      try {
        const result=await exec("/usr/bin/ruby",[appHome()+"/mods/herdr-collab/review/peer.rb",action,this.address,...args],{timeout:90000});
        const data=JSON.parse(result.stdout);
        if(result.code) this.error=data.error;
        else await apply(data);
      } catch {
        this.error=action==="approve" ? "Check the agent before retrying. Delivery is uncertain." : "Couldn’t read the review. Reopen Peer review to check its status.";
      } finally {
        if (action==="approve" && this.error) {
          const job=await this.read().catch(()=>null);
          if(job?.id===this.job?.id) this.job=job;
        }
        this.busy=null; cx.notify();
      }
    });
  }
  preview(scope,cx,restore=false) {
    this.call("preview",[scope],cx,async info=>{
      this.info=info;
      this.selected=new Set(info.paths.map((_,i)=>i).slice(0,info.tracked));
      this.job=null;
      if(restore) {
        const previous=await this.read();
        if(previous?.owner===info.owner) this.job=previous;
      }
    });
  }
  button(id,label,act,primary=false,disabled=false) {
    const t=theme(), off=Boolean(this.busy || disabled);
    return h_flex().id(id).h(30).px(10).rounded(6).items_center().flex_none()
      .bg(off?t.surface:primary?t.accent:t.raised)
      .when(!off,el=>el.cursor_pointer().hover(s=>s.bg(primary?t.foreground:t.hover)).on_click((_,cx)=>act(cx)))
      .child(text(label,off?t.dim:primary?t.background:t.foreground,12).font_medium());
  }
  chooser(t) {
    const p=this.info, changes=p.scope==="changes", canStart=["idle","done"].includes(p.state);
    const choose=(scope,label)=>this.button(scope,label,cx=>this.preview(scope,cx),p.scope===scope);
    const all=this.selected.size===p.paths.length;
    const n=this.selected.size;
    const label=n ? "Review "+n+(n===1?" file":" files")+" with "+p.provider : "Select files";
    return v_flex().flex_1().min_h(0).gap(9)
      .child(actions().child(choose("changes","Uncommitted")).child(choose("commit","Last commit · "+p.head))
        .child(div().flex_1()).child(this.button("toggle",all?"Clear":"Select all",cx=>{
          this.selected=all ? new Set() : new Set(p.paths.map((_,i)=>i)); cx.notify();
        },false,!p.paths.length)))
      .child(text(changes?"Changes across this checkout. New files start unchecked.":"Only changes from this commit are included.",t.muted,12))
      .child(v_flex().id("peer-files-"+p.scope).flex_1().min_h(0).gap(2).overflow_y_scrollbar()
        .when(!p.paths.length,el=>el.child(text(changes?"No local changes. Try Last commit.":"No file changes in this commit.",t.dim)))
        .children(p.paths.map((path,i)=>h_flex().id("file-"+i).h(27).flex_none().items_center().gap(8).rounded(5).px(6)
          .when(!this.busy,el=>el.cursor_pointer().hover(s=>s.bg(t.hover)).on_click((_,cx)=>{
            if(this.selected.has(i))this.selected.delete(i);else this.selected.add(i);cx.notify();
          }))
          .child(text(this.selected.has(i)?"☑":"☐",this.selected.has(i)?t.accent:t.dim,15))
          .child(text(path,t.foreground,12).flex_1().min_w(0).truncate().tooltip(path))
          .when(i>=p.tracked,el=>el.child(text("New",t.muted,11))))))
      .child(text(canStart?"Only the selected diff goes to "+p.provider+". You approve fixes before anything goes back to the agent.":"Wait for the original agent to finish, then refresh.",canStart?t.muted:t.blocked,12))
      .child(actions().child(this.button("refresh","Refresh",cx=>this.preview(p.scope,cx,true)))
        .child(div().flex_1()).child(this.button("start",this.busy==="start"?"Starting…":label,cx=>{
          this.call("start",[p.scope,p.key,JSON.stringify([...this.selected])],cx,j=>{
            this.job=j;
            if(j.phase==="running")setShared("herdr-collab.pending",{...shared("herdr-collab.pending"),[this.address]:j.id});
          });
        },true,!canStart || !this.selected.size)));
  }
  result(t) {
    const j=this.job, phase=j.phase;
    const messages={
      running:"Reviewing the selected diff. You can close this window and return here.",
      ready:"Waiting for your approval. No fixes have been requested.",
      clear:"The reviewer reported no findings.",
      sent:"Fixes requested. Review again once the agent finishes.",
      uncertain:"Delivery is uncertain. Check the agent before starting another review.",
      error:j.error
    };
    return v_flex().flex_1().min_h(0).gap(10)
      .child(text(messages[phase],["ready","error","uncertain"].includes(phase)?t.blocked:t.foreground))
      .child(text((j.scope==="commit"?"Commit "+j.head:"Uncommitted")+" · "+j.paths.length+(j.paths.length===1?" file":" files"),t.muted,12))
      .child(v_flex().id("report").flex_1().min_h(0).overflow_y_scrollbar().gap(8)
        .when(Boolean(j.report && phase!=="clear"),el=>el.child(text(j.report,t.foreground).whitespace_normal().flex_none()))
        .children(j.paths.map(path=>text(path,t.dim,12).truncate().tooltip(path).flex_none())))
      .when(phase==="ready",el=>el.child(text("Approval asks "+this.address+" to verify and fix valid findings. No commit, push or PR approval.",t.muted,12)))
      .child(actions()
        .child(this.button("dismiss",phase==="running"?"Discard result":"Dismiss",cx=>this.call("dismiss",[j.id],cx,()=>this.close())))
        .child(div().flex_1())
        .when(phase!=="running",el=>el.child(this.button("again","New review",cx=>this.preview("changes",cx))))
        .when(phase==="ready",el=>el.child(this.button("approve",this.busy==="approve"?"Sending…":"Approve & request fixes",cx=>{
          this.call("approve",[j.id],cx,data=>{this.job=data;});
        },true))));
  }
  close(){closeOverlay(props().overlay);}
  render(){
    const t=theme(), p=this.info;
    return v_flex().size_full().min_h(0).p(16).gap(11).bg(t.popover)
      .child(actions().child(text("Peer review",t.foreground,16).font_semibold())
        .child(div().flex_1())
        .child(div().id("close").cursor_pointer().on_click(()=>this.close()).child(text("Close",t.muted,12))))
      .when(Boolean(p),el=>el.child(text(p.project+" · "+this.address+"   →   "+p.provider+" · Read only",t.muted,12).truncate()))
      .when(Boolean(this.error),el=>el.child(text(this.error,t.blocked,12)))
      .child(!p ? text(this.busy?"Checking agent and Git changes…":"",t.muted) : this.job ? this.result(t) : this.chooser(t));
  }
}
