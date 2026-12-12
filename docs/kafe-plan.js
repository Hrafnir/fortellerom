// Board coordinates are thousandths of the original 16:9 frame. Keep local
// coordinates in the recording format, with optional signed origin offsets.
export const home = Object.freeze({ x: 0, y: 0 });
const reach = 10000000;
const axis = (v) => (Number.isFinite(v) ? Math.max(-reach, Math.min(reach, Math.round(v))) : 0);
export const clampView = ({ x, y }) => ({ x: axis(x), y: axis(y) });
const offset = (v) => Number.isSafeInteger(v) && Math.abs(v) <= reach + 2000;
export const validOrigin = (m) =>
  (m.ox === undefined || offset(m.ox)) && (m.oy === undefined || offset(m.oy));
export function validView(m) {
  return (
    (m.follow === undefined || m.follow === true) &&
    offset(m.x) &&
    offset(m.y) &&
    Math.abs(m.x) <= reach &&
    Math.abs(m.y) <= reach &&
    (m.ms === undefined || (Number.isInteger(m.ms) && m.ms >= 0 && m.ms <= 5000))
  );
}
export function viewAt(drawings, image, time) {
  let last = home;
  for (const m of drawings || []) {
    if (m.image !== image || m.kind !== "view") continue;
    if (m.t <= time) {
      last = m;
      continue;
    }
    // Interpolate the actual drag during replay, ending exactly at release.
    const start = Math.max(last.t || 0, m.t - (m.ms || 0) / 1000);
    if (time > start && m.t > start) {
      const f = (time - start) / (m.t - start);
      return clampView({ x: last.x + f * (m.x - last.x), y: last.y + f * (m.y - last.y) });
    }
    break;
  }
  return { x: last.x, y: last.y };
}

// Marks are immutable. Reuse the projected objects while editing so that
// selection, ownership, revision and strike targeting keep their identity.
const projected = new WeakMap();
const originals = new WeakMap();
export const sourceOf = (m) => originals.get(m) ?? m;
export function inView(mark, view = home) {
  const dx = (mark.ox ?? 0) - view.x,
    dy = (mark.oy ?? 0) - view.y;
  if (!dx && !dy && !mark.ox && !mark.oy) return mark;
  const cached = projected.get(mark);
  if (cached && cached.x === view.x && cached.y === view.y) return cached.item;
  const { ox, oy, ...item } = mark;
  if (mark.kind === "pen") item.points = mark.points.map(([x, y, t]) => [x + dx, y + dy, t]);
  else if (mark.x !== undefined) {
    item.x += dx;
    item.y += dy;
  }
  projected.set(mark, { x: view.x, y: view.y, item });
  originals.set(item, mark);
  return item;
}
export function placed(mark, view = home) {
  if (["undo", "redo", "view"].includes(mark.kind)) return mark;
  const { ox, oy, ...m } = mark;
  let left = view.x,
    top = view.y;
  // A previously saved item can straddle the viewport when edited again.
  // Re-anchor it to a valid local box without changing its world position.
  if (Number.isInteger(m.x) && Number.isInteger(m.y)) {
    const x = Math.min(1000 - (m.w || 0), Math.max(0, m.x));
    let y = Math.min(1000 - (m.h || 0), Math.max(0, m.y));
    if (m.kind === "math") {
      if (m.strike) y = Math.max(25, Math.min(975, y));
      else if (y < 100 || y > 900 || y % 100) y = 500;
    }
    left += m.x - x;
    top += m.y - y;
    m.x = x;
    m.y = y;
  }
  if (left) m.ox = left;
  if (top) m.oy = top;
  return m;
}
export function onScreen(m) {
  return m.x + (m.w || 0) > 0 && m.x < 1000 && m.y >= 0 && m.y <= 1000;
}
