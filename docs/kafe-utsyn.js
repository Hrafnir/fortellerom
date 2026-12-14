import { visibleMarks } from "./kafe-ink.js?v=kd43";
import { clampView, home } from "./kafe-plan.js?v=kd34";
import { clock } from "./project.js";

// A drag without drawing is not a destination. Rebuild from the visible
// revision of each object so undo, the time slider and filters all agree.
export function workAreas({ id, layers, t, backdrop }) {
  const areas = new Map();
  function collect(marks, author) {
    for (const m of marks || []) {
      if ((!m.ox && !m.oy) || m.kind === "laser" || m.strike) continue;
      const point = clampView({ x: m.ox ?? 0, y: m.oy ?? 0 });
      const key = point.x + "/" + point.y;
      if (!areas.has(key)) areas.set(key, { point, name: author, time: m.t });
    }
  }
  collect(backdrop, "Oppgaven");
  for (const p of layers) collect(visibleMarks(p.drawings, id, t, p.tools), p.name);
  return [...areas.values()].sort((a, b) => (a.time || 0) - (b.time || 0));
}

export function panOffset(start, from, to, size) {
  return clampView({
    x: start.x + ((from[0] - to[0]) * 1000) / size,
    y: start.y + ((from[1] - to[1]) * 1000) / size,
  });
}

// All state here is local to the review window. Never change layout, movie
// cuts or a pupil's marks when the teacher looks around.
export function reviewNavigation(canvas, render) {
  const controls = document.getElementById("boardNavigation");
  const follow = document.getElementById("followView");
  const hand = document.getElementById("handView");
  const origin = document.getElementById("homeView");
  const list = document.getElementById("viewAreas");
  const hint = document.getElementById("viewHint");
  let frame, manual, drag, destinations, refreshAt, filters;

  function change(point) {
    manual = point;
    drag = null;
    hand.setAttribute("aria-pressed", String(!!manual));
    follow.setAttribute("aria-pressed", String(!manual));
    canvas.classList.toggle("explore", !!manual);
    hint.textContent = manual ? "Dra i tavla. Utsnittet gjelder bare her." : "";
  }
  function show(point) {
    if (!frame) return;
    change(point);
    canvas.focus({ preventScroll: true });
    render();
  }
  hand.onclick = () => show(manual ? null : frame?.recorded);
  follow.onclick = () => show(null);
  origin.onclick = () => show(home);
  list.onchange = () => {
    const destination = destinations[list.selectedIndex - 1];
    list.selectedIndex = 0;
    if (destination) show(destination.point);
  };
  function places(next) {
    // No need to rebuild a menu on every animation frame.
    filters = next.layers.map(p => p.tools);
    refreshAt = Infinity;
    for (const p of next.layers) {
      const upcoming = p.drawings?.find(m =>
        m.image === next.id && m.t > next.t && m.kind !== "view" && m.kind !== "laser");
      if (upcoming) refreshAt = Math.min(refreshAt, upcoming.t);
    }
    const areas = workAreas(next);
    // Keep an open menu intact when a pupil adds another line in the same area.
    if (destinations?.length === areas.length && areas.every(({ name, time, point }, i) => {
      const prev = destinations[i];
      return name === prev.name && time === prev.time && point.x === prev.point.x && point.y === prev.point.y;
    })) return;
    destinations = areas;
    list.hidden = !destinations.length;
    list.replaceChildren(
      new Option("Finn arbeid (" + destinations.length + ")", ""),
      ...destinations.map(({ name, time }, i) =>
        new Option((i + 1) + " · " + name + " · " + clock(time), String(i))),
    );
  }
  function display(next) {
    const switched = frame?.id !== next?.id || frame?.focus !== next?.focus;
    if (switched) change(null);
    if (controls.hidden !== !next) controls.hidden = !next;
    if (next && (switched || next.t < frame.t || next.t >= refreshAt || next.backdrop !== frame.backdrop ||
        next.layers.length !== filters.length || next.layers.some((p, i) => p.tools !== filters[i])))
      places(next);
    frame = next;
    return manual;
  }
  function start(e, [x, y]) {
    if (!manual) return false;
    const r = frame.board;
    if (x >= r.x && y >= r.y && x <= r.x + r.size && y <= r.y + r.size) {
      e.preventDefault();
      drag = { pointer: e.pointerId, from: [x, y], start: manual };
      canvas.setPointerCapture(e.pointerId);
      canvas.focus({ preventScroll: true });
    }
    return true;
  }
  function move(e, to) {
    if (!drag || e.pointerId !== drag.pointer) return;
    manual = panOffset(drag.start, drag.from, to, frame.board.size);
    render();
  }
  function end(e, to) {
    if (!drag || e.pointerId !== drag.pointer) return;
    if (to) move(e, to);
    else manual = drag.start;
    drag = null;
    render();
  }
  function arrow(e) {
    if (!manual || !/^Arrow(Up|Down|Left|Right)$/.test(e.key)) return false;
    e.preventDefault();
    const delta = e.shiftKey ? 500 : 100;
    show(clampView({
      x: manual.x + (e.key === "ArrowLeft" ? -delta : e.key === "ArrowRight" ? delta : 0),
      y: manual.y + (e.key === "ArrowUp" ? -delta : e.key === "ArrowDown" ? delta : 0),
    }));
    return true;
  }
  return { display, start, move, end, arrow, manualView: () => manual, reset: () => change(null) };
}
