export const MIN_SIZE = 0.14,
  MAX_SIZE = 0.55;
export function initialShot(people) {
  const focus = (people.find((p) => p.blob) || people[0]).id;
  const four = people.length === 4;
  return {
    t: 0,
    focus,
    boardFront: false,
    boxes: people.map((p, i) => ({
      id: p.id,
      x: four ? 0.024 + i * 0.244 : 0.025 + (i % 3) * 0.32,
      y: four ? 0.756 : Math.max(0.02, 0.71 - Math.floor(i / 3) * 0.29),
      size: four ? 0.22 : 0.265,
    })),
  };
}
// Imported pupil tracks often contain no board activity at all. Use the
// available space for the cameras, preserving authored cuts and board views.
export function reviewShot(people) {
  const shot = initialShot(people);
  if (people.length > 4 || people.some((p) =>
    p.drawings?.length || p.history?.some((h) => h.image))) return shot;
  const size = people.length === 1 ? MAX_SIZE : 0.465;
  shot.boxes = people.map((p, i) => ({
    id: p.id,
    x: people.length === 1 || (people.length === 3 && i === 2)
      ? (1 - size) / 2 : 0.025 + (i % 2) * 0.485,
    y: people.length <= 2 ? (1 - size) / 2 : 0.025 + Math.floor(i / 2) * 0.485,
    size,
  }));
  return shot;
}
export function shotAt(cuts, t) {
  return cuts.findLast((c) => c.t <= t) || cuts[0];
}
export function validShot(c, people) {
  const ids = new Set(people.map((p) => p.id));
  return (
    c &&
    Number.isFinite(c.t) &&
    c.t >= 0 &&
    ids.has(c.focus) &&
    typeof c.boardFront === "boolean" &&
    Array.isArray(c.boxes) &&
    c.boxes.length === ids.size &&
    c.boxes.every(
      (b) =>
        b &&
        ids.delete(b.id) &&
        [b.x, b.y, b.size].every(Number.isFinite) &&
        b.size >= MIN_SIZE &&
        b.size <= MAX_SIZE &&
        b.x >= 0 &&
        b.y >= 0 &&
        b.x + b.size <= 1.00001 &&
        b.y + b.size <= 1.00001,
    )
  );
}
