import { reviewNotifications } from "../review/notifications.js";
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, appHome, checking, closeOverlay, exec, notify, props, run, shared, theme } from "herdr";

// The sidebar and popup share this scan in memory. Never persist paths.
let last, busy = false, failed = false, checked = 0;
const text = (s,color,size=12) => div().text_color(color).text_size(size).child(s);
const open = {name:"mod.open",args:{name:"herdr-collab"}};

export default class Conflicts {
  init(p,cx) {
    if (checking()) return;
    if (p?.button) cx.timer.every(3000, cx=>{
      if (Object.keys(shared("herdr-collab.pending") || {}).length) cx.spawn(reviewNotifications);
    });
    if (!last || failed || Date.now()-checked>=15000) this.scan(cx);
    if (p?.button) cx.timer.every(15000, cx => {
      if (last?.files && !Object.keys(last.files).length && !failed &&
        !agents().some(a=>a.status==="working") && Date.now()-checked < 60000) return;
      this.scan(cx);
    });
    else cx.timer.every(1000, cx => { if (this.shown !== checked || this.refreshing !== busy) cx.notify(); });
  }

  scan(cx) {
    if (busy) return;
    busy = true;
    if (!props()?.button) cx.notify();
    cx.spawn(async cx => {
      try {
        const result = await exec("/usr/bin/ruby",[appHome()+"/mods/herdr-collab/conflicts/scan.rb"],{timeout:10000});
        if (result.code) throw Error();
        const next = JSON.parse(result.stdout);
        const fresh = Object.keys(next.files).filter(path=>next.files[path].some(id=>!last?.files[path]?.includes(id)));
        last = next;
        failed = false;
        if (fresh.length) notify({title:"Overlapping agent edits",level:"warning",action:open,
          body:shared("names.hidden") ? "Check File conflicts" : fresh[0].split("/").pop()+" · "+next.files[fresh[0]].join(", ")});
      } catch { failed = true; }
      finally { busy = false; checked = Date.now(); cx.notify(); }
    });
  }

  render() {
    this.shown = checked;
    this.refreshing = busy;
    const t = theme(), p = props(), hidden = shared("names.hidden");
    const byId = new Map(agents().map(a=>[a.address,a]));
    const files = Object.entries(last?.files || {}).map(([path,ids])=>[path,ids.filter(id=>byId.has(id))])
      .filter(([,ids])=>ids.length>1);
    const missing = (last?.missing || []).filter(id=>byId.has(id));
    const hint = failed ? "Couldn’t refresh edits. Results may be stale."
      : missing.length ? "Some edit data is unavailable. Open Conflicts for details."
      : "Files recently edited by multiple agents";
    if (p?.button) return h_flex().id("conflicts").size_full().gap(5).items_center().justify_center()
      .rounded(6).cursor_pointer().hover(s=>s.bg(t.hover)).tooltip(hint)
      .child(svg("mods/workspace-chrome/git-compare.svg").size(13).flex_none().text_color(t.muted))
      .on_click(()=>run(open.name,open.args))
      .child(div().truncate().text_size(12).text_color(files.length || failed ? t.blocked : t.muted).child("Conflicts"))
      .when(files.length > 0,el=>el.child(div().flex_none().text_size(12).font_semibold().text_color(t.blocked).child(String(files.length))));
    const empty = !last ? "Checking recent edits…" : missing.length ? "No overlaps in available edits" : "No overlapping edits";
    return v_flex().size_full().p(14).gap(10).bg(t.popover).text_color(t.foreground)
      .child(h_flex().gap(8).items_center().flex_none()
        .child(text("File conflicts",t.foreground,16).font_semibold())
        .when(files.length>0,el=>el.child(text(files.length+(files.length===1?" file":" files"),t.blocked)
          .rounded(6).bg(t.surface).px(7).py(3)))
        .child(div().flex_1())
        .child(h_flex().id("refresh").px(10).h(28).items_center().rounded(6).bg(t.raised)
          .when(!busy,el=>el.cursor_pointer().hover(s=>s.bg(t.hover)).on_click((_,cx)=>this.scan(cx)))
          .child(text(busy?"Checking…":"Refresh",busy?t.muted:t.foreground))))
      .child(text("Codex and Claude  ·  Last 15 minutes  ·  Select an agent to focus it",t.muted))
      .when(failed,el=>el.child(text(hint,t.blocked)))
      .when(Boolean(missing.length),el=>el.child(text("No edit data for "+missing.join(", "),t.blocked)
        .truncate().tooltip(missing.join(", "))))
      .when(!failed && !files.length,el=>el.child(v_flex().flex_1().items_center().justify_center().gap(6)
        .child(text(empty,t.foreground,14).font_medium())
        .when(Boolean(last),box=>box.child(text("Shared files will appear here when multiple agents edit them.",t.muted)))))
      .when(files.length>0,el=>el.child(v_flex().id("files").flex_1().min_h(0).gap(9).overflow_y_scrollbar()
        .children(files.map(([path,ids],i)=>{
          const label = hidden ? "File "+(i+1) : path;
          const split = label.lastIndexOf("/")+1;
          return v_flex().id("file-"+i).p(8).gap(3).flex_none().rounded(8).bg(t.surface)
            .child(h_flex().px(5).h(24).gap(8).items_center()
              .child(text(label.slice(split),t.foreground,13).font_semibold().truncate().tooltip(label))
              .child(text(label.slice(0,split),t.muted,11).flex_1().min_w(0).truncate().tooltip(label))
              .child(text(ids.length+" agents",t.blocked,11).flex_none()))
            .children(ids.map(id=>{
              const a = byId.get(id);
              const name = (!hidden && (a.pane_name || shared("agent.taskNames")?.[a.pane] || a.title)) || a.program?.name || "Agent";
              return h_flex().id("focus-"+i+"-"+id).items_center().gap(8).h(29).rounded(5).px(6)
                .cursor_pointer().hover(s=>s.bg(t.hover)).tooltip("Focus "+name)
                .on_click(()=>{closeOverlay(p.overlay); run("agent.focus",{terminal:id});})
                .child(div().size(7).rounded(4).bg(t[a.status] || t.dim).flex_none())
                .child(text(name,t.foreground,13).flex_1().min_w(0).truncate())
                .child(text(id,t.muted,11)).child(text("Focus →",t.accent));
            }));
        }))));
  }
}
