import test from "node:test";
import assert from "node:assert/strict";
import {
  angleBetween,
  angleLabel,
  endpoints,
  lineBetween,
  sideAt,
  squareAngle,
} from "../docs/kafe-geometri.js";
import { gridPosition, polygon } from "../docs/kafe-objekt.js";
import { validMark, visibleMarks } from "../docs/kafe-ink.js";
import { writingEntry } from "../docs/kafe-skriving.js";
import { inView, placed } from "../docs/kafe-plan.js";
import { newSession, encodeCheckedSession, decodeSession } from "../docs/kafe-store.js";

const shape = {
  object: "figure",
  kind: "shape",
  color: "#123abc",
  angle: 0,
  flip: false,
  reverse: false,
  t: 1,
  image: null,
};
const line = (object, a, b) => ({ ...shape, object, form: "line", ...lineBetween(a, b) });
const rect = {
  ...shape,
  form: "rect",
  x: 100,
  y: 200,
  w: 400,
  h: 400,
  notes: { name: "A", v0: "a", p0: "B" },
};
const angle = {
  ...shape,
  object: "mark",
  form: "angle",
  x: 100,
  y: 200,
  w: 0,
  h: 0,
  sweep: 90,
  radius: 30,
};

test("an angle is taken from adjacent edges, never the middle or a card", () => {
  assert.equal(sideAt([rect], [300, 400]), undefined);
  assert.equal(sideAt([{ ...rect, card: {} }], [100, 400]), undefined);
  const lhs = sideAt([rect], [102, 400]);
  const top = sideAt([rect], [300, 203]);
  const corner = angleBetween(lhs, top);
  assert.deepEqual(corner, { x: 100, y: 200, angle: 0, sweep: 90, radius: 46 });
  assert.deepEqual(angleBetween(top, lhs), corner);
  assert.equal(angleBetween(top, top), undefined);
  assert.equal(angleBetween(lhs, sideAt([rect], [500, 250])), undefined);
  assert.equal(angleBetween(lhs, sideAt([line("far", [400, 800], [500, 800])], [430, 800])), undefined);
});

test("crossings respect the selected rays in the 16:9 plane", () => {
  const edges = [line("base", [900, 800], [100, 800]), line("leg", [450, 800], [450, 100])];
  const leg = sideAt(edges, [450, 465]);
  assert.equal(angleBetween(leg, sideAt(edges, [280, 800])).angle, 180);
  assert.equal(angleBetween(leg, sideAt(edges, [780, 800])).angle, -90);
  const diagonal = sideAt([line("hyp", [100, 800], [550, 200])], [325, 500]);
  assert.equal(angleBetween(diagonal, sideAt(edges, [280, 800])).sweep, 36.9);
});

test("rotated polygon edges project correctly after moving the board", () => {
  const moved = inView(
    {
      ...shape,
      form: "polygon",
      angle: 30,
      ...polygon([
        [200, 200],
        [600, 200],
        [600, 840],
        [200, 840],
      ]),
    },
    { x: 92, y: -25 },
  );
  const [a, b, c] = endpoints(moved);
  const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const result = angleBetween(sideAt([moved], middle(a, b)), sideAt([moved], middle(b, c)));
  assert.deepEqual([result.x, result.y], b);
  assert.ok(Math.abs(result.sweep - 90) < 0.2);
});

test("legacy right angles, manual arcs, custom labels and measured values are distinct", () => {
  assert.equal(squareAngle(angle), true);
  assert.equal(squareAngle({ ...angle, square: 0 }), false);
  assert.equal(squareAngle({ ...angle, sweep: 88, square: 1 }), true);
  assert.equal(angleLabel(angle), "90°");
  assert.equal(angleLabel({ ...angle, notes: { name: "α", grader: "89.5" } }), "α · 89,5°");
  assert.equal(angleLabel({ ...angle, notes: { grader: "x°" } }), "x°");
  assert.equal(angleLabel({ ...angle, notes: { name: "α", grader: "89" }, degrees: false }), "α");
  for (const bad of [
    { ...angle, square: 2 },
    { ...angle, notes: { grader: "123\n" } },
    { ...rect, notes: { grader: "60" } },
  ])
    assert.equal(validMark(bad, []), false);
});

test("unchanged snap grid after positive and negative pans, including bounded text boxes", () => {
  for (const view of [
    { x: 0, y: 0 },
    { x: -311, y: 75 },
    { x: 774, y: -417 },
  ]) {
    for (const [px, py] of [
      [0, 0],
      [227, 553],
      [999, 999],
    ]) {
      const [x, y] = gridPosition(px, py, view, 620, 770);
      assert.ok(x >= 0 && y >= 0 && x <= 620 && y <= 770);
      assert.ok((x + view.x) % 25 === 0);
      assert.ok((y + view.y) % 40 === 0);
    }
  }
});

test("names and angle style survive live previews, edits, undo and saved recordings", async () => {
  const changed = { ...angle, t: 2, square: 0, notes: { grader: "45", name: "β" } };
  const drawings = [rect, angle, changed].map((m) => placed(m, { x: 600, y: -300 }));
  for (const m of drawings) {
    assert.ok(validMark(m, []));
    const { t, ...preview } = m;
    assert.deepEqual(writingEntry(m), preview);
  }
  assert.equal(visibleMarks(drawings, null, 2).at(-1).square, 0);
  const undone = visibleMarks([...drawings, { kind: "undo", t: 3, image: null }], null, 3);
  assert.equal(squareAngle(undone.at(-1)), true);
  const session = newSession("Geometri");
  session.duration = 4;
  session.people = [
    {
      id: "one",
      name: "A",
      offset: 0,
      end: 4,
      history: [{ t: 0, image: null }],
      drawings,
      blob: new Blob(["test"], { type: "video/webm" }),
    },
  ];
  const restored = await decodeSession(await encodeCheckedSession(session));
  assert.deepEqual(restored.people[0].drawings, drawings);
});
