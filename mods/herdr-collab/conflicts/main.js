import { reviewNotifications } from "../review/notifications.js";
import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, appHome, checking, closeOverlay, exec, notify, props, run, shared, theme } from "herdr";

// The sidebar and popup share this scan in memory. Never persist paths.
let last, busy = false, failed = false, checked = 0;
const open = {name:"mod.open",args:{name:"herdr-collab"}};

export default class Conflicts extends View {
  init(p,cx) {
    if (checking()) return;
    if (p?.button) cx.timer.every(3000, cx=>{
      if (Object.keys(shared("herdr-collab.pending") || {}).length) cx.spawn(reviewNotifications);
    });
    this.scan(cx);
    if (p?.button) cx.timer.every(15000, cx => {
      if (last?.files && !Object.keys(last.files).length && !failed &&
        !agents().some(a=>a.status==="working") && Date.now()-checked < 60000) return;
      this.scan(cx);
    });
    else cx.timer.every(1000, cx => { if (this.shown !== checked) cx.notify(); });
  }

  scan(cx) {
    if (busy) return;
    busy = true;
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
    const t = theme(), p = props(), hidden = shared("names.hidden");
    const byId = new Map(agents().map(a=>[a.address,a]));
    const files = Object.entries(last?.files || {}).map(([path,ids])=>[path,ids.filter(id=>byId.has(id))])
      .filter(([,ids])=>ids.length>1);
    const missing = (last?.missing || []).filter(id=>byId.has(id));
    const hint = failed ? "Couldn’t refresh edits. Results may be stale."
      : missing.length ? "Some edit data is unavailable. Open Conflicts for details."
      : "Files recently edited by multiple agents";
    if (p?.button) return h_flex().id("conflicts").size_full().gap(4).items_center().justify_center()
      .rounded(6).cursor_pointer().hover(s=>s.bg(t.hover)).tooltip(hint)
      .on_click(()=>run(open.name,open.args))
      .child(div().truncate().text_size(12).text_color(files.length || failed ? t.blocked : t.muted).child("Conflicts"))
      .when(files.length > 0,el=>el.child(div().flex_none().text_size(12).font_semibold().text_color(t.blocked).child(String(files.length))));
    return v_flex().size_full().p(14).gap(9).bg(t.popover).text_color(t.foreground)
      .child(div().font_semibold().child("File conflicts"))
      .child(div().text_size(12).text_color(t.muted).child("Local Codex patches and Claude edits · Last 15 minutes"))
      .when(failed,el=>el.child(div().text_color(t.blocked).child(hint)))
      .when(Boolean(missing.length),el=>el.child(div().text_color(t.blocked).child("No edit data for "+missing.join(", "))))
      .when(!failed && !files.length,el=>el.child(div().text_color(t.muted).child(last ? "No overlapping edits found." : "Checking recent edits…")))
      .child(v_flex().id("files").flex_1().min_h(0).gap(8).overflow_y_scrollbar()
        .children(files.map(([path,ids],i)=>{
          const label = hidden ? "File "+(i+1) : path;
          return v_flex().id("file-"+i).p(8).gap(4).flex_none().rounded(6).bg(t.surface)
            .child(div().text_color(t.blocked).font_medium().truncate().tooltip(label).child(label.split("/").pop()))
            .when(!hidden,el=>el.child(div().text_size(11).text_color(t.muted).truncate().tooltip(label).child(label)))
            .children(ids.map(id=>{
              const a = byId.get(id);
              const name = (!hidden && (a.pane_name || a.title)) || a.program?.name || "Agent";
              return div().id("focus-"+i+"-"+id).rounded(4).p(4).cursor_pointer().hover(s=>s.bg(t.hover))
                .on_click(()=>{closeOverlay(p.overlay); run("agent.focus",{terminal:id});})
                .truncate().child(id+" · "+name);
            }));
        })));
  }
}
