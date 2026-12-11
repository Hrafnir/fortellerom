// Keep the original positions so clicking a numerator, denominator or sign
// selects exactly that part of the text, including after a paste.
const boundary = /[+\-−·*×÷:=%≈≠<>≤≥⇒⇔±/]/;
function range(text, start, end) {
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return [start, end];
}

function atom(text, start, end) {
  // Parentheses used to group a product for "/" don't need to be drawn
  // around the whole numerator. Keep inner parentheses around its factors.
  if (text[start] === "(" && text[end - 1] === ")") {
    let depth = 0;
    for (let i = start; i < end; i++) {
      if (text[i] === "(") depth++;
      if (text[i] === ")" && --depth === 0)
        return i === end - 1 ? range(text, start + 1, end - 1) : [start, end];
    }
  }
  return [start, end];
}

export function parseFormula(text, preview = false) {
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
    if (depth || !boundary.test(c)) continue;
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
    cell(atom(text, numerator.a, numerator.b), empty ? [end, end] : atom(text, first.a, end));
    from = end;
  }
  plain(text.length);
  return cells;
}
