import test from "node:test";
import assert from "node:assert/strict";
import { calculate } from "../docs/kafe-kalkulator.js";
import { parseFormula } from "../docs/kafe-formel.js";
import { caretLines, caretPosition, clickPosition, verticalPosition } from "../docs/kafe-markor.js";
import {
  factors, mathText, nearestRow, nextMathRow, nextTerm, factorAt, validMath,
  makeFormula, layoutMath, selectionAt, fixedTerms, strikeKey,
} from "../docs/kafe-regning.js";
import { teacherSheet, readSheets, taskImage } from "../docs/kafe-regneark.js";
import { packBoard, readBoard } from "../docs/kafe-bord.js";
import { validMark, visibleMarks } from "../docs/kafe-ink.js";
import { writingEntry } from "../docs/kafe-skriving.js";
import { newSession, encodeCheckedSession, decodeSession } from "../docs/kafe-store.js";

const pen = { save() {}, restore() {}, measureText(text) { return { width: text.length * 16 }; } };
const term = (prior, upper, lower = "", more) => nextTerm(pen, prior, {
  upper, lower, row: 100, color: "#234abc", ...more,
});
const jpeg = new Blob([new Uint8Array([255, 216, 255, 217])], { type: "image/jpeg" });

test("an equation moves down in its own column, with room for fractions and work in parallel", () => {
  const cells = [
    {...term([], "6", "3"), x: 440, y: 300},
    {...term([], "x", "3"), x: 115, y: 500},
  ];
  assert.equal(nextMathRow(cells, 100, 115), 180);
  assert.equal(nextMathRow(cells, 100, 440), 180);
  assert.equal(nextMathRow(cells, 300, 115), 380);
  // A fraction that just fits below must not displace the new row.
  // One step closer, the new line must clear the whole fraction.
  assert.equal(nextMathRow(cells, 140, 440), 420);
  assert.equal(nextMathRow(cells, 340, 115), 620);
  assert.equal(nextMathRow(cells, 700, 115), 780);
  assert.equal(nextMathRow(cells, 900, 115), undefined);
});

test("simplify a fraction with two separately timed strikes while keeping the original", () => {
  const original = term([], "12", "18");
  const product = term([original], "2*6", "3*6");
  assert.equal(product.upper, "2·6");
  assert.equal(product.sign, "=");
  const x = product.x + product.w - 19;
  const marks = [original, product];
  const a = factorAt(pen, marks, x, 60), b = factorAt(pen, marks, x, 140);
  assert.ok(a.strike && b.strike && a.y < b.y && a.x === b.x);
  const final = term([...marks, a, b], "2", "3");
  assert.equal(final.x, product.x + product.w + 7);
  const drawings = [original, product, a, b, final].map((m, i) => ({ ...m, image: "a", t: i }));
  assert.ok(drawings.every(m => validMark(m, [{id: "a"}])));
  assert.deepEqual(visibleMarks(drawings, "a", 2.9), drawings.slice(0, 3));
  assert.equal(visibleMarks(drawings, "b", 5).length, 0);
  assert.equal(visibleMarks(drawings, "a", 5, { math: false }).length, 0);
  drawings.push({ kind: "undo", t: 5, image: "a" });
  assert.deepEqual(visibleMarks(drawings, "a", 5), drawings.slice(0, 4));
});

test("preserve factors in parentheses, do not cross out a single addend", () => {
  assert.deepEqual(factors("2 · (x+1) · 3²").map(f => f.text), ["2", "(x+1)", "3²"]);
  assert.deepEqual(factors("2+3·4"), []);
  assert.deepEqual(factors("2·(x−1"), []);
  assert.deepEqual(factors("2·3=6"), []);
  assert.equal(factorAt(pen, [term([], "3+5", "2")], 50, 60), undefined);
});

test("equations, powers, roots, all four operations and inequalities fit on independent rows", () => {
  assert.equal(mathText("x^2 + y^2 = r^2"), "x² + y² = r²");
  assert.equal(mathText("sqrt(9) <= pi"), "√(9) ≤ π");
  assert.equal(mathText("a^-2 * b^(n+1)"), "a⁻² · bⁿ⁺¹");
  assert.equal(mathText("7-4/2+3*4"), "7−4÷2+3·4");
  const equation = term([], "2x + 3 = 11");
  const step = term([equation], "2x = 8");
  assert.equal(step.sign, "⇒");
  assert.ok(step.x >= equation.x + equation.w);
  const fresh = term([equation, step], "x = 4", "", { row: 300 });
  assert.equal(fresh.sign, "");
  assert.equal(fresh.x, equation.x);
  for (const sign of ["+", "−", "·", "÷", "=", "≤", "≥", "⇔"]) {
    const result = term([equation], "x+1", "3", { sign });
    assert.equal(result.sign, sign);
    assert.ok(validMath(result));
  }
  assert.throws(() => term([], "x".repeat(70)), /plass/);
  for (const wrong of [{ sign: "test" }, { y: -1 }, { x: 999 }, { w: NaN },
    { upper: null }, { lower: "#".repeat(73) }, { lower: "x\ny" }])
    assert.equal(validMath({ ...equation, ...wrong }), false);
});

test("a prepared board preserves the teacher's choice in a local table file", async () => {
  const marks = [term([], "x²−1", "x+1")];
  const plan = { title: "Test", group: "gruppe", format: "auto", resolution: 480, task: "Forkort." };
  for (const calculator of [false, true]) {
    const file = teacherSheet(1, jpeg, marks, calculator);
    const image = await taskImage(file);
    const task = await readSheets(await readBoard(packBoard(plan, [image])));
    assert.deepEqual(task.images[0].sheet, { terms: marks, calculator });
    assert.equal(task.images[0].title, "Regnetavle 1");
  }
  const damaged = teacherSheet(1, jpeg, [{ ...marks[0], w: -1 }], true);
  const sheets = await readSheets({images: [await taskImage(damaged), {title: "Regnetavle 1", blob: jpeg}]});
  assert.deepEqual(sheets.images.map(i => i.sheet), [undefined, undefined]);
});

test("math marks and per-pupil visibility survive local recording and verification", async () => {
  const session = newSession("Matematikk");
  session.images = [{ id: "board", title: "Regnetavle 1", blob: jpeg }];
  session.duration = 10;
  session.people = [{ id: "a", name: "A", offset: 0, end: 10, history: [{t: 0, image: "board"}],
    tools: { math: false }, drawings: [{ ...term([], "2", "3"), image: "board", t: 3 }],
    blob: new Blob(["test"], {type: "video/webm"}) }];
  const copy = await decodeSession(await encodeCheckedSession(session));
  assert.deepEqual(copy.people[0].drawings, session.people[0].drawings);
  assert.equal(copy.people[0].tools.math, false);
});

test("Pythagoras on a photo stays with the picture and can be hidden independently of the drawing", async () => {
  const sheet = "house";
  const source = "x=sqrt(4^2+2^2)";
  const formula = makeFormula(pen, [], { text: source, row: 500, left: 645, color: "#284da2" });
  const line = { kind: "pen", image: sheet, color: "#284da2", t: 1, points: [[365,148,0],[365,370,500]] };
  const mark = { ...formula, image: sheet, t: 2 };
  const session = newSession("Taket");
  session.images = [{ id: sheet, title: "Huset", blob: jpeg }];
  session.duration = 6;
  session.people = [{
    id: "a", name: "A", offset: 0, end: 6, drawings: [line, mark],
    history: [{t: 0, image: sheet}, {t: 3, image: null}, {t: 4, image: sheet}],
    blob: new Blob(["film"], {type: "video/webm"}),
  }];
  const {people: [pupil]} = await decodeSession(await encodeCheckedSession(session));
  assert.deepEqual(visibleMarks(pupil.drawings, sheet, 1.5), [line]);
  assert.deepEqual(visibleMarks(pupil.drawings, null, 3), []);
  assert.deepEqual(visibleMarks(pupil.drawings, sheet, 4), [line, mark]);
  assert.deepEqual(visibleMarks(pupil.drawings, sheet, 4, {math: false}), [line]);
  assert.equal(mathText(source), "x=√(4²+2²)");
  assert.equal(calculate("sqrt(4^2+2^2)").toFixed(2), "4.47");
});

test("calculator uses Norwegian decimals, precedence, percentages, powers, angles and roots", () => {
  assert.equal(calculate("2,5+3·4−8÷2"), 10.5);
  assert.equal(calculate("2(3+4)"), 14);
  assert.equal(calculate("12:18"), 0.6666666666667);
  assert.equal(calculate("200 · 15%"), 30);
  assert.equal(calculate("−2²"), -4);
  assert.equal(calculate("2^3^2"), 512);
  assert.equal(calculate("√(9+16)"), 5);
  assert.equal(calculate("sin(30) + cos(60)"), 1);
  assert.equal(calculate("sin(π/2)", false), 1);
  assert.equal(calculate("log(100) + ln(e)"), 3);
  for (const s of ["", "()", "0/0", "1/0", "tan(90)", "sqrt(-4)", "2+", "(3+5", "x", "1;2", "2.2.3", "1".repeat(250)])
    assert.throws(() => calculate(s));
});

const formula = (text, prior = [], edit, extra) => ({
  ...makeFormula(pen, layoutMath(pen, prior), { text, row: 100, color: "#234abc", edit, ...extra }),
  image: "a", t: prior.length,
});

test("nine equation lines support live editing, teacher sheets and all original positions", async () => {
  const marks = [];
  for (let y = 100; y <= 900; y += 100) {
    const m = formula("a² + b² = c²", marks, undefined, { row: y, left: 115 });
    assert.equal(nearestRow(y + 32), y);
    assert.equal(nearestRow(y - 32), y);
    assert.equal(m.y, y);
    assert.equal(m.x, 115);
    assert.ok(validMark(m, [{ id: "a" }]));
    assert.equal(writingEntry({ ...m, text: m.source }).y, y);
    marks.push(m);
  }
  assert.equal(nextMathRow(layoutMath(pen, marks), 100, 115), undefined);
  assert.equal(validMath({ ...marks[0], y: 155 }), false);
  const terms = fixedTerms(pen, marks);
  const image = await taskImage(teacherSheet(1, jpeg, terms, false));
  const restored = await readSheets({ images: [image] });
  assert.deepEqual(restored.images[0].sheet.terms, terms);
});

test("turning an equation step into a fraction leaves vertical room in just its own column", () => {
  const first = formula("x = 3", [], undefined, { left: 115 });
  const step = text => formula(text, [first], undefined, { row: 200, left: 115 });
  assert.equal(step("3x = 9").y, 200);
  assert.equal(step("3/4").y, 220);
  const draft = makeFormula(pen, layoutMath(pen, [first]), { text: "3/", row: 200, left: 115, preview: true });
  assert.equal(draft.y, 220);
  const cells = layoutMath(pen, [first, step("3/4")]);
  assert.equal(nextMathRow(cells, 220, 115), 340);
  assert.equal(nextMathRow(cells, 220, 500), 300);
  assert.equal(factorAt(pen, cells, 132, 259).line, 1);
  const second = step("3x = 9");
  assert.throws(() => formula("3/4", [first, second], second, { row: 200 }), /plass/);
});

test("type or paste a whole line, with optional spaces, and select the printed token", () => {
  for (const source of ["1/2 + 2/3 =", "1/2+2/3=", "1 / 2 + 2 / 3 ="]) {
    const group = formula(source);
    assert.ok(validMath(group));
    assert.equal(group.source, source);
    const cells = layoutMath(pen, [group]);
    assert.deepEqual(cells.map(m => [m.upper, m.lower]), [["1", "2"], ["+", ""], ["2", "3"], ["=", ""]]);
    for (const [i, x, y, expected] of [[0, 12, 60, "1"], [0, 12, 140, "2"], [1, 8, 100, "+"], [2, 10, 140, "3"]]) {
      const cell = cells[i];
      assert.equal(source.slice(...selectionAt(pen, cell, cell.x + x, y)), expected);
    }
    assert.equal(formula("7/6", [group]).source, "7/6");
  }
  const equation = formula("2x^2 + 3 = 11");
  const [cell] = layoutMath(pen, [equation]);
  assert.equal(equation.source.slice(...selectionAt(pen, cell, cell.x + cell.w - 15, 100)), "11");
  assert.equal(equation.source.slice(...selectionAt(pen, cell, cell.x + 42, 100)), "^2");
  assert.equal(formula("2x^2 = 8", [equation]).source, "⇒ 2x^2 = 8");
});

test("fractions preserve grouped sums, signs and algebra, and keep incomplete input out of recordings", () => {
  assert.deepEqual(parseFormula("(x+1)/(x-1) = 2x/-3").map(m => [m.upper, m.lower]),
    [["(x+1)", "(x-1)"], ["=", ""], ["2x", "-3"]]);
  assert.equal(parseFormula("1/", true)[0].lower, "□");
  for (const text of ["1/", "/2", "1//2", "1/2/3", "1/(2+3", "1/()", "1/+2", "a".repeat(161)])
    assert.throws(() => parseFormula(text));
  const m = formula("1/2");
  for (const change of [{ source: "1/" }, { source: "1/2+3" }, { widths: [] }, { widths: [m.w - 1] },
    { formula: "bad" }, { after: m.formula }, { x: 999 }, { strike: true }])
    assert.equal(validMath({ ...m, ...change }), false);
});

test("a correction reflows later work and keeps strikes on the matching factor only", () => {
  const original = formula("12/18");
  const product = formula("(2*6)/(3*6)", [original]);
  assert.equal(product.after, original.formula);
  const cells = layoutMath(pen, [original, product]);
  const right = cells.at(-1);
  const strike = factorAt(pen, cells, right.x + right.w - 19, 60);
  assert.ok(validMath(strike));
  assert.equal(strike.target, product.formula);
  assert.equal(strike.value, "6");
  const changed = formula("120/180", [original, product], original);
  const shifted = layoutMath(pen, [changed, product, strike]);
  assert.equal(shifted[1].x, changed.x + changed.w + 7);
  assert.equal(shifted.at(-1).x, strike.x + changed.w - original.w);
  const revised = formula("= (2*60)/(3*60)", [changed, product], product);
  assert.ok(!layoutMath(pen, [changed, revised, strike]).some(m => m.strike));
  assert.deepEqual(layoutMath(pen, [strike]), []);
  const background = fixedTerms(pen, [changed, product, strike]);
  assert.ok(background.every(m => validMath(m) && !m.group && !m.source));
  assert.equal(background.length, 3);
});

test("revisions, undo and redo survive export, seeking and a hidden pupil layer", async () => {
  const start = formula("1/2 + 2/4 =");
  const answer = formula("7/6", [start]);
  const fix = formula("1/2 + 2/3 =", [start, answer], start);
  const undo = { kind: "undo", image: "a", t: 3 }, redo = { kind: "redo", image: "a", t: 4 };
  const drawings = [start, answer, fix, undo, redo];
  const session = newSession("Retting");
  session.duration = 5;
  session.images = [{ id: "a", title: "Regnetavle 1", blob: jpeg }];
  session.people = [{ id: "a", name: "A", offset: 0, end: 5, history: [{t: 0, image: "a"}],
    drawings, blob: new Blob(["test"], {type: "video/webm"}) }];
  const copy = await decodeSession(await encodeCheckedSession(session));
  const track = copy.people[0].drawings;
  assert.deepEqual(track, drawings);
  const practice = track.map(m => ({ ...m, t: 0 }));
  assert.equal(visibleMarks(practice, "a", 0).at(-1).source, fix.source);
  assert.deepEqual(visibleMarks(track, "a", 1.99), [start, answer]);
  assert.deepEqual(visibleMarks(track, "a", 2), [answer, fix]);
  assert.deepEqual(visibleMarks(track, "a", 3), [start, answer]);
  assert.deepEqual(visibleMarks(track, "a", 4), [answer, fix]);
  assert.deepEqual(visibleMarks(track, "a", 4, { math: false }), []);
  assert.deepEqual(visibleMarks(track, "b", 4), []);
  assert.deepEqual(visibleMarks([start], "a", 4), [start]);
  const other = { ...formula("5"), t: 3.5 };
  assert.deepEqual(visibleMarks([...track.slice(0, 4), other, redo], "a", 4), [start, answer, other]);
});

function stops(text, prior = []) {
  const draft = formula(text, prior, undefined, { preview: true, left: prior.length ? undefined : 206 });
  return caretLines(pen, layoutMath(pen, [...prior, draft]).filter(m => m.group === draft), text);
}

test("a click and vertical arrows map to the same column of the fraction on a positioned line", () => {
  const lines = stops("12/34 + 5/67 =");
  const cursor = clickPosition(lines, 234, 140);
  assert.equal(cursor.at, 4);
  const up = verticalPosition(lines, cursor, -1);
  assert.equal(up.at, 1);
  assert.equal(up.x, cursor.x);
  assert.equal(verticalPosition(lines, up, 1).at, 4);
  assert.equal(verticalPosition(lines, cursor, 1), undefined);
  assert.equal(verticalPosition(lines, caretPosition(lines, 8), 1).at, 10);
  assert.equal(verticalPosition(lines, caretPosition(lines, 6), 1), undefined);
});

test("keyboard navigation keeps compact fractions and a clicked operator distinct", () => {
  const lines = stops("1/2+2/3=");
  const numerator = caretPosition(lines, 4);
  assert.ok(numerator.y < 100);
  assert.equal(verticalPosition(lines, numerator, 1).at, 6);
  const sign = lines.find(l => l.start === 3);
  assert.equal(caretPosition(lines, 4, sign).y, 100);
  assert.ok(caretPosition(lines, 3).y > 100);
  const generated = stops("3/4", [formula("2/4")]);
  assert.equal(generated[0].start, 0);
  assert.equal(caretPosition(generated, 3).at, 3);
});

test("empty fraction slots remain editable without making an incomplete expression valid", () => {
  for (const [text, index, lower] of [["1/+2/3", 2, true], ["1/2+/3", 4, false], ["/5", 0, false], ["5/", 2, true]]) {
    const pos = caretPosition(stops(text), index);
    assert.equal(pos.at, index);
    assert.equal(pos.line.xs.length, 1);
    assert.equal(pos.y > 100, lower);
    assert.throws(() => parseFormula(text));
  }
});

test("typeset symbols and algebra retain every source offset and stay inside the printed text", () => {
  for (const text of ["x^2 + y^2", "sqrt(9) <= pi", "a^(n+1) >= 5", "x^-2 != 0"]) {
    const [line] = stops(text);
    assert.equal(line.xs.length, text.length + 1);
    assert.ok(line.xs.every((x, i) => !i || x > line.xs[i - 1]));
    assert.equal(line.xs.at(-1) - line.xs[0], pen.measureText(mathText(text)).width);
  }
});

test("one pair of parentheses is enough and adjacent factors are independent strike targets", () => {
  const step = formula("(x-4)/(x+2)(x-4) =");
  const cells = layoutMath(pen, [step]);
  assert.equal(cells[0].upper, "(x−4)");
  assert.equal(cells[0].lower, "(x+2)(x−4)");
  const numerator = factorAt(pen, cells, 113, 60);
  const left = factorAt(pen, cells, 76, 140);
  const right = factorAt(pen, cells, 151, 140);
  assert.deepEqual([numerator.value, left.value, right.value], ["(x−4)", "(x+2)", "(x−4)"]);
  assert.equal(new Set([numerator, left, right].map(strikeKey)).size, 3);
  assert.ok(left.x + left.w < right.x);
  assert.equal(factorAt(pen, cells, left.x + left.w, 140).value, "(x+2)");
  assert.equal(factorAt(pen, cells, right.x, 140).value, "(x−4)");
  assert.deepEqual(factors("(x+2) (x−4)").map(f => f.start), [0, 6]);
  assert.deepEqual(factors("2(x−4)·(x+2)").map(f => f.text), ["2", "(x−4)", "(x+2)"]);
  assert.deepEqual(factors("(a+(b−c))(x−4)").map(f => f.text), ["(a+(b−c))", "(x−4)"]);
  assert.deepEqual(factors("2(x−4)+3"), []);
  assert.deepEqual(factors("sin(x)").map(f => f.text), ["sin(x)"]);
  assert.equal(parseFormula("((x-4))/((x+2)(x-4))")[0].upper, "(x-4)");
  const prepared = fixedTerms(pen, [step]);
  const printed = factorAt(pen, prepared, 151, 140);
  assert.equal(printed.w, right.w);
  assert.equal(printed.target, undefined);
  assert.notEqual(strikeKey(printed), strikeKey(factorAt(pen, prepared, 76, 140)));
});

test("remove just one earlier stroke, retain later work, and replay undo and redo after a local save", async () => {
  const first = formula("(x-4)/(x+2)(x-4) =");
  const cells = layoutMath(pen, [first]);
  const strike = (x, y, t) => ({ ...factorAt(pen, cells, x, y), image: "a", t });
  const left = strike(70, 140, 1), top = strike(120, 60, 2), right = strike(151, 140, 3);
  const answer = formula("1/(x+2)", [first, left, top, right]);
  const remove = { ...left, removed: true, t: 5 };
  const undo = { kind: "undo", image: "a", t: 6 }, redo = { kind: "redo", image: "a", t: 7 };
  const drawings = [first, left, top, right, answer, remove, undo, redo];
  assert.equal(validMath({ ...remove, removed: "yes" }), false);
  assert.equal(validMath({ ...first, removed: true }), false);
  const session = newSession("Stryking");
  session.duration = 9;
  session.images = [{ id: "a", title: "Regnetavle 1", blob: jpeg }];
  session.people = [{ id: "p", name: "A", offset: 0, end: 9, history: [{ t: 0, image: "a" }],
    drawings, blob: new Blob(["test"], { type: "video/webm" }) }];
  const saved = (await decodeSession(await encodeCheckedSession(session))).people[0].drawings;
  const at = t => visibleMarks(saved, "a", t);
  assert.deepEqual(at(4.9), [first, left, top, right, answer]);
  assert.deepEqual(at(5), [first, top, right, answer]);
  assert.deepEqual(at(6), at(4.9));
  assert.deepEqual(at(7), at(5));
  assert.deepEqual(visibleMarks([...saved, { ...left, t: 8 }], "a", 8).at(-1), { ...left, t: 8 });
  assert.deepEqual(visibleMarks([left, { ...left, t: 2 }, remove], "a", 5), []);
  assert.deepEqual(visibleMarks([left], "a", 9), [left]);
  assert.deepEqual(visibleMarks([remove], "a", 9), []);
  const active = layoutMath(pen, at(7)).filter(m => m.strike);
  assert.deepEqual(active.map(m => m.value), ["(x−4)", "(x−4)"]);
});

test("previous recordings retain their printed sums and the original long strike", () => {
  const step = formula("(x-4)/(x+2)(x-4)");
  delete step.grouped;
  const old = { kind: "math", strike: true, x: 34, y: 139, w: 164, target: step.formula,
    part: 0, line: 1, factor: 0, value: "(x+2)(x−4)", color: "#c63731", image: "a", t: 1 };
  const before = layoutMath(pen, [step, old]);
  assert.equal(before[0].upper, "x−4");
  assert.equal(before[1].value, old.value);
  const after = visibleMarks([step, old, { ...old, removed: true, t: 2 }], "a", 2);
  assert.deepEqual(after, [step]);
  assert.equal(factorAt(pen, layoutMath(pen, after), 151, 139).value, "(x−4)");
});
