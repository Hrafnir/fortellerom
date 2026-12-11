import test from "node:test";
import assert from "node:assert/strict";
import { calculate } from "../docs/kafe-kalkulator.js";
import { factors, mathText, nextTerm, factorAt, validMath } from "../docs/kafe-regning.js";
import { teacherSheet, readSheets, taskImage } from "../docs/kafe-regneark.js";
import { packBoard, readBoard } from "../docs/kafe-bord.js";
import { validMark, visibleMarks } from "../docs/kafe-ink.js";
import { newSession, encodeCheckedSession, decodeSession } from "../docs/kafe-store.js";

const pen = { save() {}, restore() {}, measureText(text) { return { width: text.length * 16 }; } };
const term = (prior, upper, lower = "", more) => nextTerm(pen, prior, {
  upper, lower, row: 100, color: "#234abc", ...more,
});
const jpeg = new Blob([new Uint8Array([255, 216, 255, 217])], { type: "image/jpeg" });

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
