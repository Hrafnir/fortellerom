import { home, inView, placed, onScreen, sourceOf } from "./kafe-plan.js?v=kd34";
import { downloadBlob } from "./kafe-film.js?v=kd38";
import { el } from "./view.js";
import { calculator } from "./kafe-kalkulator.js?v=kd36";
import { cellBounds, continuationX, lineBreakBefore, equalColumn, factorAt, halfLine, layoutMath, makeFormula, mathOrigin, mathRows, mathSpaceWidth, nextMathRow, panToMathEnd, rows, selectionAt, strikeKey, validMath } from "./kafe-regning.js?v=kd49";
import { gridX, gridY } from "./kafe-ruter.js?v=kd39";
import { fractionBlanks, operationBar, splitMathLine } from "./kafe-formel.js?v=kd49";
import { caretLines, caretPosition, clickPosition, verticalPosition, highlight } from "./kafe-markor.js?v=kd49";
import { sameRevision } from "./kafe-fellesregning.js?v=kd49";

export function mathEditor({ ctx, tools, color, hint, setMode, paint, add, capture, mine, undo, redo, viewport, continueBelow, continueRight, sharing = () => false }) {
  const panel = el("div", "math-panel");
  panel.innerHTML = '<div class="math-line">' +
    '<button type="button" class="math-align" aria-pressed="false" title="Still likhetstegnene under hverandre når du trykker Enter">Juster =</button>' +
    '<button type="button" class="math-operation" title="Vis hva du gjør på begge sider av ligningen"><span aria-hidden="true">│</span> Føring</button>' +
    '<button type="button" class="math-grid" aria-pressed="false" title="Skriv ett tegn i hver rute og brøker over to rader">Fest til ruter</button>' +
    '<span class="math-info" role="status"></span>' +
    '<button type="button" class="math-last subtle" hidden>Endre siste</button>' +
    '<button type="button" class="math-repeat" hidden>Bruk linjen over</button>' +
    '<button type="button" class="math-linebreak">Ny linje</button>' +
    '<button type="button" class="math-cancel" hidden>Avbryt</button>' +
    '<button type="button" class="primary math-commit">Sett inn</button></div>' +
    '<div class="math-symbols" role="group" aria-label="Matematiske tegn"></div>';
  // A native input at the caret handles composition, clipboard, selection
  // and mobile keyboards. Only the formatted maths is painted on the board.
  const cursor = el("div", "math-input");
  cursor.innerHTML = '<input type="text" aria-label="Regnestykke" maxlength="160" enterkeyhint="enter" ' +
    'aria-description="Skriv på tavlen. Enter gir ny linje. Pil opp og ned bytter mellom teller og nevner." ' +
    'autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">';
  cursor.hidden = true;
  const target = el("div", "math-factor");
  target.hidden = true;
  ctx.canvas.after(cursor, target);
  const input = cursor.querySelector("input"), info = panel.querySelector(".math-info");
  const submit = panel.querySelector(".math-commit"), cancel = panel.querySelector(".math-cancel");
  const repeat = panel.querySelector(".math-repeat");
  const align = panel.querySelector(".math-align"), operation = panel.querySelector(".math-operation");
  const snap = panel.querySelector(".math-grid");
  const linebreak = panel.querySelector(".math-linebreak"), last = panel.querySelector(".math-last");
  const write = el("button", "math-start", "Regn"), strike = el("button", "", "Stryk");
  const removeLast = el("button", "math-unstrike", "Angre stryking");
  removeLast.hidden = true;
  removeLast.title = "Fjern din siste synlige stryking på denne tavlen";
  write.type = strike.type = removeLast.type = "button";
  const drafts = new Map();
  let current, mode, sheet, row = rows[0], left, edit, suspended, equalAt;
  let aligning = false, snapping = false;
  const gridView = () => snapping && !snap.hidden ? viewport?.() ?? home : undefined;
  let fullRow, redoInput = false;
  let raw = [], visible = [], hitAreas = [], myStrikes = [];
  let lines = [], preferred, dragAnchor, saving = false;
  let ticket, peerCells = [], conflict = false, committed;
  const editing = () => !!edit;
  const pending = () => !!input.value.trim() || editing();
  const focus = () => {
    input.focus({ preventScroll: true });
    cursor.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  const report = message => {
    if (info.textContent !== message) info.textContent = message;
  };
  write.onclick = () => { setMode("math"); focus(); };
  strike.onclick = () => {
    if (mode === "math" && pending() && !finish()) return;
    setMode("strike");
    ctx.canvas.scrollIntoView({ block: "nearest" });
  };
  function insert(text) {
    if (input.value.length - input.selectionEnd + input.selectionStart + text.length > input.maxLength) return;
    // insertText participates in the same native undo stack as keyboard input.
    focus();
    if (document.activeElement === input && document.execCommand?.("insertText", false, text)) return;
    before = input.value;
    input.setRangeText(text, input.selectionStart, input.selectionEnd, "end");
    preferred = undefined;
    paintInput();
  }
  align.onclick = () => {
    aligning = !aligning;
    align.setAttribute("aria-pressed", aligning);
    paint();
    focus();
  };
  snap.onclick = () => {
    snapping = !snapping;
    snap.setAttribute("aria-pressed", snapping);
    paint();
    focus();
  };
  operation.onclick = () => {
    // Append to the whole expression even if the caret is in a fraction.
    if (!pending()) startEdit(lastOnRow());
    if (!input.value.trim()) return;
    const end = input.value.length;
    input.setSelectionRange(end, end);
    if (input.value.includes(operationBar)) focus();
    else insert(operationBar);
  };
  const symbols = panel.querySelector(".math-symbols");
  for (const key of ["/", "+", "−", "·", "÷", "=", "≈", "(", ")", "x", "²", "a²", "b²", "c²", "^", "√", "π", "%", "±", "≤", "≥", "⇒", "⇔"]) {
    const b = el("button", "", key === "/" ? "Brøk /" : key);
    b.type = "button";
    if (key === "/") b.title = "Skriv teller, / og nevner";
    if (key === "≈") b.title = "Tilnærmet lik, for eksempel 0,33 ≈ 1/3";
    b.onclick = () => insert(key);
    symbols.append(b);
  }
  const calc = calculator(text => { setMode("math"); insert(text); });
  tools.prepend(write, strike, removeLast, panel);
  const tips = el("details", "math-tips");
  tips.innerHTML = '<summary>Regnetips og nedlasting</summary>' +
    '<p><strong>Brøk</strong> · Klikk på tavlen og skriv 1/2 + 2/3 =. Trykk Enter for ny linje eller «Sett inn» for å fortsette på samme linje. Bruk ÷ når du vil vise et delingstegn.</p>' +
    '<p><strong>Avrunding</strong> · Velg «≈» for et avrundet svar, for eksempel 1/3 ≈ 0,33.</p>' +
    '<p><strong>Flere faktorer</strong> · Skriv 12/18 = (2*6)/(3*6). Velg «Stryk» og trykk på hver sekser. Fortsett med «Regn».</p>' +
    '<p><strong>Stryk en parentes</strong> · Skriv (x-4)/(x+2)(x-4). Velg «Stryk» og trykk på (x−4) i telleren og i nevneren. Trykk igjen for å fjerne en strek, eller velg «Angre stryking» for å fjerne din siste.</p>' +
    '<p><strong>Ny linje</strong> · Trykk Enter for å fortsette under regnestykket. Flytt markøren før et likhetstegn og trykk Enter for å få resten på linjen under. «Ny linje» fortsetter alltid under hele uttrykket.</p>' +
    '<p><strong>Rett sammen</strong> · Med «Regn» kan du klikke i et regnestykke en annen elev har begynt på. Klikk i en tom rute (□) for å fylle inn tallet. «Lagre endring» tar deg tilbake til der du var. Esc avbryter rettingen.</p>' +
    '<p><strong>Marker</strong> · Dobbeltklikk for å velge et tall, eller dra for å markere flere tegn.</p>' +
    '<p><strong>Piltaster</strong> · Bruk ← og → mellom tegn, og ↑ og ↓ mellom teller og nevner. Hold Skift inne for å markere.</p>' +
    '<p><strong>Ligninger</strong> · Slå på «Juster =» for å stille likhetstegnene under hverandre. Skriv 2x−4=x+15, velg «Føring» og skriv −x+4. Trykk Enter og skriv 2x−x=15+4. «Bruk linjen over» kopierer ligningen uten føringen.</p>' +
    '<p><strong>Fest til ruter</strong> gir hvert siffer, hver bokstav og hvert regnetegn én rute. Skriv 1/4+2/3 for å få brøkstreker og plusstegn på samme linje. Bruk − og + ved «Ruter» for å endre størrelsen på skjermen din.</p>' +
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
    return { text: input.value, row, left, edit, suspended, preferred, equalAt, ticket,
      selection: [input.selectionStart, input.selectionEnd, input.selectionDirection] };
  }
  function restore(draft) {
    fullRow = undefined;
    redoInput = false;
    input.value = draft?.text ?? "";
    if (draft?.selection) input.setSelectionRange(...draft.selection);
    preferred = draft?.preferred;
    row = draft?.row ?? rows[0];
    left = draft?.left;
    equalAt = draft?.equalAt;
    edit = draft?.edit;
    suspended = draft?.suspended;
    ticket = draft?.ticket;
    conflict = false;
  }
  function select(id, config, hasPicture) {
    if (current !== id) {
      if (sheet) drafts.set(current, state());
      restore(drafts.get(id) ?? config?.origin);
      calc.open = false;
      visible = hitAreas = raw = myStrikes = peerCells = [];
    }
    sheet = config;
    snap.hidden = !sheet || (sheet.overlay && !sheet.grid);
    current = id;
    write.hidden = !sheet;
    write.textContent = sheet?.overlay && hasPicture ? "Regn på bildet" : "Regn";
    removeLast.hidden = panel.hidden = cursor.hidden = true;
    // A photograph opens with the usual drawing tools. Resume unfinished
    // expressions when a pupil comes back after looking at another page.
    return !!sheet && (!sheet.overlay || pending());
  }
  function switchMode(value) {
    mode = value;
    const showTools = sheet && (!sheet.overlay || mode === "math" || mode === "strike");
    tools.classList.toggle("math-tools", !!showTools);
    strike.hidden = tips.hidden = !showTools;
    if (!showTools) tips.open = false;
    calc.hidden = !showTools || !sheet?.calculator;
    if (calc.hidden) calc.open = false;
    target.hidden = true;
    panel.hidden = !sheet || mode !== "math";
    cursor.hidden = panel.hidden || tools.inert;
    ctx.canvas.classList.toggle("math-writing", !cursor.hidden);
    write.setAttribute("aria-pressed", mode === "math");
    strike.setAttribute("aria-pressed", mode === "strike");
    if (mode === "math") hint.textContent = "Enter gir ny linje. Klikk i et regnestykke for å rette det. ↑ ↓ bytter mellom teller og nevner.";
    if (mode === "strike") hint.textContent = "Trykk på en faktor for å stryke den. Trykk igjen for å fjerne streken.";
    paint();
  }

  function lastFormula() {
    return raw.findLast(m => m.kind === "math" && m.formula && onScreen(m));
  }
  function lastOnRow() {
    if (left != null) return;
    return visible.findLast(m => m.y === row && m.group)?.group;
  }
  function startEdit(mark, span) {
    if (!mark) return;
    if (edit !== mark) {
      if (edit && input.value !== edit.source) {
        report("Lagre eller avbryt endringen først.");
        return;
      }
      const first = (mark.mathRev === 0 ? peerCells : visible).find(m => m.group === mark && m.part === 0);
      if (!first || first.x < 0 || first.x + mark.w > 1000) {
        report("Bruk Hånd for å få hele regnestykket på tavlen før du retter.");
        return;
      }
      // A pending line must not capture Enter when the next line is
      // edited. Preserve it on the board before moving the caret.
      if (!edit && pending() && !commit()) return;
      // Go back to the same position when the correction is done.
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
    paint();
  }
  function exitEdit() {
    if (suspended) restore(suspended);
    else restore({ row, left, equalAt });
    paint();
    focus();
  }
  last.onclick = () => startEdit(lastFormula());
  cancel.onclick = exitEdit;
  const changed = "En annen har endret stykket. Kopier det du vil beholde. Trykk Esc og åpne stykket på nytt.";
  function compose(preview) {
    if (conflict) throw Error(changed);
    const targetColumn = aligning ? (edit ? equalColumn(ctx, edit) : equalAt) : undefined;
    const formula = makeFormula(ctx, visible, { text: input.value, row, left: draftLeft(), color: color.value,
      edit, preview, equalAt: targetColumn, gridView: gridView() });
    if (!preview && sharing()) {
      if (!edit && ticket) formula.formula = ticket.formula;
      formula.mathRev = edit ? (edit.mathRev ?? 1) + 1 : 1;
      formula.mathKey = crypto.randomUUID();
      if (edit?.mathRev === 0) formula.takenFrom = edit.mathKey;
    }
    if (!preview && !validMath(placed(formula))) throw Error("Sjekk regnestykket eller del det opp.");
    const updated = edit && edit.mathRev !== 0 ? raw.map(m => m === edit ? formula : m) : [...raw, formula];
    const layout = layoutMath(ctx, updated);
    const line = layout.filter(m => m.kind === "math" && !m.strike && m.y === formula.y).sort((a, b) => a.x - b.x);
    if (line.some((m, i) => (m.group === formula && (m.x < 0 || m.x + m.w > 1000)) || (i && m.x < line[i - 1].x + line[i - 1].w)))
      throw Error("Ikke nok plass på linjen. Del opp regnestykket.");
    return { formula, layout };
  }
  function commit(publishDraft = false) {
    committed = undefined;
    if (!pending()) {
      if (input.value) input.value = "";
      return true;
    }
    try {
      if (!edit || input.value.trimEnd() !== edit.source || (publishDraft && edit.mathRev === 0)) {
        const { formula } = compose(false);
        saving = true;
        try { if (!add(formula)) return false; }
        finally { saving = false; }
        committed = formula.formula;
        row = formula.y;
      }
      // After «Sett inn», append to the same row. Cancelling, on the
      // other hand, keeps the exact column the pupil had selected.
      if (!edit) left = equalAt = undefined;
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
    const selected = edit?.formula;
    let start = left ?? visible.find(m => m.y === row && m.group)?.x ?? insertionX();
    const original = input.value;
    const line = fractionBlanks(original);
    if (line !== original) input.value = line;
    if (!commit(true)) {
      if (line !== original) input.value = original;
      return false;
    }
    const id = selected || committed;
    let first = visible.find(m => m.group && m.part === 0 &&
      (id ? m.group.formula === id : m.y === row && m.x === start));
    // Follow linked terms back to their own start, not another equation
    // sharing this row. A revision can have changed the printed origin.
    while (first?.group.after) {
      const prev = visible.find(m => m.part === 0 && m.group?.formula === first.group.after &&
        m.y === first.y && m.x < first.x);
      if (!prev) break;
      first = prev;
    }
    if (first) {
      row = first.y;
      start = first.x;
    }
    equalAt = equalColumn(ctx, first?.group);
    let next = nextMathRow(visible, row, start, first?.group.w, false, gridView());
    // Keep one extra grid step free so typing "/" on the new line
    // can expand a plain term into a fraction without leaving the board.
    const roomForFraction = next && (gridView() || next + halfLine(false) + halfLine(true) <= 1000);
    const dy = row >= 700 ? row - 500 : 500;
    if (!roomForFraction && continueBelow && (!next || row >= 700) && continueBelow(dy)) {
      row = Math.max(0, row - dy);
      next = nextMathRow(visible, row, start, first?.group.w, false, gridView());
    }
    if (next) row = next;
    else fullRow = row;
    left = start;
    paint();
    focus();
    return true;
  }
  function enterLine() {
    const at = input.selectionStart;
    const split = splitMathLine(input.value, at, input.selectionEnd);
    if (!split) return nextLine();
    const original = input.value;
    input.value = split[0];
    const saved = nextLine();
    // Keep both halves if e.g. a full board refuses the edit.
    input.value = saved ? split[1] : original;
    input.setSelectionRange(saved ? 0 : at, saved ? 0 : at);
    preferred = undefined;
    paint();
    focus();
  }
  // Copy an aligned expression. The copy remains editable
  // until committed and has no link back to the original formula or strikes.
  function lineAbove() {
    if (pending() || left == null) return;
    const first = visible.filter(m => m.y < row && m.x === left && m.group)
      .sort((a, b) => b.y - a.y)[0];
    if (!first) return;
    const y = first.y;
    const parts = [first.group];
    for (const m of visible) {
      if (m.y === y && m.group?.after === parts.at(-1).formula) parts.push(m.group);
    }
    const source = parts.map(m => m.source).join(" ").split(operationBar)[0].trimEnd();
    if (source.length <= input.maxLength) return source;
  }
  repeat.onclick = () => {
    const source = lineAbove();
    if (source) insert(source);
  };
  submit.onclick = () => commit(true);
  linebreak.onclick = nextLine;
  const activeEnd = () => input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd;
  const anchor = () => input.selectionDirection === "backward" ? input.selectionEnd : input.selectionStart;
  function move(pos, from = pos.at) {
    preferred = { part: pos.line.part, side: pos.line.side };
    input.setSelectionRange(Math.min(from, pos.at), Math.max(from, pos.at), from > pos.at ? "backward" : "forward");
    paint();
  }
  // Cross a timeline boundary only when there is no pending edit.
  function adjacentStep(key) {
    if (input.selectionStart !== input.selectionEnd || (edit ? input.value !== edit.source : input.value)) return false;
    const previous = key === "ArrowLeft";
    if (previous ? activeEnd() !== 0 : activeEnd() !== input.value.length) return false;
    const x = insertionX();
    const nearby = visible.filter(m => m.y === row && m.group && m.group !== edit
      && (previous ? m.x < x : m.x > x));
    nearby.sort((a, b) => previous ? b.x - a.x : a.x - b.x);
    const next = nearby[0]?.group;
    if (next) {
      const at = previous ? next.source.length : 0;
      startEdit(next, [at, at]);
      return true;
    }
    if (edit && !previous) {
      exitEdit();
      return true;
    }
    return false;
  }
  // Only the local keyboard can move the viewport. A repaint caused by a
  // classmate, an image or a video frame must never trigger a pan.
  let panBy = 0, lineFull = false, before = "";
  input.onbeforeinput = e => {
    // Some virtual keyboards send only beforeinput, without a keydown.
    if (!e.isComposing && ["insertLineBreak", "insertParagraph"].includes(e.inputType)) {
      e.preventDefault();
      enterLine();
      return;
    }
    before = input.value;
  };
  function paintInput() {
    const text = input.value;
    panBy = 0;
    lineFull = false;
    paint();
    if (lineFull && !panBy && !edit && text.startsWith(before) && before && text.length > before.length) {
      const split = lineBreakBefore(text);
      if (split > 0 && split <= before.length) {
        input.value = text.slice(0, split);
        nextLine();
        if (!pending()) {
          input.value = text.slice(split);
          preferred = undefined;
          paint();
          return;
        }
        input.value = text;
        paint();
      }
    }
    if (!panBy || !continueRight || !viewport) return;
    const dx = panBy, view = viewport();
    panBy = 0;
    const old = { left, equalAt, edit, suspended };
    if (left != null) left -= dx;
    if (equalAt != null) equalAt -= dx;
    if (edit) edit = inView(sourceOf(edit), { x: view.x + dx, y: view.y });
    if (suspended) suspended = { ...suspended,
      left: suspended.left == null ? undefined : Math.max(4, suspended.left - dx),
      equalAt: suspended.equalAt == null ? undefined : suspended.equalAt - dx };
    if (!continueRight(dx)) {
      ({ left, equalAt, edit, suspended } = old);
      paint();
    }
  }
  input.oninput = e => {
    redoInput = e.inputType === "historyUndo";
    preferred = undefined;
    paintInput();
  };
  const refresh = () => { if (!cursor.hidden && document.activeElement === input) paint(); };
  input.addEventListener("selectionchange", refresh);
  input.onselect = refresh;
  input.onkeyup = e => { if (e.key.startsWith("Arrow") || ["Home", "End"].includes(e.key)) refresh(); };
  input.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      if (e.ctrlKey || e.metaKey) commit(true);
      else enterLine();
    } else if (e.key === "Escape" && (pending() || input.value)) {
      e.preventDefault();
      e.stopPropagation();
      exitEdit();
    } else if (!pending() && (e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase())) {
      // Undoing the first symbol can empty the input. Redo still belongs to it.
      const forward = e.shiftKey || e.key.toLowerCase() === "y";
      if (forward && redoInput) return;
      e.preventDefault();
      redoInput = false;
      if (forward) redo();
      else undo();
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const step = e.key === "ArrowUp" ? -1 : 1;
      const pos = caretPosition(lines, activeEnd(), preferred);
      const other = pos && verticalPosition(lines, pos, step);
      if (other) move(other, e.shiftKey ? anchor() : other.at);
      else if (!pending() && step < 0 && lastFormula()) startEdit(lastFormula());
      else if (!pending()) {
        const next = step > 0 ? nextMathRow(visible, row, draftLeft() ?? 24, 40, false, gridView()) :
          mathRows(gridView()).findLast(y => y < row);
        if (!next) return;
        row = next;
        paint();
      }
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      preferred = undefined;
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && adjacentStep(e.key)) e.preventDefault();
    }
  };

  function showCaret(x, y, rawText = false) {
    const squared = edit ? !!edit.squared : !!gridView();
    if (!rawText && x > (squared ? 1000 : 992)) panBy = panToMathEnd(insertionX(), x, squared);
    cursor.classList.toggle("math-squared", squared);
    cursor.classList.toggle("math-raw", rawText);
    cursor.classList.toggle("has-selection", input.selectionStart !== input.selectionEnd);
    cursor.style.left = Math.min(rawText ? 660 : squared ? 999 : 992, Math.max(squared ? 1 : 4, x)) / 10 + "%";
    cursor.style.top = y / 10 + "%";
  }
  function outline(cells, dashed) {
    const { x } = cells[0];
    const right = Math.max(cells.at(-1).x + cells.at(-1).w, lines.at(-1).xs.at(-1) + 2);
    ctx.save();
    ctx.scale(ctx.canvas.width / 1000, ctx.canvas.height / 1000);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#258572";
    ctx.fillStyle = "rgba(25, 143, 114, 0.055)";
    if (dashed) ctx.setLineDash([7, 5]);
    ctx.beginPath();
    // Trace changes in height so the top border of a fraction never
    // crosses text in the preceding line over the plain part of this row.
    const bounds = cells.map(cellBounds);
    const { top, bottom } = bounds[0];
    if (bounds.every(b => b.top === top && b.bottom === bottom)) {
      ctx.roundRect(x - 2, top, right - x + 4, bottom - top, 7);
    } else {
      ctx.lineJoin = "round";
      ctx.moveTo(x - 2, top);
      for (let i = 1; i < cells.length; i++) {
        const edge = cells[i].x - (cells[i].squared ? 0 : 1.5);
        ctx.lineTo(edge, bounds[i-1].top);
        ctx.lineTo(edge, bounds[i].top);
      }
      ctx.lineTo(right + 2, bounds.at(-1).top);
      ctx.lineTo(right + 2, bounds.at(-1).bottom);
      for (let i = cells.length - 1; i > 0; i--) {
        const edge = cells[i].x - (cells[i].squared ? 0 : 1.5);
        ctx.lineTo(edge, bounds[i].bottom);
        ctx.lineTo(edge, bounds[i-1].bottom);
      }
      ctx.lineTo(x - 2, bottom);
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  function draftLeft() {
    const view = gridView();
    if (!view || edit || (left == null && visible.some(m => !m.strike && m.y === row))) return left;
    return mathOrigin(left ?? gridX, row, view).left;
  }
  function insertionX() {
    if (edit) return visible.find(m => m.group === edit)?.x ?? edit.x;
    const start = draftLeft();
    if (start != null) return start;
    const prior = visible.filter(m => !m.strike && m.y === row)
      .reduce((last, m) => !last || m.x > last.x ? m : last, null);
    return continuationX(prior, gridView());
  }
  function writing(text, x, y = row, squared = edit ? edit.squared : !!gridView(), after) {
    if (edit && text === edit.source) return null;
    const entry = { kind: "math", text, x, y, ...(squared && { squared }), color: edit?.color ?? color.value, formula: edit?.formula };
    if (!sharing()) return entry;
    if (edit) {
      if (edit.mathRev !== undefined) {
        entry.mathRev = edit.mathRev;
        entry.mathKey = edit.mathKey;
        if (!edit.mathRev) entry.takenFrom = edit.mathKey;
      }
    } else {
      // A line has one ID even before Enter. The key changes with its
      // content so a classmate cannot silently commit an obsolete draft.
      if (!ticket || ticket.text !== text)
        ticket = { formula: ticket?.formula ?? crypto.randomUUID(), text, mathKey: crypto.randomUUID() };
      Object.assign(entry, { formula: ticket.formula, mathRev: 0, mathKey: ticket.mathKey });
    }
    if (after) entry.after = after;
    return entry;
  }
  // Temporary peer lines are hit areas only. They never become operands,
  // strike targets, undo entries or recordings just because they are shown.
  function peerParts(live) {
    const cells = [];
    for (const entry of live) {
      if (entry.kind !== "math" || entry.mathRev !== 0 || entry.takenFrom || !entry.text.trim()) continue;
      try {
        const formula = makeFormula(ctx, [], {
          text: entry.text, left: sourceOf(entry).x, row: entry.y, color: entry.color, squared: entry.squared, preview: true,
        });
        Object.assign(formula, { x: entry.x, formula: entry.formula, mathRev: 0, mathKey: entry.mathKey, after: entry.after });
        cells.push(...layoutMath(ctx, [formula]));
      } catch { /* Raw, temporarily invalid expressions do not have hit areas yet. */ }
    }
    return cells;
  }
  function preview(marks, layoutCells, live = []) {
    const fixed = sheet?.terms.map(term=>inView(term,viewport?.())).filter(onScreen);
    if (!sheet) return;
    raw = marks;
    peerCells = peerParts(live);
    visible = [...fixed, ...layoutCells.filter(m => m.kind === "math" && onScreen(m))];
    hitAreas = visible;
    const drawn = new Set(visible.filter(m => m.strike).map(strikeKey));
    myStrikes = raw.filter(m => m.kind === "math" && m.strike && mine(m) && drawn.has(strikeKey(m)));
    removeLast.hidden = strike.hidden || (mode !== "strike" && !myStrikes.length);
    removeLast.disabled = !myStrikes.length || editing();
    lines = [];
    if (saving) return;
    // Validate the base even when the pupil has picked up another tool.
    // A pending line may later be committed by panning or changing pages.
    conflict = false;
    if (edit) {
      const saved = raw.find(m => m.kind === "math" && m.formula === edit.formula);
      const current = saved ?? peerCells.find(m => m.group.formula === edit.formula)?.group;
      if (sameRevision(edit, current)) edit = current;
      else if (input.value === edit.source) {
        if (current) {
          edit = current;
          row = current.y;
          input.value = current.source;
        } else restore(suspended);
      } else conflict = true;
    } else if (!pending()) ticket = undefined;
    else if (ticket) {
      const saved = raw.find(m => m.kind === "math" && m.formula === ticket.formula);
      if (saved?.takenFrom === ticket.mathKey) restore({ row: saved.y });
      else if (saved) conflict = true;
    }
    if (mode !== "math") return;
    // A pan can leave the original cursor between grid lines. Never move
    // an existing formula while editing it or appending to the same row.
    const view = gridView();
    if (view && !edit && !lastOnRow()) row = mathOrigin(0, row, view).row;
    last.hidden = pending() || !lastFormula();
    cancel.hidden = !pending();
    repeat.hidden = !lineAbove();
    operation.disabled = !input.value.trim() && (editing() || !lastOnRow());
    submit.disabled = !input.value.trim();
    const title = edit ? "Lagre endring" : "Sett inn";
    if (submit.textContent !== title) submit.textContent = title;
    panel.classList.toggle("math-editing", !!edit);
    cursor.classList.toggle("math-empty", !pending() && left == null && !visible.length && row === mathRows(view)[0]);
    if (conflict) {
      showCaret(insertionX(), row, true);
      report(changed);
      return;
    }
    if (!pending()) {
      const x = insertionX();
      const indent = input.value ? Math.round(activeEnd() * mathSpaceWidth(ctx, !!view)) : 0;
      showCaret(x + (view ? 0 : 6) + indent, row);
      if (fullRow === row) report("Ingen ledig linje nedenfor. Klikk et ledig sted eller velg en ny tavle.");
      else if (x > (view ? 1000 - gridX : 964)) report("Linjen er full. Velg en ny linje.");
      else if (!repeat.hidden) report("Skriv neste trinn her.");
      else if (sheet.overlay) report("Klikk der du vil regne. Enter gir ny linje.");
      else report(last.hidden ? "Klikk på tavlen og skriv f.eks. 1/2 + 2/3 =" : "Klikk på tavlen for å skrive eller rette.");
      return;
    }
    try {
      const { formula, layout } = compose(true);
      hitAreas = [...fixed, ...layout.filter(m => m.kind === "math" && onScreen(m))];
      const active = hitAreas.filter(m => m.group === formula);
      lines = caretLines(ctx, active, input.value);
      const pos = caretPosition(lines, activeEnd(), preferred);
      if (!pos) throw Error("Fullfør regnestykket på tavlen.");
      showCaret(pos.x, pos.y);
      report(input.value.trimEnd().endsWith(operationBar) ? "Skriv hva du gjør på begge sider, f.eks. −x+4." :
        edit ? "Enter gir ny linje. Esc avbryter." : "Enter gir ny linje. «Sett inn» fortsetter på samme linje.");
      const entry = writing(formula.source, active[0].x, formula.y, formula.squared, formula.after);
      if (!edit && ticket && live.some(m => m.formula === ticket.formula && m.takenFrom === ticket.mathKey)) {
        report("En annen elev fortsetter på stykket ditt.");
        return { layout: layoutCells, writing: entry };
      }
      return { layout, editingFormula: edit?.formula ?? ticket?.formula, writing: entry, outline: () => {
        outline(active, !edit);
        highlight(ctx, lines, input.selectionStart, input.selectionEnd);
      } };
    } catch (e) {
      panBy = e.panBy || 0;
      lineFull = !!e.lineFull;
      // Temporarily invalid input still belongs in the live preview.
      // The stricter commit path remains the only way into a recording.
      const x = insertionX();
      showCaret(x, row, true);
      report(e.message);
      return {
        layout: edit ? layoutMath(ctx, raw.filter(m => m !== edit)) : layoutCells,
        editingFormula: edit?.formula ?? ticket?.formula,
        writing: writing(input.value, Math.min(992, x)),
      };
    }
  }

  function hit(x, y) {
    const contains = m => {
      if (m.strike || x < m.x - 1 || x > m.x + m.w + 1) return false;
      const { top, bottom } = cellBounds(m);
      return y >= top && y < bottom;
    };
    const cell = hitAreas.find(contains) ?? peerCells.find(contains);
    if (cell || !input.value.endsWith(" ")) return cell;
    const end = lines.at(-1);
    if (end && Math.abs(end.y - y) < (end.squared ? gridY / 2 : 31) && x >= end.xs[0] && x <= end.xs.at(-1) + 2)
      return hitAreas.find(m => m.group && !raw.includes(m.group) && m.part === end.part);
  }
  function canEdit(x, y) {
    const cell = hit(x, y);
    return !cell || !!cell.group;
  }
  function hasFormula(x, y) {
    return !!sheet && !!hit(x, y)?.group && canEdit(x, y);
  }
  function hover(x, y) {
    const factor = x == null ? null : factorAt(ctx, visible, x, y);
    target.hidden = !factor;
    ctx.canvas.style.cursor = factor ? "pointer" : "";
    if (!factor) return;
    target.classList.toggle("math-squared", !!factor.squared);
    target.style.left = factor.x / 10 + "%";
    target.style.top = factor.y / 10 + "%";
    target.style.width = factor.w / 10 + "%";
  }
  function removeStrike(mark) {
    if (mark && add({ ...mark, removed: true }))
      hint.textContent = "Streken er fjernet. Velg «Angre» for å hente den tilbake.";
  }
  removeLast.onclick = () => removeStrike(myStrikes.at(-1));

  function toggleStrike(x, y) {
    const factor = factorAt(ctx, visible, x, y);
    const key = factor && strikeKey(factor);
    // An older recording may have one long stroke over several factors.
    const existing = visible.find(m => m.strike && strikeKey(m) === key)
      ?? visible.find(m => m.strike && Math.abs(y - m.y) < (m.squared ? gridY / 2 : 38) && x >= m.x && x <= m.x + m.w);
    if (existing) {
      const own = myStrikes.find(m => strikeKey(m) === strikeKey(existing));
      if (own) removeStrike(own);
      else hint.textContent = "En annen elev har strøket denne faktoren. Du kan bare fjerne egne streker.";
    } else if (!factor) {
      hint.textContent = "Trykk på en hel faktor. Sett parentes rundt summer og differanser, f.eks. (x−4).";
    } else if (add(factor)) {
      hint.textContent = "Faktoren er strøket. Trykk igjen for å fjerne streken, eller velg «Regn» for å fortsette.";
    }
  }

  function point(x, y, extend) {
    dragAnchor = undefined;
    if (mode === "strike") {
      toggleStrike(x, y);
      return;
    }
    const cell = hit(x, y);
    if (cell && !canEdit(x, y)) {
      report("Lærerens oppgave ligger fast. Velg et ledig sted.");
      return;
    }
    if (cell?.group) {
      if (raw.includes(cell.group) || cell.group.mathRev === 0) {
        startEdit(cell.group);
        if (!sameRevision(edit, cell.group)) return;
        extend = false;
      }
      const pos = clickPosition(lines, x, y, cell.part);
      if (!pos) return;
      const span = pos.line.side ? cell.bottom : cell.top;
      if (!extend && span && cell.group.source.slice(...span) === "□") {
        input.setSelectionRange(...span);
        paint();
        focus();
        return true;
      }
      dragAnchor = extend ? anchor() : pos.at;
      move(pos, dragAnchor);
      focus();
      return true;
    }

    if (edit && edit.source === input.value) exitEdit();
    if (pending()) {
      // A click outside the draft must not move or commit it by accident.
      report("Trykk Enter for å lagre eller Esc for å avbryte først.");
      focus();
      return;
    }
    fullRow = undefined;
    equalAt = undefined;
    if (input.value) input.value = "";
    ({ row, left } = mathOrigin(x, y, gridView()));
    preferred = undefined;
    paint();
    focus();
  }
  function drag(x, y) {
    if (dragAnchor == null) return;
    const cell = hit(x, y);
    const part = cell?.group && !raw.includes(cell.group) ? cell.part : undefined;
    const pos = clickPosition(lines, x, y, part);
    if (pos) move(pos, dragAnchor);
  }
  function selectToken(x, y) {
    const cell = hit(x, y);
    if (!cell?.group || raw.includes(cell.group)) return;
    const span = selectionAt(ctx, cell, x, y);
    const offset = cell.group.source.length - input.value.trimEnd().length;
    input.setSelectionRange(...span.map(n => Math.max(0, n - offset)));
    paint();
  }
  function deactivate() {
    cursor.hidden = target.hidden = true;
    ctx.canvas.classList.remove("math-writing");
  }
  function resetPosition() {
    if(!pending()) restore();
    dragAnchor=undefined;
    hover();
  }
  return { resetPosition, select, switchMode, point, hover, canEdit, hasFormula, drag, selectToken, deactivate, preview, editing, finish };
}
