// Shared world grid for drawing, writing and the background. Coordinates
// are in thousandths of the board's width and height, including after a pan.
export const gridX = 25, gridY = 40;

function snap(v, origin, step, min, max) {
  const first = Math.ceil((min + origin) / step);
  const last = Math.floor((max + origin) / step);
  if (first > last) return Math.max(min, Math.min(max, v));
  const index = Math.max(first, Math.min(last, Math.round((v + origin) / step)));
  return index * step - origin;
}

export function gridPosition(x, y, view = { x: 0, y: 0 }, maxX = 1000, maxY = 1000, minX = 0, minY = 0) {
  return [snap(x, view.x, gridX, minX, maxX), snap(y, view.y, gridY, minY, maxY)];
}
