import { clampView, home, viewAt } from "./kafe-plan.js?v=kd34";
import { visibleMarks } from "./kafe-ink.js?v=kd38";
import { el } from "./view.js";

// One keyboard listener even when the teacher reopens the sheet dialog.
const boards = new WeakMap();
function shortcut(e) {
  if (e.defaultPrevented || e.isComposing || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.isContentEditable || e.target.closest("input,textarea,select,[role=textbox]")) return;
  const key = e.key.toLowerCase();
  if (key !== "h" && key !== "escape") return;
  for (const canvas of document.querySelectorAll("canvas")) {
    const action = boards.get(canvas);
    if (action && canvas.getClientRects().length && !canvas.closest("[inert]") && action(key)) {
      e.preventDefault();
      return;
    }
  }
}

export function boardNavigator({ canvas, tools, hint, read, prepare, position, store, select, mode }) {
  const dock = canvas.closest(".board-space")?.querySelector(".board-status");
  const controls = el("div", "plane-nav");
  controls.innerHTML = `<button type="button" aria-pressed="false" aria-keyshortcuts="H" title="Hånd (H) · Dra tavlen i alle retninger">
    <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M8 12V5a1.6 1.6 0 013.2 0v6-8a1.6 1.6 0 013.2 0v8-6a1.6 1.6 0 013.2 0v7-3a1.6 1.6 0 013.2 0v6a7 7 0 01-7 7h-1a7 7 0 01-5-2L2 13a1.8 1.8 0 013-2l3 3z"/></svg>Hånd <kbd>H</kbd></button>
    <button type="button" title="Gå til det opprinnelige utsnittet">Til start</button>
    <select aria-label="Gå til et område på tavlen" hidden></select>`;
  if (dock) dock.before(controls);
  else tools.prepend(controls);
  const [hand, back] = controls.querySelectorAll("button");
  const menu = controls.querySelector("select");
  let drag,
    prior = "pen",
    options = [],
    menuKey = "",
    following = "";
  function refresh() {
    const { view, active } = read();
    back.disabled = (!view.x && !view.y) || !active;
    hand.disabled = !active;
    const on = mode() === "hand";
    hand.setAttribute("aria-pressed", String(on));
    canvas.classList.toggle("plane-hand", on);
    canvas.classList.toggle("plane-moving", !!drag);
    if (on) hint.textContent = "Dra for å få mer plass. Trykk H eller velg et verktøy for å fortsette.";
    if (!on) {
      following = "";
      menu.selectedIndex = 0;
    }
    menu.disabled = !active;
  }
  function start() {
    if (!read().active || drag || !prepare()) return false;
    if (mode() !== "hand") {
      prior = mode();
      select("hand");
    }
    canvas.focus({ preventScroll: true });
    refresh();
    return true;
  }
  function toggle() {
    if (drag || !read().active) return;
    if (mode() !== "hand") start();
    else {
      select(prior);
      canvas.focus({ preventScroll: true });
    }
  }
  hand.onclick = toggle;
  boards.set(canvas, (key) => {
    if (!read().active || tools.inert || (key === "escape" && mode() !== "hand")) return false;
    toggle();
    return true;
  });
  document.addEventListener("keydown", shortcut);
  back.onclick = () => {
    if (!prepare() || drag) return;
    following = "";
    store(home);
    canvas.closest(".board-space")?.querySelector(".board-zoom button:nth-child(2)")?.click();
    canvas.focus({ preventScroll: true });
    refresh();
  };
  // Let pupils follow a partner explicitly, without interrupting someone
  // else who is writing in a different area of the same board.
  function peerView(p) {
    const { image } = read();
    return viewAt(p.drawings, image, Infinity);
  }
  function track(peers) {
    const p = peers.find((p) => p.id === following);
    if (!p || drag || mode() !== "hand") {
      following = "";
      return;
    }
    // Never echo an automatic change back around a circle of followers.
    const { image } = read();
    const latest = p.drawings?.findLast((m) => m.kind === "view" && m.image === image);
    if (!latest?.follow) store(peerView(p), 0, true);
  }
  menu.onchange = () => {
    const chosen = options[menu.selectedIndex - 1];
    if (!chosen || !start()) {
      menu.selectedIndex = 0;
      following = "";
      return;
    }
    following = chosen.peer || "";
    store(chosen.peer ? peerView(chosen.item) : chosen.view, 0, !!chosen.peer);
    menu.selectedIndex = following ? menu.selectedIndex : 0;
  };
  function areas(peers) {
    const { marks, image, backdrop } = read();
    const seen = new Set();
    const next = peers.map((p) => ({ label: "Følg " + p.name, peer: p.id, item: p }));
    let n = 0;
    const entries = [
      ...(backdrop || []),
      ...visibleMarks(marks, image, Infinity),
      ...peers.flatMap((p) => visibleMarks(p.drawings, image, Infinity)),
    ];
    for (const m of entries) {
      if (m.kind === "laser") continue;
      const x = m.ox || 0,
        y = m.oy || 0;
      if (!x && !y) continue;
      const key = x + "," + y;
      if (seen.has(key)) continue;
      seen.add(key);
      next.push({ label: "Område " + ++n, view: clampView({ x, y }) });
    }
    options = next;
    const key = JSON.stringify(next.map((o) => [o.label, o.peer, o.view]));
    if (key !== menuKey) {
      menuKey = key;
      menu.hidden = !next.length;
      menu.replaceChildren(
        new Option("Finn på tavla", ""),
        ...next.map((o, i) => new Option(o.label, i)),
      );
    }
    menu.selectedIndex = following ? 1 + options.findIndex((o) => o.peer === following) : 0;
  }
  function down(e) {
    if (mode() !== "hand" || e.button !== 0 || !read().active || !e.isPrimary) return false;
    following = "";
    menu.selectedIndex = 0;
    e.preventDefault();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      base: read().view,
      rect: canvas.getBoundingClientRect(),
      start: performance.now(),
    };
    refresh();
    return true;
  }
  function move(e) {
    if (!drag || e.pointerId !== drag.id) return mode() === "hand";
    const { base, x, y, rect } = drag;
    position(
      clampView({
        x: base.x + ((x - e.clientX) * 1000) / rect.width,
        y: base.y + ((y - e.clientY) * 1000) / rect.height,
      }),
    );
    refresh();
    return true;
  }
  function end(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return false;
    if (e?.type === "pointerup") move(e);
    const { base, start } = drag;
    const target = read().view;
    drag = null;
    position(base);
    if (!e || e.type === "pointerup")
      store(target, Math.min(5000, Math.round(performance.now() - start)));
    refresh();
    return true;
  }
  return {
    refresh,
    areas,
    track,
    down,
    move,
    end,
    reset() {
      following = "";
      prior = "pen";
    },
  };
}
