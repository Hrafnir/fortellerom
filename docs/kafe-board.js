import { home, viewAt, clampView, placed, inView, sourceOf } from "./kafe-plan.js?v=kd34";
import { boardNavigator } from "./kafe-navigasjon.js?v=kd43";
import { paintCards } from "./kafe-kort.js?v=kd34";
import { cardEditor } from "./kafe-kortverktoy.js?v=kd34";
import { boardView } from "./kafe-tavlevisning.js?v=kd43";
import { boardShortcuts } from "./kafe-tavlesnarvei.js?v=kd33";
import { drawMath, fixedTerms, grid, layoutMath, makeFormula } from "./kafe-regning.js?v=kd49";
import { sharedMath } from "./kafe-fellesregning.js?v=kd49";
import { drawObject, drawConnections } from "./kafe-objekt.js?v=kd39";
import { objectEditor } from "./kafe-objektverktoy.js?v=kd39";
import { el } from "./view.js";
import { laserLifetime, markHistory, maxMarks, validMark, visibleMarks } from "./kafe-ink.js?v=kd49";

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
export function drawBoard(ctx, img, marks, id, time, view = viewAt(marks,id,time)) {
  return drawBoardLayers(ctx, img, [{ drawings: marks }], id, time, null, view);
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

// Previews stay separate from recordings and strike targets. A pupil can
// explicitly pick up a draft in the maths editor before it is committed.
function drawWriting(ctx, entry) {
  if (entry.kind !== "math") {
    drawObject(ctx, entry);
    return;
  }
  const { text, x, y, color } = entry;
  if (!text.trim()) return;
  try {
    const formula = makeFormula(ctx, [], {
      text, left: sourceOf(entry).x, row: y, color, preview: true, squared: entry.squared,
    });
    formula.x = x;
    for (const cell of layoutMath(ctx, [formula])) drawMath(ctx, cell);
  } catch {
    // While typing, even an unmatched closing bracket should be visible.
    ctx.save();
    ctx.fillStyle = color;
    ctx.textBaseline = "middle";
    ctx.font = "500 " + ctx.canvas.height * .05 + "px system-ui";
    const available = Math.max(160, 1000 - sourceOf(entry).x);
    ctx.fillText(text, x * ctx.canvas.width / 1000, y * ctx.canvas.height / 1000,
      available * ctx.canvas.width / 1000);
    ctx.restore();
  }
}

export function drawBoardLayers(ctx, img, layers, id, time, overlay, view = home) {
  const { width: w, height: h } = ctx.canvas;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  if(img?.kafeBackdrop) {
    drawBoard(ctx,null,img.kafeBackdrop,"math-draft",Infinity,view);
  } else {
    if (id === "math-draft" || /^regne-/.test(id) || img?.kafeSheet) grid(ctx,view);
    if(img) contain(ctx, img, -view.x*w/1000, -view.y*h/1000, w, h);
  }
  const previews = [], replaced = new Set(), parents = new Map();
  const marks = layers
    .flatMap(({ drawings, tools, writing, transforming }) => {
      const layer = visibleMarks(drawings, id, time, tools, transforming ?? (overlay && writing?.image === id ? writing : null)).map(m=>inView(m,view));
      if(writing) writing=inView(writing,view);
      const show = overlay && writing && writing.image === id && tools?.[writing.kind] !== false;
      if (show) {
        previews.push(writing);
        // Text and shape IDs are scoped to their author. Formula IDs
        // are shared, so their overlays are resolved across layers below.
        const old = writing.object && layer.find(m => m.kind === writing.kind && m.object === writing.object);
        if (old) replaced.add(old);
      }
      for (const angle of layer) {
        if (!angle.angleLink) continue;
        const id = angle.angleLink.shapeId;
        const preview = transforming ?? (show && writing);
        const parent = preview?.object === id ? preview : layer.find(m => m.object === id);
        if (parent) parents.set(angle, parent);
      }
      if (layer.some(m => m.parent) || (show && writing.parent))
        drawConnections(ctx, show && writing.kind === "text"
          ? [...layer.filter(m => !replaced.has(m)), writing] : layer);
      return layer;
    })
    .sort((a, b) => a.t - b.t);
  const lasers = [];
  const hasMath = marks.some(m => m.kind === "math");
  const { visible, live, latest } = hasMath || previews.some(m => m.kind === "math")
    ? sharedMath(marks, previews) : { visible: marks, live: previews };
  const layout = hasMath ? layoutMath(ctx, visible) : visible;
  const draft = overlay?.(visible, layout, live);
  // Never paint two cursors' versions of one line on top of each other.
  // Prefer the local edit while typing, then one preview per equation.
  const writing = new Map();
  for (const entry of live) {
    if (entry.kind !== "math" || !entry.formula || entry.formula === draft?.editingFormula) continue;
    const shown = writing.get(entry.formula);
    if (!shown || shown.takenFrom !== entry.mathKey) writing.set(entry.formula, entry);
    const previous = latest?.get(entry.formula);
    if (previous) replaced.add(previous);
  }
  const moving = live.filter(m => m.card);
  if (draft?.card) moving.push(draft.card);
  paintCards(ctx, img, visible, moving,view);
  for (const m of draft?.layout ?? layout) {
    if (m.card) continue;
    if (replaced.has(m.group ?? m)) continue;
    if (m.kind === "laser") {
      lasers.push(m);
      continue;
    }
    if (m.object) { drawObject(ctx, m, false, parents.get(m)); continue; }
    if (m.kind === "math") {
      drawMath(ctx, m);
      continue;
    }
    ctx.fillStyle = ctx.strokeStyle = m.color;
    if (m.kind === "text") {
      ctx.font = "600 " + Math.round(h * 0.047) + "px system-ui, sans-serif";
      ctx.textBaseline = "top";
      // Old recordings wrapped text at the edge of the original frame.
      const original = sourceOf(m);
      const x = Math.min(
        w * 0.98 - Math.min(w * 0.96, ctx.measureText(m.text).width),
        (original.x * w) / 1000,
      ) + ((m.x - original.x) * w) / 1000;
      const y = Math.min(h * 0.94, (original.y * h) / 1000) + ((m.y - original.y) * h) / 1000;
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
  for (const entry of live) {
    if (entry.card || (entry.kind === "math" && entry.formula && writing.get(entry.formula) !== entry)) continue;
    drawWriting(ctx, entry);
  }
  draft?.outline?.();
  for (const m of lasers) laserPoint(ctx, m, time, w, h);
  return lasers.length > 0;
}
export function makeBoard(container, tools, { time, onMark, onWriting, onLaser, status, mathEditor, draft }) {
  const canvas = el("canvas"),
    ctx = canvas.getContext("2d"),
    pen = el("button", "", "Penn"),
    laser = el("button", "", "Laserpeker"),
    undo = el("button", "", "Angre"),
    redo = el("button", "", "Gjør om"),
    color = el("input"),
    hint = el("span", "board-help"),
    peerChoices = el("fieldset", "board-peers"),
    peerNames = el("div", "board-peer-names");
  canvas.width = mathEditor ? 1440 : 960;
  canvas.height = mathEditor ? 810 : 540;
  canvas.setAttribute("aria-label", "Tavle for tegning og tekst");
  color.type = "color";
  color.value = "#284da2";
  color.setAttribute("aria-label", "Farge");
  for (const b of [pen, laser, undo]) b.type = "button";
  redo.type = "button";
  redo.hidden = false;
  peerChoices.hidden = true;
  peerChoices.append(el("legend", "", "Vis tavlebidrag fra"), peerNames);
  if (onWriting) peerChoices.append(el("span", "board-help", "Gruppen ser det du skriver. Med «Regn» kan alle rette og fortsette på samme regnestykke."));
  container.replaceChildren(canvas);
  tools.replaceChildren(
    pen,
    laser,
    color,
    undo,
    redo,
    hint,
    peerChoices,
  );
  let marks = [], localPage = false, localLaser;
  const muted = new Set(),
    controls = new Map();
  let viewport = home, nav, backdrop;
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
  const objects = objectEditor({ canvas,tools,color,hint,before:laser,setMode,paint,
    viewport: () => viewport,
    liveWriting: !!onWriting,
    anchors: () => [...visibleMarks(marks, image, Infinity), ...peers.filter(p => !muted.has(p.id))
      .flatMap(p => visibleMarks(p.drawings, image, time()))].map(m=>inView(m,viewport)),
    mine:()=>visibleMarks(marks,image,Infinity).map(m=>inView(m,viewport)),
    record:m=>add({...m,image,t:time()}) });
  boardShortcuts(canvas, tools, undo, redo, objects.undoVertex);
  const math = mathEditor?.({
    ctx, tools, color, hint, setMode, paint,
    sharing: () => !!onWriting && !localPage,
    mine: mark => marks.includes(sourceOf(mark)),
    viewport: () => viewport,
    continueBelow: dy => remember({x:viewport.x,y:viewport.y+dy}),
    continueRight: dx => viewport.x + dx <= 10000000 && remember({x:viewport.x+dx,y:viewport.y}),
    undo: () => undo.click(), redo: () => redo.click(),
    add: mark => add({ ...mark, image, t: time() }),
    capture,
  });
  async function capture() {
    const source = picture;
    if (source) await source.decode();
    if (source !== picture) return;
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const layers = peers.filter(p => !muted.has(p.id));
    drawBoardLayers(copy.getContext("2d"), picture, [...layers, { drawings: marks }], image, time(), null, viewport);
    return new Promise(resolve => copy.toBlob(resolve, "image/png"));
  }
  const cards = cardEditor({ canvas, tools, hint, paint, setMode, viewport:()=>viewport,
    record: mark => add({ ...mark, image, t: time() }),
  });
  const view = mathEditor && boardView(container, tools);
  math?.select(null, null);
  color.oninput = paint;
  function remember(next,ms=0,follow=false) {
    const target=clampView(next);
    if(target.x===viewport.x && target.y===viewport.y) return true;
    if(marks.length>=maxMarks){status("Tavlen er full. Start en ny økt for å fortsette.");return false;}
    viewport=target;
    return add({kind:"view", ...target,ms,image,t:time(),...(follow ? {follow:true} : {})});
  }
  function prepareMove(){
    if(stroke || tools.inert) return false;
    finishClick();
    if(math && !math.finish()) return false;
    objects.finish();
    math?.resetPosition();
    return true;
  }
  const participants=()=>peers.filter(p=>!muted.has(p.id));
  nav=boardNavigator({canvas,tools,hint,
    mode:()=>mode,select:setMode,prepare:prepareMove,store:remember,
    read:()=>({view:viewport,marks,image,backdrop,active}),
    position:next=>{viewport=next;paint();}
  });
  function paint() {
    cancelAnimationFrame(animation);
    clearTimeout(wakeup);
    const now = active ? time() : Infinity;
    if (!redo.hidden) {
      const history = markHistory(marks, image, now);
      undo.disabled = !active || math?.editing() || !history.past.length;
      redo.disabled = !active || math?.editing() || !history.future.length;
    }
    const layers = peers.filter((p) => !muted.has(p.id));
    const transforming = active && objects.transforming();
    layers.push({ drawings: stroke ? [...marks, placed(stroke,viewport)] : marks,
      transforming: transforming && placed(transforming, viewport) });
    let writing;
    const glowing = drawBoardLayers(ctx, picture, layers, image, now, active ? (visible, layout, live) => {
      const formula = math?.preview(visible, layout, live);
      const card = cards.preview(visible);
      if (onWriting) writing = card ?? objects.writing() ?? formula?.writing;
      const local = objects.overlay(visible, layout, formula);
      if (formula?.editingFormula) return { ...local, editingFormula: formula.editingFormula };
      return card ? { ...local, card } : local;
    } : null,viewport);
    nav?.refresh();
    onWriting?.(writing ? placed({ ...writing, image },viewport) : null);
    for (const p of peers) {
      const { name } = controls.get(p.id);
      const typing = active && !muted.has(p.id) && p.writing?.image === image;
      const label = typing ? p.name + (p.writing.kind==="shape" ? " · flytter …" : " · skriver …") : p.name;
      if (name.textContent !== label) name.textContent = label;
    }
    if (localLaser) {
      const seconds = performance.now() / 1000;
      if (seconds < localLaser.t + laserLifetime && active)
        laserPoint(ctx, inView(localLaser, viewport), seconds, canvas.width, canvas.height);
      else localLaser = null;
    }
    if ((glowing || localLaser) && active) animation = requestAnimationFrame(paint);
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
          nav.track(participants());
          nav.areas(participants());
          paint();
        };
        label.append(check, name);
        peerNames.append(label);
        control = { label, name };
        controls.set(p.id, control);
      }
    }
    nav.track(participants());
    nav.areas(participants());
    peerChoices.hidden = !peers.length;
    paint();
  }
  function setMode(value) {
    cancelClick();
    objects.transition(value);
    mode = value;
    canvas.style.cursor = "";
    pen.setAttribute("aria-pressed", String(mode === "pen"));
    laser.setAttribute("aria-pressed", String(mode === "laser"));
    color.hidden = mode === "laser";
    if (active && ["pen","laser"].includes(mode))
      hint.textContent = {
        pen: "Dra for å tegne på tavlen.",
        laser: "Trykk der du vil peke. Lyspunktet forsvinner av seg selv.",
      }[mode];
    math?.switchMode(mode);
    cards.switchMode(mode);
    nav?.areas(participants());
    paint();
  }
  function setActive(value) {
    active = value;
    tools.inert = !active;
    for (const b of [pen, laser, undo, color])
      b.disabled = !value;
    if (active) setMode(mode);
    else {
      nav.refresh();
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
  function add(mark, keepOrigin=false) {
    if (marks.length >= maxMarks) {
      status("Tavlen er full for denne økten.");
      return false;
    }
    if(!keepOrigin) mark=placed(mark,viewport);
    // Never let a bad local edit invalidate the entire recording.
    if (!validMark(mark, [{id:mark.image}])) {
      status("Kunne ikke lagre endringen. Flytt tavlen så hele figuren vises og prøv igjen.");
      return false;
    }
    // Notebook pages are timeless. The studio keeps the real times and
    // offsets separately, so even a draft saved mid-take remains editable.
    const stored = localPage ? { ...mark, t: 0 } : mark;
    if (localPage && mark.kind === "pen")
      stored.points = mark.points.map(([x, y]) => [x, y, 0]);
    marks.push(stored);
    onMark(mark);
    if(mark.kind !== "view" && mark.kind !== "laser") nav?.areas(participants());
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
  function begin(e, x, y, released = false) {
    const t = time();
    if (released && mode === "cards") return;
    if (cards.point(x,y,e) || objects.point(x,y,e,released)) return;
    if (mode === "math" || mode === "strike") {
      e.preventDefault();
      if (math.point(x, y, e.shiftKey) && !released) canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (mode === "laser") {
      // A laser belongs to the lesson timeline, never the static notebook.
      if (localPage) {
        localLaser = placed({ kind: "laser", image, t: performance.now() / 1000, x, y }, viewport);
        onLaser?.({ ...localLaser, t });
        paint();
      } else add({ kind: "laser", image, t, x, y });
      return;
    }
    stroke = { kind: "pen", image, t, color: color.value, points: [[x, y, 0]] };
    pointer = e.pointerId;
    if (!released) canvas.setPointerCapture(pointer);
    paint();
  }
  // Wait for a possible second click only on an editable item in a
  // different tool. Nothing tentative is sent to the group or recorded.
  // Drags and clicks on empty space still start immediately.
  let pendingClick, selectedByDoubleClick;
  function cancelClick() {
    clearTimeout(pendingClick?.timer);
    pendingClick = null;
  }
  function finishClick() {
    const click = pendingClick;
    cancelClick();
    if (!click?.up || !active) return;
    begin(click.down, click.x, click.y, true);
    objects.end(click.up);
    end();
  }
  canvas.addEventListener("keydown", () => {
    if (mode === "shape" && pendingClick?.up) finishClick();
  }, true);
  function targetAt(x, y) {
    const obj = objects.pick(x,y);
    if (obj && mode !== "pick") return obj;
    if (!obj && mode !== "math" && math?.hasFormula(x,y)) return "math";
    if (!obj && mode !== "cards" && cards.find(x,y)) return "cards";
  }
  function selectAt({ target, x, y }) {
    view?.reveal();
    if (target === "math") {
      setMode("math");
      math.point(x, y, false);
      math.selectToken(x,y);
    } else {
      if (mode === "math" && !math.finish()) return;
      if (target === "cards") setMode("cards");
      else objects.selectObject(target);
    }
  }
  tools.addEventListener("pointerdown", finishClick, true);
  canvas.onpointerdown = (e) => {
    if (!active || !e.isPrimary || e.button !== 0 || stroke) return;
    if(nav.down(e)) return;
    selectedByDoubleClick = false;
    const prev = pendingClick;
    if (prev?.up && prev.down.pointerType === e.pointerType &&
        Math.hypot(e.clientX - prev.down.clientX, e.clientY - prev.down.clientY) < 9) {
      e.preventDefault();
      cancelClick();
      selectedByDoubleClick = true;
      selectAt(prev);
      return;
    }
    finishClick();
    const [x,y] = point(e);
    const target = targetAt(x,y);
    if (!target) return begin(e,x,y);
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    if (mode === "shape") canvas.focus({ preventScroll: true });
    pendingClick = { down: e, x, y, target };
  };
  canvas.ondblclick = (e) => {
    if (!active || mode==="hand" || selectedByDoubleClick) return;
    if (mode === "math") math.selectToken(...point(e));
    else objects.doubleClick(e);
  };
  canvas.onpointerleave = () => { if (mode === "strike") math.hover(); };
  canvas.onpointermove = (e) => {
    if (nav.move(e)) return;
    const click = pendingClick;
    if (click && !click.up && e.pointerId === click.down.pointerId) {
      if (Math.hypot(e.clientX - click.down.clientX, e.clientY - click.down.clientY) < 4) return;
      cancelClick();
      begin(click.down, click.x, click.y);
    }
    if (active && (cards.move(...point(e),e) || objects.move(...point(e),e))) return;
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
      (e) => {
        if(nav.end(e)) return;
        const click = pendingClick;
        if (click && click.down.pointerId === e.pointerId) {
          if (e.type === "pointerup") {
            click.up = e;
            click.timer = setTimeout(finishClick, 330);
          } else if (!click.up) cancelClick();
          return;
        }
        cards.end(e);
        objects.end(e);
        end();
      };
  pen.onclick = () => setMode("pen");
  laser.onclick = () => setMode("laser");
  undo.onclick = () => {
    finishClick();
    objects.finish();
    if (markHistory(marks, image, Infinity).past.length)
      add({ kind: "undo", image, t: time() });
  };
  redo.onclick = () => {
    finishClick();
    objects.finish();
    if (markHistory(marks, image, Infinity).future.length)
      add({ kind: "redo", image, t: time() });
  };
  setMode("pen");
  setActive(false);
  paint();
  return {
    setPeers,
    leaveFullscreen: () => view?.leave(),
    capture,
    finishPage() {
      nav.end();
      finishClick();
      end();
      objects.finish();
      if (math && !math.finish()) throw Error("Fullfør regnestykket eller avbryt med Esc først.");
    },
    // Copy only my visible, editable work. Other pupils retain their own visibility controls.
    copyMarks() {
      finishClick();
      objects.finish();
      if(math&&!math.finish())throw Error("Fullfør regnestykket først.");
      const items=visibleMarks(marks,image,Infinity).filter(m=>m.kind!=="laser");
      if(marks.length+items.length>maxMarks)throw Error("Det er ikke nok plass til en kopi i denne økten.");
      return items;
    },
    pasteMarks(items,id) {
      for(const m of items){
        const copy={...m,image:id,t:time()};
        if(m.kind==="pen")copy.points=m.points.map(([x,y])=>[x,y,0]);
        add(copy,true);
      }
    },
    flush() {
      nav.end();
      finishClick();
      objects.finish();
    },
    snapshot() {
      finishClick();
      objects.finish();
      if (math && !math.finish()) throw Error("Fullfør regnestykket eller avbryt endringen før du lagrer.");
      drawBoard(ctx, picture, marks, image, Infinity,home);
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      copy.getContext("2d").drawImage(canvas, 0, 0);
      const visible = visibleMarks(marks, image, Infinity);
      paint();
      return { canvas: copy, marks: visible, terms: fixedTerms(ctx, visible) };
    },
    setImage(id, url, sheet, pageMarks) {
      nav.end();
      finishClick();
      end();
      const changed = image !== id;
      if(changed)objects.finish();
      // Recordings share one timeline. An independent document keeps editable
      // history on each page, even if two pages have the same background.
      if (pageMarks) {
        localPage = true;
        marks = pageMarks;
        localLaser = null;
      }
      cards.select(sheet?.placement);
      objects.sheet(!!sheet && (!sheet.overlay || !!sheet.grid));
      image = id;
      if(changed) {
        nav.reset();
        viewport=viewAt(marks,image,Infinity);
      }
      backdrop=sheet?.backdrop;
      nav.areas(participants());
      picture = url ? new Image() : null;
      if (picture) {
        picture.kafeSheet=!!sheet && (!sheet.overlay || !!sheet.grid);
        picture.kafeBackdrop=backdrop;
        picture.onload = paint;
        picture.src = url;
      }
      if (math) {
        const startWriting = math.select(id, sheet, !!url);
        redo.hidden = false;
        undo.disabled = !active;
        if (changed && sheet?.placement) setMode("cards");
        else if (changed && startWriting) setMode("math");
        else if ((!sheet?.placement && mode === "cards") || (changed && mode === "hand")) setMode("pen");
        else if ((changed || !sheet) && (mode === "math" || mode === "strike")) setMode("pen");
        else if (changed) setMode(mode);
        else if (active) math.switchMode(mode);
      }
      paint();
    },
    start() {
      setActive(true);
      paint();
    },
    stop() {
      nav.end();
      view?.leave();
      finishClick();
      end();cards.cancel();objects.finish();
      setActive(false);
      paint();
      hint.textContent = "Tavlen er avsluttet.";
    },
  };
}
