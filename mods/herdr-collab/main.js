import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, nextCommand, openOverlay, props, theme } from "herdr";
import Conflicts from "./conflicts/main.js";
import PeerReview from "./review/main.js";

function review() {
  openOverlay({mod:"herdr-collab", kind:"dialog", width:610, height:490, props:{part:"review"}});
}

export default class Collab extends View {
  init(_, cx) {
    const p = props() || {};
    if (p.part === "reviewButton") return;
    this.view = p.part === "review" ? new PeerReview() : new Conflicts();
    this.view.init(p, cx);
    if (p.button && !checking()) cx.spawn(async () => {
      for (;;) if (await nextCommand() === "review") review();
    });
  }

  render(cx) {
    if (this.view) return this.view.render(cx);
    const t = theme();
    return h_flex().size_full().items_center().justify_center().rounded(6)
      .hover(el => el.bg(t.hover)).cursor_pointer().tooltip("Peer review the focused agent’s changes")
      .on_click(review).child(div().text_size(12).text_color(t.muted).child("Peer review"));
  }
}
