import { inView, placed } from "./kafe-plan.js?v=kd34";
import { gridPosition, gridX, gridY } from "./kafe-ruter.js?v=kd39";
import { operationBar, parseFormula } from "./kafe-formel.js?v=kd49";
import { validRevision } from "./kafe-fellesregning.js?v=kd49";

// x, y and w are thousandths of the board. Each committed term or strike
// belongs to its author's timeline. Revisions can refer to any shared line.
export const operators = ["", "=", "+", "−", "·", "÷", ":", "≈", "≠", "<", ">", "≤", "≥", "⇒", "⇔", "±"];
// These are the storage baselines in existing .kafe files. The editor can
// put a line between them using the usual world offset in placed().
export const rows = [100, 200, 300, 400, 500, 600, 700, 800, 900];
// One grid square above and below plain text, two for a stacked fraction.
export const halfLine = fraction => fraction ? 2 * gridY : gridY;
export function nearestRow(y) {
  return rows.reduce((best, row) => Math.abs(row - y) < Math.abs(best - y) ? row : best);
}

// A squared formula starts at a cell's left edge. Its y is the centre
// of the first row, even when a denominator is added to the row below.
const middle = gridY / 2;
const lastRow = 1000 - gridY - middle;
export function mathOrigin(x, y, gridView) {
  if (!gridView) return { left: Math.max(4, Math.min(944, x - 6)), row: nearestRow(y) };
  const [left, top] = gridPosition(x - gridX / 2, y - middle, gridView, 1000 - gridX, lastRow - middle);
  return { left, row: top + middle };
}

export function mathRows(gridView) {
  const result = [];
  const step = gridView ? gridY : 2 * halfLine(false);
  for (let y = mathOrigin(0, 0, gridView).row; y <= (gridView ? lastRow : 1000 - halfLine(true)); y += step) result.push(y);
  return result;
}
// Only the part of a line that actually contains a fraction needs extra
// height. In 0,33=1/3 the decimal can sit directly below a short equation.
export function tallCell(cell) {
  return !!cell.lower || (cell.upper === operationBar && !!cell.group && parts(cell.group).some(c => c.lower));
}
export function cellBounds(cell) {
  if (cell.squared) return { top: cell.y - middle, bottom: cell.y + middle + (tallCell(cell) || cell.onBar ? gridY : 0) };
  const half = halfLine(tallCell(cell));
  return { top: cell.y - half, bottom: cell.y + half };
}
function clearBelow(marks, row, spans, sameLine = false) {
  let lower = row;
  for (const m of marks) {
    if (m.kind !== "math" || m.strike || (sameLine && m.y === row)) continue;
    const distance = Math.abs(m.y - row);
    if (distance >= 2 * halfLine(true)) continue;
    const { top, bottom } = cellBounds(m);
    for (const span of spans) {
      if (m.x < span.right && m.x + m.w > span.left && row - span.above < bottom && row + span.below > top)
        lower = Math.max(lower, bottom + span.above);
    }
  }
  return lower;
}
function freeRow(marks, start, spans, gridView) {
  const snap = y => gridView ? Math.ceil((y + gridView.y - middle) / gridY) * gridY - gridView.y + middle : y;
  let y = snap(start);
  while (y <= (gridView ? lastRow : 1000 - halfLine(true))) {
    const below = clearBelow(marks, y, spans);
    if (below === y) return y;
    y = snap(below);
  }
}
export function nextMathRow(placed, row, left, width = 40, fraction = false, gridView) {
  const above = gridView ? middle : halfLine(fraction);
  const below = gridView && fraction ? middle + gridY : above;
  return freeRow(placed, row + (gridView ? gridY : halfLine(false) + above), [{ left, right: left + width, above, below }], gridView);
}
const height = 562.5;
const signWidth = 35;
const validText = s => typeof s === "string" && s.length <= 72 && !/[\u0000-\u001f\u007f]/.test(s);
const formulaId = s => typeof s === "string" && /^[a-f0-9-]{36}$/.test(s);
const gap = 3;
function recordedCells(m, preview) {
  const cells = parseFormula(m.source, preview, !!m.grouped);
  // A manually pasted │ in an older file had no padding of its own.
  if (m.source.includes(operationBar) && cells.length !== m.widths.length)
    return parseFormula(m.source, preview, !!m.grouped, false);
  return cells;
}
export function validMath(m) {
  if (!validRevision(m)) return false;
  if (![m.x, m.y, m.w].every(Number.isInteger) || m.x < 0 || m.w < 2 || m.x + m.w > 1000) return false;
  if (m.squared !== undefined && m.squared !== true) return false;
  if (m.removed !== undefined && (m.strike !== true || m.removed !== true)) return false;
  if (m.grouped !== undefined && (!m.formula || m.grouped !== true)) return false;
  if (m.strike === true) return m.formula === undefined && m.y >= 25 && m.y <= 975 &&
    (m.target === undefined || (formulaId(m.target) && Number.isInteger(m.part) && m.part >= 0 && m.part < 40 &&
      Number.isInteger(m.factor) && m.factor >= 0 && m.factor < 72 && (m.line === 0 || m.line === 1) && validText(m.value)));
  if (m.formula !== undefined) {
    if (!formulaId(m.formula) || (m.after !== undefined && (!formulaId(m.after) || m.after === m.formula)) ||
        m.strike !== undefined || !rows.includes(m.y) || typeof m.source !== "string" ||
        !Array.isArray(m.widths) || m.widths.length > 40 ||
        !m.widths.every(w => Number.isInteger(w) && w >= 10 && w <= 1000) ||
        m.widths.reduce((n, w) => n + gap + w, -gap) !== m.w) return false;
    try {
      const cells = recordedCells(m, false);
      return cells.length === m.widths.length && (!m.squared ||
        paperParts(cells, m.source).every((p, i) => p.width === m.widths[i]));
    }
    catch { return false; }
  }
  return m.strike === undefined && rows.includes(m.y) && operators.includes(m.sign) &&
    m.w >= (m.sign ? signWidth : 0) + 10 && validText(m.upper) && !!m.upper.trim() &&
    validText(m.lower) && (!m.lower || !!m.lower.trim());
}

const raised = "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻ";
const superscript = Object.fromEntries([..."0123456789+−abcdefghijklmnoprstuvwxyz"].map((c, i) => [c, raised[i]]));
export function mathText(s) {
  return s.trim().replaceAll("*", "·").replaceAll("-", "−")
    .replaceAll("/", "÷").replaceAll("<=>", "⇔").replaceAll(">=", "≥").replaceAll("<=", "≤")
    .replaceAll("!=", "≠").replaceAll("=>", "⇒").replace(/\bpi\b/gi, "π")
    .replace(/\bsqrt\(/gi, "√(")
    .replace(/\^(?:\(([0-9a-pr-z+−]+)\)|(−?\d+|[a-pr-z]))/g, (_, a, b) =>
      [...(a || b)].map(c => superscript[c]).join(""));
}

// Split a product only at the outer level. In particular, (a+b)(c-d)
// is two factors, while neither term inside either sum can be crossed out.
export function factors(s, implicit = true) {
  if (s === operationBar) return [];
  let level = 0, start = 0;
  const ranges = [];
  function append(end) {
    const part = s.slice(start, end), text = part.trim();
    if (!text) return false;
    ranges.push({ start: start + part.indexOf(text), text });
    return true;
  }
  for (let i = 0; i <= s.length; i++) {
    if (s[i] === "(") {
      if (implicit && !level && /(?:\)|^[+−-]?\d+(?:[.,]\d+)?)$/.test(s.slice(start, i).trim())) {
        append(i);
        start = i;
      }
      level++;
    }
    if (s[i] === ")") level--;
    if (level < 0) return [];
    if (level) continue;
    if ((/[+−-]/.test(s.charAt(i)) && s.slice(start, i).trim()) ||
        /[=÷:<>±≈≠≤≥]/.test(s.charAt(i))) return [];
    if (i === s.length || /[·×*]/.test(s[i])) {
      if (!append(i)) return [];
      start = i + 1;
    }
  }
  return level ? [] : ranges;
}

const font = '32px "Cambria Math", "STIX Two Math", "Times New Roman", serif';
const paperFont = size => font.replace("32px", size + "px");
const paperWidth = text => [...text].length * gridX;
// Keep the file format's three-unit inter-part gap inside the last square.
// A space trimmed by the parser between two parts still takes a full square.
function paperParts(cells, source) {
  return cells.map(({ upper, lower, top }, i) => {
    const previous = cells[i - 1];
    const from = previous && (previous.bottom || previous.top)[1];
    const indent = previous ? (source.slice(from, top[0]).match(/\s/g)?.length ?? 0) * gridX : 0;
    const w = Math.max(paperWidth(mathText(upper)), paperWidth(mathText(lower)));
    const width = indent + w - (i === cells.length - 1 ? 0 : gap);
    return { indent, w, width };
  });
}
export function mathSpaceWidth(ctx, squared) {
  if (squared) return gridX;
  ctx.save();
  ctx.font = font;
  const width = ctx.measureText(" ").width;
  ctx.restore();
  return width;
}

export function termSize(ctx, upper, lower, sign) {
  if (upper === operationBar && !lower) return 18;
  ctx.save();
  ctx.font = font;
  const size = Math.max(...[upper, lower].map(s => ctx.measureText(s).width));
  ctx.restore();
  return Math.ceil(size + (lower ? 23 : 12) + (sign ? signWidth : 0));
}

// All recordings retain their original horizontal spacing, even on a
// different computer with different system fonts.
export function nextSign(marks, row, left) {
  if (left != null) return "";
  const previous = marks.filter(m => m.kind === "math" && !m.strike && m.y === row)
    .reduce((last, m) => !last || m.x > last.x ? m : last, null);
  if (!previous || previous.upper === operationBar || /[=+·÷−≈<>≤≥⇒⇔(]$/.test(previous.upper)) return "";
  return !previous.lower && /[=<>≤≥≠]/.test(previous.upper) ? "⇒" : "=";
}

export function nextTerm(ctx, marks, draft) {
  const { row, left, sign, color } = draft;
  const upper = mathText(draft.upper), lower = mathText(draft.lower);
  const terms = marks.filter(m => m.kind === "math" && !m.strike && m.y === row);
  const x = left ?? Math.max(24, ...terms.map(m => m.x + m.w + 7));
  const op = sign ?? nextSign(terms, row, left);
  const w = termSize(ctx, upper, lower, op);
  if (x + w > 986) throw Error("For lite plass. Velg «Ny linje» eller del opp uttrykket.");
  return { kind: "math", x, y: row, w, upper, lower, sign: op, color };
}

function geometry(ctx, m) {
  const left = m.x + (m.sign ? signWidth : 0);
  if (m.squared) {
    const y = m.y + (m.lower || m.onBar ? middle : 0);
    // An odd spare column goes on the right. Centring a short numerator
    // by half a column would put its digits directly on the vertical rules.
    const line = (text, row) => {
      const width = paperWidth(text);
      const x = left + Math.floor((m.w - width) / (2 * gridX)) * gridX;
      return { text, x, width, y: row * height / 1000 };
    };
    const lines = m.lower ? [line(m.upper, m.y), line(m.lower, m.y + gridY)] : [line(m.upper, y)];
    return { left, y: y * height / 1000, lines };
  }
  const y = m.y * height / 1000, center = (left + m.x + m.w) / 2;
  const line = (text, offset) => {
    const natural = ctx.measureText(text).width;
    const width = Math.min(natural, Math.max(1, m.x + m.w - left - 8));
    return { text, x: center - width / 2, width, y: y + offset, ratio: width / (natural || 1) };
  };
  const lines = m.lower ? [line(m.upper, -23), line(m.lower, 22)] : [line(m.upper, 0)];
  return { left, y, lines };
}

const advance = (ctx, line, text) => line.ratio == null ? paperWidth(text) : ctx.measureText(text).width * line.ratio;

// Align = and ≈ on the baseline. Ignore comparisons inside a
// fraction, in <= / => or in the operation to the right of the bar.
export function equalColumn(ctx, formula) {
  if (!formula?.formula) return;
  for (const cell of positionedParts(formula, formula.x)) {
    if (cell.upper === operationBar) break;
    const i = cell.upper.search(/[=≈]/);
    if (!cell.lower && i >= 0) {
      ctx.save();
      ctx.font = font;
      const line = geometry(ctx, cell).lines[0];
      const before = advance(ctx, line, cell.upper.slice(0, i));
      const center = line.x + before + advance(ctx, line, cell.upper[i]) / 2;
      ctx.restore();
      return Math.round(center);
    }
  }
}

// Keep the caret on the same baselines and font metrics as drawMath.
// When several keystrokes produce one glyph (pi, <=, x^2), distribute
// the intermediate text positions within that glyph.
export function writingLines(ctx, cell) {
  ctx.save();
  ctx.font = font;
  const result = geometry(ctx, cell).lines.map((line, side) => {
    const [start, end] = side ? cell.bottom : cell.top;
    const raw = cell.group.source.slice(start, end);
    const xs = [line.x];
    for (let i = 1; i <= raw.length; i++) {
      const prefix = raw.slice(0, i);
      const printed = mathText(prefix) + prefix.slice(prefix.trimEnd().length);
      if (!line.text.startsWith(printed)) continue;
      const x = line.x + advance(ctx, line, printed);
      const previous = xs.at(-1), count = i - xs.length + 1;
      for (let j = 1; j <= count; j++) xs.push(previous + (x - previous) * j / count);
    }
    return { part: cell.part, fraction: !!cell.lower, squared: cell.squared, side, y: line.y * 1000 / height, start, xs };
  });
  ctx.restore();
  return result;
}

// Hit-test the original tokens against their typeset positions. This works
// even when a token shrinks on screen, as in "x^2", "pi" or "<=".
export function selectionAt(ctx, cell, x, y) {
  const lower = cell.bottom && y > cell.y + (cell.squared ? middle : 0);
  const span = lower ? cell.bottom : cell.top;
  const raw = cell.group.source.slice(...span);
  const tokens = [...raw.matchAll(/sqrt\(|\^(?:\([^()]*\)|[−-]?\d+|[a-z])|<=>|<=|>=|!=|=>|\d+(?:[.,]\d+)?|\p{L}+|\S/giu)];
  if (tokens.length < 2) return span;
  ctx.save();
  ctx.font = font;
  const line = geometry(ctx, cell).lines[lower ? 1 : 0];
  const pos = x - line.x;
  let selected = tokens.at(-1);
  for (const token of tokens) {
    const end = token.index + token[0].length;
    const width = advance(ctx, line, mathText(raw.slice(0, end)));
    if (pos <= width) {
      selected = token;
      break;
    }
  }
  ctx.restore();
  const start = span[0] + selected.index;
  return [start, start + selected[0].length];
}

// A very long expression can continue on the next line at an outer
// operator. Never split a decimal, a signed exponent or a grouped sum.
export function lineBreakBefore(text) {
  let depth = 0, split = -1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (depth || !"+-−=≈⇒⇔".includes(c)) continue;
    const prev = text.slice(0, i).trimEnd().at(-1);
    if (prev && !"^+-−*/÷·×:<>=≤≥⇒⇔≈│".includes(prev)) split = i;
  }
  return split;
}

// One press of Enter creates one event. Save widths measured on the author's
// computer, and the literal text (not just its typeset representation).
export function makeFormula(ctx, marks, { text, row, left, color, edit, preview = false, equalAt, gridView,
  squared = edit ? !!edit.squared : !!gridView }) {
  // A peer preview already carries projected coordinates. Only the local
  // writer supplies a gridView. Reopening an old formula keeps its style.
  if (squared && gridView && !edit) {
    const origin = mathOrigin(left ?? gridX, row, gridView);
    row = origin.row;
    if (left != null) left = origin.left;
  }
  const prior = marks.filter(m => m.kind === "math" && !m.strike && m.y === row)
    .reduce((last, m) => !last || m.x > last.x ? m : last, null);
  const prefix = edit || text.trim().startsWith(operationBar) || /^[+−\-·*×÷:=<>≤≥⇒⇔≈≠±]/.test(text.trim()) ? "" : nextSign(marks, row, left);
  const source = (prefix ? prefix + " " : "") + text.trim();
  const cells = parseFormula(source, preview);
  const paper = squared && paperParts(cells, source);
  const widths = squared ? paper.map(p => p.width) : cells.map(({ upper, lower }) =>
    termSize(ctx, mathText(upper), mathText(lower), ""));
  const w = widths.reduce((total, width) => total + width + gap, -gap);
  const position = edit && marks.find(m => m.group === edit)?.x;
  let x = position ?? edit?.x ?? left ?? continuationX(prior, squared && gridView);
  const after = edit ? edit.after : left == null && !!prior?.squared === squared ? prior?.group?.formula : undefined;
  // Store a deliberate indent as placement, keeping whitespace outside
  // the expression out of the parser and linked continuations intact.
  const indent = text.length - text.trimStart().length;
  if (indent && !after && !prefix) x += Math.round(indent * mathSpaceWidth(ctx, squared));
  // Commit the adjusted origin itself. Peer drafts, playback and exported
  // boards therefore need no alignment setting or reference to older rows.
  if (!after && Number.isInteger(equalAt)) {
    const column = equalColumn(ctx, { x, y: row, formula: "draft", source, widths, grouped: true, squared });
    // Near an edge prefer a readable formula to forcing its sign off-screen.
    if (column != null) {
      const delta = equalAt - column;
      const aligned = x + (squared ? Math.round(delta / gridX) * gridX : delta);
      if (aligned >= 0 && aligned + w <= (squared ? 1000 : 986)) x = aligned;
    }
  }
  if (x + w > (squared ? 1000 : 986) || widths.length > 40) {
    const err = Error("Linjen er full. Del opp regnestykket eller forkort uttrykket.");
    err.lineFull = true;
    // Offer a world-space pan to the interactive editor. The formula
    // stays anchored to its original grid position, without scaling text.
    if (widths.length <= 40 && w <= (squared ? 1000 : 982)) {
      err.panBy = panToMathEnd(x, x + w, squared);
    }
    throw err;
  }
  // A pupil may turn a plain term into a fraction after pressing Enter.
  // Move only this new line, never an existing formula or its continuation.
  let start = x;
  const hasFraction = cells.some(cell => cell.lower);
  const spans = cells.map((cell, i) => {
    const tall = cell.lower || (cell.upper === operationBar && hasFraction);
    const above = squared ? middle : halfLine(tall);
    const span = { left: start, right: start + widths[i], above, below: squared && tall ? middle + gridY : above };
    start = span.right + gap;
    return span;
  });
  const below = clearBelow(marks, row, spans, true);
  if (below > row) {
    const next = !edit && (left != null || !prior) && freeRow(marks, below, spans, gridView);
    if (!next) throw Error("Brøken trenger mer plass. Velg en ledig linje.");
    row = next;
  }
  return {
    kind: "math", formula: edit?.formula ?? (preview ? "draft" : crypto.randomUUID()),
    ...(after && { after }), ...(squared && { squared }), grouped: true, source, widths, x, y: row, w, color: edit?.color ?? color,
  };
}

export function continuationX(prior, view) {
  if (!view) return prior ? prior.x + prior.w + 7 : 24;
  if (!prior) return mathOrigin(gridX, 100, view).left;
  return Math.ceil((prior.x + prior.w + view.x) / gridX) * gridX - view.x;
}

export function panToMathEnd(left, right, squared = false) {
  const step = Math.ceil((right - 900) / gridX) * gridX;
  return Math.min(Math.max(0, left - (squared ? 0 : 4)), step);
}

const parsed = new WeakMap();
function parts(m) {
  if (!parsed.has(m)) {
    // Earlier recordings measured the printed width without outer parentheses.
    const cells = recordedCells(m, true);
    const paper = m.squared && paperParts(cells, m.source);
    parsed.set(m, cells.map(({ upper, lower, top, bottom }, part) => ({
      kind: "math", sign: "", upper: mathText(upper), lower: mathText(lower),
      top, bottom, y: m.y, color: m.color, w: m.widths[part], part, group: m,
      ...(paper && { squared: true, indent: paper[part].indent, w: paper[part].w,
        onBar: !lower && /^[+−·×÷:=%≈≠<>≤≥⇒⇔±]+$/.test(mathText(upper)) &&
          !!(cells[part - 1]?.lower || cells[part + 1]?.lower) }),
    })));
  }
  return parsed.get(m);
}

function positionedParts(m, x) {
  return parts(m).map(cell => {
    x += cell.indent ?? 0;
    const part = { ...cell, x };
    x += cell.w + (cell.squared ? 0 : gap);
    return part;
  });
}

// A continuation can belong to a different pupil. Reposition it after an
// edit, with its recorded position as fallback for a hidden or missing track.
export function layoutMath(ctx, marks) {
  const blocks = new Map();
  for (const m of marks)
    if (m.kind === "math" && m.formula) blocks.set(m.formula, m);
  const placed = new Map();
  function place(m) {
    if (placed.has(m)) return placed.get(m);
    let x = m.x;
    const prev = blocks.get(m.after);
    // Set a fallback before following a reference from an imported file.
    placed.set(m, []);
    if (prev && prev.y === m.y) {
      const last = place(prev).at(-1);
      if (last) x = last.x + last.w + (m.squared ? 0 : 7);
    }
    const cells = positionedParts(m, x);
    placed.set(m, cells);
    return cells;
  }
  const out = [], strikes = [];
  for (const m of marks) {
    if (m.kind !== "math") out.push(m);
    else if (m.formula) out.push(...place(m));
    else if (m.strike && m.target) {
      const block = blocks.get(m.target);
      const part = block && place(block)[m.part];
      if (!part) continue;
      const matches = f => f.line === m.line && f.factor === m.factor && f.value === m.value;
      // Keep strokes in old recordings that spanned two adjacent factors.
      const hit = strikesFor(ctx, part).find(matches)
        ?? (!block.grouped && strikesFor(ctx, part, false).find(matches));
      if (hit) strikes.push(hit);
    } else out.push(m);
  }
  return out.concat(strikes);
}

// Stored teacher backgrounds are already painted. Share only the geometry
// needed to select factors, without any editor state or previous revisions.
export function fixedTerms(ctx, marks) {
  return layoutMath(ctx, marks.map(m => inView(m))).filter(m => m.kind === "math" && !m.strike)
    .map(({ x, y, w, sign, upper, lower, color, squared }) =>
      placed({ kind: "math", x, y, w, sign, upper, lower, color, ...(squared && { squared }) }));
}

// A strike follows the factor when the formula moves. Printed teacher
// backgrounds are fixed, so those use the recorded position instead.
export function strikeKey(m) {
  return m.target ? [m.target, m.part, m.line, m.factor, m.value].join(":") : [m.x+(m.ox||0), m.y+(m.oy||0), m.w].join(":");
}

function strikesFor(ctx, m, implicit = true) {
  const result = [];
  ctx.save();
  ctx.font = font;
  for (const [i, line] of geometry(ctx, m).lines.entries()) {
    const ranges = factors(line.text, implicit);
    for (const [index, f] of ranges.entries()) {
      const before = line.text.slice(0, f.start);
      const start = line.x + advance(ctx, line, before);
      const width = advance(ctx, line, f.text);
      const end = f.start + f.text.length;
      // Leave a small gap between adjoining factors, including the round
      // caps of the two strokes.
      const left = m.squared ? 2 : index && ranges[index - 1].start + ranges[index - 1].text.length === f.start ? 3 : -2;
      const right = m.squared ? -2 : ranges[index + 1]?.start === end ? -3 : 2;
      result.push({ kind: "math", strike: true, x: Math.round(start + left),
        ...(m.squared && { squared: true }),
        y: Math.round(line.y * 1000 / height), w: Math.max(2, Math.round(width + right - left)), color: "#c63731",
        ...(m.group && { target: m.group.formula, part: m.part, line: i, factor: index, value: f.text }),
      });
    }
  }
  ctx.restore();
  return result;
}

export function factorAt(ctx, marks, x, y) {
  for (const m of [...marks].reverse()) {
    if (m.kind !== "math" || m.strike || x < m.x - 4 || x > m.x + m.w + 4) continue;
    const hits = strikesFor(ctx, m).filter(f => Math.abs(y - f.y) < (f.squared ? middle : 38));
    const distance = f => Math.max(0, f.x - x, x - f.x - f.w);
    const hit = hits.sort((a, b) => distance(a) - distance(b))[0];
    if (hit && distance(hit) <= 3) return hit;
  }
}

// Optical centring keeps both a small x and an equals sign in the intended
// cell across system fonts. Punctuation and exponents retain their baseline.
function drawSquares(ctx, line) {
  const maxHeight = gridY * height / 1000 * .82;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  let x = line.x + gridX / 2;
  for (const glyph of line.text) {
    if (glyph !== " ") {
      ctx.font = paperFont(30);
      const { actualBoundingBoxAscent: ascent = 0, actualBoundingBoxDescent: descent = 0 } = ctx.measureText(glyph);
      const scale = Math.min(1, maxHeight / (ascent + descent || 1));
      if (scale < 1) ctx.font = paperFont(30 * scale);
      const center = (ascent - descent) * scale / 2;
      const offset = /[.,;]/.test(glyph) ? maxHeight * .32 : raised.includes(glyph) ? center - 4 : center;
      ctx.fillText(glyph, x, line.y + offset, gridX * .84);
    }
    x += gridX;
  }
}

export function drawMath(ctx, m) {
  ctx.save();
  ctx.scale(ctx.canvas.width / 1000, ctx.canvas.height / height);
  ctx.fillStyle = ctx.strokeStyle = m.color;
  ctx.lineCap = "round";
  ctx.font = font;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const stroke = (x, y, end, bottom, thickness) => {
    ctx.lineWidth = thickness;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(end, bottom);
    ctx.stroke();
  };
  const end = m.x + m.w;
  if (m.strike) {
    const y = m.y * height / 1000;
    if (m.squared) stroke(m.x, y + 8, end, y - 8, 2.4);
    else stroke(m.x, y + 14, end, y - 16, 3);
  } else if (m.upper === operationBar && !m.lower) {
    const tall = tallCell(m);
    const x = m.x + m.w / 2, y = (m.y + (m.squared && tall ? middle : 0)) * height / 1000;
    const half = m.squared ? (tall ? 21 : 10) : (tall ? 39 : 21);
    stroke(x, y - half, x, y + half, 2.2);
  } else {
    const { left, y, lines } = geometry(ctx, m);
    if (m.sign) ctx.fillText(m.sign, m.x + 4, y, signWidth - 6);
    if (m.lower) stroke(left + 2, y, end - 2, y, m.squared ? 1.6 : 2.1);
    for (const l of lines) {
      if (m.squared) drawSquares(ctx, l);
      else ctx.fillText(l.text, l.x, l.y, l.width);
    }
  }
  ctx.restore();
}

export function grid(ctx, view = {x:0,y:0}) {
  ctx.save();
  const { width, height } = ctx.canvas;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  for (let i = Math.ceil(view.x / gridX); i * gridX < view.x + 1000; i++) {
    ctx.fillStyle = "#eaf1f5";
    ctx.fillRect(Math.round((i * gridX - view.x) * width / 1000), 0, 1, height);
  }
  for (let i = Math.ceil(view.y / gridY); i * gridY < view.y + 1000; i++) {
    ctx.fillStyle = i % 5 ? "#eaf1f5" : "#c9dde3";
    ctx.fillRect(0, Math.round((i * gridY - view.y) * height / 1000), width, 1);
  }
  ctx.restore();
}
