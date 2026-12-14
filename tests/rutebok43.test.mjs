import test from "node:test";
import assert from "node:assert/strict";
import { caretLines, caretPosition, clickPosition, verticalPosition } from "../docs/kafe-markor.js";
import { drawMath, equalColumn, factorAt, layoutMath, makeFormula, mathOrigin,
  nextMathRow, selectionAt, validMath } from "../docs/kafe-regning.js";
import { inView, placed } from "../docs/kafe-plan.js";

const ctx = {
  canvas: { width: 1000, height: 562.5 },
  save() {}, restore() {}, scale() {},
  measureText(s) { return { width: s.length * 13 }; },
};
const view = { x: 0, y: 0 };
function write(text, options = {}, prior = []) {
  const m = makeFormula(ctx, prior, { text, left: 100, row: 100, gridView: view, ...options });
  const cells = layoutMath(ctx, [m]);
  const lines = caretLines(ctx, cells, text);
  return { m, cells, lines };
}
function render(cells) {
  const ink = [], bars = [];
  for (const cell of cells) drawMath({
    ...ctx, fillText(s, x, y) { ink.push([s, x, y]); },
    beginPath() {}, stroke() {}, moveTo(x, y) { bars.push([x, y]); },
    lineTo(x, y) { bars.at(-1).push(x, y); },
  }, cell);
  return { ink, bars };
}

test("every visible glyph gets a column including 143, Hæ?, operators and transformed keys", () => {
  for (const [text, printed] of [["143", "143"], ["Hæ?", "Hæ?"], ["143+56=199", "143+56=199"],
    ["a^2+b^2=c^2", "a²+b²=c²"], ["pi<=3,15", "π≤3,15"]]) {
    const { m, cells, lines } = write(text);
    assert.equal(m.squared, true);
    assert.ok(validMath(m));
    assert.equal(m.w, [...printed].length * 25);
    const { ink } = render(cells);
    assert.deepEqual(ink.map(([s, x]) => [s, x]), [...printed].map((s, i) => [s, 112.5 + i * 25]));
    assert.equal(caretPosition(lines, text.length).x, m.x + m.w);
  }
  const { cells, lines } = write("143+56");
  assert.deepEqual(lines[0].xs, [100, 125, 150, 175, 200, 225, 250]);
  assert.equal(clickPosition(lines, 149, 100).at, 2);
  assert.deepEqual(selectionAt(ctx, cells[0], 166, 100), [0, 3]);
  assert.deepEqual(selectionAt(ctx, cells[0], 184, 100), [3, 4]);
  assert.equal(caretPosition(write("143 ").lines, 4).x, 200);
});

test("fractions occupy two rows and the intervening operator is centred on the rule", () => {
  const { m, cells, lines } = write("1/4+2/3");
  assert.equal(m.w, 75);
  const { ink, bars } = render(cells);
  assert.deepEqual(ink, [["1",112.5,56.25], ["4",112.5,78.75], ["+",137.5,67.5],
    ["2",162.5,56.25], ["3",162.5,78.75]]);
  assert.deepEqual(bars, [[102,67.5,123,67.5], [152,67.5,173,67.5]]);
  assert.equal(caretPosition(lines, 2).y, 140);
  assert.equal(verticalPosition(lines, caretPosition(lines, 3), -1).at, 1);
  assert.equal(factorAt(ctx, cells, 113, 115).value, "1");
  assert.equal(factorAt(ctx, cells, 113, 122).value, "4");
  assert.equal(nextMathRow(cells, m.y, m.x, m.w, false, view), 180);
  const spaced = write("1/4 + 2/3");
  assert.deepEqual(render(spaced.cells).ink[2], ["+",162.5,67.5]);
  assert.equal(spaced.m.w, 125);
  assert.ok(validMath(spaced.m));
  const uneven = write("1/12=12/144");
  assert.ok(render(uneven.cells).ink.every(([, x]) => x % 25 === 12.5));
  assert.deepEqual(render(write("1/", { preview:true }).cells).ink, [["1",112.5,56.25], ["□",112.5,78.75]]);
});

test("grid alignment, editing and linked terms survive panning and leaving grid mode", () => {
  const gridView = {x:-516, y:126};
  const { left, row } = mathOrigin(168, 305, gridView);
  assert.equal(left, 166);
  assert.equal(row, 294);
  const { m, cells } = write("2x-4=x+15", { left, row, gridView });
  const next = write("x=19", { left, row: row+40, equalAt:equalColumn(ctx, m), gridView });
  assert.equal(equalColumn(ctx, next.m), equalColumn(ctx, m));
  assert.equal((next.m.x + gridView.x) % 25 + 0, 0);
  const moved = inView(placed(m, gridView), {x:-529,y:101});
  const edit = write("230", { edit:moved, left:undefined, row:moved.y, gridView:undefined });
  assert.equal(edit.m.squared, true);
  assert.equal(edit.m.x, m.x+13);
  assert.equal(edit.m.y, m.y+25);
  const continuation = write("+1", { left:undefined, row, gridView }, cells);
  assert.equal(continuation.m.x, m.x+m.w);
  assert.equal(continuation.m.after, m.formula);
  const expanded = write("20x-4=x+15", { edit:m, row, gridView });
  const sequence = layoutMath(ctx, [expanded.m, continuation.m]);
  assert.equal(sequence[1].x, m.x+m.w+25);
  assert.equal(validMath({ ...placed(m, gridView), squared:"true" }), false);
  assert.equal(validMath({ ...placed(m, gridView), widths:[22], w:22 }), false);
  const free = write("143", { gridView:undefined });
  assert.equal(free.m.squared, undefined);
  assert.equal(render(free.cells).ink.length, 1);
});
