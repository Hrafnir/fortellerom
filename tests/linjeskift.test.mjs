import test from "node:test";
import assert from "node:assert/strict";
import { fractionBlanks, parseFormula, splitMathLine } from "../docs/kafe-formel.js";
import { layoutMath, makeFormula, nextMathRow, validMath } from "../docs/kafe-regning.js";
import { placed } from "../docs/kafe-plan.js";

test("Enter preserves an empty numerator or denominator as a visible, editable box", () => {
  for (const [typed, saved] of [["1/", "1/□"], ["/3", "□/3"], ["3/4 + 2/", "3/4 + 2/□"], ["/", "□/□"]]) {
    assert.equal(fractionBlanks(typed), saved);
    const parts = cells => cells.map(({ upper, lower }) => [upper, lower]);
    assert.deepEqual(parts(parseFormula(typed, true)), parts(parseFormula(saved)));
  }
  assert.equal(fractionBlanks("1/2+1/2"), "1/2+1/2");
  assert.equal(fractionBlanks("1/(2+3"), "1/(2+3");
});

test("Enter at the caret keeps both sides of a calculation editable", () => {
  const split = text => {
    const at = text.indexOf("|");
    return splitMathLine(text.replace("|", ""), at, at);
  };
  assert.deepEqual(split("2+2|=4"), ["2+2", "=4"]);
  assert.deepEqual(split("1/2 + 2/4 | = 1"), ["1/2 + 2/4", "= 1"]);
  assert.deepEqual(split("x^2=25|⇒x=5"), ["x^2=25", "⇒x=5"]);
  for (const text of ["1/2|", "|12/34", "1|2/34", "12/3|4", "12/|34", "(x|+1)/2", "1/+|2"]) {
    assert.equal(split(text), undefined, text);
  }
  assert.equal(splitMathLine("2+2=4", 1, 3), undefined);
});

test("a split fraction fits below the previous row, including on squared paper", () => {
  const ctx = { save() {}, restore() {}, measureText(s) { return { width: s.length * 14 }; } };
  const [first, second] = splitMathLine("1/2+1/3=5/6", 7, 7);
  for (const gridView of [undefined, { x: 0, y: 0 }]) {
    const style = { color: "#123456", gridView, left: 100 };
    const upper = makeFormula(ctx, [], { ...style, text: first, row: 100 });
    const layout = layoutMath(ctx, [upper]);
    const row = nextMathRow(layout, upper.y, upper.x, upper.w, false, gridView);
    const lower = makeFormula(ctx, layout, { ...style, text: second, row });
    assert.equal(upper.x, lower.x);
    assert.ok(lower.y >= upper.y + (gridView ? 80 : 120));
    assert.ok(validMath(placed(upper)) && validMath(placed(lower)));
    assert.equal(upper.source + lower.source, "1/2+1/3=5/6");
  }
});
