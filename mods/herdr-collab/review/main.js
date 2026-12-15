import {div, uniform_list} from "gpui-kit";
import {h_flex, v_flex, Input, InputState} from "gpui-base";
import {agents, appHome, checking, closeOverlay, exec, focused, props, readTextFile, setShared, shared, theme} from "herdr";

const text = (s,color,size=13) => div().text_size(size).text_color(color).child(s);
const actions = () => h_flex().gap(8).items_center().flex_none();
const count = n => n+(n===1?" file":" files");
const expired = job => job.phase==="running" && (!Number.isFinite(job.at) || Date.now()/1000-job.at>=600);

export default class PeerReview {
  init(p,cx) {
    this.address=p?.address || focused()?.terminal;
    this.selected=new Set();
    if (checking()) return;
    if(!/^t[1-9][0-9bcdfghjkmnpqrstvwxyz]*$/.test(this.address)){
      this.error="Choose a local Codex or Claude agent.";return;
    }
    this.input=InputState.new({placeholder:"Filter files by name or path"});
    this.input.on("change",(_,cx)=>cx.notify());
    this.reply=InputState.new({placeholder:"Paste a one-line reply from the agent"});
    this.reply.on("change",(_,cx)=>cx.notify());
    this.preview("changes",cx,true);
    cx.timer.every(1000,cx=>{
      if(!this.busy && !this.polling && this.job?.phase==="running") this.poll(cx);
    });
  }
  async read() {
    const file=appHome()+"/data/herdr-collab/"+this.address+".json";
    const contents=await readTextFile(file).catch(()=>null);
    if(!contents) return null;
    const job=JSON.parse(contents);
    if(!job || job.phase==="dismissed") return null;
    if(!job.id || !Array.isArray(job.paths) || !["running","question","answer","ready","clear","sent","uncertain","error"].includes(job.phase)) throw Error();
    if(job.phase==="ready" && !Array.isArray(job.report)) {
      return {...job,phase:"error",error:"Start a new review to request fixes for this older report."};
    }
    if(expired(job)) return {...job,phase:"error",error:"Review timed out. Check for a late result before starting another."};
    return job;
  }
  poll(cx) {
    const previous=this.job;
    this.polling=true;
    cx.spawn(async cx=>{
      try {
        const job=await this.read().catch(()=>null);
        if(this.job!==previous || this.busy) return;
        if(job?.id===previous.id && job.phase!=="running") this.job=job;
        else if(expired(previous) || (job && job.id!==previous.id)) {
          this.job={...previous,phase:"error",error:"Review status changed or timed out. Reopen Peer review to check."};
        } else return;
        cx.notify();
      } finally { this.polling=false; }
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
  run(action,args,cx) {
    this.call(action,args,cx,job=>{
      this.job=job;
      if(job.phase==="running")setShared("herdr-collab.pending",{...shared("herdr-collab.pending"),[this.address]:job.id});
    });
  }
  showSession(only,cx) {
    this.sessionOnly=only;
    if(only) this.selected=new Set([...this.selected].filter(i=>this.session.has(i)));
    this.input.set_value("");
    cx.notify();
  }
  preview(scope,cx,restore=false) {
    this.call("preview",[scope],cx,async info=>{
      const old=this.info;
      const keep=!restore && !this.job && old?.scope===scope && old.owner===info.owner;
      const chosen=keep && new Set([...this.selected].map(i=>old.paths[i]));
      if(!keep) this.input.set_value("");
      this.info=info;
      this.blocked=new Set(info.blocked);
      this.session=new Set(info.session);
      this.sessionOnly=this.session.size>0 && (!keep || this.sessionOnly);
      this.selected=new Set(info.paths.map((_,i)=>i).filter(i=>{
        if(this.blocked.has(i) || (this.sessionOnly && !this.session.has(i))) return false;
        return keep ? chosen.has(info.paths[i]) : scope==="commit" || this.session.has(i);
      }));
      this.job=null;
      if(restore) {
        const previous=await this.read();
        if(previous?.owner===info.owner) this.job=previous;
      }
    });
  }
  button(id,label,act,primary=false,disabled=false) {
    const t=theme(), off=Boolean(this.busy || disabled);
    return h_flex().id(id).h(31).px(11).rounded(7).items_center().flex_none()
      .bg(off?t.surface:primary?t.solid:t.raised)
      .when(!off,el=>el.cursor_pointer().hover(s=>s.bg(primary?t.accent:t.hover)).on_click((_,cx)=>act(cx)))
      .child(text(label,off?t.dim:primary?t.solid_foreground:t.foreground,12).font_medium());
  }
  file(t,i) {
    const p=this.info, path=p.paths[i], selected=this.selected.has(i), blocked=this.blocked.has(i);
    const split=path.lastIndexOf("/")+1;
    return h_flex().id("file-"+i).h(32).items_center().gap(9).rounded(5).px(8)
      .when(!blocked && !this.busy,el=>el.cursor_pointer().hover(s=>s.bg(t.hover)))
      .child(h_flex().size(15).rounded(4).flex_none().border_1().border_color(selected?t.accent:t.input)
        .bg(selected?t.accent:t.surface).items_center().justify_center()
        .when(selected,el=>el.child(text("✓",t.accent_foreground,11).font_semibold())))
      .child(text(path.slice(split),blocked?t.dim:t.foreground,13).truncate().tooltip(path))
      .child(text(path.slice(0,split),t.muted,11).flex_1().min_w(0).truncate().tooltip(path))
      .when(blocked || i>=p.tracked || (!this.sessionOnly && this.session.has(i)),el=>
        el.child(text(blocked?"Private · excluded":[!this.sessionOnly && this.session.has(i) && "Session",i>=p.tracked && "New"]
          .filter(Boolean).join(" · "),blocked?t.muted:t.accent,11).flex_none()));
  }
  chooser(t) {
    const p=this.info, canStart=["idle","done"].includes(p.state);
    const active=this.sessionOnly?"session":p.scope;
    const switchTo=(id,cx)=>{
      if(p.scope==="changes" && id!=="commit") this.showSession(id==="session",cx);
      else this.preview(id,cx);
    };
    const scope=(id,label)=>h_flex().id(id).h(28).px(11).rounded(6).items_center()
      .when(active===id,el=>el.bg(t.selected))
      .when(!this.busy && active!==id,el=>el.cursor_pointer().hover(s=>s.bg(t.hover)).on_click((_,cx)=>switchTo(id,cx)))
      .child(text(label,active===id?t.foreground:t.muted,12).font_medium());
    const query=this.input.value().trim().toLowerCase();
    const items=this.sessionOnly ? p.session : p.paths.map((_,i)=>i);
    const visible=items.filter(i=>!query || p.paths[i].toLowerCase().includes(query));
    const eligible=visible.filter(i=>!this.blocked.has(i));
    const all=eligible.length>0 && eligible.every(i=>this.selected.has(i));
    const n=this.selected.size;
    const hint=!canStart ? "Wait for the agent to finish, then refresh."
      : p.scope==="changes" && p.paths.length && !this.session.size ?
        (p.session ? "No session edits matched. Select files manually." : "Session unavailable. Select files manually.")
      : "Review sends the full diff of each selected file. You approve requests for fixes.";
    const empty=query?"No matching files":p.scope==="changes"?"No local changes. Try Last commit.":"No changes in this commit.";
    return v_flex().flex_1().min_h(0).gap(10)
      .child(actions().child(h_flex().p(3).bg(t.surface).rounded(8).gap(2)
        .when(this.session.size>0,el=>el.child(scope("session","This session · "+this.session.size)))
        .child(scope("changes","All changes"+(p.scope==="changes"?" · "+p.paths.length:"")))
        .child(scope("commit",p.scope==="commit"?"Last commit · "+p.head:"Last commit")))
        .child(div().flex_1()).child(this.button("refresh",this.busy==="preview"?"Refreshing…":"Refresh",cx=>this.preview(p.scope,cx))))
      .child(v_flex().flex_1().min_h(0).rounded(9).border_1().border_color(t.border).bg(t.surface).p(5).gap(4)
        .when(p.paths.length>0,el=>el.child(actions()
          .child(Input.new(this.input).flex_1().min_w(0).h(31).px(8).rounded(6).bg(t.background).text_size(12).text_color(t.foreground))
          .when(Boolean(query),row=>row.child(this.button("reset","Reset",()=>this.input.set_value(""))))
          .child(this.button("toggle",query?(all?"Clear matches":"Select matches"):(all?"Clear all":"Select all"),cx=>{
            for(const i of eligible) if(all) this.selected.delete(i); else this.selected.add(i);
            cx.notify();
          },false,!eligible.length))))
        .child(visible.length ? uniform_list("peer-files-"+active,visible.length,i=>p.paths[visible[i]],
          range=>visible.slice(range.start,range.end).map(i=>this.file(t,i))).flex_1().min_h(0)
            .on_item_click((path,cx)=>{
              const i=p.paths.indexOf(path);
              if(this.busy || this.info!==p || i<0 || this.blocked.has(i)) return;
              if(this.selected.has(i)) this.selected.delete(i); else this.selected.add(i);
              cx.notify();
            })
          : h_flex().flex_1().items_center().justify_center().child(text(empty,t.muted))))
      .child(text(hint,canStart?t.muted:t.blocked,12))
      .child(actions().child(text(n+" of "+count(items.length)+" selected",t.foreground,12).font_medium())
        .when(Boolean(query),el=>el.child(text(visible.length+" shown",t.muted,12)))
        .child(div().flex_1()).child(this.button("start",this.busy==="start"?"Starting…":"Review with "+p.provider,cx=>{
          this.run("start",[p.scope,p.key,JSON.stringify([...this.selected])],cx);
        },true,!canStart || !n)));
  }
  result(t) {
    const j=this.job, phase=j.phase;
    const asking=phase==="running" && j.question && !j.answer;
    const reply=phase==="answer" && (j.answer || this.reply.value().trim());
    const [title,detail,color]={
      question:[j.provider+" needs context","Ask the original agent to answer from this session. You choose whether to share the reply.",t.blocked],
      answer:["Review the answer",j.answer?"Continue sends the question, answer and selected patch to "+j.provider+".":"Couldn’t match a reply. Check "+this.address+" and paste only what you want to share with "+j.provider+".",t.accent],
      running:[asking?"Waiting for "+this.address:"Review in progress","You can close this window. Reopen Peer review on the same agent to see the result.",t.working],
      ready:["Findings to review","",t.blocked],
      clear:["No findings","The reviewer found no issues in the selected changes.",t.done],
      sent:["Fixes requested","Check the original agent for updates.",t.done],
      uncertain:["Check delivery","Confirm whether the original agent received your request before trying again.",t.blocked],
      error:["Review stopped",j.error,t.blocked]
    }[phase];
    return v_flex().flex_1().min_h(0).gap(10)
      .child(actions().child(div().size(8).rounded(4).bg(color))
        .child(text(title,t.foreground,14).font_semibold()).child(div().flex_1())
        .child(text((j.scope==="commit"?"Commit "+j.head:"Uncommitted")+" · "+count(j.paths.length),t.muted,12)))
      .child(v_flex().id("report").flex_1().min_h(0).rounded(9).bg(t.surface).p(12).overflow_y_scrollbar().gap(8)
        .when(Boolean(detail),el=>el.child(text(detail,t.muted).whitespace_normal().flex_none()))
        .when(Boolean(j.question),el=>el
          .child(text(j.question.file,t.accent,12).font_medium().whitespace_normal().flex_none())
          .child(text(j.question.question,t.foreground).font_semibold().whitespace_normal().flex_none()))
        .when(Boolean(j.answer),el=>el.child(text(j.answer,t.foreground).whitespace_normal().flex_none()))
        .when(phase==="answer" && !j.answer,el=>el.child(Input.new(this.reply).h(32).px(8).rounded(6).bg(t.background).text_size(12).text_color(t.foreground)))
        .when(Array.isArray(j.report),el=>el.children(j.report.map(f=>v_flex().flex_none().gap(4).pb(8)
          .child(text(f.file+":"+f.line,t.accent).font_semibold().whitespace_normal())
          .child(text(f.impact,t.foreground).whitespace_normal())
          .child(text("Suggested fix",t.muted,11).font_medium())
          .child(text(f.fix,t.foreground).whitespace_normal()))))
        .when(typeof j.report==="string" && phase!=="clear",el=>el.child(text(j.report,t.foreground).whitespace_normal().flex_none()))
        .child(div().h(1).bg(t.border).flex_none())
        .children(j.paths.map(path=>text(path,t.muted,12).truncate().tooltip(path).flex_none())))
      .when(phase==="ready",el=>el.child(text("Ask "+this.address+" to verify and fix valid findings. No commit, push or PR approval.",t.muted,12)))
      .child(actions()
        .child(this.button("dismiss",phase==="running"?"Discard result":"Dismiss",cx=>this.call("dismiss",[j.id],cx,()=>this.exit())))
        .child(div().flex_1())
        .when(phase==="question",el=>el.child(this.button("ask","Ask "+this.address,cx=>{
          this.reply.set_value("");
          this.run("ask",[j.id],cx);
        },true)))
        .when(phase==="answer",el=>el.child(this.button("share","Share & continue",cx=>this.run("share",[j.id,reply],cx),true,!reply || reply.length>1000)))
        .when(!["running","question","answer"].includes(phase),el=>el.child(this.button("again","New review",cx=>this.preview("changes",cx),phase!=="ready")))
        .when(phase==="ready",el=>el.child(this.button("approve",this.busy==="approve"?"Sending…":"Approve & request fixes",cx=>{
          this.call("approve",[j.id],cx,data=>{this.job=data;});
        },true))));
  }
  exit(){closeOverlay(props().overlay);}
  render(){
    const t=theme(), p=this.info;
    const agent=agents().find(a=>a.address===this.address);
    const name=!shared("names.hidden") && (agent?.pane_name || shared("agent.taskNames")?.[agent?.pane] || agent?.title);
    return v_flex().size_full().min_h(0).p(16).gap(11).bg(t.popover)
      .child(actions().child(text("Peer review",t.foreground,17).font_semibold())
        .when(Boolean(p),el=>el.child(text(p.provider+" · Read only",t.accent,11).rounded(6).bg(t.surface).px(8).py(4)))
        .child(div().flex_1())
        .child(div().id("close").cursor_pointer().rounded(6).px(8).py(5).hover(s=>s.bg(t.hover)).on_click(()=>this.exit()).child(text("Close",t.muted,12))))
      .when(Boolean(p),el=>el.child(text([this.address,p.project,name].filter(Boolean).join("  ·  "),t.muted,12).truncate()))
      .when(Boolean(this.error),el=>el.child(text(this.error,t.blocked,12).whitespace_normal()))
      .when(Boolean(!p && this.error && this.input),el=>el.child(actions().child(this.button("retry","Try again",cx=>this.preview("changes",cx,true)))))
      .child(!p ? text(this.busy?"Checking agent and Git changes…":"",t.muted) : this.job ? this.result(t) : this.chooser(t));
  }
}
