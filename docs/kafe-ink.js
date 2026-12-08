export const maxMarks = 400;
const coord = (n) => Number.isInteger(n) && n >= 0 && n <= 1000;
export function validMark(m, images) {
  if (
    !m ||
    !Number.isFinite(m.t) ||
    m.t < 0 ||
    !(m.image === null || images.some((i) => i.id === m.image))
  )
    return false;
  if (m.kind === "undo") return true;
  if (!/^#[a-f0-9]{6}$/i.test(m.color)) return false;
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
export function visibleMarks(marks, image, time) {
  const visible = [];
  for (const m of marks || []) {
    if (m.t > time) break;
    if (m.image !== image) continue;
    if (m.kind === "undo") visible.pop();
    else visible.push(m);
  }
  return visible;
}
