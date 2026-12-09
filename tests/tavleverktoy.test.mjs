import assert from "node:assert/strict";
import test from "node:test";
import { laserLifetime, validMark, visibleMarks } from "../docs/kafe-ink.js";

const dot = { kind: "laser", image: "fjord", t: 1, x: 200, y: 400 };
test("laser clicks use normalized coordinates and disappear on the recording timeline", () => {
  assert.equal(validMark(dot, [{ id: "fjord" }]), true);
  assert.equal(validMark({ ...dot, x: 1001 }, [{ id: "fjord" }]), false);
  assert.equal(validMark(dot, []), false);
  const moved = { ...dot, x: 960, t: 1.2 };
  const marks = [dot, moved];
  assert.deepEqual(visibleMarks(marks, "fjord", 0.9), []);
  assert.deepEqual(visibleMarks(marks, "fjord", 1.1), [dot]);
  assert.deepEqual(visibleMarks(marks, "fjord", 1.3), [moved]);
  assert.deepEqual(visibleMarks(marks, null, 1.3), []);
  assert.deepEqual(visibleMarks(marks, "fjord", moved.t + laserLifetime), []);
});
test("undo affects persistent contributions before visibility filters are applied", () => {
  const pen = { kind: "pen", image: "fjord", t: 0 };
  const text = { kind: "text", image: "fjord", t: 0.5 };
  const undo = { kind: "undo", image: "fjord", t: 1.2 };
  const marks = [pen, text, dot, undo];
  assert.deepEqual(visibleMarks(marks, "fjord", 1.3, { text: false }), [
    pen,
    dot,
  ]);
  assert.deepEqual(visibleMarks(marks, "fjord", 1.3, { laser: false }), [pen]);
  assert.deepEqual(
    visibleMarks(marks, "fjord", 1.1, { pen: false, text: false }),
    [dot],
  );
  assert.deepEqual(visibleMarks(marks, "fjord", Infinity), [pen]);
});
