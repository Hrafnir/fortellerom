import { slotRect, tray } from "./kafe-kort.js?v=kd34";

export const example = {
  mode: "cafe",
  title: "En el café",
  words: ["el pan", "la manzana", "el café", "el agua", "el helado", "el zumo"],
  background: "",
  images: 0,
  count: 6,
};
export const cafeTask =
  "Dere er på kafé i Spania. Bytt på å flytte ordene til riktig bilde. Spør «¿Dónde está …?» og forklar valget på spansk før dere flytter neste kort.";

function box(ctx, x, y, w, h, r, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}
function text(ctx, s, x, y, size, width, color = "#193f37") {
  ctx.fillStyle = color;
  ctx.font = "bold " + size + "px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(s, x, y, width);
}
function fit(ctx, img, x, y, w, h) {
  if (!img) return;
  const k = Math.min(w / img.width, h / img.height);
  ctx.drawImage(
    img,
    x + (w - img.width * k) / 2,
    y + (h - img.height * k) / 2,
    img.width * k,
    img.height * k,
  );
}

// Six original café illustrations with equally sized, ungraded drop spaces.
function cafe(ctx) {
  ctx.fillStyle = "#fff7e9";
  ctx.fillRect(0, 0, 1008, 810);
  for (let i = 0; i < 18; i++) box(ctx, i * 56, -16, 56, 55, 15, i % 2 ? "#fae2b4" : "#db633d");
  text(ctx, "En el café", 504, 81, 47, 900);
  const white = "#fffdfa",
    green = "#256956",
    red = "#da4b36",
    dark = "#723824";
  function oval(x, y, a, b, color, ang = 0) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, a, b, ang, 0, Math.PI * 2);
    ctx.fill();
  }
  function shape(path, color) {
    ctx.fillStyle = color;
    ctx.fill(new Path2D(path));
  }
  for (let i = 0; i < 6; i++) {
    const x = 182 + (i % 3) * 322,
      y = 233 + Math.floor(i / 3) * 337;
    ctx.save();
    ctx.translate(x, y);
    box(ctx, -151, -112, 302, 318, 24, white);
    oval(0, 72, 86, 12, "#ead8be");
    if (i === 0) {
      shape("M-46 -12 L0 80 L46 -12Z", "#c17036");
      shape("M-43 -12 L0 80 L23 -12Z", "#eea953");
      oval(-25, -25, 38, 37, "#ec8880");
      oval(25, -25, 38, 37, "#acd5b7");
      oval(0, -63, 36, 35, "#ffc758");
      oval(-12, -77, 11, 6, "#fff3ca", -0.55);
      box(ctx, -48, -7, 96, 12, 6, "#9c532f");
    } else if (i === 1) {
      box(ctx, 22, -62, 51, 136, 13, "#87d0dc");
      box(ctx, 34, -88, 27, 40, 6, "#87d0dc");
      box(ctx, 31, -93, 33, 13, 3, "#236291");
      box(ctx, 29, -44, 36, 60, 6, "#edffff");
      oval(47, -13, 10, 15, "#5db1c9");
      shape("M-81 -33 H12 L0 75 H-68Z", "#88cfe1");
      shape("M-73 -26 H4 L-6 65 H-62Z", "#e3f6fd");
      shape("M-69 0 Q-39 14 0 0 L-7 65 H-61Z", "#60b8df");
      box(ctx, -59, -18, 7, 67, 3, white);
    } else if (i === 2) {
      oval(0, 19, 41, 60, "#ffb13b");
      oval(0, 8, 45, 46, "#ffa32e");
      shape("M-60 -63 H60 L52 71 H-51Z", "#fbd2a0");
      shape("M-50 -37 H50 L44 65 H-43Z", "#f89616");
      shape("M14 41 L30 -87 L79 -102 L82 -93 L40 -79 L23 41Z", green);
      box(ctx, -38, -27, 8, 77, 3, "#ffe691");
      oval(-54, -42, 37, 37, "#ea8727");
      oval(-54, -42, 31, 31, "#ffefbb");
      oval(-54, -42, 26, 26, "#ffaf2b");
      shape("M-55 -70 H-52 V-15 H-55Z M-81 -44 H-27 V-41 H-81Z", "#ffefbb");
    } else if (i === 3) {
      oval(0, 58, 109, 25, "#f0cfac");
      ctx.save();
      ctx.rotate(-0.35);
      oval(0, 4, 116, 51, "#b15f2c");
      oval(0, -4, 112, 47, "#e59945");
      for (const d of [-56, 0, 56]) {
        oval(d, -13, 12, 33, "#ad5529", -0.46);
        oval(d - 5, -17, 10, 32, "#ffcf86", -0.46);
      }
      ctx.restore();
    } else if (i === 4) {
      oval(0, 60, 109, 20, green);
      oval(0, 55, 99, 16, "#80bbab");
      oval(63, 1, 39, 33, green);
      oval(63, 1, 25, 20, white);
      shape("M-78 -42 L-67 16 Q-60 63 -8 62 H6 Q49 58 58 17 L67 -42Z", green);
      oval(-6, -42, 73, 22, "#96cfbf");
      oval(-6, -42, 65, 16, dark);
      oval(-4, -42, 47, 10, "#bc794b", 0.08);
      shape(
        "M-39 -68 Q-23 -85 -32 -102 Q-3 -88 -39 -68 M3 -68 Q22 -81 11 -100 Q44 -84 3 -68",
        "#d9ac81",
      );
    } else {
      oval(-22, 10, 51, 71, red, -0.33);
      oval(23, 10, 51, 71, "#ec5b41", 0.33);
      shape("M-6 -37 Q-6 -77 19 -94 L30 -88 Q3 -71 4 -37Z", dark);
      oval(-26, -72, 35, 14, green, 0.53);
      oval(-45, -12, 11, 23, "#ffab83", 0.55);
    }
    ctx.lineWidth = 2;
    ctx.setLineDash([9, 7]);
    ctx.strokeStyle = "#cfad7c";
    ctx.beginPath();
    ctx.roundRect(-132, 96, 264, 102, 16);
    ctx.stroke();
    ctx.restore();
  }
}

export function placementCanvas(data, photo, images = []) {
  const canvas = document.createElement("canvas");
  canvas.width = 1440;
  canvas.height = 810;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fcfaf4";
  ctx.fillRect(0, 0, 1440, 810);
  if (data.mode === "cafe") cafe(ctx);
  else if (data.mode === "photo") fit(ctx, photo, 0, 0, 1008, 810);
  else {
    const groups = data.background
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    text(ctx, data.title, 504, 55, 39, 930);
    const cols = groups.length > 1 ? 2 : 1,
      rows = Math.ceil(groups.length / cols);
    const w = 970 / cols,
      h = 690 / Math.max(1, rows);
    groups.forEach((g, i) => {
      const x = 19 + (i % cols) * w,
        y = 94 + Math.floor(i / cols) * h;
      box(ctx, x + 7, y, w - 14, h - 14, 18, ["#faedd3", "#dfeef7", "#e1eee0", "#fbe2dc"][i % 4]);
      text(ctx, g, x + w / 2, y + 36, 30, w - 44);
    });
  }
  ctx.fillStyle = tray;
  ctx.fillRect(1008, 0, 432, 810);
  text(ctx, "Flytt kortene", 1224, 42, 28, 390);
  for (let i = 0; i < data.count; i++) {
    const r = slotRect(data.count, i),
      x = r.x * 1.44,
      y = r.y * 0.81,
      w = r.w * 1.44,
      h = r.h * 0.81;
    box(ctx, x + 3, y + 4, w - 6, h - 6, 12, "#abc9bb");
    box(ctx, x + 3, y + 1, w - 6, h - 7, 12, "#ffffff");
    if (i < data.words.length) {
      const value = data.words[i];
      const lines =
        value === "Bukspyttkjertel"
          ? ["Bukspytt-", "kjertel"]
          : value.length > 13 && value.includes(" ")
            ? splitLabel(value)
            : [value];
      lines.forEach((s, j) =>
        text(
          ctx,
          s,
          x + w / 2,
          y + h / 2 - 2 + (j - (lines.length - 1) / 2) * 29,
          lines.length > 1 ? 25 : 30,
          w - 24,
        ),
      );
    } else fit(ctx, images[i - data.words.length], x + 11, y + 7, w - 22, h - 17);
  }
  return canvas;
}
function splitLabel(value) {
  const words = value.split(" ");
  let n = 1;
  while (n < words.length - 1 && words.slice(0, n).join(" ").length < value.length / 2 - 3) n++;
  return [words.slice(0, n).join(" "), words.slice(n).join(" ")];
}
