import { drawMath, fixedTerms, grid, layoutMath } from "./kafe-regning.js?v=regn4";
import { el } from "./view.js";
import { laserLifetime, markHistory, maxMarks, visibleMarks } from "./kafe-ink.js?v=regn4";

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
  return drawBoardLayers(ctx, img, [{ drawings: marks }], id, time);
}

function laserPoint(ctx, mark, time, w, h) {
  const x = (mark.x * w) / 1000,
    y = (mark.y * h) / 1000;
  const radius = Math.max(5, h * 0.016);
  ctx.save();
  ctx.globalAlpha = Math.min(1, (mark.t + laserLifetime - time) / 0.55);
  const halo = ctx.createRadialGradient(x, y, 0, x, y, radius * 2.5);
  halo.addColorStop(0, "rgba(255,40,68,0.9)");
  halo.addColorStop(0.4, "rgba(255,40,68,0.55)");
  halo.addColorStop(1, "rgba(255,40,68,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(x - radius * 2.5, y - radius * 2.5, radius * 5, radius * 5);
  ctx.beginPath();
  ctx.arc(x, y, radius * 0.65, 0, Math.PI * 2);
  ctx.fillStyle = "#ff244a";
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, radius * 0.23);
  ctx.strokeStyle = "#fff";
  ctx.stroke();
  ctx.restore();
}

export function drawBoardLayers(ctx, img, layers, id, time, overlay) {
  const { width: w, height: h } = ctx.canvas;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  if (img) contain(ctx, img, 0, 0, w, h);
  else if (id === "math-draft") grid(ctx);
  const visible = layers
    .flatMap(({ drawings, tools }) => visibleMarks(drawings, id, time, tools))
    .sort((a, b) => a.t - b.t);
  const lasers = [];
  const layout = visible.some(m => m.kind === "math") ? layoutMath(ctx, visible) : visible;
  const draft = overlay?.(visible, layout);
  for (const m of draft?.layout ?? layout) {
    if (m.kind === "laser") {
      lasers.push(m);
      continue;
    }
    if (m.kind === "math") {
      drawMath(ctx, m);
      continue;
    }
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
  draft?.outline?.();
  for (const m of lasers) laserPoint(ctx, m, time, w, h);
  return lasers.length > 0;
}
export function makeBoard(container, tools, { time, onMark, status, mathEditor, draft }) {
  const canvas = el("canvas"),
    ctx = canvas.getContext("2d"),
    pen = el("button", "", "Penn"),
    textTool = el("button", "", "Tekst"),
    laser = el("button", "", "Laserpeker"),
    undo = el("button", "", "Angre"),
    redo = el("button", "", "Gjør om"),
    input = el("input"),
    color = el("input"),
    hint = el("span", "board-help"),
    peerChoices = el("fieldset", "board-peers"),
    peerNames = el("div", "board-peer-names");
  canvas.width = mathEditor ? 1440 : 960;
  canvas.height = mathEditor ? 810 : 540;
  canvas.setAttribute("aria-label", "Tavle for tegning og tekst");
  input.placeholder = "Skriv tekst og trykk på tavlen";
  input.maxLength = 120;
  input.setAttribute("aria-label", "Tekst til tavlen");
  color.type = "color";
  color.value = "#284da2";
  color.setAttribute("aria-label", "Farge");
  for (const b of [pen, textTool, laser, undo]) b.type = "button";
  redo.type = "button";
  redo.hidden = true;
  peerChoices.hidden = true;
  peerChoices.append(el("legend", "", "Vis tavlebidrag fra"), peerNames);
  container.replaceChildren(canvas);
  tools.replaceChildren(
    pen,
    textTool,
    laser,
    color,
    undo,
    redo,
    input,
    hint,
    peerChoices,
  );
  const marks = [],
    muted = new Set(),
    controls = new Map();
  let image = null,
    picture,
    mode,
    stroke,
    pointer,
    peers = [],
    animation,
    wakeup,
    active = false;
  if (draft) {
    marks.push(...draft);
    laser.hidden = true;
  }
  const math = mathEditor?.({
    ctx, tools, color, hint, setMode, paint,
    mine: mark => marks.includes(mark),
    undo: () => undo.click(), redo: () => redo.click(),
    add: mark => add({ ...mark, image, t: time() }),
    async capture() {
      const source = picture;
      if (source) await source.decode();
      if (source !== picture) return;
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      const layers = peers.filter(p => !muted.has(p.id));
      drawBoardLayers(copy.getContext("2d"), picture, [...layers, { drawings: marks }], image, time());
      return new Promise(resolve => copy.toBlob(resolve, "image/png"));
    },
  });
  math?.select(null, null);
  color.oninput = paint;
  function paint() {
    cancelAnimationFrame(animation);
    clearTimeout(wakeup);
    const now = active ? time() : Infinity;
    if (!redo.hidden) {
      const history = markHistory(marks, image, now);
      undo.disabled = !active || math.editing() || !history.past.length;
      redo.disabled = !active || math.editing() || !history.future.length;
    }
    const layers = peers.filter((p) => !muted.has(p.id));
    layers.push({ drawings: stroke ? [...marks, stroke] : marks });
    const glowing = drawBoardLayers(ctx, picture, layers, image, now, active ? math?.preview : null);
    if (glowing && active) animation = requestAnimationFrame(paint);
    else if (active) {
      // A peer's clock can be slightly ahead of this browser.
      const next = Math.min(
        ...layers.map(
          (layer) =>
            layer.drawings?.find((m) => m.t > now && m.image === image)?.t ??
            Infinity,
        ),
      );
      if (Number.isFinite(next))
        wakeup = setTimeout(
          paint,
          Math.min(60000, Math.max(16, (next - now) * 1000)),
        );
    }
  }
  function setPeers(next) {
    peers = next;
    for (const [id, control] of controls) {
      if (!peers.some((p) => p.id === id)) {
        control.label.remove();
        controls.delete(id);
      }
    }
    for (const p of peers) {
      let control = controls.get(p.id);
      if (!control) {
        const label = el("label"),
          check = el("input"),
          name = el("span");
        check.type = "checkbox";
        check.checked = !muted.has(p.id);
        check.onchange = () => {
          if (check.checked) muted.delete(p.id);
          else muted.add(p.id);
          paint();
        };
        label.append(check, name);
        peerNames.append(label);
        control = { label, name };
        controls.set(p.id, control);
      }
      control.name.textContent = p.name;
    }
    peerChoices.hidden = !peers.length;
    paint();
  }
  function setMode(value) {
    mode = value;
    canvas.style.cursor = "";
    pen.setAttribute("aria-pressed", String(mode === "pen"));
    textTool.setAttribute("aria-pressed", String(mode === "text"));
    laser.setAttribute("aria-pressed", String(mode === "laser"));
    input.hidden = mode !== "text";
    color.hidden = mode === "laser";
    if (active)
      hint.textContent = {
        pen: "Dra for å tegne på tavlen.",
        text: "Skriv teksten og trykk der den skal stå.",
        laser: "Trykk der du vil peke. Lyspunktet forsvinner av seg selv.",
      }[mode];
    math?.switchMode(mode);
    if (mode === "text") input.focus();
  }
  function setActive(value) {
    active = value;
    tools.inert = !active;
    for (const b of [pen, textTool, laser, undo, input, color])
      b.disabled = !value;
    if (active) setMode(mode);
    else {
      math?.deactivate();
      hint.textContent = "Tavlen åpnes når opptaket starter.";
    }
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
      return false;
    }
    marks.push(mark);
    onMark(mark);
    paint();
    return true;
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
    if (mode === "math" || mode === "strike") {
      e.preventDefault();
      if (math.point(x, y, e.shiftKey)) canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (mode === "laser") {
      add({ kind: "laser", image, t, x, y });
      return;
    }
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
  canvas.ondblclick = (e) => {
    if (active && mode === "math") math.selectToken(...point(e));
  };
  canvas.onpointerleave = () => { if (mode === "strike") math.hover(); };
  canvas.onpointermove = (e) => {
    if (active && mode === "strike" && e.pointerType !== "touch") {
      math.hover(...point(e));
      return;
    }
    if (active && mode === "math") {
      const [x, y] = point(e);
      canvas.style.cursor = math.canEdit(x, y) ? "text" : "default";
      if (e.isPrimary && canvas.hasPointerCapture(e.pointerId)) math.drag(x, y);
      return;
    }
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
  laser.onclick = () => setMode("laser");
  undo.onclick = () => {
    if (markHistory(marks, image, Infinity).past.length)
      add({ kind: "undo", image, t: time() });
  };
  redo.onclick = () => {
    if (markHistory(marks, image, Infinity).future.length)
      add({ kind: "redo", image, t: time() });
  };
  setMode("pen");
  setActive(false);
  paint();
  return {
    setPeers,
    snapshot() {
      if (math && !math.finish()) throw Error("Fullfør regnestykket eller avbryt endringen før du lagrer.");
      drawBoard(ctx, picture, marks, image, Infinity);
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      copy.getContext("2d").drawImage(canvas, 0, 0);
      const visible = visibleMarks(marks, image, Infinity);
      paint();
      return { canvas: copy, marks: visible, terms: fixedTerms(ctx, visible) };
    },
    setImage(id, url, sheet) {
      end();
      const changed = image !== id;
      image = id;
      picture = url ? new Image() : null;
      if (picture) {
        picture.onload = paint;
        picture.src = url;
      }
      if (math) {
        math.select(id, sheet);
        redo.hidden = !sheet;
        undo.disabled = !active;
        tools.classList.toggle("math-tools", !!sheet);
        if (sheet && changed) setMode("math");
        else if (!sheet && (mode === "math" || mode === "strike")) setMode("pen");
        else setMode(mode);
      }
      paint();
    },
    start() {
      setActive(true);
      paint();
    },
    stop() {
      end();
      setActive(false);
      paint();
      hint.textContent = "Tavlen er avsluttet.";
    },
  };
}
