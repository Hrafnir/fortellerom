import test from "node:test";
import assert from "node:assert/strict";
import { angleLink, followAngle, validAngleLink } from "../docs/kafe-vinkelfeste.js";
import { angleAt, angleBetween, endpoints, sideAt } from "../docs/kafe-geometri.js";
import { polygon } from "../docs/kafe-objekt.js";
import { regularPolygon } from "../docs/kafe-regulaer.js";

const shape = { kind: "shape", object: "box", form: "rect", x: 100, y: 200, w: 320, h: 400, angle: 0 };
const angle = { kind: "shape", object: "a1", form: "angle", radius: 25, notes: { name: "α", grader: "90" },
  degrees: false, square: 0, labelBox: true, x: 100, y: 200, angle: 0, sweep: 90 };
const side = (m, i) => {
  const points = endpoints(m), [x, y] = points[i], [u, v] = points[(i + 1) % points.length];
  return sideAt([m], [(x + u) / 2, (y + v) / 2]);
};

test("adjacent sides identify the chosen owner and corner in either order, including the closing edge", () => {
  const other = { ...shape, object: "other" };
  const top = side(shape, 0), left = side(shape, 3);
  const arc = angleBetween(top, left);
  for (const [a, b] of [[left, top], [top, left]]) {
    assert.deepEqual(angleLink(arc, [other, shape], a, b), { shapeId: "box", corner: 0 });
    assert.equal(angleLink(arc, [other], a, b), undefined);
  }
  assert.equal(angleLink(arc, [other, shape], top, side(other, 3)), undefined);
  assert.equal(angleLink(arc, [shape], top, side(shape, 2)), undefined);
});

test("a three-point or legacy marker requires a matching vertex, direction and extent", () => {
  const link = { shapeId: "box", corner: 0 };
  assert.deepEqual(angleLink({ ...angle, x: 102, angle: 359 }, [shape]), link);
  for (const change of [{ x: 140 }, { angle: 180 }, { sweep: 55 }])
    assert.equal(angleLink({ ...angle, ...change }, [shape]), undefined);
  assert.equal(angleLink(angle, [{ ...shape, card: {} }, { ...shape, removed: true }]), undefined);
});

test("two attached angles of the same polygon follow resize, rotation and movement across the viewport", () => {
  const p = { ...shape, form: "polygon", ...polygon([[100, 200], [300, 300], [450, 500], [120, 700]]) };
  const moved = { ...p, x: -500, y: 700, h: 750, angle: 56 };
  const points = endpoints(moved);
  for (const i of [0, 2]) {
    const a = side(p, i), b = side(p, (i + 3) % 4);
    const original = angleBetween(a, b);
    const marker = Object.freeze({ ...angle, ...original, angleLink: angleLink(original, [p], a, b) });
    const expected = angleAt(points[i], points[(i + 3) % 4], points[(i + 1) % 4]);
    const [x, y] = points[i];
    const after = followAngle(marker, moved);
    assert.deepEqual(after, { ...marker, x, y, angle: expected.angle, sweep: expected.sweep });
    assert.notEqual(after.sweep, marker.sweep);
    assert.deepEqual(followAngle(after, p), marker);
  }
});

test("the top of a triangle changes angle when resized and a rotated rectangle remains square", () => {
  const tri = { ...shape, form: "triangle" };
  const a = side(tri, 0), b = side(tri, 2), mark = angleBetween(a, b);
  const link = angleLink(mark, [tri]);
  assert.deepEqual(link, { shapeId: "box", corner: 0 });
  const after = followAngle({ ...mark, angleLink: link }, { ...tri, w: 600 });
  assert.ok(after.sweep > mark.sweep);
  assert.equal(after.x, 400);
  assert.equal(followAngle({ ...angle, angleLink: link }, { ...shape, angle: 37 }).sweep, 90);
});

test("regular polygons use the mathematical interior angle despite rounding their vertices", () => {
  for (const [n, sweep] of [[3, 60], [4, 90], [5, 108], [6, 120], [7, 128.6], [8, 135]]) {
    const p = { ...shape, form: "polygon", regularSide: 2, ...regularPolygon(n, 2, [360, 400]) };
    for (let i = 0; i < n; i++) {
      const a = side(p, i), b = side(p, (i + n - 1) % n);
      const mark = angleBetween(a, b);
      const rotated = { ...p, angle: 25 };
      const after = followAngle({ ...mark, angleLink: angleLink(mark, [p], a, b) }, rotated);
      assert.equal(after.sweep, sweep);
      assert.deepEqual([after.x, after.y], endpoints(rotated)[i]);
    }
  }
});

test("invalid angle links or missing targets leave a standalone angle unchanged", () => {
  for (const value of [null, [], "box", { shapeId: "box", corner: 0, extra: true },
    ...["", "a/b", "x".repeat(65), 123].map(shapeId => ({ shapeId, corner: 1 })),
    ...[-1, 0.5, 32, NaN, "1"].map(corner => ({ shapeId: "box", corner }))])
    assert.equal(validAngleLink(value), false);
  for (const corner of [0, 31]) assert.ok(validAngleLink({ shapeId: "box", corner }));
  const linked = { ...angle, angleLink: { shapeId: "box", corner: 1 } };
  for (const other of [undefined, { ...shape, removed: true }, { ...shape, object: "other" }])
    assert.deepEqual(followAngle(linked, other), linked);
});
