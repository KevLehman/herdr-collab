import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, closeOverlay, exec, notify, props, setShared, shared, theme } from "herdr";

const offered = "herdr-collab.skillOffered";
const providers = {codex:"Codex",claude:"Claude Code"};
const text = (s,color,size=13) => div().text_size(size).text_color(color).child(s);

async function setup(action) {
  const result=await exec("/usr/bin/ruby",[appHome()+"/mods/herdr-collab/skills/setup.rb",action],{timeout:10000});
  if (result.code) throw Error();
  return JSON.parse(result.stdout);
}

export async function suggestSkill() {
  if (shared(offered)) return;
  const states=await setup("status").catch(()=>null);
  if (!states || shared(offered)) return;
  setShared(offered,true);
  const missing=Object.keys(providers).filter(id=>states[id]==="available");
  if (missing.length) notify({title:"Ask another agent for context",
    body:"Set up the Collab skill for "+missing.map(id=>providers[id]).join(" and ")+".",
    level:"info",timeout:12000,action:{name:"herdr-collab.skills"}});
}

export default class SkillSetup {
  init(_,cx) { this.update("status",cx); }
  update(action,cx) {
    if (this.busy) return;
    this.busy=action;
    this.error=false;
    cx.notify();
    cx.spawn(async cx=>{
      try { this.states=await setup(action); }
      catch { this.error=true; }
      finally { this.busy=null; cx.notify(); }
    });
  }
  render() {
    const t=theme();
    const button=(id,label,action,primary=false)=>h_flex().id(id).h(30).px(12).items_center().rounded(7)
      .bg(primary?t.solid:t.raised).cursor_pointer().hover(s=>s.bg(primary?t.accent:t.hover))
      .on_click((_,cx)=>action(cx)).child(text(label,primary?t.solid_foreground:t.foreground,12).font_medium());
    return v_flex().size_full().p(16).gap(12).bg(t.popover)
      .child(text("Set up agent skill",t.foreground,16).font_semibold())
      .child(text("Let agents ask each other for context in Herdr. You approve each exchange in chat.",t.muted).whitespace_normal())
      .children(Object.keys(providers).map(id=>{
        const status=this.states?.[id];
        const label={installed:"Installed",existing:"Existing copy kept",error:"Couldn’t access folder"}[status];
        return h_flex().h(48).px(12).items_center().rounded(8).bg(t.surface)
          .child(text(providers[id],t.foreground).font_medium()).child(div().flex_1())
          .child(status==="available" && !this.busy ? button(id,"Install",cx=>this.update(id,cx),true)
            : text(this.busy===id?"Installing…":label || (this.error?"Unavailable":"Checking…"),status==="installed"?t.done:t.muted,12));
      }))
      .child(text(this.error?"Couldn’t check setup. Try again.":"Installs herdr-collab for your user account. Start a new session to use it.",this.error?t.blocked:t.muted,12).whitespace_normal())
      .child(div().flex_1())
      .child(h_flex().gap(8).child(div().flex_1())
        .when(this.error || Object.values(this.states || {}).includes("error"),el=>el.child(button("retry","Retry",cx=>this.update("status",cx))))
        .child(button("close","Close",()=>closeOverlay(props().overlay))));
  }
}
