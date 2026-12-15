// Keep the original positions so clicking a numerator, denominator or sign
// selects exactly that part of the text, including after a paste.
export const operationBar = "│";
const boundary = /[+\-−·*×÷:=%≈≠<>≤≥⇒⇔±/]/;
function range(text, start, end) {
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return [start, end];
}

function atom(text, start, end, preserveSums) {
  // Strip the grouping around a product such as (2*6). A sum such as
  // (x-4) needs its parentheses to stay a single selectable factor.
  if (text[start] === "(" && text[end - 1] === ")") {
    let depth = 0;
    for (let i = start; i < end; i++) {
      if (preserveSums && depth === 1 && /[+−-]/.test(text[i]) && text[i - 1] !== "^" &&
          text.slice(start + 1, i).trim()) return [start, end];
      if (text[i] === "(") depth++;
      if (text[i] === ")" && --depth === 0)
        return i === end - 1 ? range(text, start + 1, end - 1) : [start, end];
    }
  }
  return [start, end];
}

export function parseFormula(text, preview = false, preserveSums = true, splitOperations = true) {
  if (!text.trim()) throw Error("Skriv et regnestykke først.");
  if (text.length > 160 || /[\u0000-\u001f\u007f]/.test(text))
    throw Error("Bruk inntil 160 tegn på én linje.");
  const tokens = [];
  let depth = 0, start = 0;
  function word(end) {
    const [a, b] = range(text, start, end);
    if (a < b) tokens.push({ a, b });
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (depth < 0) throw Error("Sjekk parentesene.");
    if (depth || !(boundary.test(c) || (splitOperations && c === operationBar))) continue;
    if ((c === "-" || c === "−" || c === "+") && text[i - 1] === "^") continue;
    word(i);
    tokens.push({ a: i, b: i + 1, op: c });
    start = i + 1;
  }
  if (depth && !preview) throw Error("Mangler en sluttparentes.");
  word(text.length);
  const cells = [];
  let from = 0;
  function cell(top, bottom) {
    const upper = text.slice(...top);
    const lower = bottom ? text.slice(...bottom) : "";
    if (!preview && (!upper || (bottom && !lower))) throw Error("Skriv både teller og nevner.");
    if (upper.length > 72 || lower.length > 72) throw Error("Del opp regnestykket i kortere deler.");
    cells.push({ upper: upper || "□", lower: bottom && !lower ? "□" : lower, top, bottom });
  }
  function plain(end) {
    const span = range(text, from, end);
    if (span[0] < span[1]) cell(span);
  }
  for (let i = 0; i < tokens.length; i++) {
    // A line operation is a separate cell. Keep its one-character span
    // so fractions on either side and the native caret remain editable.
    if (tokens[i].op === operationBar) {
      plain(tokens[i].a);
      cell([tokens[i].a, tokens[i].b]);
      from = tokens[i].b;
      continue;
    }
    if (tokens[i].op !== "/") continue;
    // While editing, keep an empty slot where a number was just deleted.
    // The strict parser still requires both parts before a mark is shared.
    let numerator = tokens[i - 1];
    if (!numerator || numerator.op || numerator.a < from) {
      if (!preview) throw Error("Skriv en teller før /. Bruk ÷ for vanlig deling.");
      numerator = { a: tokens[i].a, b: tokens[i].a };
    }
    const first = tokens[i + 1];
    const negative = first?.op === "-" || first?.op === "−";
    const denominator = tokens[i + (negative ? 2 : 1)];
    const empty = !denominator || denominator.op;
    if (empty && !preview) throw Error("Skriv en nevner etter /.");
    plain(numerator.a);
    const end = empty ? tokens[i].b : denominator.b;
    cell(atom(text, numerator.a, numerator.b, preserveSums), empty ? [end, end] : atom(text, first.a, end, preserveSums));
    from = end;
  }
  plain(text.length);
  return cells;
}

// Split only at a caret in a complete expression. A click in a fraction
// or a grouped term must not leave half of it on a different line.
export function splitMathLine(text, start, end) {
  if (start !== end || start <= 0 || start >= text.length) return;
  const first = text.slice(0, start).trimEnd(), next = text.slice(start).trimStart();
  if (!first || !next) return;
  try {
    const cells = parseFormula(text);
    if (cells.some(cell => cell.bottom && start > cell.top[0] && start < cell.bottom[1])) return;
    parseFormula(first);
    parseFormula(next);
    return [first, next];
  } catch {
    // Keep intact expressions together when the caret is in a group.
  }
}

// Enter can leave a fraction for someone else to complete. Persist the
// exact same empty boxes already shown in the preview as editable symbols.
// The recording format and its strict parser stay unchanged.
export function fractionBlanks(text) {
  if (!text.includes("/")) return text;
  try {
    const slots = parseFormula(text, true).flatMap(cell => [cell.top, cell.bottom])
      .filter(span => span && span[0] === span[1]).map(span => span[0]);
    let line = text;
    for (const at of slots.reverse()) line = line.slice(0, at) + "□" + line.slice(at);
    if (slots.length) parseFormula(line);
    return line;
  } catch {
    return text;
  }
}
