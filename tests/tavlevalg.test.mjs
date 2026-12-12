import test from "node:test";
import assert from "node:assert/strict";
import { objectAt, polygon } from "../docs/kafe-objekt.js";
import { lineBetween } from "../docs/kafe-geometri.js";

const line = {
  kind: "shape", object: "a", form: "line",
  ...lineBetween([200, 220], [200, 640]),
};

test("a nearby segment inside a larger figure wins even if that figure was drawn last", () => {
  const box = { kind: "shape", object: "b", form: "rect", angle: 0, x: 40, y: 100, w: 500, h: 700 };
  const other = { ...line, object: "b2", x: 218 };
  assert.equal(objectAt([line, other, box], 207, 390), line);
  assert.equal(objectAt([line, other, box], 215, 390), other);
  assert.equal(objectAt([line, other, box], 450, 390), box);
  assert.equal(objectAt([line], 220, 390), undefined);
  assert.equal(objectAt([line], 220, 390, 24), line);
});

test("empty corners of curved and polygonal figures do not steal clicks from objects beneath", () => {
  const shape = { kind: "shape", object: "b", form: "triangle", angle: 0, x: 100, y: 100, w: 400, h: 700 };
  const oval = { ...shape, form: "oval" };
  const poly = { ...shape, form: "polygon", ...polygon([[300, 100], [500, 800], [100, 800]]) };
  for (const item of [shape, oval, poly]) {
    assert.equal(objectAt([item], 300, 400), item);
    assert.equal(objectAt([item], 105, 107), undefined);
  }
});

test("shared cards and uneditable marks stay out of the local object picker", () => {
  const box = { kind: "text", object: "text", angle: 90, x: 200, y: 100, w: 160, h: 80 };
  const other = [{ ...box, kind: "shape", card: { slot: 0 } }, { kind: "pen" }, { kind: "math" }];
  assert.equal(objectAt(other, 280, 200), undefined);
  assert.equal(objectAt([box, ...other], 280, 200), box);
  assert.equal(objectAt([box], 200, 140), undefined);
});
