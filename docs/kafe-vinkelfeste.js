import { angleAt, distance, endpoints } from "./kafe-geometri.js?v=kd39";

const shapeId = (id) => typeof id === "string" && /^[\w-]{1,64}$/.test(id);
const figure = (m) =>
  m?.kind === "shape" && !m.card && !m.removed && shapeId(m.object) &&
  (m.form === "rect" || m.form === "triangle" || m.form === "polygon");

export function validAngleLink(link) {
  return !!link && typeof link === "object" && !Array.isArray(link) &&
    Object.keys(link).length === 2 && shapeId(link.shapeId) &&
    Number.isInteger(link.corner) && link.corner >= 0 && link.corner < 32;
}

// A pair of explicit edges identifies the figure even when several overlap.
// For three-point angles and older recordings the two rays must match too.
export function angleLink(angle, ownShapes, firstSide, secondSide) {
  if (firstSide || secondSide) {
    if (!firstSide || !secondSide || firstSide.object !== secondSide.object) return;
    const shape = ownShapes.find((m) => m.object === firstSide.object && figure(m));
    if (!shape) return;
    const n = endpoints(shape).length;
    const a = firstSide.index, b = secondSide.index;
    const corner = (a + 1) % n === b ? b : (b + 1) % n === a ? a : undefined;
    if (corner !== undefined) return { shapeId: shape.object, corner };
    return;
  }
  if (!angle) return;
  const delta = (a, b) => Math.abs(((a - b + 900) % 360) - 180);
  let best, error = Infinity;
  for (const shape of ownShapes) {
    if (!figure(shape)) continue;
    const points = endpoints(shape);
    for (let i = 0; i < points.length; i++) {
      const gap = distance(points[i], [angle.x, angle.y]);
      if (gap > 4) continue;
      const arc = cornerArc(points, i);
      if (!arc) continue;
      const drift = Math.max(delta(angle.angle, arc.angle),
        delta(angle.angle + angle.sweep, arc.angle + arc.sweep));
      if (drift <= 3 && gap + drift < error) {
        best = { shapeId: shape.object, corner: i };
        error = gap + drift;
      }
    }
  }
  return best;
}

function cornerArc(points, i) {
  const n = points.length;
  return angleAt(points[i], points[(i + n - 1) % n], points[(i + 1) % n]);
}

export function followAngle(angle, shape) {
  const link = angle.angleLink;
  if (!validAngleLink(link) || !figure(shape) || shape.object !== link.shapeId) return angle;
  const points = endpoints(shape);
  if (link.corner >= points.length) return angle;
  const [x, y] = points[link.corner];
  const arc = cornerArc(points, link.corner);
  if (!arc) return angle;
  // Rounding projected vertices to the board grid must not turn an exact
  // right angle into 89.9° or a regular pentagon's angle into 108.2°.
  let sweep = arc.sweep;
  if (shape.form === "rect") sweep = 90;
  else if (shape.form === "polygon" && shape.regularSide)
    sweep = Math.round((180 - 360 / points.length) * 10) / 10;
  return { ...angle, x, y, angle: arc.angle, sweep };
}
