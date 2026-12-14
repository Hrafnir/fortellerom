import { mathSpaceWidth, writingLines } from "./kafe-regning.js?v=kd43";

// Each typeset line has its own x coordinates. Map them back to the single
// native input, excluding an automatically suggested "=" or "⇒" prefix.
export function caretLines(ctx, cells, text) {
  if (!cells.length) return [];
  const end = text.trimEnd().length;
  const offset = cells[0].group.source.length - end;
  const lines = cells.flatMap(cell => writingLines(ctx, cell)).flatMap(line => {
    const start = line.start - offset;
    const xs = line.xs.slice(Math.max(0, -start));
    return xs.length ? [{ ...line, start: Math.max(0, start), xs }] : [];
  });
  // Multiple spaces between separately printed cells share the existing
  // typographic gap. Keep their stops distinct when moving back into it.
  for (let i = 1; i < lines.length; i++) {
    const prev = lines[i - 1], next = lines[i];
    const from = prev.start + prev.xs.length - 1;
    const gap = next.start - from;
    if (gap < 2 || text.slice(from, next.start).trim()) continue;
    const x = prev.xs.at(-1), dx = (next.xs[0] - x) / gap;
    for (let j = 1; j < gap; j++) prev.xs.push(x + j * dx);
  }
  // The parser trims the ends of a draft. The native input still has an
  // editable position for every space, even before the next glyph exists.
  const indent = text.length - text.trimStart().length;
  if (!lines.length || (!indent && end === text.length)) return lines;
  const step = mathSpaceWidth(ctx, cells[0].squared);
  const first = lines[0], last = lines.at(-1);
  if (indent && first.start === indent) {
    first.xs.unshift(...Array.from({ length: indent }, (_, i) => first.xs[0] - (indent - i) * step));
    first.start = 0;
  }
  if (end < text.length) {
    // A grouped denominator can have a closing parenthesis which isn't
    // printed. Give it zero width before advancing over the spaces.
    while (last.start + last.xs.length <= end) last.xs.push(last.xs.at(-1));
    for (let i = end; i < text.length; i++) last.xs.push(last.xs.at(-1) + step);
  }
  return lines;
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
  for (const { xs, start: from, y, squared } of lines) {
    const x = xs[clamp(start - from, xs.length - 1)];
    const right = xs[clamp(end - from, xs.length - 1)];
    const half = squared ? 19 : 31;
    if (right > x) ctx.fillRect(x, y - half, right - x, 2 * half);
  }
  ctx.restore();
}
