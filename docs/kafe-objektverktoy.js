import {
  polygon,
  drawObject,
  forms,
  objectAt,
  linePrefix,
  localPoint,
  papers,
} from "./kafe-objekt.js?v=kd39";
import { el } from "./view.js";
import { textGrip } from "./kafe-tekststorrelse.js?v=kd39";
import { angleLink, followAngle } from "./kafe-vinkelfeste.js?v=kd39";
import { polygonTools, resizeRegular } from "./kafe-mangekant.js?v=kd39";
import { gridX, gridY, quarterGridPosition as pointOnGrid } from "./kafe-ruter.js?v=kd39";
import {
  angleAt,
  angleBetween,
  sideAt,
  squareAngle,
  constrainLine,
  distance,
  endpoints,
  lineBetween,
  marker,
  nearestAnchor,
  geometryAnchors,
  segment,
} from "./kafe-geometri.js?v=kd39";
import { geometryPanel, guides } from "./kafe-geometriverktoy.js?v=kd39";

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(n)));
function sized(form, dx, dy, x, y) {
  // A shape may straddle the left or upper edge after moving the board.
  x = Math.max(0, x);
  y = Math.max(0, y);
  if (form === "circle") {
    const w = Math.min(
      Math.round(Math.max(dx, dy * 0.5625)),
      1000 - x,
      Math.floor((1000 - y) * 0.5625),
    );
    return [w, Math.round(w / 0.5625)];
  }
  const min = form === "line" || form === "arrow" ? 0 : 1;
  return [clamp(dx, min, 1000 - x), clamp(dy, min, 1000 - y)];
}

export function objectEditor({
  canvas,
  tools,
  color,
  hint,
  before,
  setMode,
  paint,
  liveWriting,
  mine,
  anchors,
  record,
  viewport,
}) {
  const gridPosition = (x, y, maxX, maxY) => pointOnGrid(x, y, viewport?.(), maxX, maxY);
  const container = canvas.parentElement;
  container.classList.add("object-stage");
  function button(title, handler, parent) {
    const b = el("button", "", title);
    b.type = "button";
    b.onclick = handler;
    if (parent) parent.append(b);
    else before.before(b);
    return b;
  }
  const choose = button("Velg", () => setMode("pick"));
  choose.title = "Dobbeltklikk på et objekt med hvilket som helst verktøy for å velge det.";
  const text = button("Tekstboks", () => setMode("box"));
  const shape = button("Geometri ▾", () => setMode(mode === "shape" ? "pick" : "shape"));
  const mapTool = button("Tankekart", () => setMode("map"));
  const snapEnabled = { math: true, plain: false };
  const sheetType = () => (math ? "math" : "plain");
  const snapping = () => snapEnabled[sheetType()];
  const snap = button("Fest til rutenett", () => {
    snapEnabled[sheetType()] = !snapping();
    hover = null;
    showSnap();
    paint();
    if (typing) field.focus({ preventScroll: true });
    else focusCanvas();
  });
  snap.className = "geo-grid";
  snap.title = "Fest til hver ¼ rute. Hjørner og endepunkter har forrang. Hold Alt for å tegne fritt.";
  function showSnap() {
    snap.hidden = pickingSides() || !["shape", "pick", "map", "box"].includes(mode);
    snap.setAttribute("aria-pressed", String(snapping()));
  }
  const focusCanvas = () => canvas.focus({ preventScroll: true });
  const shapes = el("div", "object-bar"),
    bar = el("div", "object-bar");
  const field = el("textarea", "board-editor");
  field.hidden = shapes.hidden = bar.hidden = true;
  field.maxLength = 1200;
  field.placeholder = "Skriv her …";
  field.setAttribute("aria-label", "Rediger tekst på tavlen");
  container.append(field);
  hint.before(shapes, bar);
  let hover, firstSide, hoverSide;
  let bySides = true,
    pendingLabel = "";
  const pickingSides = () => mode === "shape" && form === "angle" && bySides;
  const nameKey = () => (segment({ form }) ? "v0" : "name");
  let form = "line",
    mode = "pen",
    selected,
    drag,
    typing = false,
    debounce,
    math = false;
  let vertices = [],
    parent;
  const buttons = [];
  for (const [id, name] of Object.entries(forms)) {
    const b = button(
      name,
      () => {
        form = id;
        setMode("shape");
      },
      shapes,
    );
    buttons.push([b, id]);
  }
  const angleMode = el("select");
  angleMode.setAttribute("aria-label", "Tegn vinkel med");
  angleMode.add(new Option("To sider", "sides"));
  angleMode.add(new Option("Tre punkter", "points"));
  angleMode.onchange = () => {
    bySides = angleMode.value === "sides";
    setMode("shape");
    focusCanvas();
  };
  const angleHint = el("span", "geo-hint");
  angleHint.setAttribute("role", "status");
  shapes.append(angleMode, angleHint);
  function anglePrompt(message) {
    angleHint.textContent = hint.textContent = message;
  }
  const direction = el("select");
  direction.setAttribute("aria-label", "Linjeretning");
  for (const [value, label] of Object.entries({
    auto: "Automatisk retning",
    vertical: "Loddrett",
    horizontal: "Vannrett",
    free: "Fri retning",
  }))
    direction.add(new Option(label, value));
  shapes.append(direction);
  const geometry = geometryPanel(
    bar,
    () => selected,
    change,
    paint,
    (next) => {
      form = next;
      setMode("shape");
      focusCanvas();
    },
    focusCanvas,
  );
  const polygons = polygonTools(shapes, bar, button, paint, display, change, () => selected, focusCanvas);
  const placingRegular = () => mode === "shape" && form === "polygon" && polygons.regular();

  function snapAt(x, y, e, skip, start, axis) {
    const anchor = !e.altKey && nearestAnchor(anchors(), [x, y], skip, start);
    const point = anchor || (snapping() && !e.altKey ? gridPosition(x, y) : [x, y]);
    // An explicitly locked direction still wins. Automatic straightening
    // must never pull a side off the corner under the highlighted cursor.
    if (start && axis && (e.shiftKey || !(anchor && axis === "auto")))
      return constrainLine(start, point, axis, e.shiftKey);
    return point;
  }
  function placeAngle(angle, secondSide) {
    const own = mine();
    const link = angleLink(angle, own, firstSide, secondSide);
    if (!link) return place({ ...angle, angleLink: null });
    const parent = own.find(o => o.object === link.shapeId);
    place(followAngle({ ...angle, radius: clamp(angle.radius * 0.65, 8, 32), angleLink: link }, parent));
  }
  function place(extra) {
    const item = {
      kind: "shape",
      form,
      object: crypto.randomUUID(),
      color: color.value,
      w: 0,
      h: 0,
      angle: 0,
      flip: false,
      reverse: false,
      ...(pendingLabel && { notes: { [nameKey()]: pendingLabel } }),
      ...extra,
    };
    if (!record(item)) return;
    afterDrawing(item);
  }
  function afterDrawing(item) {
    // Keep the line tool and its direction active for the next side,
    // while leaving the most recent line available for labelling.
    setMode(mode === "shape" && segment(item) ? "shape" : "pick");
    selected = { ...item };
    display();
    paint();
    focusCanvas();
  }
  const closePoly = button(
    "Lukk formen",
    () => {
      const box = polygon(vertices);
      if (!box) {
        hint.textContent = "Marker minst tre forskjellige hjørner.";
        return;
      }
      place(box);
    },
    shapes,
  );
  const undoPoly = button(
    "Angre hjørne",
    () => {
      vertices.pop();
      if (!vertices.length) pendingLabel = "";
      firstSide = null;
      display();
      focusCanvas();
      paint();
    },
    shapes,
  );
  const typeTools = el("div", "object-options");
  bar.append(typeTools);
  function select(label, options, fn) {
    const s = el("select");
    s.setAttribute("aria-label", label);
    for (const [id, name] of Object.entries(options)) s.add(new Option(name, id));
    s.onchange = () => fn(s.value);
    typeTools.append(s);
    return s;
  }
  const paper = select(
    "Bakgrunn",
    { clear: "Gjennomsiktig", yellow: "Gul lapp", mint: "Grønn lapp", blue: "Blå lapp" },
    (v) => change({ paper: v }),
  );
  const size = select("Tekststørrelse", { 30: "Liten", 42: "Middels", 56: "Stor" }, (v) =>
    change({ size: Number(v) }),
  );
  const autoHeight = button("Autohøyde", () => {
    selected.fixedSize = !selected.fixedSize;
    if (!selected.fixedSize && !typing) open();
    display();
    fitText();
    push();
    paint();
    if (typing) field.focus({ preventScroll: true });
  }, typeTools);
  autoHeight.title = "La boksen vokse i høyden når du skriver.";
  const grip = textGrip(canvas, () => !tools.inert && selected?.kind === "text" && selected, push, (next) => {
    selected = next;
    position();
    paint();
  });
  function list(numbered) {
    if (!typing) open();
    const start = field.selectionStart,
      end = field.selectionEnd;
    const a = field.value.slice(0, start).lastIndexOf("\n") + 1,
      b = field.value.indexOf("\n", end);
    const lines = field.value.slice(a, b < 0 ? undefined : b).split("\n");
    const strip = lines.every((l) => (numbered ? /^\d+[.)] /.test(l) : /^• /.test(l)));
    const value = lines
      .map((l, i) => (strip ? "" : numbered ? i + 1 + ") " : "• ") + l.replace(/^(\d+[.)]|[-*•]) /, ""))
      .join("\n");
    field.setRangeText(value, a, b < 0 ? field.value.length : b, "end");
    field.focus();
    input();
  }
  button("1) Liste", () => list(true), typeTools);
  button("• Punkter", () => list(false), typeTools);
  const edit = button("Skriv", () => open(), typeTools);
  const done = button(
    "Ferdig",
    () => {
      finish();
      setMode("pick");
    },
    typeTools,
  );
  const branch = button(
    "Ny gren",
    () => {
      if (!selected.text.trim()) {
        hint.textContent = "Gi boksen en tekst først.";
        field.focus();
        return;
      }
      const id = selected.object;
      finish();
      setMode("map");
      parent = id;
      display();
    },
    typeTools,
  );
  const unlink = button("Fjern forbindelse", () => change({ parent: null }), typeTools);
  function resize(by) {
    const m = selected;
    if (m.regularSide) {
      change(resizeRegular(m, m.regularSide * by));
      return;
    }
    if (marker(m)) {
      const point = m.form === "point";
      change({ radius: clamp(m.radius * by, point ? 2 : 8, point ? 14 : 130) });
      return;
    }
    const [w, h] = sized(m.form, m.w * by, m.h * by, 0, 0);
    if (m.kind === "text" && (w < 90 || h < 48)) return;
    change({ w, h, x: Math.min(m.x, 1000 - w), y: Math.min(m.y, 1000 - h),
      ...(m.kind === "text" && { fixedSize: true }) });
  }
  button("−", () => resize(0.85), bar).setAttribute("aria-label", "Forminsk");
  button("+", () => resize(1.15), bar).setAttribute("aria-label", "Forstørr");
  button("Roter ↻", () => change({ angle: (selected.angle + 15) % 360 }), bar);
  button(
    "Slett",
    () => {
      clearTimeout(debounce);
      remove();
      reset();
      paint();
    },
    bar,
  );
  function remove() {
    if (original())
      record({ kind: selected.kind, object: selected.object, color: selected.color, removed: true });
  }
  function original() {
    return selected && mine().find((o) => o.object === selected.object);
  }
  function position() {
    const m = selected;
    grip(m);
    if (m?.kind === "text") {
      autoHeight.setAttribute("aria-pressed", String(!m.fixedSize));
      autoHeight.textContent = m.fixedSize ? "Autohøyde av" : "Autohøyde på";
    }
    if (!typing || !m) return;
    Object.assign(field.style, {
      left: m.x / 10 + "%",
      top: m.y / 10 + "%",
      width: m.w / 10 + "%",
      height: m.h / 10 + "%",
      transform: "rotate(" + m.angle + "deg)",
      fontSize: "max(13px," + m.size * 0.05625 + "cqw)",
      color: m.color,
      background: m.paper === "clear" ? "#ffffffed" : papers[m.paper],
    });
    textHint();
  }
  function textHint() {
    hint.textContent = field.scrollHeight > field.clientHeight + 2
      ? "Rull for å se mer tekst. Dra i hjørnet for større plass, eller slå på autohøyde."
      : "Dra i hjørnet for å endre størrelse. Start en liste med 1) eller * og mellomrom. Enter fortsetter listen.";
  }
  function display() {
    choose.setAttribute("aria-pressed", String(mode === "pick"));
    text.setAttribute("aria-pressed", String(mode === "box" || typing));
    shape.setAttribute("aria-pressed", String(mode === "shape"));
    shapes.hidden = mode !== "shape";
    choose.hidden = false;
    mapTool.setAttribute("aria-pressed", String(mode === "map"));
    showSnap();
    polygons.display(mode === "shape" && form === "polygon", !!vertices.length, selected);
    closePoly.hidden = form !== "polygon" || placingRegular();
    undoPoly.hidden = closePoly.hidden && !vertices.length && !firstSide;
    undoPoly.textContent = firstSide
      ? "Angre side"
      : form === "polygon"
        ? "Angre hjørne"
        : "Angre punkt";
    angleMode.hidden = form !== "angle";
    angleHint.hidden = !pickingSides();
    direction.hidden = !segment({ form });
    geometry.display(selected);
    closePoly.disabled = vertices.length < 3;
    undoPoly.disabled = !vertices.length && !firstSide;
    for (const [b, id] of buttons) b.setAttribute("aria-pressed", String(form === id));
    bar.hidden = !selected;
    field.hidden = !typing;
    typeTools.hidden = selected?.kind !== "text";
    unlink.hidden = !selected?.parent;
    edit.hidden = typing;
    done.hidden = !typing;
    if (selected) {
      color.value = selected.color;
      if (selected.kind === "text") {
        paper.value = selected.paper;
        size.value = String(selected.size);
      }
    }
    if (mode === "pick")
      hint.textContent = selected
        ? "Dra for å flytte. Dra i hjørnet for å endre størrelsen."
        : "Velg en figur eller tekst. Du kan også dobbeltklikke med andre verktøy.";
    else if (mode === "box")
      hint.textContent = "Klikk der du vil skrive, eller i en tekstboks du har laget.";
    else if (mode === "shape")
      hint.textContent = "Dra for å tegne en figur. Skriv direkte for å gi den et navn.";
    if (mode === "map" && !typing)
      hint.textContent = parent
        ? "Klikk for å skrive en ny gren, eller velg en annen tekstboks for å koble dem sammen."
        : "Klikk for å lage et hovedtema, eller velg en tekstboks som utgangspunkt.";
    if (mode === "shape" && form === "polygon")
      hint.textContent = placingRegular()
        ? "Klikk der midten skal være. Én rute måles vannrett. Alle sidene blir like lange."
        : "Klikk på hjørnene i rekkefølge og velg «Lukk formen», eller velg «Regulær mangekant».";
    if (mode === "shape" && segment({ form }))
      hint.textContent = vertices.length
        ? "Klikk på sluttpunktet. Du kan skrive navn eller mål mens du tegner."
        : "Dra eller klikk på to punkter. Skriv navn eller mål direkte. Hold Skift for loddrett eller vannrett.";
    if (mode === "shape" && form === "point")
      hint.textContent = "Klikk der punktet skal stå. Skriv et navn i feltet for punktet.";
    if (pickingSides())
      anglePrompt(firstSide ? "2 av 2 · Velg neste side" : "1 av 2 · Velg en linje eller side");
    else if (mode === "shape" && form === "angle")
      hint.textContent = [
        "1 av 3 · Klikk i hjørnet der vinkelen skal stå.",
        "2 av 3 · Klikk på den første siden.",
        "3 av 3 · Klikk på den andre siden.",
      ][vertices.length];
    if (segment(selected))
      hint.textContent =
        mode === "shape"
          ? "Skriv navn eller mål direkte, eller tegn neste linje. Dobbeltklikk for å flytte. Esc avslutter."
          : "Dra i endepunktene eller flytt hele linjen. Skriv navn og mål i feltene over.";
    if (selected?.form === "angle")
      hint.textContent =
        squareAngle(selected) && selected.sweep !== 90
          ? "Kvadrat markerer rett vinkel. Sidene i tegningen står ikke vinkelrett på hverandre."
          : "Skriv et eget gradtall, la feltet stå tomt for å vise målet fra tegningen, eller skjul grader.";
    if (selected?.form === "point")
      hint.textContent = "Gi punktet et navn eller dra det til riktig sted.";
    position();
  }
  function reset() {
    clearTimeout(debounce);
    typing = false;
    selected = drag = null;
    grip(null);
    field.hidden = bar.hidden = true;
  }
  function push() {
    clearTimeout(debounce);
    if (!selected) return;
    if (selected.kind === "text" && !selected.text.trim()) return;
    const old = original();
    if (!old || Object.keys(selected).some((k) => selected[k] !== old[k])) record({ ...selected });
  }
  function finish() {
    if (!drag && selected?.kind === "shape" && selected.notes && original()) push();
    if (typing) {
      if (!selected.text.trim()) remove();
      else push();
    }
    vertices = [];
    pendingLabel = "";
    firstSide = hoverSide = hover = null;
    parent = null;
    reset();
    display();
    paint();
  }
  function change(patch) {
    if (!selected) return;
    Object.assign(selected, patch);
    display();
    push();
    paint();
  }
  function fitText() {
    if (!typing) return;
    if (!selected.fixedSize && field.scrollHeight > field.clientHeight + 2 && canvas.clientHeight) {
      selected.h = Math.min(1000, Math.ceil((1000 * (field.scrollHeight + 6)) / canvas.clientHeight));
      selected.y = Math.min(selected.y, 1000 - selected.h);
      position();
    } else textHint();
  }
  function input() {
    if (!typing) return;
    const b = field.selectionStart;
    if (!field.matches(":disabled") && /^(?:[-*]) $/.test(field.value.slice(0, b).split("\n").at(-1)))
      field.setRangeText("• ", b - 2, b, "end");
    if (field.value.length > 1200) field.value = field.value.slice(0, 1200);
    selected.text = field.value;
    fitText();
    // Group boards send a temporary preview. Saving every typing pause
    // would fill the undo stack and recording with unfinished revisions.
    if (liveWriting) paint();
    else {
      clearTimeout(debounce);
      debounce = setTimeout(push, 450);
    }
  }
  field.oninput = input;
  field.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      finish();
      setMode("pick");
      choose.focus();
      return;
    }
    if (e.key !== "Enter" || e.shiftKey) return;
    const b = field.selectionStart,
      a = field.value.slice(0, b).lastIndexOf("\n") + 1;
    const prefix = linePrefix(field.value.slice(a, b));
    if (prefix === null) return;
    e.preventDefault();
    if (!prefix) field.setRangeText("", a, b, "end");
    else {
      field.setRangeText("\n" + prefix, b, field.selectionEnd, "end");
      const pos = field.selectionStart,
        match = prefix.match(/^(\d+)([.)])/);
      if (match) {
        const tail = field.value.slice(pos).split("\n");
        for (let i = 1; i < tail.length; i++) {
          const n = Number(match[1]) + i - 1;
          if (!tail[i].startsWith(n + match[2] + " ")) break;
          tail[i] = n + 1 + tail[i].slice(String(n).length);
        }
        field.value = field.value.slice(0, pos) + tail.join("\n");
        field.setSelectionRange(pos, pos);
      }
    }
    input();
  };
  field.onblur = () => {
    if (typing) push();
  };
  function open() {
    typing = true;
    field.value = selected.text;
    display();
    paint();
    field.focus({ preventScroll: true });
  }
  function transition(next) {
    firstSide = hoverSide = hover = null;
    pendingLabel = "";
    if (typing || (!drag && selected?.kind === "shape" && selected.notes !== original()?.notes))
      finish();
    reset();
    vertices = [];
    parent = null;
    mode = next;
    display();
  }
  function pick(x, y) {
    const pad = clamp(10000 / (canvas.clientWidth || 1000), 14, 26);
    return objectAt(mine(), x, y, pad);
  }
  function pickSide(x, y) {
    return sideAt(anchors(), [x, y], clamp(10000 / (canvas.clientWidth || 1000), 12, 24));
  }
  function selectObject(item) {
    setMode("pick");
    selected = { ...item };
    display();
    paint();
    canvas.focus({ preventScroll: true });
  }
  function point(x, y, e, released) {
    if (!["pick", "box", "shape", "map"].includes(mode)) return false;
    e.preventDefault();
    if (typing) finish();
    if (mode === "shape" || mode === "pick") focusCanvas();
    if (pickingSides()) {
      const side = pickSide(x, y);
      if (!side) anglePrompt("Klikk nærmere linjen.");
      else if (!firstSide) {
        firstSide = side;
        hoverSide = null;
        display();
        paint();
      } else {
        const angle = angleBetween(firstSide, side);
        if (angle && [angle.x, angle.y].every((v) => v >= 0 && v <= 1000)) placeAngle(angle, side);
        else anglePrompt("Velg en annen side som møter den første på tavlen.");
      }
      return true;
    }
    const prev = selected, raw = [x, y],
      target = pick(x, y);
    if (selected?.kind === "shape" && selected.notes !== original()?.notes) push();
    if (mode === "shape") {
      [x, y] = snapAt(x, y, e, null, vertices.at(-1), segment({ form }) && direction.value);
      hover = null;
    } else if (snapping() && mode !== "pick" && !e.altKey) {
      [x, y] = mode === "box" ? gridPosition(x, y, 620, 770) : gridPosition(x, y);
    }
    if (mode === "shape" && form === "point") {
      place({ x, y, radius: 5 });
      return true;
    }
    if (mode === "shape" && form === "angle") {
      canvas.focus({ preventScroll: true });
      if (vertices.length && distance(vertices[0], [x, y]) < 4) return true;
      if (vertices.length === 2) {
        const arc = angleAt(vertices[0], vertices[1], [x, y]);
        if (!arc) hint.textContent = "Velg et annet punkt på den andre siden.";
        else placeAngle({ x: vertices[0][0], y: vertices[0][1], ...arc });
      } else {
        vertices.push([x, y]);
        hover = null;
        display();
        paint();
      }
      return true;
    }
    if (mode === "shape" && segment({ form }) && vertices.length) {
      const dest = [x, y];
      if (distance(vertices[0], dest) >= 3) place(lineBetween(vertices[0], dest));
      else hint.textContent = "Velg et sluttpunkt lenger unna.";
      return true;
    }
    if (mode === "map") {
      if (target?.kind === "text") {
        if (!parent) {
          parent = target.object;
          selected = { ...target };
          display();
          paint();
          return true;
        }
        const nodes = new Map(
          mine()
            .filter((m) => m.kind === "text" && m.object)
            .map((m) => [m.object, m]),
        );
        const seen = new Set([target.object]);
        for (let id = parent; id; id = nodes.get(id)?.parent) {
          if (seen.has(id)) {
            hint.textContent = "Velg en annen gren for å unngå en sirkel.";
            return true;
          }
          seen.add(id);
        }
        selected = { ...target };
        change({ parent });
        parent = null;
        setMode("pick");
        return true;
      }
      selected = {
        object: crypto.randomUUID(),
        kind: "text",
        x: clamp(x - 110, 0, 780),
        y: clamp(y - 65, 0, 870),
        w: 220,
        h: 130,
        angle: 0,
        text: "",
        paper: parent ? "yellow" : "mint",
        size: 42,
        color: color.value,
        ...(parent && { parent }),
      };
      parent = null;
      open();
      return true;
    }
    if (mode === "shape" && form === "polygon") {
      if (placingRegular()) {
        const regular = polygons.at([x, y]);
        if (regular) place(regular);
        return true;
      }
      if (vertices.length >= 3 && distance([x, y], vertices[0]) < 5)
        closePoly.click();
      else if (vertices.length < 32) {
        vertices.push([x, y]);
        display();
        paint();
      } else hint.textContent = "Velg «Lukk formen» etter 32 hjørner.";
      return true;
    }
    if (mode === "box") {
      hover = null;
      if (target?.kind === "text") selected = { ...target };
      else
        selected = {
          object: crypto.randomUUID(),
          kind: "text",
          x: Math.min(x, 620),
          y: Math.min(y, 770),
          w: 380,
          h: 230,
          angle: 0,
          text: "",
          paper: "yellow",
          size: 42,
          color: color.value,
        };
      open();
      return true;
    }
    if (mode === "shape") {
      selected = {
        kind: "shape",
        form,
        object: crypto.randomUUID(),
        x,
        y,
        w: 0,
        h: 0,
        flip: false,
        reverse: false,
        angle: 0,
        color: color.value,
      };
      drag = { type: "new", x, y, raw };
    } else {
      const [u, v] = prev ? localPoint(prev, x, y) : [0, 0];
      const endpoint = segment(prev) ? endpoints(prev).findIndex((p) => distance(p, [x, y]) < 13) : -1;
      const handle =
        prev &&
        prev.kind !== "text" &&
        !marker(prev) &&
        !segment(prev) &&
        Math.hypot(u - prev.w / 2, v - (prev.h * 0.5625) / 2) < 18;
      const obj = handle || endpoint >= 0 ? prev : target;
      selected = obj ? { ...obj } : null;
      if (selected) {
        if (e.detail > 1 && obj.kind === "text") {
          open();
          return true;
        }
        drag = {
          type: endpoint >= 0 ? "endpoint" : handle ? "size" : "move",
          endpoint,
          x,
          y,
          old: { ...selected },
        };
      }
    }
    if (drag) {
      drag.id = e.pointerId;
      if (!released) canvas.setPointerCapture(e.pointerId);
      canvas.focus({ preventScroll: true });
    }
    display();
    paint();
    return true;
  }
  function move(x, y, e) {
    if (mode === "pick" && !drag && !typing) {
      canvas.style.cursor = pick(x, y) ? "grab" : "default";
      return true;
    }
    if (mode === "box" && !typing && !drag) {
      const point = snapping() && !e.altKey && !pick(x, y) ? gridPosition(x, y, 620, 770) : null;
      if (point?.[0] !== hover?.[0] || point?.[1] !== hover?.[1]) {
        hover = point;
        paint();
      }
      return true;
    }
    if (mode === "shape" && !drag) {
      if (pickingSides()) {
        const side = pickSide(x, y);
        if (side?.object !== hoverSide?.object || side?.index !== hoverSide?.index) {
          hoverSide = side;
          paint();
        }
        return true;
      }
      let point = snapAt(x, y, e, null, vertices.at(-1), segment({ form }) && direction.value);
      if (!vertices.length && !placingRegular() && (e.altKey || (!snapping() && x === point[0] && y === point[1])))
        point = null;
      if (point?.[0] !== hover?.[0] || point?.[1] !== hover?.[1]) {
        hover = point;
        paint();
      }
      return true;
    }
    if (!drag || drag.id !== e.pointerId) return false;
    const o = selected,
      { old, type } = drag;
    const raw = [x, y];
    if (type === "new") {
      const start = [drag.x, drag.y];
      [x, y] = distance(raw, drag.raw) < 2
        ? start : snapAt(x, y, e, o.object, start, segment(o) && direction.value);
    } else if (type === "size" && snapping() && !e.altKey) [x, y] = gridPosition(x, y);
    hover = !e.altKey && (snapping() || raw[0] !== x || raw[1] !== y) ? [x, y] : null;
    if (type === "endpoint") {
      const points = endpoints(old),
        other = points[1 - drag.endpoint];
      if (distance([drag.x, drag.y], [x, y]) < 2 || other.some((v) => v < 0 || v > 1000)) return true;
      const pos = snapAt(x, y, e, o.object, other, "auto");
      if (distance(pos, other) < 3) return true;
      points[drag.endpoint] = pos;
      hover = e.altKey ? null : pos;
      Object.assign(o, lineBetween(...points));
    } else if (type === "new" && segment(o)) {
      const start = [drag.x, drag.y];
      Object.assign(o, lineBetween(start, [x, y]));
    } else if (type === "new") {
      o.x = Math.min(x, drag.x);
      o.y = Math.min(y, drag.y);
      [o.w, o.h] = sized(form, Math.abs(x - drag.x), Math.abs(y - drag.y), o.x, o.y);
      o.flip = drag.x > x !== drag.y > y;
      o.reverse = drag.x > x;
    } else if (type === "move") {
      if (x === drag.x && y === drag.y) {
        Object.assign(o, old);
        grip(o);
        return true;
      }
      let a = old.x + x - drag.x,
        b = old.y + y - drag.y;
      if (Math.hypot(x - drag.x, y - drag.y) > 3) {
        if (o.form === "point") [a, b] = snapAt(a, b, e, o.object);
        else if (snapping() && !e.altKey) [a, b] = gridPosition(a, b, 1000 - o.w, 1000 - o.h);
      }
      o.x = clamp(a, 0, 1000 - o.w);
      o.y = clamp(b, 0, 1000 - o.h);
      grip(o);
      if (old.angleLink) o.angleLink = o.x === old.x && o.y === old.y ? old.angleLink : null;
      if (hover) hover = [o.x, o.y];
    } else {
      const [u, v] = localPoint(old, x, y);
      if (o.regularSide) {
        const dx = u + old.w / 2, dy = v / 0.5625 + old.h / 2;
        const scale = (dx * old.w + dy * old.h) / (old.w ** 2 + old.h ** 2);
        Object.assign(o, resizeRegular(old, old.regularSide * scale, true));
        polygons.display(false, false, o);
        if (hover) hover = [o.x + o.w, o.y + o.h];
      } else [o.w, o.h] = sized(
        o.form,
        Math.max(o.kind === "text" ? 90 : 8, u + old.w / 2),
        Math.max(o.kind === "text" ? 48 : 8, v / 0.5625 + old.h / 2),
        o.x,
        o.y,
      );
    }
    paint();
    return true;
  }
  function end(e) {
    if (!drag || (e && drag.id !== e.pointerId)) return;
    if (e?.type === "pointercancel") {
      reset();
      paint();
      return;
    }
    if (e?.type === "pointerup") {
      const r = canvas.getBoundingClientRect();
      move(
        clamp(((e.clientX - r.left) * 1000) / r.width, 0, 1000),
        clamp(((e.clientY - r.top) * 1000) / r.height, 0, 1000),
        e,
      );
    }
    const m = selected;
    if (drag.type === "new" && segment(m) && m.w + m.h < 5) {
      vertices = [[drag.x, drag.y]];
      pendingLabel = m.notes?.v0 || "";
      hover = null;
      reset();
      display();
      paint();
      return;
    }
    if (drag.type === "new" && !segment(m) && m.w <= 1 && m.h <= 2) {
      const snap = snapping() && !e?.altKey;
      [m.w, m.h] = sized(form, snap ? gridX * 6 : 160, snap ? gridY * 4 : 165, 0, 0);
      m.x = clamp(drag.x - m.w / 2, 0, 1000 - m.w);
      m.y = clamp(drag.y - m.h / 2, 0, 1000 - m.h);
      if (snap) [m.x, m.y] = gridPosition(m.x, m.y, 1000 - m.w, 1000 - m.h);
      m.flip = false;
      m.reverse = false;
    }
    drag = null;
    push();
    afterDrawing(m);
  }
  canvas.tabIndex = 0;
  canvas.addEventListener("pointerleave", () => {
    if (!drag && (hover || hoverSide)) {
      hover = hoverSide = null;
      paint();
    }
  });
  // Keep the draft label with the gesture until the line or polygon has
  // real geometry. In particular a first click must never save a dot.
  function labelKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return false;
    const draft = vertices.length > 0 || !!firstSide || drag?.type === "new";
    if (!draft && (drag || selected?.kind !== "shape")) return false;
    const value = drag ? selected.notes?.[nameKey()] || "" : pendingLabel;
    const back = e.key === "Backspace" && draft && value;
    if (!back && (e.key.length !== 1 || (!value && !e.key.trim()))) return false;
    e.preventDefault();
    if (!draft) {
      geometry.type(e.key);
      return true;
    }
    const text = back ? value.slice(0, -1) : (value + e.key).slice(0, 36);
    if (drag) {
      selected.notes = text ? { [nameKey()]: text } : {};
      geometry.display(selected);
    } else {
      pendingLabel = text;
      if (firstSide) anglePrompt("2 av 2 · Velg neste side" + (text ? " · " + text : ""));
    }
    paint();
    return true;
  }
  function doubleClick(e) {
    if (mode === "pick" && selected?.kind === "shape") {
      e.preventDefault();
      geometry.focus();
      return;
    }
    if (mode !== "pick" || selected?.kind !== "text" || typing) return;
    e.preventDefault();
    open();
  }
  canvas.addEventListener("keydown", (e) => {
    if (tools.inert || typing || !["pick", "shape", "box"].includes(mode)) return;
    if (labelKey(e)) return;
    const arrow = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[
      e.key
    ];
    if (e.key === "Escape") {
      setMode("pick");
      return;
    }
    if (!selected || drag) return;
    if (["Backspace", "Delete"].includes(e.key)) {
      e.preventDefault();
      remove();
      reset();
      paint();
    } else if (arrow) {
      e.preventDefault();
      change({
        ...(selected.angleLink && { angleLink: null }),
        x: clamp(selected.x + arrow[0], 0, 1000 - selected.w),
        y: clamp(selected.y + arrow[1], 0, 1000 - selected.h),
      });
    } else if (e.key === "Enter" && selected.kind === "text") open();
  });
  color.addEventListener("change", () => change({ color: color.value }));
  return {
    pick,
    doubleClick,
    selectObject,
    undoVertex: undoPoly,
    point,
    move,
    end,
    transition,
    finish,
    reset,
    transforming() {
      return drag && selected?.kind === "shape" && drag.type !== "new" ? selected : null;
    },
    writing() {
      if (selected?.kind === "shape" && (drag || selected.notes !== original()?.notes)) return selected;
      if (selected?.kind === "text" && selected.text) {
        const old = original();
        if (old && (old.w !== selected.w || old.h !== selected.h)) return selected;
      }
      if (!typing) return null;
      const old = original();
      if (old ? old.text === selected.text : !selected.text) return null;
      return selected;
    },
    sheet(value) {
      math = value;
      showSnap();
    },
    overlay(visible, layout, mathDraft) {
      const drawing = mode === "shape" || drag?.type === "endpoint" || (drag && selected?.form === "point");
      const dots = drawing && !pickingSides() && snapping();
      const corners = drawing ? geometryAnchors(visible, drag && selected?.object).corners : [];
      function guide(ctx) {
        if (placingRegular() && hover) {
          const preview = polygons.at(hover);
          if (preview) {
            ctx.save();
            ctx.setLineDash([9, 5]);
            ctx.globalAlpha = 0.78;
            drawObject(ctx, { ...preview, form, kind: "shape", color: color.value, angle: 0 });
            ctx.restore();
          }
        }
        guides(
          ctx,
          viewport?.() || { x: 0, y: 0 },
          dots,
          vertices.length && !snapping() && !corners.some(p => p[0] === hover?.[0] && p[1] === hover?.[1]) ? null : hover,
          firstSide,
          hoverSide,
          corners,
        );
      }
      if (vertices.length)
        return {
          layout: mathDraft?.layout || layout,
          outline() {
            const ctx = canvas.getContext("2d");
            ctx.save();
            ctx.strokeStyle = ctx.fillStyle = color.value;
            ctx.lineWidth = 3;
            const pixels = vertices.map(([x, y]) => [
              (x * canvas.width) / 1000,
              (y * canvas.height) / 1000,
            ]);
            ctx.beginPath();
            ctx.moveTo(...pixels[0]);
            for (const p of pixels.slice(1)) ctx.lineTo(...p);
            if (hover) {
              if (form === "angle") ctx.moveTo(...pixels[0]);
              ctx.setLineDash([6, 5]);
              ctx.lineTo((hover[0] * canvas.width) / 1000, (hover[1] * canvas.height) / 1000);
            }
            ctx.stroke();
            for (const [x, y] of pixels) {
              ctx.beginPath();
              ctx.arc(x, y, 6, 0, 2 * Math.PI);
              ctx.fill();
            }
            ctx.restore();
            guide(ctx);
            if (pendingLabel) {
              const [x, y] = pixels.at(-1);
              ctx.save();
              ctx.fillStyle = color.value;
              ctx.font = "600 22px system-ui";
              ctx.fillText(
                pendingLabel,
                Math.max(2, Math.min(x + 12, canvas.width - ctx.measureText(pendingLabel).width - 4)),
                Math.max(26, y - 14),
              );
              ctx.restore();
            }
          },
        };
      if (!selected && !dots && !corners.length && !firstSide && !hoverSide && !hover) return mathDraft;
      const source = original();
      const drawn = (mathDraft?.layout || layout).filter((m) => m !== source);
      return {
        layout: drawn,
        outline() {
          mathDraft?.outline?.();
          const ctx = canvas.getContext("2d");
          if (selected && !typing) {
            const parent = selected.angleLink && visible.find(m => m.object === selected.angleLink.shapeId);
            drawObject(ctx, selected, true, parent);
          }
          guide(ctx);
        },
      };
    },
  };
}
