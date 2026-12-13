import { validOrigin, validView } from "./kafe-plan.js?v=kd34";
import { strikeKey, validMath } from "./kafe-regning.js?v=kd38";

import { validObject } from "./kafe-objekt.js?v=kd36";
export const maxMarks = 1600;
export const laserLifetime = 1.8;
const coord = (n) => Number.isInteger(n) && n >= 0 && n <= 1000;
export function validMark(m, images) {
  if (
    !m || !validOrigin(m) ||
    !Number.isFinite(m.t) ||
    m.t < 0 ||
    !(m.image === null || images.some((i) => i.id === m.image))
  )
    return false;
  if (m.card !== undefined && (m.kind !== "shape" || m.removed)) return false;
  if (m.object !== undefined && !["text", "shape"].includes(m.kind)) return false;
  if (m.kind === "view") return validView(m);
  if (m.kind === "undo" || m.kind === "redo") return true;
  if (m.kind === "laser") return coord(m.x) && coord(m.y);
  if (!/^#[a-f0-9]{6}$/i.test(m.color)) return false;
  if (m.kind === "math") return validMath(m);
  if (m.kind === "shape" || m.object !== undefined) return validObject(m);
  if (m.kind === "text")
    return (
      coord(m.x) &&
      coord(m.y) &&
      typeof m.text === "string" &&
      m.text.length > 0 &&
      m.text.length <= 120
    );
  return (
    m.kind === "pen" &&
    Array.isArray(m.points) &&
    m.points.length > 0 &&
    m.points.length <= 96 &&
    m.points.every(
      (p, i) =>
        Array.isArray(p) &&
        p.length === 3 &&
        coord(p[0]) &&
        coord(p[1]) &&
        Number.isSafeInteger(p[2]) &&
        p[2] >= (i ? m.points[i - 1][2] : 0),
    )
  );
}
// Undo/redo and revisions are resolved within one person's layer. Seeking
// to a point before a correction must still show the original expression.
export function markHistory(marks, image, time) {
  const past = [], future = [];
  let laser;
  for (const m of marks || []) {
    if (m.t > time) break;
    if (m.image !== image || m.kind === "view") continue;
    if (m.kind === "laser") laser = m;
    else if (m.kind === "undo") {
      if (past.length) future.push(past.pop());
    } else if (m.kind === "redo") {
      if (future.length) past.push(future.pop());
    } else {
      past.push(m);
      future.length = 0;
    }
  }
  return { past, future, laser };
}

export function visibleMarks(marks, image, time, tools) {
  const { past, laser } = markHistory(marks, image, time);
  // Keep the last edit in its own place in the timeline. Before recording
  // all timestamps can be zero, so insertion order still matters.
  // Toggling a factor is a separate event. Keep older strokes in history
  // for playback and undo, but only show the latest state in this layer.
  const latest = new Map();
  const key = m => m.kind === "math" ? (m.strike ? strikeKey(m) : m.formula) :
    m.object ? "obj/" + m.kind + "/" + m.object : null;
  for (const m of past) {
    if (key(m)) latest.set(key(m), m);
  }
  const visible = latest.size
    ? past.filter(m => !key(m) || (!m.removed && latest.get(key(m)) === m))
    : past;
  if (laser && time < laser.t + laserLifetime) visible.push(laser);
  return tools ? visible.filter((m) => tools[m.kind] !== false) : visible;
}
