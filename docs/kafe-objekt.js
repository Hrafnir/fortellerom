import { validAngleLink } from "./kafe-vinkelfeste.js?v=kd39";
import { validCard } from "./kafe-kort.js?v=kd34";
import { drawGeometry, marker, segment, validGeometry } from "./kafe-geometri.js?v=kd39";

// Coordinates use the same 0–1000 axes as the pen. One immutable revision
// per change lets seeking, projects and per-pupil undo share the same model.
export const forms = {
  line: "Linje",
  point: "Punkt",
  angle: "Vinkel",
  arrow: "Pil",
  rect: "Rektangel",
  oval: "Ellipse",
  circle: "Sirkel",
  triangle: "Trekant",
  polygon: "Mangekant",
};
const coord = (n) => Number.isInteger(n) && n >= 0 && n <= 1000;
const uid = (s) => typeof s === "string" && /^[\w-]{1,64}$/.test(s);
export function validObject(m) {
  if (!uid(m.object) || !["shape", "text"].includes(m.kind)) return false;
  if (m.removed === true) return true;
  if (
    ![m.x, m.y, m.w, m.h].every(coord) ||
    m.x + m.w > 1000 ||
    m.y + m.h > 1000 ||
    !Number.isInteger(m.angle) ||
    Math.abs(m.angle) > 360
  )
    return false;
  if (m.angleLink !== undefined && (m.form !== "angle" || m.kind !== "shape" ||
      (m.angleLink !== null && !validAngleLink(m.angleLink)))) return false;
  if (m.regularSide !== undefined &&
      (m.kind !== "shape" || m.form !== "polygon" || !Number.isFinite(m.regularSide) ||
        m.regularSide < 0.25 || m.regularSide > 40)) return false;
  if (m.kind === "text")
    return (
      m.w >= 90 &&
      m.h >= 48 &&
      (m.fixedSize === undefined || typeof m.fixedSize === "boolean") &&
      typeof m.text === "string" &&
      m.text.length <= 1200 &&
      m.text.trim().length > 0 &&
      (!m.parent || (uid(m.parent) && m.parent !== m.object)) &&
      ["clear", "yellow", "mint", "blue"].includes(m.paper) &&
      [30, 42, 56].includes(m.size)
    );
  if (
    m.form === "polygon" &&
    (!Array.isArray(m.vertices) ||
      m.vertices.length < 3 ||
      m.vertices.length > 32 ||
      !m.vertices.every((p) => Array.isArray(p) && p.length === 2 && p.every(coord)))
  )
    return false;
  return (
    typeof m.form === "string" &&
    Object.hasOwn(forms, m.form) &&
    (m.card === undefined || validCard(m)) &&
    validGeometry(m) &&
    typeof m.flip === "boolean" &&
    typeof m.reverse === "boolean"
  );
}
export const papers = { clear: "transparent", yellow: "#fff3bf", mint: "#d6f1df", blue: "#deebfe" };
export function linePrefix(str) {
  const match = str.match(/^(?:(\d{1,5})([.)])|[•*-]) (.*)$/);
  if (!match) return null;
  return match[3].trim() ? (match[1] ? String(Number(match[1]) + 1) + match[2] + " " : "• ") : "";
}
export function wrap(ctx, text, width) {
  const out = [];
  for (const line of text.split("\n")) {
    let part = "";
    for (const word of line.split(/(\s+)/)) {
      if (part && ctx.measureText(part + word).width > width) {
        out.push(part.trimEnd());
        part = "";
      }
      if (!part && !word.trim()) continue;
      if (ctx.measureText(word).width > width) {
        for (const letter of word) {
          if (part && ctx.measureText(part + letter).width > width) {
            out.push(part);
            part = "";
          }
          part += letter;
        }
      } else part += word;
    }
    out.push(part.trimEnd());
  }
  return out;
}
export function geometry(m, W, H) {
  const w = (m.w * W) / 1000,
    h = (m.h * H) / 1000;
  return {
    w,
    h,
    x: (m.x * W) / 1000 + w / 2,
    y: (m.y * H) / 1000 + h / 2,
    a: (m.angle * Math.PI) / 180,
  };
}
export function localPoint(m, x, y) {
  const g = geometry(m, 1000, 562.5);
  const dx = x - g.x,
    dy = y * 0.5625 - g.y;
  return [dx * Math.cos(g.a) + dy * Math.sin(g.a), -dx * Math.sin(g.a) + dy * Math.cos(g.a)];
}
// Distances in the 16:9 plane. A thin line or a point remains selectable
// even when surrounded by a larger shape, e.g. an altitude in a triangle.
function hitDistance(m, x, y, pad) {
  const [u, v] = localPoint(m, x, y),
    w = m.w / 2,
    h = (m.h * 0.5625) / 2;
  if (marker(m)) {
    const d = Math.hypot(u, v);
    if (m.form === "point") return Math.max(0, d - m.radius);
    const t = ((Math.atan2(v, u) * 180) / Math.PI + 360) % 360;
    return d <= 11 || (d < m.radius + pad && (t <= m.sweep + 8 || t >= 352)) ? 0 : Infinity;
  }
  if (segment(m)) {
    const b = m.flip ? -h : h;
    const t = Math.max(-1, Math.min(1, (w * u + b * v) / Math.max(1, w * w + b * b)));
    return Math.hypot(u - w * t, v - b * t);
  }
  if (Math.abs(u) > w + pad || Math.abs(v) > h + pad) return Infinity;
  if (m.kind === "text") return 0;
  if (m.form === "circle" || m.form === "oval") {
    if (Math.hypot(u / (w + pad), v / (h + pad)) > 1) return Infinity;
    return Math.hypot(u / Math.max(w, 1), v / Math.max(h, 1)) < 1 ? pad : pad / 2;
  }
  if (m.form === "rect") {
    const d = Math.max(Math.abs(u) - w, Math.abs(v) - h);
    return Math.min(pad, Math.abs(d));
  }
  // Ignore the empty corners of a polygon's bounding box.
  const points = m.form === "triangle"
    ? [[0, -h], [w, h], [-w, h]]
    : m.vertices.map(([a, b]) => [w * (a / 500 - 1), h * (b / 500 - 1)]);
  let inside = false, closest = Infinity;
  for (let i = 0; i < points.length; i++) {
    const [a, b] = points[i], [c, d] = points[(i + 1) % points.length];
    if ((b > v) !== (d > v) && u < a + (v - b) * (c - a) / (d - b)) inside = !inside;
    const dx = c - a, dy = d - b;
    const t = Math.max(0, Math.min(1, ((u - a) * dx + (v - b) * dy) / (dx * dx + dy * dy || 1)));
    closest = Math.min(closest, Math.hypot(u - a - dx * t, v - b - dy * t));
  }
  return inside ? Math.min(pad, closest) : closest;
}
export function hit(m, x, y, pad = 15) {
  return hitDistance(m, x, y, pad) <= pad;
}
export function objectAt(marks, x, y, pad = 15) {
  let found, best = pad;
  for (const m of marks) {
    if (!m.object || m.card) continue;
    const distance = hitDistance(m, x, y, pad);
    if (distance <= best && !(distance === best && marker(found) && !marker(m))) {
      best = distance;
      found = m;
    }
  }
  return found;
}
export { gridPosition } from "./kafe-ruter.js?v=kd39";
export function polygon(points) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y;
  if (!w || !h || points.length < 3) return null;
  return {
    x,
    y,
    w,
    h,
    vertices: points.map(([a, b]) => [
      Math.round(((a - x) * 1000) / w),
      Math.round(((b - y) * 1000) / h),
    ]),
  };
}
// Resolve links per contributor. Moving a box moves its branches, and a
// deleted, filtered or future box cannot leave a line across the picture.
export function drawConnections(ctx, marks) {
  const nodes = new Map(marks.filter((m) => m.kind === "text" && m.object).map((m) => [m.object, m]));
  const W = ctx.canvas.width,
    H = ctx.canvas.height;
  function edge(m, towards) {
    const { x, y, w, h, a } = geometry(m, W, H);
    const dx = towards.x - x,
      dy = towards.y - y;
    const k = Math.max(
      Math.abs((dx * Math.cos(a) + dy * Math.sin(a)) / (w / 2)),
      Math.abs((dy * Math.cos(a) - dx * Math.sin(a)) / (h / 2)),
      1,
    );
    return [x + dx / k, y + dy / k];
  }
  ctx.save();
  for (const m of nodes.values()) {
    const parent = nodes.get(m.parent);
    if (!parent) continue;
    ctx.strokeStyle = m.color;
    ctx.lineWidth = W * 0.003;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(...edge(m, geometry(parent, W, H)));
    ctx.lineTo(...edge(parent, geometry(m, W, H)));
    ctx.stroke();
  }
  ctx.restore();
}
export function drawObject(ctx, m, chosen = false, parent) {
  if (marker(m)) return drawGeometry(ctx, m, chosen, parent);
  const { width: W, height: H } = ctx.canvas;
  const { x, y, w, h, a } = geometry(m, W, H);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.translate(-w / 2, -h / 2);
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.lineWidth = W * 0.0037;
  ctx.strokeStyle = m.color;
  if (m.kind === "text") {
    ctx.fillStyle = papers[m.paper];
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = m.color;
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    const pad = Math.min(0.012 * H, h / 8);
    const width = w - 2 * pad;
    let size = (m.size * H) / 1000,
      lines;
    for (let pass = 0; pass < 8; pass++) {
      ctx.font = "500 " + size + "px system-ui, sans-serif";
      lines = wrap(ctx, m.text, width);
      if (size * 1.3 * lines.length <= h - 2 * pad) break;
      size *= 0.82;
    }
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    const dy = Math.min(size * 1.3, (h - 2 * pad) / lines.length);
    ctx.font = "500 " + Math.min(size, dy / 1.22) + "px system-ui, sans-serif";
    lines.forEach((s, i) => ctx.fillText(s, pad, pad + dy * i, width));
  } else {
    ctx.beginPath();
    if (m.form === "polygon") {
      for (const [i, [u, v]] of m.vertices.entries()) {
        if (i) ctx.lineTo((u * w) / 1000, (v * h) / 1000);
        else ctx.moveTo((u * w) / 1000, (v * h) / 1000);
      }
      ctx.closePath();
    } else if (m.form === "triangle") {
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
    } else if (m.form === "rect") ctx.rect(0, 0, w, h);
    else if (m.form === "oval" || m.form === "circle")
      ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, 2 * Math.PI);
    else {
      const x1 = m.reverse ? w : 0,
        y1 = m.flip !== m.reverse ? h : 0,
        x2 = w - x1,
        y2 = h - y1;
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      if (m.form === "arrow") {
        const dir = Math.atan2(y2 - y1, x2 - x1),
          r = Math.min(0.023 * W, Math.hypot(w, h) * 0.4);
        for (const delta of [-0.47, 0.47]) {
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - r * Math.cos(dir + delta), y2 - r * Math.sin(dir + delta));
        }
      }
    }
    ctx.stroke();
  }
  ctx.restore();
  if (m.notes || m.square || (chosen && segment(m))) drawGeometry(ctx, m, chosen);
  if (!chosen || segment(m)) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.strokeStyle = "#19735a";
  ctx.lineWidth = W * 0.002;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(-w / 2, -h / 2, w, h);
  ctx.setLineDash([]);
  if (m.kind !== "text") {
    ctx.fillStyle = "white";
    const r = W * 0.009;
    ctx.fillRect(w / 2 - r, h / 2 - r, 2 * r, 2 * r);
    ctx.strokeRect(w / 2 - r, h / 2 - r, 2 * r, 2 * r);
  }
  ctx.restore();
}
