// Positions in .kafe are thousandths along each axis. Always measure in
// the 16:9 drawing plane, never in the square storage coordinate system.
const ratio = 9 / 16,
  rad = Math.PI / 180;
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const pixel = ([x, y]) => [x, y * ratio];
export const segment = (m) => m?.form === "line" || m?.form === "arrow";
export const marker = (m) => m?.form === "point" || m?.form === "angle";
export const distance = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * ratio);
const sideCount = (m) =>
  segment(m)
    ? 1
    : m.form === "triangle"
      ? 3
      : m.form === "rect"
        ? 4
        : m.form === "polygon"
          ? m.vertices.length
          : 0;

export function validGeometry(m) {
  if (m.labelBox !== undefined && typeof m.labelBox !== "boolean") return false;
  if (marker(m)) {
    if (m.w || m.h || !Number.isInteger(m.radius)) return false;
    if (m.form === "point" && (m.radius < 2 || m.radius > 14)) return false;
    if (
      m.form === "angle" &&
      (m.radius < 8 ||
        m.radius > 130 ||
        !Number.isFinite(m.sweep) ||
        m.sweep <= 0 ||
        m.sweep > 180 ||
        (m.degrees !== undefined && typeof m.degrees !== "boolean"))
    )
      return false;
  }
  if (m.square !== undefined) {
    if (m.form === "angle") {
      if (m.square !== 0 && m.square !== 1) return false;
    } else if (!segment(m) || ![0, 1, 2, -1, -2].includes(m.square)) return false;
  }
  if (m.notes !== undefined) {
    if (!m.notes || typeof m.notes !== "object" || Array.isArray(m.notes)) return false;
    const n = sideCount(m);
    for (const [key, value] of Object.entries(m.notes)) {
      if (typeof value !== "string" || value.length > 36 || /[\u0000-\u001f\u007f]/.test(value))
        return false;
      if (key === "name" && !segment(m)) continue;
      if (key === "grader" && m.form === "angle") continue;
      if (
        !/^[vp](?:0|[1-9]\d?)$/.test(key) ||
        Number(key.slice(1)) >= (segment(m) && key[0] === "p" ? 2 : n)
      )
        return false;
    }
  }
  return true;
}

// Preserve the order in which endpoints were drawn, including up and left.
export function endpoints(m) {
  const { x, y, w, h } = m;
  let points;
  if (segment(m)) {
    const a = [x, m.flip ? y + h : y],
      b = [x + w, m.flip ? y : y + h];
    points = m.reverse ? [b, a] : [a, b];
  } else if (m.form === "rect")
    points = [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ];
  else if (m.form === "triangle")
    points = [
      [x + w / 2, y],
      [x + w, y + h],
      [x, y + h],
    ];
  else if (m.form === "polygon")
    points = m.vertices.map(([a, b]) => [x + (w * a) / 1000, y + (h * b) / 1000]);
  else if (marker(m)) return [[x, y]];
  else return [];
  const c = Math.cos(m.angle * rad),
    s = Math.sin(m.angle * rad);
  return points.map(([u, v]) => {
    const dx = u - x - w / 2,
      dy = (v - y - h / 2) * ratio;
    return [Math.round(x + w / 2 + dx * c - dy * s), Math.round(y + h / 2 + (dx * s + dy * c) / ratio)];
  });
}

export function lineBetween([a, b], [x, y]) {
  return {
    x: Math.min(a, x),
    y: Math.min(b, y),
    w: Math.abs(x - a),
    h: Math.abs(y - b),
    angle: 0,
    reverse: a > x,
    flip: a > x !== b > y,
  };
}
export function constrainLine([a, b], [x, y], direction, shift) {
  const dx = Math.abs(x - a),
    dy = ratio * Math.abs(y - b);
  if (shift) direction = dx < dy ? "vertical" : "horizontal";
  if (direction === "auto") {
    if (dx < dy && dx <= Math.max(6, dy * 0.08)) direction = "vertical";
    else if (dy < dx && dy <= Math.max(6, dx * 0.08)) direction = "horizontal";
  }
  if (direction === "vertical") x = a;
  if (direction === "horizontal") y = b;
  return [x, y];
}

// Only the local editor displays these points. Shared vertices are collected
// once, even when several edges or different contributors meet there.
export function geometryAnchors(marks, skip) {
  const corners = new Map(), middles = new Map();
  function add(set, [x, y]) {
    if (x >= 0 && x <= 1000 && y >= 0 && y <= 1000) set.set(x * 1001 + y, [x, y]);
  }
  for (const m of marks) {
    if (m.kind !== "shape" || m.card || m.removed || (skip && m.object === skip)) continue;
    if (m.form === "circle" || m.form === "oval") {
      // The four axis ends rotate with the ellipse.
      const cx = m.x + m.w / 2, cy = m.y + m.h / 2;
      const c = Math.cos(m.angle * rad), s = Math.sin(m.angle * rad);
      for (const d of [-0.5, 0.5]) {
        add(corners, [Math.round(cx + d * m.w * c), Math.round(cy + d * m.w * s / ratio)]);
        add(corners, [Math.round(cx - d * m.h * s * ratio), Math.round(cy + d * m.h * c)]);
      }
      add(middles, [Math.round(cx), Math.round(cy)]);
      continue;
    }
    const points = endpoints(m);
    for (const p of points) add(corners, p);
    for (let i = 0; i < sideCount(m); i++) {
      const [x, y] = points[i], [u, v] = points[(i + 1) % points.length];
      add(middles, [Math.round((x + u) / 2), Math.round((y + v) / 2)]);
    }
  }
  return { corners: [...corners.values()], middles: [...middles.values()] };
}

export function nearestAnchor(marks, cursor, skip, start) {
  const { corners, middles } = geometryAnchors(marks, skip);
  // A drawn vertex takes precedence even if a computed midpoint is closer.
  function nearest(points, radius) {
    let best;
    for (const p of points) {
      const d = distance(p, cursor);
      if (d >= radius || (start && distance(p, start) < 1)) continue;
      best = p;
      radius = d;
    }
    return best;
  }
  return nearest(corners, 15) ?? nearest(middles, 8);
}

export function angleAt(vertex, first, last) {
  if (distance(vertex, first) < 4 || distance(vertex, last) < 4) return;
  const direction = ([x, y]) => Math.atan2((y - vertex[1]) * ratio, x - vertex[0]) / rad;
  const start = direction(first),
    end = direction(last);
  const turn = ((end - start + 540) % 360) - 180;
  const sweep = Math.round(Math.abs(turn) * 10) / 10;
  if (!sweep) return;
  const length = Math.min(distance(vertex, first), distance(vertex, last));
  return {
    angle: Math.round(turn < 0 ? end : start),
    sweep,
    radius: clamp(Math.round(length * 0.38), 12, 46),
  };
}

// Pick the actual edge, not the filled area. Keep the click position to
// disambiguate the four angles at a crossing or the two at a T-junction.
export function sideAt(marks, cursor, tolerance = 13) {
  const [x, y] = pixel(cursor);
  let best;
  for (const m of marks) {
    if (m.kind !== "shape" || m.card || !sideCount(m)) continue;
    const vertices = endpoints(m);
    for (let i = 0; i < sideCount(m); i++) {
      const a = vertices[i],
        b = vertices[(i + 1) % vertices.length];
      const [u, v] = pixel(a),
        dx = b[0] - u,
        dy = b[1] * ratio - v;
      const length = dx * dx + dy * dy;
      if (length < 16) continue;
      const t = clamp(((x - u) * dx + (y - v) * dy) / length, 0, 1);
      const d = Math.hypot(x - u - t * dx, y - v - t * dy);
      if (d <= tolerance) {
        best = { a, b, t, index: i, object: m.object };
        tolerance = d;
      }
    }
  }
  return best;
}

// Intersect finite sides in board space. Distances and angles still use
// the physical aspect ratio. Small rounding errors are allowed at joins.
export function angleBetween(first, second) {
  const vector = ({ a, b }) => [b[0] - a[0], b[1] - a[1]];
  const cross = ([x, y], [u, v]) => x * v - y * u;
  const u = vector(first),
    v = vector(second);
  const delta = vector({ a: first.a, b: second.a });
  const determinant = cross(u, v);
  if (!determinant) return;
  const t = cross(delta, v) / determinant,
    s = cross(delta, u) / determinant;
  function ray({ a, b, t: click }, at) {
    const n = distance(a, b);
    if (at * n < -3 || (1 - at) * n < -3) return;
    if (at * n < 4) return b;
    if ((1 - at) * n < 4) return a;
    return click < at ? a : b;
  }
  const a = ray(first, t),
    b = ray(second, s);
  if (!a || !b) return;
  const vertex = [first.a[0] + t * u[0], first.a[1] + t * u[1]];
  const arc = angleAt(vertex, a, b);
  if (!arc || arc.sweep === 180) return;
  return { x: Math.round(vertex[0]), y: Math.round(vertex[1]), ...arc };
}

export const squareAngle = (m) => (m.square === undefined ? m.sweep === 90 : m.square === 1);
export function angleLabel(m) {
  const value = m.notes?.grader?.trim() || measure(m);
  const degrees = /^[+-]?\d+(?:[.,]\d+)?$/.test(value) ? value.replace(".", ",") + "°" : value;
  return [m.notes?.name, m.degrees === false ? "" : degrees].filter(Boolean).join(" · ");
}

export function measure(m) {
  return String(m.sweep).replace(".", ",") + "°";
}

// Labels are stored on the shape and placed in upright screen coordinates
// after rotation. This also handles a flipped segment or a resized polygon.
function label(ctx, value, x, y, { color, labelBox }) {
  if (!value?.trim() || x < -135 || x > 1135 || y < -14 || y > 1000 * ratio + 14) return;
  ctx.save();
  ctx.font = "600 19px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const w = Math.min(270, ctx.measureText(value).width) + 12;
  x = clamp(x, w / 2 + 2, 998 - w / 2);
  y = clamp(y, 16, 1000 * ratio - 16);
  if (labelBox) {
    ctx.fillStyle = "rgba(255,255,255,.94)";
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 14, w, 28, 6);
    ctx.fill();
  }
  ctx.fillStyle = color;
  ctx.fillText(value, x, y, w - 12);
  ctx.restore();
}
function square(ctx, [x, y], a, sign, r) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(r, sign * r);
  ctx.lineTo(0, sign * r);
  ctx.stroke();
  ctx.restore();
}
export function drawGeometry(ctx, m, chosen, parent) {
  const { width, height } = ctx.canvas;
  ctx.save();
  ctx.scale(width / 1000, height / (1000 * ratio));
  ctx.lineWidth = 3;
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.strokeStyle = ctx.fillStyle = m.color;
  const { notes = {}, radius: r } = m;
  const points = endpoints(m).map(pixel);
  const cx = m.x + m.w / 2,
    cy = (m.y + m.h / 2) * ratio;
  if (m.form === "angle") {
    const a = m.angle * rad,
      b = a + m.sweep * rad,
      mid = (a + b) / 2;
    if (squareAngle(m)) square(ctx, [cx, cy], a, 1, r * 0.7);
    else {
      ctx.beginPath();
      ctx.arc(cx, cy, r, a, b);
      ctx.stroke();
    }
    if (chosen) {
      ctx.save();
      ctx.strokeStyle = "#19735a";
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, r + 7, a, b);
      ctx.stroke();
      ctx.restore();
    }
    const name = angleLabel(m);
    let d = Math.min(185, Math.max(r + 24, 21 / Math.sin((m.sweep * rad) / 2)) + 5 * name.length);
    if (m.angleLink && parent && name) {
      const vertices = endpoints(parent);
      const i = m.angleLink.corner, n = vertices.length;
      if (i < n) {
        const length = Math.min(distance(vertices[i], vertices[(i + 1) % n]),
          distance(vertices[i], vertices[(i + n - 1) % n]));
        ctx.font = "600 19px system-ui, sans-serif";
        const halfWidth = Math.min(135, ctx.measureText(name).width / 2) + (m.labelBox ? 7 : 2);
        const margin = Math.hypot(halfWidth, 12);
        const half = m.sweep * rad / 2;
        d = Math.max(r + margin + 2, margin / Math.sin(half));
        // Each label has half of the adjacent sides to itself. Move it
        // outside when the two corner labels would meet inside the shape.
        if (d * Math.cos(half) + margin > length / 2) d = -margin - 5;
      }
    }
    label(ctx, name, cx + d * Math.cos(mid), cy + d * Math.sin(mid), m);
  } else if (m.form === "point") {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 2 * Math.PI);
    ctx.fill();
    label(ctx, notes.name, cx + 18, cy - r - 16, m);
  } else if (segment(m) && m.square) {
    const i = Math.abs(m.square) - 1,
      [x, y] = points[i],
      [u, v] = points[1 - i];
    square(
      ctx,
      points[i],
      Math.atan2(v - y, u - x),
      Math.sign(m.square),
      Math.min(23, Math.hypot(u - x, v - y) * 0.35),
    );
  }
  if (!marker(m)) label(ctx, notes.name, cx, cy, m);
  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i],
      [u, v] = points[(i + 1) % points.length];
    const out = Math.atan2(y - cy, x - cx);
    label(ctx, notes["p" + i], x + 21 * Math.cos(out), y + 21 * Math.sin(out), m);
    const normal = Math.atan2(v - y, u - x) - Math.PI / 2;
    const mx = (x + u) / 2,
      my = (y + v) / 2;
    const side = (mx - cx) * Math.cos(normal) + (my - cy) * Math.sin(normal) < -0.01 ? -1 : 1;
    const caption = notes["v" + i];
    const offset = caption
      ? Math.min(120, 21 + 4 * (caption.length - 1) * Math.abs(Math.cos(normal)))
      : 0;
    label(
      ctx,
      caption,
      mx + side * offset * Math.cos(normal),
      my + side * offset * Math.sin(normal),
      m,
    );
    if (chosen && (segment(m) || m.form === "point")) {
      ctx.beginPath();
      ctx.strokeStyle = "#19735a";
      ctx.lineWidth = 2;
      ctx.arc(x, y, marker(m) ? r + 5 : 7, 0, Math.PI * 2);
      if (segment(m)) {
        ctx.fillStyle = "white";
        ctx.fill();
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}
