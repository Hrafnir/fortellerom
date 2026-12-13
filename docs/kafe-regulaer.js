import { polygon } from "./kafe-objekt.js?v=kd39";
import { gridX } from "./kafe-ruter.js?v=kd39";

// Use one horizontal grid interval as the unit in both directions. The board
// stores thousandths of each axis, but the drawing surface is 16:9.
function template(sides) {
  if (!Number.isInteger(sides) || sides < 3 || sides > 32) return null;
  const half = Math.PI / sides;
  const radius = gridX / (2 * Math.sin(half));
  // Start at the apex for odd counts, at the left end of the top edge
  // for even counts. The bottom edge is always horizontal.
  const start = -Math.PI / 2 - (sides % 2 ? 0 : half);
  return polygon(Array.from({ length: sides }, (_, i) => {
    const a = start + i * 2 * half;
    return [radius * Math.cos(a), radius * Math.sin(a) * 16 / 9];
  }));
}

export function maxSideLength(sides) {
  const unit = template(sides);
  if (!unit) return 0;
  return Math.floor(100000 / Math.max(unit.w, unit.h) + 1e-9) / 100;
}

export function regularPolygon(sides, length, center) {
  if (!Number.isFinite(length) || length < 0.25 || !Array.isArray(center) ||
      center.length !== 2 || !Number.isFinite(center[0]) || !Number.isFinite(center[1])) return null;
  const unit = template(sides);
  if (!unit || length * Math.max(unit.w, unit.h) > 1000 + 1e-9) return null;
  // Keep the circumcenter at the pointer when possible. Translate the
  // entire shape at the edges instead of clipping or shortening a side.
  const w = Math.round(length * unit.w), h = Math.round(length * unit.h);
  const x = Math.max(0, Math.min(1000 - w, Math.round(center[0] + length * unit.x)));
  const y = Math.max(0, Math.min(1000 - h, Math.round(center[1] + length * unit.y)));
  return { x, y, w, h, vertices: unit.vertices };
}
