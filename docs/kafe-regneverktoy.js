import { downloadBlob } from "./kafe-film.js";
import { el } from "./view.js";
import { calculator } from "./kafe-kalkulator.js";
import { drawMath, factorAt, mathText, nextSign, nextTerm, operators, rows, validMath } from "./kafe-regning.js";

export function mathEditor({ ctx, tools, color, hint, setMode, paint, add, capture }) {
  const panel = el("div", "math-panel");
  panel.innerHTML = '<div class="math-line">' +
    '<div class="math-type"><button type="button">Brøk</button><button type="button">Uttrykk</button></div>' +
    '<select aria-label="Tegn foran neste ledd"></select>' +
    '<div class="math-input"><input type="text" maxlength="72" autocomplete="off" spellcheck="false">' +
    '<input type="text" maxlength="72" aria-label="Nevner" placeholder="Nevner" autocomplete="off" spellcheck="false"></div>' +
    '<button type="button" class="primary math-commit">Sett inn</button>' +
    '<button type="button" class="math-linebreak">Ny linje</button></div>' +
    '<div class="math-symbols" role="group" aria-label="Matematiske tegn"></div>' +
    '<div class="math-info" role="status"></div>';
  const [upper, lower] = panel.querySelectorAll("input");
  const [fraction, expression] = panel.querySelectorAll(".math-type button");
  const sign = panel.querySelector("select"), info = panel.querySelector(".math-info");
  const symbols = panel.querySelector(".math-symbols");
  for (const op of operators) sign.add(new Option(op || "Uten", op));
  sign.title = "Regnetegn foran det du setter inn";
  const write = el("button", "", "Regn"), strike = el("button", "", "Stryk");
  write.type = strike.type = "button";
  write.onclick = () => { setMode("math"); upper.focus(); };
  strike.onclick = () => {
    if (mode === "math" && pending() && !commit()) return;
    setMode("strike");
    ctx.canvas.scrollIntoView({ block: "nearest" });
  };
  const drafts = new Map();
  let current, mode, sheet, visible = [], row = rows[0], left, manual, field = upper;
  const insert = text => {
    if (field.value.length - field.selectionEnd + field.selectionStart + text.length > field.maxLength) return;
    field.setRangeText(text, field.selectionStart, field.selectionEnd, "end");
    field.focus();
    paint();
  };
  const calc = calculator(text => { setMode("math"); insert(text); });
  tools.prepend(write, strike, panel);
  const tips = el("details", "math-tips");
  tips.innerHTML = '<summary>Regnetips og nedlasting</summary>' +
    '<p><strong>Brøk</strong> · Skriv telleren, trykk / og skriv nevneren. Trykk = for å fortsette. Skriv for eksempel 2*6 over 3*6. Velg «Stryk» og trykk på hver sekser.</p>' +
    '<p><strong>Uttrykk</strong> · Skriv for eksempel 2x + 3 = 11 og trykk Enter. Fortsett på samme linje eller bruk «Ny linje». Skriv x^2 for x².</p>' +
    '<p><strong>Kombiner</strong> · Sett inn ett ledd om gangen. Velg tegnet foran neste ledd i menyen ved siden av «Uttrykk». Bytt mellom brøker og uttrykk underveis.</p>' +
    '<button type="button">Last ned tavlen som bilde</button>';
  const saveImage = tips.querySelector("button");
  saveImage.onclick = async () => {
    if (pending()) {
      setMode("math");
      info.textContent = "Sett inn eller tøm det du har skrevet før du laster ned.";
      return;
    }
    saveImage.disabled = true;
    try {
      const photo = await capture();
      if (photo) downloadBlob(photo, "Regnetavle.png");
      else throw Error();
    } catch { hint.textContent = "Kunne ikke lagre tavlen. Prøv igjen."; }
    finally { saveImage.disabled = false; }
  };
  tools.append(calc, tips);
  const typingHelp = () => lower.hidden
    ? "Skriv en ligning eller et uttrykk. Bruk ^ for potens og Enter for å sette inn."
    : "Bruk · mellom faktorer. Trykk = for å fortsette med neste brøk.";
  function chooseType(isFraction) {
    lower.hidden = !isFraction;
    upper.placeholder = isFraction ? "Teller" : "f.eks. 2x + 3 = 11";
    upper.setAttribute("aria-label", isFraction ? "Teller" : "Uttrykk");
    field = upper;
    fraction.setAttribute("aria-pressed", isFraction);
    expression.setAttribute("aria-pressed", !isFraction);
    if (mode === "math") hint.textContent = typingHelp();
  }
  function values() {
    return { upper: upper.value, lower: lower.hidden ? "" : lower.value, sign: manual,
      row, left, color: color.value };
  }
  function suggest() {
    return manual ?? nextSign(visible, row, left);
  }
  function nextLine() {
    const next = rows.find(y => y > row && !visible.some(m => !m.strike && m.y === y));
    if (!next) {
      info.textContent = "Ingen ledig linje nedenfor. Trykk på tavlen for å velge en annen linje.";
      return;
    }
    row = next;
    manual = left = undefined;
    paint();
    upper.focus();
  }
  function commit() {
    if (!upper.value.trim() || (!lower.hidden && !lower.value.trim())) {
      info.textContent = lower.hidden ? "Skriv et uttrykk først." : "Skriv både teller og nevner.";
      (upper.value.trim() ? lower : upper).focus();
      return false;
    }
    try {
      const mark = nextTerm(ctx, visible, values());
      if (!validMath(mark)) throw Error("Del opp uttrykket i kortere ledd.");
      if (!add(mark)) return false;
      upper.value = lower.value = "";
      manual = left = undefined;
      upper.focus();
      paint();
      return true;
    } catch (e) {
      info.textContent = e.message;
      return false;
    }
  }
  fraction.onclick = () => { chooseType(true); paint(); upper.focus(); };
  expression.onclick = () => { chooseType(false); paint(); upper.focus(); };
  sign.onchange = () => { manual = sign.value; paint(); upper.focus(); };
  panel.querySelector(".math-commit").onclick = commit;
  panel.querySelector(".math-linebreak").onclick = nextLine;
  for (const key of ["+", "−", "·", "÷", "=", "(", ")", "x", "²", "^", "√", "π", "%", "±", "≤", "≥", "⇒"]) {
    const b = el("button", "", key);
    b.type = "button";
    b.onclick = () => {
      if (!lower.hidden && key === "=" && (upper.value || lower.value)) return commit();
      if (!upper.value && (lower.hidden || !lower.value) && operators.includes(key) && (suggest() || !["+", "−", "±"].includes(key))) {
        manual = key;
        upper.focus();
        paint();
      } else insert(key);
    };
    symbols.append(b);
  }
  for (const input of [upper, lower]) {
    input.onfocus = () => { field = input; };
    input.oninput = () => paint();
    input.onkeydown = e => {
      if (e.isComposing) return;
      if (!pending() && suggest() && !e.ctrlKey && !e.altKey && !e.metaKey && ["+", "*", "·", "÷"].includes(e.key)) {
        e.preventDefault();
        manual = mathText(e.key);
        paint();
        return;
      }
      if (e.key === "Enter" || (!lower.hidden && (e.key === "=" || (input === upper && e.key === "/")))) {
        e.preventDefault();
        if (!lower.hidden && input === upper && !lower.value && e.key !== "=") lower.focus();
        else if (e.key === "=" && !upper.value && !lower.value) {
          manual = "=";
          upper.focus();
          paint();
        } else if (commit() && e.shiftKey) nextLine();
      }
    };
  }
  function select(id, config) {
    if (sheet && current !== id) drafts.set(current, { ...values(), denominator: lower.value, fraction: !lower.hidden });
    const d = drafts.get(id);
    if (current !== id) {
      row = d?.row ?? rows[0];
      left = d?.left;
      manual = d?.sign;
      upper.value = d?.upper || "";
      lower.value = d?.denominator || "";
      chooseType(d?.fraction ?? true);
      calc.open = false;
    }
    sheet = config;
    current = id;
    write.hidden = strike.hidden = !sheet;
    calc.hidden = !sheet?.calculator;
    if (calc.hidden) calc.open = false;
    tips.hidden = !sheet;
    if (!sheet) tips.open = false;
    panel.hidden = true;
  }
  function switchMode(value) {
    mode = value;
    panel.hidden = !sheet || mode !== "math";
    write.setAttribute("aria-pressed", mode === "math");
    strike.setAttribute("aria-pressed", mode === "strike");
    if (mode === "math") hint.textContent = typingHelp();
    if (mode === "strike") hint.textContent = "Trykk på én faktor om gangen i telleren og nevneren. Velg «Regn» for å fortsette.";
    paint();
  }
  function preview(marks) {
    if (!sheet) return;
    visible = [...sheet.terms, ...marks.filter(m => m.kind === "math")];
    if (mode !== "math") return;
    sign.value = suggest();
    const d = values();
    if (d.upper.trim() || d.lower.trim()) {
      try {
        d.upper = d.upper.trim() || "□";
        if (!lower.hidden) d.lower = d.lower.trim() || "□";
        ctx.save();
        ctx.globalAlpha = 0.54;
        drawMath(ctx, nextTerm(ctx, visible, d));
        info.textContent = "Forhåndsvisning · Trykk «Sett inn» for å feste leddet.";
      } catch (e) { info.textContent = e.message; }
      finally { ctx.restore(); }
    } else {
      try {
        const slot = nextTerm(ctx, visible, { ...d, upper: "□" });
        ctx.save();
        ctx.strokeStyle = "#1d8168";
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 2;
        ctx.strokeRect(ctx.canvas.width * slot.x / 1000, ctx.canvas.height * (row - 75) / 1000,
          ctx.canvas.width * slot.w / 1000, ctx.canvas.height * 0.15);
        ctx.restore();
        info.textContent = "Linje " + (rows.indexOf(row) + 1) + " · Trykk på tavlen for å velge plass.";
      } catch (e) { info.textContent = e.message; }
    }
  }
  function point(x, y) {
    if (mode === "strike") {
      const factor = factorAt(ctx, visible, x, y);
      if (!factor) hint.textContent = "Trykk på en faktor. Skill faktorer med · eller * og sett parentes rundt summer.";
      else if (add(factor)) hint.textContent = "Faktoren er strøket. Trykk på en til eller velg «Regn».";
      return;
    }
    row = rows[Math.min(4, Math.floor(y / 200))];
    const occupied = visible.some(m => !m.strike && m.y === row && x <= m.x + m.w + 16);
    left = occupied ? undefined : Math.max(12, x);
    manual = undefined;
    paint();
    upper.focus({ preventScroll: true });
  }
  function pending() { return !!(upper.value.trim() || (!lower.hidden && lower.value.trim())); }
  return { select, switchMode, point, preview, commit, pending };
}
