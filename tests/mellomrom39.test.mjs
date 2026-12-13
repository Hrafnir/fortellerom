import test from "node:test";
import assert from "node:assert/strict";
import { caretLines, caretPosition, clickPosition, verticalPosition } from "../docs/kafe-markor.js";
import { makeFormula, layoutMath, validMath } from "../docs/kafe-regning.js";

const ctx = {
  save() {}, restore() {},
  measureText(text) {
    assert.match(this.font, /Cambria Math/);
    return { width: [...text].reduce((width, ch) => width + (ch === " " ? 7 : 16), 0) };
  },
};

function draft(text, prior = []) {
  const m = makeFormula(ctx, layoutMath(ctx, prior), { text, row: 100, preview: true });
  const cells = layoutMath(ctx, [...prior, m]).filter(c => c.group === m);
  const lines = caretLines(ctx, cells, text);
  return { m, lines, end: caretPosition(lines, text.length) };
}

test("each trailing space immediately advances the caret by one typeset space", () => {
  for (const text of ["Hei", "Her er svaret", "sqrt(9) ≈ pi", "x^2=4│", "1/2", "1/", "1/(2*3)"]) {
    const before = draft(text);
    for (let n = 1; n <= 3; n++) {
      const { m, lines, end } = draft(text + " ".repeat(n));
      assert.deepEqual(m, before.m);
      assert.equal(end.at, text.length + n);
      assert.equal(end.x, before.end.x + n * 7);
      assert.equal(end.y, before.end.y);
      assert.equal(caretPosition(lines, end.at - 1).x, end.x - 7);
      assert.equal(clickPosition(lines, end.x, end.y).at, end.at);
    }
  }
  assert.equal(draft("Hei   ").end.x, caretPosition(draft("Hei   du").lines, 6).x);
});

test("spaces keep the generated sign out of input offsets and retain fraction navigation", () => {
  const prior = [makeFormula(ctx, [], { text: "1/2", row: 100 })];
  const { m, lines, end } = draft("3/4  ", prior);
  assert.equal(m.source, "= 3/4");
  assert.equal(end.at, 5);
  assert.equal(verticalPosition(lines, end, -1).at, 1);
  const spaced = draft("1/2   +   3/4");
  for (let i = 3; i <= 10; i++) {
    const pos = caretPosition(spaced.lines, i);
    assert.equal(pos.at, i);
    if (i > 3) assert.ok(pos.x > caretPosition(spaced.lines, i - 1).x);
  }
  assert.throws(() => makeFormula(ctx, [], { text: "1/   ", row: 100 }));
});

test("spaces before the first word are an indent with a corresponding caret stop", () => {
  const { lines } = draft("  Svar");
  const origin = draft("Svar").lines[0].xs[0];
  assert.deepEqual(lines[0].xs.slice(0, 3), [origin, origin + 7, origin + 14]);
  const saved = makeFormula(ctx, [], { text: "  Svar   ", row: 100 });
  assert.equal(saved.source, "Svar");
  assert.equal(layoutMath(ctx, [saved])[0].x + 6, origin + 14);
  assert.equal(validMath(saved), true);
});
