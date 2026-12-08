import { el } from "./view.js";
import { maxMarks, visibleMarks } from "./kafe-ink.js";

export function contain(ctx, img, x, y, w, h) {
  const iw = img.videoWidth || img.naturalWidth,
    ih = img.videoHeight || img.naturalHeight;
  if (!iw || !ih) return;
  const ratio = Math.min(w / iw, h / ih);
  ctx.drawImage(
    img,
    x + (w - iw * ratio) / 2,
    y + (h - ih * ratio) / 2,
    iw * ratio,
    ih * ratio,
  );
}
export function drawBoard(ctx, img, marks, id, time) {
  const { width: w, height: h } = ctx.canvas;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  if (img) contain(ctx, img, 0, 0, w, h);
  for (const m of visibleMarks(marks, id, time)) {
    ctx.fillStyle = ctx.strokeStyle = m.color;
    if (m.kind === "text") {
      ctx.font = "600 " + Math.round(h * 0.047) + "px system-ui, sans-serif";
      ctx.textBaseline = "top";
      const x = Math.min(
        w * 0.98 - Math.min(w * 0.96, ctx.measureText(m.text).width),
        (m.x * w) / 1000,
      );
      const y = Math.min(h * 0.94, (m.y * h) / 1000);
      ctx.lineWidth = Math.max(2, w * 0.003);
      ctx.strokeStyle = "#fff";
      ctx.strokeText(m.text, x, y, w * 0.96);
      ctx.fillText(m.text, x, y, w * 0.96);
      continue;
    }
    ctx.lineWidth = w * 0.004;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath();
    for (const [i, [px, py, ms]] of m.points.entries()) {
      if (m.t + ms / 1000 > time + 0.0001) break;
      const x = (px * w) / 1000,
        y = (py * h) / 1000;
      if (!i) {
        ctx.moveTo(x - 0.1, y);
        ctx.lineTo(x, y);
      } else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}
export function makeBoard(container, tools, { time, onMark, status }) {
  const canvas = el("canvas"),
    ctx = canvas.getContext("2d"),
    pen = el("button", "", "Penn"),
    textTool = el("button", "", "Tekst"),
    undo = el("button", "", "Angre"),
    input = el("input"),
    color = el("input"),
    hint = el("span", "board-help");
  canvas.width = 960;
  canvas.height = 540;
  canvas.setAttribute("aria-label", "Tavle for tegning og tekst");
  input.placeholder = "Skriv tekst og trykk på tavlen";
  input.maxLength = 120;
  input.setAttribute("aria-label", "Tekst til tavlen");
  color.type = "color";
  color.value = "#284da2";
  color.setAttribute("aria-label", "Farge");
  for (const b of [pen, textTool, undo]) b.type = "button";
  container.replaceChildren(canvas);
  tools.replaceChildren(pen, textTool, color, undo, input, hint);
  const marks = [];
  let image = null,
    picture,
    mode,
    stroke,
    pointer,
    active = false;
  function paint() {
    drawBoard(
      ctx,
      picture,
      stroke ? [...marks, stroke] : marks,
      image,
      Infinity,
    );
  }
  function setMode(value) {
    mode = value;
    pen.setAttribute("aria-pressed", String(mode === "pen"));
    textTool.setAttribute("aria-pressed", String(mode === "text"));
    input.hidden = mode !== "text";
    if (mode === "text") input.focus();
  }
  function setActive(value) {
    active = value;
    for (const b of [pen, textTool, undo, input, color]) b.disabled = !value;
    hint.textContent = active
      ? "Dra for å tegne. Velg Tekst for å skrive på tavlen."
      : "Tavlen åpnes når opptaket starter.";
  }
  function point(e) {
    const r = canvas.getBoundingClientRect();
    const pos = (v, size) =>
      Math.round(Math.min(1, Math.max(0, v / size)) * 1000);
    return [pos(e.clientX - r.left, r.width), pos(e.clientY - r.top, r.height)];
  }
  function add(mark) {
    if (marks.length >= maxMarks) {
      status("Tavlen er full for denne økten.");
      return;
    }
    marks.push(mark);
    onMark(mark);
    paint();
  }
  function end() {
    if (!stroke) return;
    const mark = stroke;
    stroke = null;
    pointer = null;
    add(mark);
  }
  canvas.onpointerdown = (e) => {
    if (!active || !e.isPrimary || e.button !== 0 || stroke) return;
    const [x, y] = point(e),
      t = time();
    if (mode === "text") {
      if (!input.value.trim()) {
        input.focus();
        return;
      }
      add({
        kind: "text",
        image,
        t,
        x,
        y,
        color: color.value,
        text: input.value.trim(),
      });
      input.value = "";
      return;
    }
    stroke = { kind: "pen", image, t, color: color.value, points: [[x, y, 0]] };
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
    paint();
  };
  canvas.onpointermove = (e) => {
    if (!stroke || pointer !== e.pointerId) return;
    const [x, y] = point(e),
      last = stroke.points.at(-1);
    if (Math.abs(x - last[0]) + Math.abs(y - last[1]) < 3) return;
    if (stroke.points.length >= 96)
      stroke.points = stroke.points.filter((_, i) => i % 2 === 0);
    stroke.points.push([
      x,
      y,
      Math.max(last[2], Math.round((time() - stroke.t) * 1000)),
    ]);
    paint();
  };
  canvas.onlostpointercapture =
    canvas.onpointercancel =
    canvas.onpointerup =
      end;
  pen.onclick = () => setMode("pen");
  textTool.onclick = () => setMode("text");
  undo.onclick = () => {
    if (visibleMarks(marks, image, Infinity).length)
      add({ kind: "undo", image, t: time() });
  };
  setMode("pen");
  setActive(false);
  paint();
  return {
    setImage(id, url) {
      end();
      image = id;
      picture = url ? new Image() : null;
      if (picture) {
        picture.onload = paint;
        picture.src = url;
      }
      paint();
    },
    start() {
      setActive(true);
    },
    stop() {
      end();
      setActive(false);
      hint.textContent = "Tavlen er avsluttet.";
    },
  };
}
