import test from "node:test";
import assert from "node:assert/strict";
import { caretLines, caretPosition, clickPosition, verticalPosition } from "../docs/kafe-markor.js";
import { drawMath, equalColumn, factorAt, fixedTerms, grid, layoutMath, makeFormula, mathOrigin,
  mathRows, nextMathRow, validMath } from "../docs/kafe-regning.js";
import { gridPosition } from "../docs/kafe-ruter.js";
import { inView, placed } from "../docs/kafe-plan.js";
import { visibleMarks } from "../docs/kafe-ink.js";
import { writingEntry } from "../docs/kafe-skriving.js";
import { readSheets, taskImage, teacherSheet } from "../docs/kafe-regneark.js";
import { newSession, encodeCheckedSession, decodeSession } from "../docs/kafe-store.js";

const ctx = {
  save() {}, restore() {},
  measureText(text) {
    return { width: Array.from(text).reduce((w, c) => w + (c === "=" ? 19 : c === "x" ? 14 : 16), 0) };
  },
};
const color = "#165474";
const formula = (text, options) => makeFormula(ctx, [], { row: 100, left: 180, color, text, ...options });
const column = m => equalColumn(ctx, m);

test("align only on request, from the printed equality, and keep edits in the same column", () => {
  const first = formula("2x-4=x+15│-x+4");
  const equalAt = column(first);
  const second = formula("2x-x=15+4", { row: 200, equalAt });
  const last = formula("x=19", { row: 300, equalAt });
  assert.equal(equalAt, 180 + 6 + 16 + 14 + 16 + 16 + 10);
  assert.equal(column(second), equalAt);
  assert.equal(column(last), equalAt);
  assert.ok(last.x > second.x && second.x > first.x);
  assert.equal(formula("x=19").x, first.x);
  const edited = formula("x+0=19", { row: 300, equalAt, edit: last });
  assert.equal(edited.formula, last.formula);
  assert.equal(column(edited), equalAt);
  assert.equal(column(formula("sqrt(x^2)=3", { equalAt })), equalAt);
  for (const other of ["2x<=3", "x=>y", "x!=2", "x>=3", "x<=>y", "x│2=2"]) {
    const m = formula(other, { equalAt });
    assert.equal(column(m), undefined);
    assert.equal(m.x, first.x);
  }
});

test("operation bar is a separate, tall, editable separator next to fractions", () => {
  const m = formula("x/2=3/4│-1/2");
  const cells = layoutMath(ctx, [m]);
  assert.ok(validMath(m));
  assert.deepEqual(cells.map(c => c.upper), ["x", "=", "3", "│", "−", "1"]);
  assert.equal(column(formula("x=1/2", { equalAt: column(m) })), column(m));
  const bar = cells[3], middle = bar.x + bar.w / 2;
  const path = [];
  drawMath({ ...ctx, canvas: { width: 1000, height: 562 }, scale() {}, beginPath() {}, stroke() {},
    moveTo(x, y) { path.push([x, y]); }, lineTo(x, y) { path.push([x, y]); } }, bar);
  assert.ok(path.every(([x]) => x === middle));
  assert.ok(path[1][1] - path[0][1] > 65);
  assert.equal(factorAt(ctx, cells, middle, bar.y), undefined);
  const positions = caretLines(ctx, cells, m.source);
  const start = m.source.indexOf("│");
  assert.equal(clickPosition(positions, middle - 5, bar.y, bar.part).at, start);
  assert.equal(clickPosition(positions, middle + 5, bar.y, bar.part).at, start + 1);
  for (let i = 0; i <= m.source.length; i++) assert.equal(caretPosition(positions, i).at, i);
  assert.throws(() => formula("1/│-2"), /nevner/);
  assert.ok(validMath(formula("x=5│")));
  const previous = { ...formula("x=5|-2"), source: "x=5│-2" };
  assert.ok(validMath(previous));
  assert.equal(layoutMath(ctx, [previous])[0].upper, "x=5│−2");
});

test("peer drafts, teacher backgrounds and local playback retain the adjusted origins and bar after panning", async () => {
  const first = formula("2x-4=x+15│-x+4");
  const second = formula("x=19", { row: 200, equalAt: column(first) });
  const view = { x: -1750, y: 2600 };
  const image = "math-draft";
  const drawings = [first, second].map((m, i) => placed({ ...m, image, t: i }, view));
  for (const { source, x, y } of [first, second]) {
    const draft = placed({ kind: "math", image, text: source, color, x, y }, view);
    assert.deepEqual(writingEntry(draft), draft);
  }
  const photo = new Blob([new Uint8Array([255, 216, 255, 217])], { type: "image/jpeg" });
  const terms = fixedTerms(ctx, drawings);
  const sheet = teacherSheet(1, photo, terms, true, drawings);
  const { images } = await readSheets({ images: [await taskImage(sheet)] });
  assert.deepEqual(images[0].sheet.terms, terms);
  assert.deepEqual(images[0].sheet.backdrop, drawings);
  const session = newSession("Ligninger");
  session.images = [{ id: image, title: "Regnetavle 1", blob: photo }];
  session.duration = 5;
  session.people = [{ id: "a", name: "A", offset: 0, end: 5, history: [{ t: 0, image }], drawings,
    blob: new Blob(["test"], { type: "video/webm" }) }];
  const copy = await decodeSession(await encodeCheckedSession(session));
  const marks = visibleMarks(copy.people[0].drawings, image, 2).map(m => inView(m, view));
  assert.equal(column(marks[0]), column(marks[1]));
  assert.equal(marks[0].source, first.source);
});

test("a decimal with a fraction uses only the space underneath that fraction", () => {
  const first = formula("x=9");
  const above = layoutMath(ctx, [first]);
  const row = nextMathRow(above, first.y, first.x, first.w);
  assert.equal(row, 180);
  for (const [text, preview] of [["0,33=1", true], ["0,33=1/", true], ["0,33=1/3", false]]) {
    const step = makeFormula(ctx, above, { text, row, left: first.x, color, preview });
    assert.equal(step.y, row);
    assert.equal(step.source, text);
    if (preview) continue;
    const stored = placed(step);
    assert.ok(validMath(stored));
    const cells = layoutMath(ctx, [inView(stored)]);
    assert.deepEqual(cells.map(m => [m.upper, m.lower, m.y]), [["0,33=", "", row], ["1", "3", row]]);
    const lines = caretLines(ctx, cells, text);
    const end = caretPosition(lines, text.length);
    assert.equal(end.line.side, 1);
    assert.equal(verticalPosition(lines, end, -1).at, text.indexOf("/"));
  }
  const wide = layoutMath(ctx, [formula("2x-4=x+15")]);
  const lower = makeFormula(ctx, wide, { text: "0,33≈1/3", row, left: first.x, color });
  assert.equal(lower.y, first.y + 120);
  const under = makeFormula(ctx, layoutMath(ctx, [lower]), { text: "0,33≈1/3",
    row: lower.y + 120, left: lower.x, color });
  assert.equal(under.y, lower.y + 160);
  assert.equal(column(lower), column(under));
});

test("keep fractions editable where the previous equality would push a line off the board", () => {
  const left = 24;
  const first = formula("x=19", { left });
  for (const text of ["0,33=1/3", "0,33 ≈ 1/3"]) {
    const step = formula(text, { row: 180, left, equalAt: column(first) });
    assert.equal(step.x, left);
    assert.equal(step.source, text);
    assert.equal(layoutMath(ctx, [step]).at(-1).lower, "3");
    assert.ok(validMath(placed(step)));
    const aligned = formula(text, { left, equalAt: 250 });
    assert.equal(column(aligned), 250);
    assert.equal(formula(text, { left, equalAt: 974 }).x, left);
  }
});

test("grid follows the board in both directions and matches the geometry cursor and successive maths lines", () => {
  assert.deepEqual(mathOrigin(241, 143), { left: 235, row: 100 });
  for (const view of [{ x: -5411, y: 9203 }, { x: 1213, y: -6259 }, { x: 0, y: 0 }]) {
    const xs = [], ys = [];
    grid({ ...ctx, canvas: { width: 1000, height: 1000 }, fillRect(x, y, w, h) {
      if (w === 1) xs.push(x);
      if (h === 1) ys.push(y);
    } }, view);
    assert.equal(xs.length, 40);
    assert.equal(ys.length, 25);
    assert.ok(xs.every(x => (x + view.x) % 25 === 0));
    assert.ok(ys.every(y => (y + view.y) % 40 === 0));
    assert.ok(mathRows(view).every(y => ys.includes(y - 20)));
    const { left, row } = mathOrigin(241, 143, view);
    assert.deepEqual([left, row - 20], gridPosition(241 - 12.5, 143 - 20, view));
    assert.ok(left <= 241 && 241 < left + 25 && row - 20 <= 143 && 143 < row + 20);
    const first = formula("2x-4=x+15", { left, row, gridView: view });
    const terms = layoutMath(ctx, [first]);
    const next = nextMathRow(terms, row, left, first.w, false, view);
    assert.ok(ys.includes(next - 20) && next - row === 40);
    const adjusted = makeFormula(ctx, terms, { left, row: next, color, text: "x=19", equalAt: column(first), gridView: view });
    assert.equal(column(adjusted), column(first));
    const fraction = makeFormula(ctx, terms, { left, row: next, color, text: "x/2=4", gridView: view });
    assert.equal(fraction.y, next);
    assert.ok(ys.includes(fraction.y + 20));
    assert.equal(nextMathRow(layoutMath(ctx, [first, fraction]), next, left, fraction.w, false, view), next + 80);
    const stored = placed(fraction, view);
    assert.ok(validMath(stored));
    assert.equal(inView(stored, view).y, fraction.y);
    assert.ok(writingEntry({ ...stored, image: "regne", text: fraction.source }));
  }
});
