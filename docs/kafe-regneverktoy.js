import { downloadBlob } from "./kafe-film.js";
import { el } from "./view.js";
import { calculator } from "./kafe-kalkulator.js";
import { factorAt, layoutMath, makeFormula, rows, selectionAt, validMath } from "./kafe-regning.js?v=regn2";

export function mathEditor({ ctx, tools, color, hint, setMode, paint, add, capture, mine, undo, redo }) {
  const panel = el("div", "math-panel");
  panel.innerHTML = '<div class="math-line">' +
    '<div class="math-input"><input type="text" aria-label="Regnestykke" maxlength="160" enterkeyhint="done" ' +
    'autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Skriv f.eks. 1/2 + 2/3 ="></div>' +
    '<button type="button" class="primary math-commit">Sett inn</button>' +
    '<button type="button" class="math-linebreak">Ny linje</button>' +
    '<button type="button" class="math-cancel" hidden>Avbryt</button></div>' +
    '<div class="math-symbols" role="group" aria-label="Matematiske tegn"></div>' +
    '<div class="math-bottom"><span class="math-info" role="status"></span>' +
    '<button type="button" class="math-last subtle" hidden>Endre siste</button></div>';
  const input = panel.querySelector("input"), info = panel.querySelector(".math-info");
  const submit = panel.querySelector(".math-commit"), cancel = panel.querySelector(".math-cancel");
  const linebreak = panel.querySelector(".math-linebreak"), last = panel.querySelector(".math-last");
  const write = el("button", "", "Regn"), strike = el("button", "", "Stryk");
  write.type = strike.type = "button";
  const drafts = new Map();
  let current, mode, sheet, row = rows[0], left, edit, suspended;
  let raw = [], visible = [], hitAreas = [];
  const editing = () => !!edit;
  const pending = () => !!input.value.trim() || editing();
  const focus = () => {
    input.focus({ preventScroll: true });
    panel.scrollIntoView({ block: "nearest" });
  };
  const report = message => {
    if (info.textContent !== message) info.textContent = message;
  };
  write.onclick = () => { setMode("math"); input.focus(); };
  strike.onclick = () => {
    if (mode === "math" && pending() && !finish()) return;
    setMode("strike");
    ctx.canvas.scrollIntoView({ block: "nearest" });
  };
  function insert(text) {
    if (input.value.length - input.selectionEnd + input.selectionStart + text.length > input.maxLength) return;
    input.setRangeText(text, input.selectionStart, input.selectionEnd, "end");
    focus();
    paint();
  }
  const symbols = panel.querySelector(".math-symbols");
  for (const key of ["/", "+", "−", "·", "÷", "=", "(", ")", "x", "²", "^", "√", "π", "%", "±", "≤", "≥", "⇒", "⇔"]) {
    const b = el("button", "", key === "/" ? "Brøk /" : key);
    b.type = "button";
    if (key === "/") b.title = "Skriv teller, / og nevner";
    b.onclick = () => insert(key);
    symbols.append(b);
  }
  const calc = calculator(text => { setMode("math"); insert(text); });
  tools.prepend(write, strike, panel);
  const tips = el("details", "math-tips");
  tips.innerHTML = '<summary>Regnetips og nedlasting</summary>' +
    '<p><strong>Brøk</strong> · Skriv 1/2 + 2/3 = i ett felt og trykk Enter. Bruk ÷ når du vil vise et delingstegn.</p>' +
    '<p><strong>Flere faktorer</strong> · Skriv 12/18 = (2*6)/(3*6). Velg «Stryk» og trykk på hver sekser. Fortsett med «Regn».</p>' +
    '<p><strong>Rett en feil</strong> · Trykk på en teller, en nevner eller et annet ledd du selv har satt inn. Rett i feltet og trykk Enter. Esc avbryter. Pil opp henter siste innsetting når feltet er tomt.</p>' +
    '<p><strong>Ligninger</strong> · Skriv f.eks. 2x + 3 = 11. Bruk ^ for potenser og Skift + Enter for å fortsette på neste linje.</p>' +
    '<button type="button">Last ned tavlen som bilde</button>';
  const saveImage = tips.querySelector("button");
  saveImage.onclick = async () => {
    if (pending()) {
      setMode("math");
      report("Lagre eller avbryt det du har skrevet før du laster ned.");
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

  function state() {
    return { text: input.value, row, left, edit, suspended };
  }
  function restore(draft) {
    input.value = draft?.text ?? "";
    row = draft?.row ?? rows[0];
    left = draft?.left;
    edit = draft?.edit;
    suspended = draft?.suspended;
  }
  function select(id, config) {
    if (current !== id) {
      if (sheet) drafts.set(current, state());
      restore(drafts.get(id));
      calc.open = false;
      visible = hitAreas = raw = [];
    }
    sheet = config;
    current = id;
    write.hidden = strike.hidden = tips.hidden = !sheet;
    if (!sheet) tips.open = false;
    calc.hidden = !sheet?.calculator;
    if (calc.hidden) calc.open = false;
    panel.hidden = true;
  }
  function switchMode(value) {
    mode = value;
    panel.hidden = !sheet || mode !== "math";
    write.setAttribute("aria-pressed", mode === "math");
    strike.setAttribute("aria-pressed", mode === "strike");
    if (mode === "math") hint.textContent = "Bruk / for brøk og ÷ for deling. Skift + Enter gir ny linje.";
    if (mode === "strike") hint.textContent = "Trykk på én faktor om gangen. Velg «Regn» for å fortsette.";
    paint();
  }

  function lastFormula() {
    return raw.findLast(m => m.kind === "math" && m.formula && mine(m));
  }
  function startEdit(mark, span) {
    if (!mark) return;
    if (edit !== mark) {
      if (edit && input.value !== edit.source) {
        report("Lagre eller avbryt endringen først.");
        return;
      }
      // Go back to the same line and draft when the correction is done.
      if (!edit) suspended = state();
      edit = mark;
      row = mark.y;
      left = undefined;
      input.value = mark.source;
      paint();
    }
    focus();
    if (span) input.setSelectionRange(...span);
    else input.select();
  }
  function exitEdit() {
    if (suspended) restore(suspended);
    else restore({ row });
    paint();
    focus();
  }
  last.onclick = () => startEdit(lastFormula());
  cancel.onclick = exitEdit;
  function compose(preview) {
    const formula = makeFormula(ctx, visible, { text: input.value, row, left, color: color.value, edit, preview });
    if (!preview && !validMath(formula)) throw Error("Sjekk regnestykket eller del det opp.");
    const updated = edit ? raw.map(m => m === edit ? formula : m) : [...raw, formula];
    const layout = layoutMath(ctx, updated);
    const line = layout.filter(m => m.kind === "math" && !m.strike && m.y === row).sort((a, b) => a.x - b.x);
    if (line.some((m, i) => m.x + m.w > 1000 || (i && m.x < line[i - 1].x + line[i - 1].w)))
      throw Error("Ikke nok plass på linjen. Del opp regnestykket.");
    return { formula, layout };
  }
  function commit() {
    if (!pending()) return true;
    try {
      if (!edit || input.value.trim() !== edit.source) {
        const { formula } = compose(false);
        if (!add(formula)) return false;
      }
      exitEdit();
      return true;
    } catch (e) {
      report(e.message);
      focus();
      return false;
    }
  }
  function finish() {
    return commit() && (!pending() || commit());
  }
  function nextLine() {
    if (!commit()) return;
    const next = rows.find(y => y > row && !visible.some(m => !m.strike && m.y === y));
    if (!next) {
      report("Ingen ledig linje nedenfor. Velg en annen linje eller en ny tavle.");
      return;
    }
    row = next;
    left = undefined;
    paint();
    focus();
  }
  submit.onclick = commit;
  linebreak.onclick = nextLine;
  input.oninput = () => paint();
  input.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.shiftKey) nextLine();
      else commit();
    } else if (e.key === "Escape" && edit) {
      e.preventDefault();
      e.stopPropagation();
      exitEdit();
    } else if (!pending() && e.key === "ArrowUp") {
      e.preventDefault();
      startEdit(lastFormula());
    } else if (!pending() && (e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase())) {
      e.preventDefault();
      if (e.shiftKey || e.key.toLowerCase() === "y") redo();
      else undo();
    }
  };

  function outline(x, y, w, dashed) {
    ctx.save();
    ctx.scale(ctx.canvas.width / 1000, ctx.canvas.height / 1000);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#258572";
    ctx.fillStyle = "rgba(25, 143, 114, 0.055)";
    if (dashed) ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.roundRect(x - 2, y - 84, w + 4, 168, 7);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  function preview(marks, placed) {
    if (!sheet) return;
    raw = marks;
    visible = [...sheet.terms, ...placed.filter(m => m.kind === "math")];
    hitAreas = visible;
    if (mode !== "math") return;
    last.hidden = !!edit || !lastFormula();
    cancel.hidden = !edit;
    linebreak.hidden = !!edit;
    submit.disabled = !input.value.trim();
    const title = edit ? "Lagre endring" : "Sett inn";
    if (submit.textContent !== title) submit.textContent = title;
    panel.classList.toggle("math-editing", !!edit);
    if (pending()) {
      try {
        const { formula, layout } = compose(true);
        hitAreas = [...sheet.terms, ...layout.filter(m => m.kind === "math")];
        const first = hitAreas.find(m => m.group === formula);
        // add() paints the saved revision before it returns to commit().
        if (!first) return;
        report(edit ? "Retter på linje " + (row / 200 + .5) + " · Enter lagrer, Esc avbryter."
          : "Forhåndsvisning · Trykk Enter for å sette inn.");
        return { layout, outline: () => outline(first.x, row, formula.w, !edit) };
      } catch (e) {
        report(e.message);
        if (edit) {
          const first = visible.find(m => m.group === edit);
          if (first) return { outline: () => outline(first.x, row, edit.w, false) };
        }
      }
    } else {
      const x = left ?? Math.max(24, ...visible.filter(m => !m.strike && m.y === row).map(m => m.x + m.w + 7));
      if (x > 964) { report("Linjen er full. Velg en ny linje."); return; }
      const tip = last.hidden ? "Trykk Enter for å sette inn." : "Trykk på et tall eller tegn på tavlen for å rette det.";
      report("Linje " + (rows.indexOf(row) + 1) + " · " + tip);
      return { outline: () => outline(x, row, 23, true) };
    }
  }

  function hit(x, y) {
    return hitAreas.find(m => !m.strike && Math.abs(m.y - y) < 86 && x >= m.x - 1 && x <= m.x + m.w + 1);
  }
  function canEdit(x, y) {
    const group = hit(x, y)?.group;
    return !!group && (mine(group) || !raw.includes(group));
  }
  function point(x, y) {
    if (mode === "strike") {
      const factor = factorAt(ctx, visible, x, y);
      if (!factor) hint.textContent = "Trykk på en faktor. Skill faktorer med · eller * og sett parentes rundt summer.";
      else if (add(factor)) hint.textContent = "Faktoren er strøket. Trykk på en til eller velg «Regn».";
      return;
    }
    const cell = hit(x, y);
    if (cell?.group && canEdit(x, y)) {
      const span = selectionAt(ctx, cell, x, y);
      if (mine(cell.group)) startEdit(cell.group, span);
      else {
        // This is the local preview, which is not on the shared timeline yet.
        focus();
        const offset = cell.group.source.length - input.value.trimEnd().length;
        input.setSelectionRange(...span.map(n => Math.max(0, n - offset)));
      }
      return;
    }
    if (edit) {
      report("Lagre eller avbryt endringen før du bytter plass.");
      return;
    }
    row = rows[Math.min(4, Math.floor(y / 200))];
    const occupied = visible.some(m => !m.strike && m.y === row && x <= m.x + m.w + 16);
    left = occupied ? undefined : Math.max(12, x);
    paint();
    if (cell) report("Du kan bare rette egne regnestykker. Du kan fortsette på samme linje.");
    focus();
  }
  return { select, switchMode, point, canEdit, preview, editing, finish };
}
