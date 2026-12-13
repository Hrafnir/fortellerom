import { gridX, gridY } from "./kafe-ruter.js?v=kd39";
import { el } from "./view.js";
import { endpoints, marker, measure, segment, squareAngle } from "./kafe-geometri.js?v=kd39";

// Keep annotation controls beside the selected figure. All values live on
// its own immutable revisions, never in a separate page or DOM overlay.
export function geometryPanel(bar, current, change, paint, again, focusCanvas) {
  const tools = el("div", "geometry-fields");
  bar.append(tools);
  const side = el("select");
  side.setAttribute("aria-label", "Velg side");
  tools.append(side);
  let object,
    index = 0;
  function field(title, placeholder) {
    const label = el("label"),
      caption = el("span", "", title),
      input = el("input");
    input.placeholder = placeholder;
    input.type = "text";
    input.maxLength = 36;
    input.autocomplete = "off";
    label.append(caption, input);
    tools.append(label);
    let before, owner, priorNotes;
    input.onfocus = () => {
      before = input.value;
      owner = object;
      priorNotes = current()?.notes;
    };
    input.oninput = () => {
      const m = current();
      if (!m) return;
      input.value = input.value.replace(/[\u0000-\u001f\u007f]/g, " ");
      const notes = { ...m.notes };
      if (input.value) notes[input.dataset.key] = input.value;
      else delete notes[input.dataset.key];
      m.notes = notes;
      paint();
    };
    input.onblur = () => {
      const m = current();
      if (m && m.object === owner && input.value !== before) change({ notes: m.notes });
    };
    input.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        input.value = before;
        if (current()?.object === owner) current().notes = priorNotes;
        paint();
      } else if (e.key !== "Enter") return;
      e.preventDefault();
      input.blur();
      focusCanvas();
    };
    return {
      input,
      show(m, key, title, example) {
        label.hidden = !key;
        if (!key) return;
        input.dataset.key = key;
        input.value = m.notes?.[key] || "";
        if (title) caption.textContent = title;
        if (example) input.placeholder = example;
      },
    };
  }
  const arc = option("Bue", () => change({ square: 0 }));
  const square = option("Kvadrat", () => change({ square: 1 }));
  arc.className = "geo-arc";
  square.className = "geo-square";
  const main = field("Linje", "a / 6 cm"),
    grade = field("Grader", "90°"),
    edge = field("Side", "a / 6 cm"),
    from = field("Fra", "A"),
    to = field("Til", "B");
  function option(title, run) {
    const b = el("button", "", title);
    b.type = "button";
    b.onclick = run;
    tools.append(b);
    return b;
  }
  const labelBox = option("Hvit boks", () => {
    change({ labelBox: !current().labelBox });
    focusCanvas();
  });
  labelBox.className = "geo-label-box";
  labelBox.title = "Vis en hvit boks bak teksten på den valgte figuren";
  const corner = option("Rett vinkel", () => change({ square: current().square ? 0 : -2 }));
  const reverse = option("Bytt side", () => change({ square: -current().square }));
  const swap = option("Bytt ende", () => {
    const old = current().square;
    change({ square: Math.sign(old) * (3 - Math.abs(old)) });
  });
  const degrees = option("Vis grader", () => change({ degrees: current().degrees === false }));
  const next = option("Ny linje", () => again("line"));
  const anotherAngle = option("Ny vinkel", () => again("angle"));
  const angleNotice = el("span", "geo-notice");
  angleNotice.setAttribute("role", "status");
  tools.append(angleNotice);
  function display(m) {
    tools.hidden = m?.kind !== "shape";
    if (tools.hidden) return;
    if (object !== m.object) {
      object = m.object;
      index = 0;
    }
    const line = segment(m),
      angle = m.form === "angle",
      point = m.form === "point";
    const count = marker(m) ? 0 : endpoints(m).length;
    side.hidden = count <= 2;
    if (!side.hidden) {
      if (side.length !== count)
        side.replaceChildren(
          ...Array.from({ length: count }, (_, i) => new Option("Side " + (i + 1), i)),
        );
      side.value = String(index);
    }
    const title = line ? "Linje" : angle ? "Navn" : point ? "Punkt" : "Figur";
    main.show(
      m,
      line ? "v0" : "name",
      title,
      angle ? "α / x°" : point ? "A" : line ? "a / 6 cm" : "Navn",
    );
    edge.show(m, count > 2 ? "v" + index : null);
    grade.show(m, angle && m.degrees !== false ? "grader" : null, "Grader", angle ? measure(m) : "");
    from.show(m, count ? "p" + index : null);
    to.show(m, count ? "p" + ((index + 1) % count) : null);
    labelBox.setAttribute("aria-pressed", String(!!m.labelBox));
    corner.hidden = next.hidden = !line;
    corner.setAttribute("aria-pressed", String(!!m.square));
    reverse.hidden = swap.hidden = !m.square;
    arc.hidden = square.hidden = degrees.hidden = anotherAngle.hidden = !angle;
    angleNotice.hidden = !angle || !squareAngle(m) || m.sweep === 90;
    if (!angleNotice.hidden)
      angleNotice.textContent = "Kvadrat betyr 90°. Tegningen måler " + measure(m) + ".";
    if (angle) {
      arc.setAttribute("aria-pressed", String(!squareAngle(m)));
      square.setAttribute("aria-pressed", String(squareAngle(m)));
      degrees.textContent = m.degrees === false ? "Vis grader" : "Skjul grader";
      grade.input.title =
        "Tegningen måler " + measure(m) + ". Skriv inn egen verdi eller tøm for å bruke målet.";
      degrees.setAttribute("aria-pressed", String(m.degrees !== false));
    }
  }
  side.onchange = () => {
    index = Number(side.value);
    display(current());
    edge.input.focus();
  };
  return {
    display,
    // The first key was sent to the canvas. Transfer subsequent text
    // editing, selections and IME input to the ordinary label field.
    type(key) {
      const input = main.input;
      if (input.value.length + key.length > input.maxLength) return;
      input.focus({ preventScroll: true });
      input.setRangeText(key, input.value.length, input.value.length, "end");
      input.oninput();
    },
    focus() {
      main.input.focus();
      main.input.select();
    },
  };
}

// Local guides only. The persisted geometry contains the snapped positions,
// never cursor state, highlights or grid dots.
export function guides(ctx, view, dots, point, first, hovered, corners = []) {
  const scale = ctx.canvas.width / 1000;
  ctx.save();
  ctx.scale(scale, scale);
  if (dots) {
    const offset = (v, s) => ((-v % s) + s) % s;
    ctx.fillStyle = "rgba(20,86,82,.3)";
    for (let x = offset(view.x, gridX); x <= 1000; x += gridX)
      for (let y = offset(view.y, gridY); y <= 1000; y += gridY)
        ctx.fillRect(x - 1, y * 0.5625 - 1, 2, 2);
  }
  // Contrasting rings remain legible over both a diagram and a photo.
  let attached = false;
  ctx.lineWidth = 2.1;
  ctx.strokeStyle = "#006753";
  ctx.fillStyle = "#ffffff";
  for (const [x, y] of corners) {
    if (point && x === point[0] && y === point[1]) attached = true;
    ctx.beginPath();
    ctx.arc(x, y * 0.5625, 4.4, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  }
  if (point) {
    const x = point[0],
      y = point[1] * 0.5625;
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = "rgba(3,121,98,.75)";
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 562.5);
    ctx.moveTo(0, y);
    ctx.lineTo(1000, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(x, y, attached ? 8.5 : 6, 0, 2 * Math.PI);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = "#046552";
    ctx.fillStyle = attached ? "#ffc55a" : "#c2ffb7";
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#046552";
    ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
  }
  ctx.lineCap = "round";
  ctx.lineWidth = 10;
  for (const side of [hovered, first]) {
    if (!side) continue;
    ctx.strokeStyle = side === first ? "rgba(0,146,104,.62)" : "rgba(255,180,33,.65)";
    ctx.beginPath();
    ctx.moveTo(side.a[0], side.a[1] * 0.5625);
    ctx.lineTo(side.b[0], side.b[1] * 0.5625);
    ctx.stroke();
  }
  ctx.restore();
}
