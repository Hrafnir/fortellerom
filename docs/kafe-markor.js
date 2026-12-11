import { writingLines } from "./kafe-regning.js?v=regn4";

// Each typeset line has its own x coordinates. Map them back to the single
// native input, excluding an automatically suggested "=" or "⇒" prefix.
export function caretLines(ctx, cells, text) {
  if (!cells.length) return [];
  const offset = cells[0].group.source.length - text.trimEnd().length;
  return cells.flatMap(cell => writingLines(ctx, cell)).flatMap(line => {
    const start = line.start - offset;
    const xs = line.xs.slice(Math.max(0, -start));
    return xs.length ? [{ ...line, start: Math.max(0, start), xs }] : [];
  });
}

const clamp = (i, n) => Math.max(0, Math.min(i, n));
const point = (line, i) => ({ line, at: line.start + i, x: line.xs[i], y: line.y });

// Adjacent cells may share an insertion offset (e.g. "1/2+3").
// Prefer the baseline the pupil actually clicked, including on a redraw.
export function caretPosition(lines, at, preferred) {
  let best, distance = Infinity;
  for (const line of lines) {
    const i = clamp(at - line.start, line.xs.length - 1);
    const delta = Math.abs(line.start + i - at);
    const prefer = preferred
      ? preferred.part === line.part && preferred.side === line.side
      : (line.fraction && !best?.line.fraction) || line.xs.length === 1;
    if (delta < distance || (delta === distance && prefer)) {
      best = point(line, i);
      distance = delta;
    }
  }
  return best;
}

function closest(line, x) {
  let index = 0;
  for (let i = 1; i < line.xs.length; i++)
    if (Math.abs(line.xs[i] - x) < Math.abs(line.xs[index] - x)) index = i;
  return point(line, index);
}

export function clickPosition(lines, x, y, part) {
  let best, distance = Infinity;
  for (const line of lines) {
    if (part != null && part !== line.part) continue;
    const hit = closest(line, x);
    const delta = Math.hypot(hit.x - x, (hit.y - y) * 9 / 16);
    if (delta < distance) { best = hit; distance = delta; }
  }
  return best;
}

export function verticalPosition(lines, pos, step) {
  const target = lines.find(l => l.part === pos.line.part && l.side === pos.line.side + step);
  return target && closest(target, pos.x);
}

export function highlight(ctx, lines, start, end) {
  if (start === end) return;
  ctx.save();
  ctx.scale(ctx.canvas.width / 1000, ctx.canvas.height / 1000);
  ctx.fillStyle = "rgba(32, 144, 130, .24)";
  for (const { xs, start: from, y } of lines) {
    const x = xs[clamp(start - from, xs.length - 1)];
    const right = xs[clamp(end - from, xs.length - 1)];
    if (right > x) ctx.fillRect(x, y - 31, right - x, 62);
  }
  ctx.restore();
}
