import test from "node:test";
import assert from "node:assert/strict";
import { home, inView, placed, sourceOf, viewAt, clampView } from "../docs/kafe-plan.js?v=kd34";
import { validMark, visibleMarks } from "../docs/kafe-ink.js";
import { gridPosition } from "../docs/kafe-objekt.js";
import { writingEntry } from "../docs/kafe-skriving.js";
import { teacherSheet, readSheets } from "../docs/kafe-regneark.js";
import { readBackdrop, sharedSheet } from "../docs/kafe-bakgrunn.js";
import { newSession, encodeCheckedSession, decodeSession } from "../docs/kafe-store.js";

const pos = { x: -1263, y: 2203 };
const ink = {
  image: null,
  kind: "pen",
  t: 1,
  color: "#113355",
  points: [
    [100, 80, 0],
    [565, 112, 120],
  ],
};
const text = { image: null, kind: "text", t: 2, color: ink.color, x: 250, y: 130, text: "Høyde" };
const move = { image: null, kind: "view", t: 3, ms: 800, ...pos };

test("local marks remain immutable at negative and positive board origins", () => {
  const m = placed(ink, pos);
  const shown = inView(m, pos);
  assert.deepEqual(shown, ink);
  assert.equal(sourceOf(shown), m);
  assert.equal(inView(m, pos), shown);
  assert.deepEqual(inView(m).points, [
    [-1163, 2283, 0],
    [-698, 2315, 120],
  ]);
  assert.deepEqual(ink.points, [
    [100, 80, 0],
    [565, 112, 120],
  ]);
  assert.deepEqual(inView(text), text);
  assert.deepEqual(inView(placed(text, pos), pos), text);
  assert.deepEqual(gridPosition(310, 300, pos), [313, 317]);
});

test("panning interpolates separately on each sheet and never consumes undo or redo", () => {
  const undo = { kind: "undo", image: null, t: 4 };
  const marks = [
    ink,
    text,
    move,
    undo,
    { ...move, image: "other", x: 50, t: 5 },
    { ...move, ...home, t: 6, ms: 0, follow: true },
  ];
  assert.deepEqual(viewAt(marks, null, 1), home);
  assert.deepEqual(viewAt(marks, null, 2.6), clampView({ x: pos.x / 2, y: pos.y / 2 }));
  assert.deepEqual(viewAt(marks, null, 5), pos);
  assert.deepEqual(viewAt(marks, null, 6), home);
  assert.equal(viewAt(marks, "other", 6).x, 50);
  assert.deepEqual(visibleMarks(marks, null, 6), [ink]);
  assert.deepEqual(visibleMarks([...marks, { ...undo, t: 7, kind: "redo" }], null, 7), [ink, text]);
});

test("writing follows the same origin as its final formula, including edits after a vertical pan", () => {
  const formula = {
    kind: "math",
    color: ink.color,
    t: 1,
    image: null,
    x: 108,
    y: 233,
    w: 70,
    sign: "",
    upper: "6",
    lower: "2",
  };
  const saved = placed(formula, pos);
  assert.ok(validMark(saved, []));
  assert.deepEqual(inView(saved, pos), formula);
  const live = writingEntry({ ...saved, text: "6/2" });
  assert.ok(live);
  assert.equal(inView(live, pos).y, 233);
  for (const bad of [Infinity, NaN, 1.5, 1e12, "3"]) {
    assert.equal(validMark({ ...move, x: bad }, []), false);
    assert.equal(validMark({ ...saved, oy: bad }, []), false);
    assert.equal(writingEntry({ ...saved, text: "3", ox: bad }), undefined);
  }
  assert.equal(validMark({ ...move, ms: 6000 }, []), false);
  assert.equal(validMark({ ...move, follow: "true" }, []), false);
});

test("the pupil recording carries the camera and off-screen drawing through a file round trip", async () => {
  const s = newSession("Regning");
  s.duration = 12;
  const drawings = [move, placed({ ...ink, t: 4 }, pos), { ...move, ...home, t: 8, follow: true }];
  s.people = [
    {
      id: "p",
      name: "Elev",
      offset: 0,
      end: 12,
      history: [{ image: null, t: 0 }],
      drawings,
      blob: new Blob(["video"], { type: "video/webm" }),
    },
  ];
  const copy = await decodeSession(await encodeCheckedSession(s));
  assert.deepEqual(copy.people[0].drawings, drawings);
  assert.deepEqual(viewAt(copy.people[0].drawings, null, 5), pos);
});

test("large teacher boards travel in the task JPEG without changing ordinary photos", async () => {
  const photo = new Blob([new Uint8Array([255, 216, 255, 217])], { type: "image/jpeg" });
  const marks = Array.from({ length: 480 }, (_, i) =>
    placed({ ...text, text: "økning ".repeat(15), image: "math-draft", t: 0 }, { x: i * 5, y: -400 }),
  );
  const file = teacherSheet(1, photo, [], false, marks);
  assert.ok(file.size > 64000);
  const task = await readSheets({ images: [{ title: "Regnetavle 1", blob: file }] });
  assert.deepEqual(task.images[0].sheet.backdrop, marks);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const parts = [];
  for (let i = 0; i < bytes.length; i += 12288) parts.push(bytes.subarray(i, i + 12288));
  const duplicate = sharedSheet(parts, file.size);
  assert.deepEqual(duplicate.backdrop, marks);
  assert.equal(duplicate.calculator, undefined);
  const img = {};
  await readBackdrop(img, file);
  assert.deepEqual(img.kafeBackdrop, marks);
  const ordinary = {};
  await readBackdrop(ordinary, photo);
  assert.deepEqual(ordinary, {});
  const truncated = {};
  await readBackdrop(truncated, file.slice(0, 200));
  assert.deepEqual(truncated, {});
});
