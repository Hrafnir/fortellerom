// Shared world grid for drawing, writing and the background. Coordinates
// are in thousandths of the board's width and height, including after a pan.
export const gridX = 25, gridY = 40;

function snap(v, origin, step, min, max) {
  // Quarter widths are 6.25 storage units. Round the absolute grid point
  // only once, including at clipped edges, so panning never shifts a snap.
  const first = Math.ceil((min + origin - 0.5) / step);
  const last = Math.ceil((max + origin + 0.5) / step) - 1;
  if (first > last) return Math.max(min, Math.min(max, v));
  const index = Math.max(first, Math.min(last, Math.round((v + origin) / step)));
  return Math.round(index * step) - origin;
}

// Drawing tools have a finer grid than equation rows and the visible paper.
export function quarterGridPosition(x, y, view = { x: 0, y: 0 }, maxX = 1000, maxY = 1000) {
  return [snap(x, view.x, gridX / 4, 0, maxX), snap(y, view.y, gridY / 4, 0, maxY)];
}

export function gridPosition(x, y, view = { x: 0, y: 0 }, maxX = 1000, maxY = 1000, minX = 0, minY = 0) {
  return [snap(x, view.x, gridX, minX, maxX), snap(y, view.y, gridY, minY, maxY)];
}
