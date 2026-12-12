import { inView } from "./kafe-plan.js?v=kd34";
import { latestCards, slotRect } from "./kafe-kort.js?v=kd34";
import { digestionSlots } from "./kafe-kortplasser.js?v=kd33";
import { el } from "./view.js";

export function cardEditor({ canvas, tools, hint, paint, setMode, record, viewport }) {
  const button = el("button", "", "Flytt kort");
  button.type = "button";
  button.hidden = true;
  button.onclick = () => setMode("cards");
  tools.prepend(button);
  let task,
    active = false,
    positions = [],
    drag;
  function ready() {
    if (!active) return;
    hint.textContent = "Dra kortene dit dere mener de hører hjemme. Alle ved bordet kan flytte dem.";
    canvas.style.cursor = "grab";
  }
  function find(x, y) {
    return positions.findLast((m) => x >= m.x && x <= m.x + m.w && y >= m.y && y <= m.y + m.h);
  }
  function move(x, y, e) {
    if (!active) return false;
    if (!drag) {
      canvas.style.cursor = find(x, y) ? "grab" : "default";
      return true;
    }
    if (drag.pointer !== e.pointerId) return true;
    const m = drag.mark;
    m.x = Math.min(1000 - m.w, Math.max(0, x - drag.dx));
    m.y = Math.min(1000 - m.h, Math.max(0, y - drag.dy));
    paint();
    return true;
  }
  return {
    find: (x, y) => task && find(x, y),
    select(value) {
      task = value;
      button.hidden = !task;
      drag = null;
    },
    switchMode(mode) {
      active = !!task && mode === "cards";
      button.setAttribute("aria-pressed", String(active));
      if (!active) drag = null;
      ready();
    },
    preview(visible) {
      if (!task) return;
      const moves = latestCards(visible.filter((m) => m.card?.count === task.count));
      const used = new Set(moves.map((m) => m.card.slot));
      positions = [];
      for (let slot = 0; slot < task.count; slot++)
        if (!used.has(slot)) positions.push(inView({ ...slotRect(task.count, slot), card: { slot } }, viewport()));
      positions.push(...moves);
      return drag?.mark;
    },
    point(x, y, e) {
      if (!active) return false;
      e.preventDefault();
      const item = find(x, y);
      if (!item) return true;
      const { slot } = item.card;
      const rev = 1 + Math.max(0, ...positions.map((m) => m.card.rev || 0));
      const mark = {
        kind: "shape",
        form: "rect",
        object: "kort_" + slot,
        x: item.x,
        y: item.y,
        w: item.w,
        h: item.h,
        color: "#184f44",
        flip: false,
        reverse: false,
        angle: 0,
        card: { slot, count: task.count, rev, key: crypto.randomUUID() },
      };
      drag = { mark, pointer: e.pointerId, dx: x - item.x, dy: y - item.y, origin: item };
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = "grabbing";
      paint();
      return true;
    },
    move,
    end(e) {
      if (!drag || e?.pointerId !== drag.pointer) return;
      if (e.type === "pointerup") {
        const r = canvas.getBoundingClientRect();
        move(
          Math.round(((e.clientX - r.left) * 1000) / r.width),
          Math.round(((e.clientY - r.top) * 1000) / r.height),
          e,
        );
      }
      const { mark, origin } = drag;
      drag = null;
      if (e.type === "pointerup" && (mark.x !== origin.x || mark.y !== origin.y)) {
        const view = viewport();
        // The same six targets accept every card. This is alignment, not grading.
        if (task.mode === "cafe") {
          for (let i = 0; i < 6; i++) {
            const x = Math.round((182 + (i % 3) * 322) / 1.44 - mark.w / 2) - view.x;
            const y = Math.round((380 + Math.floor(i / 3) * 337) / 0.81 - mark.h / 2) - view.y;
            if (Math.abs(mark.x - x) < 45 && Math.abs(mark.y - y) < 48) Object.assign(mark, { x, y });
          }
        }
        if (task.guide === "fordoyelse") {
          for (const [cx, cy] of digestionSlots) {
            const x = Math.round(cx / 1.44 - mark.w / 2) - view.x;
            const y = Math.round(cy / 0.81 - mark.h / 2) - view.y;
            if (Math.abs(mark.x - x) < 58 && Math.abs(mark.y - y) < 63) {
              Object.assign(mark, { x, y });
              break;
            }
          }
        }
        if (mark.x !== origin.x || mark.y !== origin.y) record(mark);
      }
      ready();
      paint();
    },
    cancel() {
      drag = null;
    },
  };
}
