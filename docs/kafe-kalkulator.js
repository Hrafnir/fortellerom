import { el } from "./view.js";

// Grammar for a numeric expression only. Exponents bind more tightly than
// a leading minus, and powers associate right to left (2^3^2 = 512).
export function calculate(source, degrees = true) {
  const s = source.replaceAll(",", ".").replace(/[·×]/g, "*").replace(/[÷:]/g, "/")
    .replaceAll("−", "-").replaceAll("²", "^2").replaceAll("³", "^3").trim();
  const invalid = () => { throw Error("Sjekk tall, regnetegn og parenteser."); };
  if (!s || s.length > 240) invalid();
  let i = 0;
  function take(re) {
    while (s[i] === " ") i++;
    const match = s.slice(i).match(re);
    if (match) i += match[0].length;
    return match?.[0];
  }
  function primary() {
    const num = take(/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
    if (num) return Number(num);
    if (take(/^(?:π|pi)/i)) return Math.PI;
    if (take(/^e/)) return Math.E;
    if (take(/^√/)) return Math.sqrt(primary());
    const fn = take(/^(?:sqrt|sin|cos|tan|log|ln|abs)/i)?.toLowerCase();
    if (!take(/^\(/)) invalid();
    const a = sum();
    if (!take(/^\)/)) throw Error("Mangler en sluttparentes.");
    if (!fn) return a;
    if (fn === "log") return Math.log10(a);
    if (fn === "ln") return Math.log(a);
    if (fn === "sqrt" || fn === "abs") return Math[fn](a);
    const angle = degrees ? a * Math.PI / 180 : a;
    if (fn === "tan" && Math.abs(Math.cos(angle)) < 1e-14)
      throw Error("Tangens er ikke definert for denne vinkelen.");
    const value = Math[fn](angle);
    return Math.abs(value) < 1e-15 ? 0 : value;
  }
  function power() {
    if (take(/^\+/)) return power();
    if (take(/^-/)) return -power();
    let n = primary();
    if (take(/^%/)) n /= 100;
    return take(/^\^/) ? n ** power() : n;
  }
  function product() {
    let n = power();
    for (;;) {
      const op = take(/^[*/]/);
      if (!op && !/^(?:\(|π|pi|√|sin|cos|tan|ln|log|sqrt|abs)/i.test(s.slice(i))) return n;
      const right = power();
      if (op === "/" && right === 0) throw Error("Du kan ikke dele på null.");
      n = op === "/" ? n / right : n * right;
    }
  }
  function sum() {
    let n = product(), op;
    while ((op = take(/^[+-]/))) n += (op === "+" ? 1 : -1) * product();
    return n;
  }
  const value = sum();
  if (i !== s.length) invalid();
  if (!Number.isFinite(value)) throw Error("Uttrykket gir ikke et endelig, reelt tall.");
  return Number(value.toPrecision(13));
}

// Round the decimal representation (including 1.005), keep trailing zeroes
// and use the same minus sign as the formula editor.
const twoDecimals = new Intl.NumberFormat("nb-NO", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false,
});
export function roundedAnswer(value) {
  const digits = twoDecimals.format(Math.abs(value));
  return value < 0 && digits !== "0,00" ? "-" + digits : digits;
}

export function calculator(insert) {
  const root = el("details", "calc-panel");
  root.innerHTML = '<summary>Kalkulator</summary><div class="calc-body">' +
    '<input type="text" maxlength="180" autocomplete="off" spellcheck="false" placeholder="f.eks. 2 · (3 + 4)" aria-label="Regn ut">' +
    '<output aria-live="polite"></output><div class="calc-actions">' +
    '<button type="button" class="calc-use" disabled>Sett inn svar</button>' +
    '<button type="button" class="calc-round" disabled>Sett inn med to desimaler <strong></strong></button></div><div class="calc-keys"></div></div>';
  const input = root.querySelector("input"), output = root.querySelector("output");
  const keys = root.querySelector(".calc-keys"), use = root.querySelector(".calc-use");
  const round = root.querySelector(".calc-round"), preview = round.querySelector("strong");
  let result, degrees = true;
  function show(strict) {
    result = "";
    preview.textContent = "";
    try {
      const value = calculate(input.value, degrees);
      result = String(value).replace(".", ",");
      preview.textContent = roundedAnswer(value);
      output.textContent = "= " + result;
    } catch (e) { output.textContent = strict ? e.message : "…"; }
    round.disabled = use.disabled = !result;
  }
  function solve() {
    show(true);
    if (result) { input.value = result; input.select(); }
  }
  function apply(answer) {
    if (!answer) return;
    root.open = false;
    insert(answer);
  }
  use.onclick = () => apply(result);
  round.onclick = () => apply(preview.textContent);
  input.oninput = () => show(false);
  input.onkeydown = e => {
    if (e.key === "Enter" || e.key === "=") { e.preventDefault(); solve(); }
  };
  root.ontoggle = () => { if (root.open) input.focus(); };
  for (const key of ["sin", "cos", "tan", "log", "ln", "DEG",
    "7", "8", "9", "÷", "(", ")", "4", "5", "6", "·", "π", "√",
    "1", "2", "3", "−", "x²", "^", "±", "0", ",", "+", "%", "⌫", "C", "="]) {
    const button = el("button", "", key);
    button.type = "button";
    if (key === "DEG") button.title = "Bytt mellom grader og radianer";
    if (key === "=") button.className = "primary";
    if (key === "C") button.title = "Tøm kalkulatoren";
    if (key === "⌫") button.title = "Slett ett tegn";
    button.onclick = () => {
      if (key === "=") return solve();
      if (key === "DEG") {
        degrees = !degrees;
        button.textContent = degrees ? "DEG" : "RAD";
      } else if (key === "C") input.value = "";
      else if (key === "±") input.value = "−(" + (input.value || "0") + ")";
      else if (key === "⌫") {
        const a = input.selectionStart, b = input.selectionEnd;
        input.setRangeText("", a === b ? Math.max(0, a - 1) : a, b, "end");
      } else {
        const symbol = /^(sin|cos|tan|log|ln)$/.test(key) ? key + "(" : key === "x²" ? "²" : key;
        if (result && input.value === result && /^[+−·÷^²%]$/.test(symbol))
          input.setSelectionRange(input.value.length, input.value.length);
        if (input.value.length < 175)
          input.setRangeText(symbol, input.selectionStart, input.selectionEnd, "end");
      }
      input.focus();
      show(false);
    };
    keys.append(button);
  }
  return root;
}
