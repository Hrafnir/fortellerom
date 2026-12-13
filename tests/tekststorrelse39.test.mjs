import test from "node:test";
import assert from "node:assert/strict";
import { resizeText, textCorner } from "../docs/kafe-tekststorrelse.js";
import { validObject } from "../docs/kafe-objekt.js";
import { visibleMarks } from "../docs/kafe-ink.js";
import { writingEntry } from "../docs/kafe-skriving.js";
import { encodeBoard, decodeBoard } from "../docs/tavle-fil.js";

const box = {
  kind: "text", image: "side", t: 0, object: "box", color: "#284da2",
  x: 200, y: 300, w: 380, h: 230, angle: 0,
  paper: "yellow", size: 42, text: "Lang tekst\nmed flere linjer.",
};

test("the width and height can be independently changed within the board limits", () => {
  assert.deepEqual(textCorner(box), [580, 530]);
  assert.deepEqual(resizeText(box, 20, -65), {x: 200, y: 300, w: 400, h: 165, fixedSize: true});
  assert.deepEqual(resizeText(box, -1000, -1000), {x: 200, y: 300, w: 90, h: 48, fixedSize: true});
  assert.deepEqual(resizeText(box, 1000, 1000), {x: 200, y: 300, w: 800, h: 700, fixedSize: true});
});

test("the handle tracks the pointer while the opposite corner stays put on rotated text", () => {
  for (const angle of [15, 45, 90, 135, 180, 270]) {
    const start = { ...box, angle };
    const end = { ...start, ...resizeText(start, 40, 50) };
    const [x, y] = textCorner(start), [u, v] = textCorner(end);
    assert.ok(Math.abs(u - x - 40) < 1.5 && Math.abs(v - y - 50) < 1.5);
    assert.ok(Math.abs(2 * (end.x - start.x) + end.w - start.w - u + x) < 1.5);
    assert.ok(Math.abs(2 * (end.y - start.y) + end.h - start.h - v + y) < 1.5);
  }
});

test("manual size and full text survive live previews, undo, redo and board files", async () => {
  const resized = { ...box, ...resizeText(box, -270, -170) };
  const { t, ...preview } = resized;
  assert.deepEqual(writingEntry(resized), preview);
  assert.equal(validObject({...box, fixedSize: "yes"}), false);
  assert.equal(validObject({...box, fixedSize: false}), true);
  const marks = [box, resized];
  const page = { id: box.image, title: "Tavle", kind: "blank", marks };
  const saved = await decodeBoard(await encodeBoard({ title: "Tavle", selected: box.image, pages: [page] }));
  assert.deepEqual(saved.pages[0].marks, marks);
  marks.push({ kind: "undo", image: box.image, t: 0 });
  assert.deepEqual(visibleMarks(marks, box.image, 0), [box]);
  marks.push({ kind: "redo", image: box.image, t: 0 });
  assert.deepEqual(visibleMarks(marks, box.image, 0), [resized]);
});
