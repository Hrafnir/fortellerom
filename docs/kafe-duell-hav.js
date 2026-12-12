import { encode, xy } from "./kafe-duell-regler.js?v=kd34";

// The board occupies 10 units, with a one-unit margin beyond ±4 for axes.
const tile = 60,
  middle = 300;
const locationOf = (p) => {
  const [x, y] = xy(p);
  return [middle + x * tile, middle - y * tile];
};
export function pointerPoint(canvas, event) {
  const r = canvas.getBoundingClientRect();
  const x = Math.round(((event.clientX - r.left) * 10) / r.width - 5);
  const y = Math.round(5 - ((event.clientY - r.top) * 10) / r.height);
  return Math.abs(x) <= 4 && Math.abs(y) <= 4 ? encode(x, y) : null;
}
function line(c, pts, color, width = 2) {
  c.beginPath();
  pts.forEach(([x, y]) => c.lineTo(x, y));
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}
function form(c, path, fill, border, w = 1.5) {
  const shape = new Path2D(path);
  if (fill) {
    c.fillStyle = fill;
    c.fill(shape);
  }
  if (border) {
    c.lineWidth = w;
    c.strokeStyle = border;
    c.stroke(shape);
  }
}
function dot(c, x, y, r, fill, edge, w = 1.5, h = r) {
  c.beginPath();
  c.ellipse(x, y, r, h, 0, 0, 2 * Math.PI);
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  if (edge) {
    c.lineWidth = w;
    c.strokeStyle = edge;
    c.stroke();
  }
}
function label(c, s, x, y, color, size = 18) {
  c.font = "bold " + size + "px system-ui,sans-serif";
  c.fillStyle = color;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(s, x, y);
}
const ink = "#082c41",
  ivory = "#fff6db",
  sun = "#ffce62";
export function ship(c, i, x, y, k = 1) {
  c.save();
  c.translate(x, y);
  c.scale(k, k);
  const hull = ["#ed725b", "#16aa99", "#f4af37"][i];
  dot(c, 0, 13, 29, "#051d3f59", null, 1, 7);
  form(c, "M-25 11 Q-19 23 23 11 L28 7 L-24 5Z", "#65dace");
  if (i === 0) {
    line(
      c,
      [
        [-5, 5],
        [-5, -26],
      ],
      ivory,
      2.5,
    );
    form(c, "M-3 -24L18 -4L-3 -2Z", ivory, ink);
    form(c, "M-8 -19 L-8 -3 L-23 -3Z", sun, ink);
    form(c, "M-6 -27L-22 -24L-6 -20Z", hull, ink);
  } else {
    form(c, "M-16 2L-16 -12L-3 -12L-3 -19L8 -19L12 2Z", ivory, ink, 2);
    form(c, "M-5 -18L-5 -23L6 -23L6 -18Z", hull, ink);
    for (let n = 0; n < 3; n++) dot(c, -11 + n * 7, -6, 2.4, ink);
    if (i === 2) {
      line(
        c,
        [
          [14, -2],
          [14, -22],
        ],
        ivory,
        2.5,
      );
      form(c, "M14 -25L26 -20L14 -17Z", "#fc7952", ink);
      line(
        c,
        [
          [-14, -12],
          [-20, -21],
        ],
        ivory,
      );
    }
  }
  form(c, "M-26 -1L24 -3Q24 7 14 13L-18 13Z", hull, ink, 2.5);
  line(
    c,
    [
      [-23, 2],
      [20, 0],
    ],
    ivory,
    2,
  );
  for (let j = 0; j < 3; j++) dot(c, -8 + j * 8, 7, 2.2, ink);
  form(c, "M-31 12 Q-25 8 -16 13 T3 13 T22 13 Q26 15 31 11", null, "#d2f6ed", 2.7);
  c.restore();
}
function island(c, x, y, k) {
  c.save();
  c.translate(x, y);
  c.scale(k, k);
  dot(c, 0, 0, 61, "#46b6bd44", null, 1, 42);
  dot(c, 0, 0, 48, "#73d1ce", "#b4e4d4", 1.5, 33);
  dot(c, 0, 0, 42, "#efd696", null, 1, 27);
  for (const [u, v] of [
    [-22, 0],
    [12, 4],
    [-2, -8],
    [24, -5],
  ]) {
    dot(c, u, v, 12, "#126762");
    dot(c, u, v - 4, 11, "#349972");
    dot(c, u - 3, v - 7, 7, "#85c669");
  }
  c.restore();
}
function coast() {
  const layer = document.createElement("canvas");
  layer.width = layer.height = 1200;
  const c = layer.getContext("2d");
  c.scale(2, 2);
  c.lineJoin = "round";
  c.lineCap = "round";
  const sea = c.createLinearGradient(0, 0, 490, 560);
  sea.addColorStop(0, "#147789");
  sea.addColorStop(0.45, "#10536b");
  sea.addColorStop(1, "#103d5a");
  c.fillStyle = sea;
  c.fillRect(0, 0, 600, 600);
  for (let j = 0; j < 45; j++) {
    const x = (j * 317) % 600,
      y = (j * 101 + Math.sin(j * 3) * 120) % 600;
    const path = "M" + x + " " + y + "q6 5 12 0t12 0";
    form(c, path, null, "#bafdfa25", 1.5);
  }
  island(c, -6, 2, 0.93);
  island(c, 600, 579, 0.93);
  island(c, 551, 608, 0.4);
  island(c, 592, 5, 0.46);
  for (let i = 1; i <= 9; i++) {
    const t = i * tile;
    line(
      c,
      [
        [t, 33],
        [t, 567],
      ],
      "#b9ece943",
      1.4,
    );
    line(
      c,
      [
        [33, t],
        [567, t],
      ],
      "#b9ece943",
      1.4,
    );
    for (let j = 1; j <= 9; j++) dot(c, t, j * tile, 3.1, "#96d0d6");
  }
  const axis = "#d2fff6";
  line(
    c,
    [
      [28, 300],
      [572, 300],
    ],
    axis,
    2.8,
  );
  line(
    c,
    [
      [300, 572],
      [300, 28],
    ],
    axis,
    2.8,
  );
  line(
    c,
    [
      [565, 293],
      [573, 300],
      [565, 307],
    ],
    axis,
    3,
  );
  line(
    c,
    [
      [293, 35],
      [300, 27],
      [307, 35],
    ],
    axis,
    3,
  );
  label(c, "x", 583, 281, axis, 22);
  label(c, "y", 319, 20, axis, 22);
  for (let i = -4; i <= 4; i++) {
    const t = middle + i * tile;
    line(
      c,
      [
        [t, 295],
        [t, 305],
      ],
      axis,
    );
    line(
      c,
      [
        [295, t],
        [305, t],
      ],
      axis,
    );
    if (i === 0) continue;
    label(c, i, t, 322, "white", 18);
    label(c, -i, 276, t, "white", 18);
    // Repeated scales make the points on an axis legible under a ship.
    label(c, i, t, 585, "#e1fcf3c9", 16);
    label(c, -i, 17, t, "#e1fcf3c9", 16);
  }
  label(c, 0, 280, 321, ivory);
  return layer;
}
function crosshair(c, point, active) {
  const [x, y] = locationOf(point);
  const fill = active ? sun : "#cdfff7";
  c.save();
  c.setLineDash([5, 5]);
  line(
    c,
    [
      [middle, y],
      [x, y],
      [x, middle],
    ],
    fill,
    2,
  );
  c.setLineDash([]);
  dot(c, x, y, 18, "#ffe78a12", fill, 2.5);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    line(
      c,
      [
        [x + Math.cos(a) * 12, y + Math.sin(a) * 12],
        [x + Math.cos(a) * 24, y + Math.sin(a) * 24],
      ],
      fill,
      3,
    );
  }
  dot(c, x, y, 4, fill, ink);
  c.restore();
}
// Draw the reasoning after the shot, not the solution while aiming.
function explain(c, i, x, y, u, v) {
  c.save();
  c.setLineDash([6, 6]);
  if (i === 2) {
    line(
      c,
      [
        [x, y],
        [middle, middle],
        [u, v],
      ],
      sun,
      2.5,
    );
    const a = Math.atan2(y - middle, x - middle),
      r = 33;
    c.setLineDash([]);
    c.beginPath();
    c.arc(middle, middle, r, a, a - Math.PI / 2, true);
    c.strokeStyle = sun;
    c.lineWidth = 3;
    c.stroke();
    c.translate(middle, middle);
    c.rotate(a - Math.PI / 2);
    form(c, "M33 -3 L28 6 L38 6Z", sun);
  } else {
    const path =
      i === 0
        ? [
            [x, y],
            [u, v],
          ]
        : [
            [x, y],
            [u, y],
            [u, v],
          ];
    line(c, path, sun, 2.5);
    c.setLineDash([]);
    dot(c, ...(i === 0 ? [middle, y] : [u, y]), 4, sun);
  }
  c.restore();
}
function splash(c, p, t, hit) {
  const [x, y] = locationOf(p);
  c.save();
  c.translate(x, y);
  if (t < 0.41) {
    const f = t / 0.41;
    dot(c, 0, 3, 8 + f * 7, "#000f2470", null, 0, 3 + 2 * f);
    c.translate(70 * (f - 1), -148 * (1 - f * f));
    c.rotate(0.33 - f * 0.7);
    form(c, "M-4 -10L-10 -22L0 -18L10 -22L4 -10Z", sun, ink, 2);
    dot(c, 0, 0, 13, "#44d4f3", ivory, 2, 15);
    dot(c, -4, -6, 3.4, "#d8faf8");
  } else {
    const f = (t - 0.41) / 0.59;
    const r = 1 - (1 - f) ** 3;
    dot(c, 0, 0, 50 * r, null, "rgba(199,255,243," + (1 - f) + ")", 3, 19 * r);
    if (hit) {
      c.globalAlpha = 1 - f * f;
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 50);
      g.addColorStop(0, "#fffaad");
      g.addColorStop(0.52, "#ff9f35");
      g.addColorStop(1, "#f44336");
      for (let i = 0; i < 10; i++) {
        const a = i * 2.4;
        dot(
          c,
          Math.cos(a) * 22 * r,
          Math.sin(a) * 19 * r - f * 14,
          Math.max(0, 26 * Math.sin(f * Math.PI)),
          g,
        );
      }
    }
    c.globalAlpha = 1 - f * f;
    for (let i = 0; i < 21; i++) {
      const a = i * 2.4;
      const speed = 45 + (i % 6) * 12;
      const dx = Math.cos(a) * speed * f,
        dy = -(80 + speed * 0.7 - Math.sin(a) * 40) * f + 174 * f * f;
      dot(
        c,
        dx,
        dy,
        (1 - f) * (4 + (i % 4)),
        hit ? [ivory, sun, "#fc682d"][i % 3] : ["#a2ffef", "#46d7ed", ivory][i % 3],
      );
    }
  }
  c.restore();
}
export function chart(canvas) {
  canvas.width = canvas.height = 1200;
  const map = coast();
  const c = canvas.getContext("2d");
  c.scale(2, 2);
  c.lineJoin = "round";
  c.lineCap = "round";
  return ({ setup, fleet, index, start, shots, target, selection, effect, done, hover }) => {
    c.drawImage(map, 0, 0, 600, 600);
    if (setup) {
      fleet.forEach((p, i) => {
        const [x, y] = locationOf(p);
        if (index === i) dot(c, x, y, 33, "#ffec891f", sun, 2.7);
        ship(c, i, x, y, 0.93);
      });
    } else {
      const [x, y] = locationOf(start);
      if (done && !effect) {
        const [u, v] = locationOf(target);
        explain(c, index, x, y, u, v);
        dot(c, u, v, 32, "#ffe6ab2d", sun, 2);
        ship(c, index, u, v, 0.91);
      }
      if (effect?.hit && effect.t > 0.18) {
        const [u, v] = locationOf(target);
        c.save();
        c.globalAlpha = Math.min(1, (effect.t - 0.18) * 5);
        ship(c, index, u, v + 12 * (1 - c.globalAlpha), 0.91);
        c.restore();
      }
      for (const p of shots) {
        if (p === target) continue;
        const [a, b] = locationOf(p);
        dot(c, a, b, 10, "#0f354b");
        line(
          c,
          [
            [a - 4, b - 4],
            [a + 4, b + 4],
          ],
          "#ffac88",
          3,
        );
        line(
          c,
          [
            [a - 4, b + 4],
            [a + 4, b - 4],
          ],
          "#ffac88",
          3,
        );
      }
      dot(c, x, y, 15, "#9bfff0", ink, 2);
      label(c, "A", x, y, ink, 18);
    }
    if (hover != null && !effect && hover !== selection) crosshair(c, hover, false);
    if (selection != null && !effect && !done) crosshair(c, selection, true);
    if (effect) splash(c, effect.p, effect.t, effect.hit);
  };
}
