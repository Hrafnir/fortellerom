import test from "node:test";
import assert from "node:assert/strict";
import { regularPolygon, maxSideLength } from "../docs/kafe-regulaer.js";
import { distance, endpoints } from "../docs/kafe-geometri.js";
import { validObject } from "../docs/kafe-objekt.js";

const shape = {
  kind: "shape", object: "regular", form: "polygon", angle: 0, flip: false, reverse: false,
};

test("regular polygons have equal lengths in the 16:9 drawing plane and a horizontal base", () => {
  for (let sides = 3; sides <= 32; sides++) {
    const max = maxSideLength(sides);
    assert.equal(regularPolygon(sides, max + 0.01, [500, 500]), null);
    for (const length of [0.25, 1.75, max]) {
      const m = { ...shape, ...regularPolygon(sides, length, [500, 500]) };
      assert.ok(validObject(m));
      assert.equal(m.vertices.length, sides);
      assert.equal(m.vertices.filter(([, y]) => y === 1000).length, 2);
      const points = m.vertices.map(([u, v]) => [m.x + m.w * u / 1000, m.y + m.h * v / 1000]);
      const corners = endpoints(m);
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        // Saved bounds and normalized vertices use integer thousandths.
        assert.ok(Math.abs(distance(points[i], points[j]) - length * 25) < 0.8);
        assert.ok(Math.abs(distance(corners[i], corners[j]) - length * 25) < 1.6);
      }
    }
  }
});

test("a triangle points up, a square lies flat and the pointer marks the circumcenter", () => {
  const center = [420, 535];
  const triangle = regularPolygon(3, 4, center);
  assert.deepEqual(triangle.vertices, [[500, 0], [1000, 1000], [0, 1000]]);
  for (const p of endpoints({ ...shape, ...triangle }))
    assert.ok(Math.abs(distance(p, center) - 100 / Math.sqrt(3)) < 0.6);
  const square = regularPolygon(4, 4, center);
  assert.equal(square.w, 100);
  assert.equal(square.h, 178);
  assert.deepEqual(square.vertices, [[0, 0], [1000, 0], [1000, 1000], [0, 1000]]);
});

test("near the border the entire figure moves inward without changing size", () => {
  const middle = regularPolygon(7, 2.5, [500, 500]);
  assert.deepEqual(regularPolygon(7, 2.5, [0, 0]), { ...middle, x: 0, y: 0 });
  assert.deepEqual(regularPolygon(7, 2.5, [1000, 1000]), {
    ...middle, x: 1000 - middle.w, y: 1000 - middle.h,
  });
});

test("reject invalid counts, lengths and missing or non-finite positions", () => {
  for (const sides of [2, 4.5, 33, NaN, Infinity, "5"]) {
    assert.equal(maxSideLength(sides), 0);
    assert.equal(regularPolygon(sides, 2, [0, 0]), null);
  }
  for (const length of [-1, 0, 0.24, Infinity, NaN, "6", 22.51])
    assert.equal(regularPolygon(4, length, [0, 0]), null);
  for (const center of [undefined, null, {}, [200], [200, NaN], [Infinity, 350]])
    assert.equal(regularPolygon(4, 2, center), null);
});
