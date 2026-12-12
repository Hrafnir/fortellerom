import { el } from "./view.js";
import { endpoints, marker, measure, segment } from "./kafe-geometri.js?v=kd32";

// Keep annotation controls beside the selected figure. All values live on
// its own immutable revisions, never in a separate page or DOM overlay.
export function geometryPanel(bar, current, change, paint, again) {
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
    let before;
    input.onfocus = () => {
      before = input.value;
    };
    input.oninput = () => {
      const m = current();
      if (!m) return;
      const notes = { ...m.notes };
      if (input.value) notes[input.dataset.key] = input.value;
      else delete notes[input.dataset.key];
      m.notes = notes;
      paint();
    };
    input.onchange = () => {
      const m = current();
      if (m && m.object === object) change({ notes: m.notes });
    };
    input.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        input.value = before;
        input.oninput();
      } else if (e.key !== "Enter") return;
      e.preventDefault();
      input.blur();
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
  const main = field("Linje", "a / 6 cm"),
    from = field("Fra", "A"),
    to = field("Til", "B");
  function option(title, run) {
    const b = el("button", "", title);
    b.type = "button";
    b.onclick = run;
    tools.append(b);
    return b;
  }
  const corner = option("Rett vinkel", () => change({ square: current().square ? 0 : -2 }));
  const reverse = option("Bytt side", () => change({ square: -current().square }));
  const swap = option("Bytt ende", () => {
    const old = current().square;
    change({ square: Math.sign(old) * (3 - Math.abs(old)) });
  });
  const degrees = option("Vis grader", () => change({ degrees: current().degrees === false }));
  const next = option("Ny linje", again);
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
    const title = line ? "Linje" : count ? "Side" : angle ? "Vinkel" : point ? "Punkt" : "Navn";
    main.show(
      m,
      count ? "v" + index : "name",
      title,
      angle ? "α / x°" : point ? "A" : count ? "a / 6 cm" : "Navn",
    );
    from.show(m, count ? "p" + index : null);
    to.show(m, count ? "p" + ((index + 1) % count) : null);
    corner.hidden = next.hidden = !line;
    corner.setAttribute("aria-pressed", String(!!m.square));
    reverse.hidden = swap.hidden = !m.square;
    degrees.hidden = !angle;
    if (angle) {
      degrees.textContent = (m.degrees === false ? "Vis " : "Skjul ") + measure(m);
      degrees.setAttribute("aria-pressed", String(m.degrees !== false));
    }
  }
  side.onchange = () => {
    index = Number(side.value);
    display(current());
    main.input.focus();
  };
  return {
    display,
    focus() {
      main.input.focus();
      main.input.select();
    },
  };
}
