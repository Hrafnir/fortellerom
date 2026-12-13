import test from "node:test";
import assert from "node:assert/strict";
import { drawGeometry, lineBetween } from "../docs/kafe-geometri.js";
import { validMark, visibleMarks } from "../docs/kafe-ink.js";
import { writingEntry } from "../docs/kafe-skriving.js";
import { decodeBoard, encodeBoard } from "../docs/tavle-fil.js";

const line = {
  kind: "shape",
  form: "line",
  object: "side",
  image: "ark",
  color: "#244699",
  t: 0,
  ...lineBetween([380, 200], [150, 500]),
  notes: { v0: "c", p0: "A", p1: "B" },
};

function render(mark) {
  const labels = [], boxes = [];
  const noop = () => {};
  drawGeometry({
    canvas: { width: 1280, height: 720 },
    save: noop, restore: noop, scale: noop,
    beginPath: noop, arc: noop, fill: noop, stroke: noop,
    measureText: text => ({ width: text.length * 10 }),
    roundRect: (...args) => boxes.push(args),
    fillText: (...args) => labels.push(args),
  }, mark, false);
  return { labels, boxes };
}

test("existing labels are transparent and opting into boxes keeps every label in place", () => {
  for (const mark of [
    line,
    { ...line, form: "triangle", notes: { name: "T", v1: "6 cm", p2: "C" } },
    { ...line, form: "point", w: 0, h: 0, radius: 5, notes: { name: "P" } },
    { ...line, form: "angle", w: 0, h: 0, radius: 26, sweep: 45, notes: { name: "α" } },
  ]) {
    const original = render(mark);
    assert.ok(original.labels.length > 0);
    assert.equal(original.boxes.length, 0);
    assert.deepEqual(render({ ...mark, labelBox: false }), original);
    const boxed = render({ ...mark, labelBox: true });
    assert.equal(boxed.boxes.length, original.labels.length);
    assert.deepEqual(boxed.labels, original.labels);
  }
});

test("label background follows the individual shape through sharing, undo and saved boards", async () => {
  const marks = [line, { ...line, labelBox: true }, { ...line, labelBox: false }];
  for (const mark of marks) {
    const { t, ...preview } = mark;
    assert.deepEqual(writingEntry(mark), preview);
  }
  const page = { id: "ark", kind: "blank", title: "Geometri", marks };
  const project = { selected: page.id, title: "Tavle", pages: [page] };
  const restored = await decodeBoard(await encodeBoard(project));
  assert.deepEqual(restored, project);
  const history = restored.pages[0].marks;
  assert.equal(visibleMarks(history, page.id, 0)[0].labelBox, false);
  history.push({ kind: "undo", image: page.id, t: 0 });
  assert.equal(visibleMarks(history, page.id, 0)[0].labelBox, true);
  const invalid = { ...line, labelBox: "false" };
  assert.equal(validMark(invalid, [page]), false);
  assert.equal(writingEntry(invalid), undefined);
});
