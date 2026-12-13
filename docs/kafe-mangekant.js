import { el } from "./view.js";
import { regularPolygon, maxSideLength } from "./kafe-regulaer.js?v=kd39";

const decimal = n => String(n).replace(".", ",");

export function resizeRegular(m, length, keepCorner = false) {
  const count = m.vertices.length;
  const regularSide = Math.min(maxSideLength(count), Math.max(0.25, Math.round(length * 100) / 100));
  const next = regularPolygon(count, regularSide, [500, 500]);
  if (!next) return;
  const { w, h } = next;
  const x = Math.round(m.x + (keepCorner ? 0 : (m.w - w) / 2));
  const y = Math.round(m.y + (keepCorner ? 0 : (m.h - h) / 2));
  // The board can extend beyond the current view while resizing.
  return { ...next, x, y, regularSide };
}

function sizeField(group, value) {
  const label = el("label", "", "Sidelengde");
  const field = el("input");
  field.type = "text";
  field.inputMode = "decimal";
  field.maxLength = 6;
  field.value = decimal(value);
  field.autocomplete = "off";
  label.append(field, "ruter");
  group.append(label);
  return field;
}

function readLength(field, count, message) {
  const limit = maxSideLength(count);
  const value = field.value.trim().replace(",", ".");
  const length = Number(value);
  const ok = /^\d*\.?\d{1,2}$/.test(value) && length >= 0.25 && length <= limit;
  field.setAttribute("aria-invalid", !ok);
  message.textContent = ok ? "" : "Velg fra 0,25 til " + decimal(limit) + " ruter (inntil to desimaler).";
  return ok ? length : null;
}

export function polygonTools(shapes, bar, button, paint, display, change, current, focusCanvas) {
  let regular = false;
  const toggle = button("Regulær mangekant", () => {
    regular = !regular;
    display();
    focusCanvas();
    paint();
  }, shapes);
  const options = el("div", "poly-settings");
  shapes.append(options);
  const countLabel = el("label", "", "Antall sider");
  const count = el("input");
  Object.assign(count, { type: "number", min: "3", max: "32", step: "1", value: "6" });
  countLabel.append(count);
  options.append(countLabel);
  const side = sizeField(options, 4);
  const error = el("span", "geo-notice");
  error.setAttribute("role", "status");
  options.append(error);
  let length = 4;
  function check() {
    const n = count.valueAsNumber;
    count.setAttribute("aria-invalid", !maxSideLength(n));
    if (!maxSideLength(n)) {
      error.textContent = "Velg et helt antall sider fra 3 til 32.";
      length = null;
    } else length = readLength(side, n, error);
    error.hidden = length !== null;
    paint();
  }
  count.oninput = side.oninput = check;
  for (const input of [side, count]) input.onkeydown = e => {
    if (e.key === "Enter" && length !== null) {
      e.preventDefault();
      focusCanvas();
    }
  };

  const edit = el("div", "poly-settings");
  bar.append(edit);
  const newLength = sizeField(edit, 4);
  const warning = el("span", "geo-notice");
  warning.setAttribute("role", "status");
  function update() {
    const m = current();
    if (!m?.regularSide) return;
    const value = readLength(newLength, m.vertices.length, warning);
    warning.hidden = value !== null;
    if (value === null) return;
    if (value !== m.regularSide) change(resizeRegular(m, value));
    focusCanvas();
  }
  button("Bruk lengde", update, edit);
  edit.append(warning);
  newLength.onkeydown = e => {
    if (e.key === "Enter") {
      e.preventDefault();
      update();
    }
  };
  return {
    display(polygon, started, selected) {
      toggle.hidden = !polygon;
      toggle.disabled = started;
      toggle.setAttribute("aria-pressed", regular);
      options.hidden = !polygon || !regular;
      error.hidden = length !== null;
      edit.hidden = !selected?.regularSide;
      if (!edit.hidden) {
        newLength.value = decimal(selected.regularSide);
        newLength.setAttribute("aria-invalid", false);
        warning.hidden = true;
      }
    },
    regular: () => regular,
    at(point) {
      if (length === null) return;
      const figure = regularPolygon(count.valueAsNumber, length, point);
      if (figure) return { ...figure, regularSide: length };
    },
  };
}
