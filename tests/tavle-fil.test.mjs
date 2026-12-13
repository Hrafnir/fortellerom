import test from "node:test";
import assert from "node:assert/strict";
import { decodeBoard, encodeBoard, validateBoard } from "../docs/tavle-fil.js";
import { markHistory, maxMarks, visibleMarks } from "../docs/kafe-ink.js";
import { viewAt } from "../docs/kafe-plan.js";

const id = crypto.randomUUID();
const mathId = "regne-" + crypto.randomUUID();
const color = "#184e41";
const pen = {
  kind: "pen",
  image: id,
  color,
  t: 0,
  ox: -150,
  oy: 20,
  points: [
    [15, 20, 0],
    [100, 30, 50],
  ],
};
const blank = { id, title: "Fri tegning", kind: "blank", marks: [pen] };
const project = (...pages) => ({ title: "Øving på Pytagoras", selected: pages.at(-1)?.id, pages });
const png = new Blob(
  [
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  ],
  { type: "image/png" },
);
const picture = { id: "foto", title: "Taket", kind: "image", image: png, marks: [] };

test("an open board retains editable revisions, selected page, undo/redo and independent views", async () => {
  const formula = {
    image: mathId,
    t: 0,
    kind: "math",
    x: 20,
    y: 200,
    w: 80,
    color,
    formula: crypto.randomUUID(),
    source: "1/2",
    grouped: true,
    widths: [80],
  };
  const revision = { ...formula, source: "2/3" };
  const side = {
    image: mathId,
    t: 0,
    kind: "shape",
    object: crypto.randomUUID(),
    form: "line",
    x: 30,
    y: 10,
    w: 0,
    h: 150,
    angle: 0,
    flip: false,
    reverse: true,
    color,
    notes: { v0: "a" },
  };
  const undo = { kind: "undo", image: mathId, t: 0 };
  const redo = { ...undo, kind: "redo" };
  const view = { kind: "view", image: mathId, t: 0, x: 1590, y: -300, ms: 99 };
  const sheet = {
    id: mathId,
    title: "Regnetavle",
    kind: "math",
    marks: [formula, side, undo, redo, revision, undo, view],
  };
  const original = project(blank, sheet);
  const copy = await decodeBoard(await encodeBoard(original));
  assert.deepEqual(copy, original);
  const marks = copy.pages[1].marks;
  assert.deepEqual(viewAt(marks, mathId, 0), { x: 1590, y: -300 });
  assert.deepEqual(visibleMarks(marks, mathId, 0), [formula, side]);
  assert.deepEqual(markHistory(marks, mathId, 0).future, [revision]);
  assert.deepEqual(visibleMarks([...marks, redo], mathId, 0), [side, revision]);
});

test("multiple image payloads are local, ordered, byte-exact and retain their MIME type", async () => {
  // Small signature fixtures suffice for the format checks. No DOM or image decoder is needed.
  const jpeg = new Blob([Uint8Array.of(255, 216, 255, 217)], { type: "image/jpeg" });
  const webp = new Blob(["RIFF....WEBP"], { type: "image/webp" });
  const original = project({ ...picture, id: "p1", image: jpeg }, blank, picture, {
    ...picture,
    id: "p2",
    image: webp,
  });
  const copy = await decodeBoard(await encodeBoard(original));
  assert.equal(copy.selected, "p2");
  assert.deepEqual(
    copy.pages.map((p) => p.id),
    ["p1", id, "foto", "p2"],
  );
  for (const i of [0, 2, 3]) {
    const a = original.pages[i].image,
      b = copy.pages[i].image;
    assert.equal(a.type, b.type);
    const [one, two] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]);
    assert.deepEqual(one, two);
  }
});

test("the file contains only board data and excludes private class and editor state", async () => {
  const extra = {
    teacherKey: "private",
    pages: [{ ...blank, url: "private", marks: [{ ...pen, selection: "private" }] }],
  };
  const file = await encodeBoard({ ...project(blank), ...extra });
  assert.ok(!(await file.text()).includes("private"));
  assert.deepEqual(await decodeBoard(file), project(blank));
});

test("reject invalid, duplicate, unbound or oversized pages and marks", () => {
  for (const invalid of [
    null,
    project(),
    project(blank, blank),
    { ...project(blank), selected: "missing" },
    project({ ...blank, id: "../folder", marks: [] }),
    project({ ...blank, kind: "math" }),
    project({ ...picture, id: mathId }),
    project({ ...picture, id: "math-draft" }),
    project({ ...blank, id: "regne-uventet", marks: [] }),
    project({ ...blank, marks: [{ kind: "laser", image: id, t: 0, x: 50, y: 50 }] }),
    project({ ...blank, title: 12 }),
    project({ ...blank, kind: "svg" }),
    project({ ...blank, image: png }),
    project({ ...picture, image: "https://example.invalid/" }),
    project({ ...picture, image: new Blob(["<svg/>"], { type: "image/svg+xml" }) }),
    project({ ...blank, marks: Array(maxMarks + 1).fill(pen) }),
    project(...Array.from({ length: 201 }, (_, i) => ({ ...blank, id: "p" + i, marks: [] }))),
    ...[
      { image: mathId },
      { image: null },
      { t: 1 },
      { kind: "unknown" },
      { points: [] },
      { ox: 1e10 },
      { card: "foreign" },
    ].map((extra) => project({ ...blank, marks: [{ ...pen, ...extra }] })),
  ])
    assert.throws(() => validateBoard(invalid), Error);
});

test("read checks framing, lengths, invalid JSON and image signatures", async () => {
  const file = await encodeBoard(project(picture));
  const offset = file.size - png.size;
  for (const malformed of [
    new Blob(["KAFEMAL1", file.slice(8)]),
    file.slice(0, 10),
    file.slice(0, -1),
    new Blob([file, "!"]),
    new Blob([file.slice(0, 8), Uint8Array.of(255, 255, 255, 255), file.slice(12)]),
    new Blob([file.slice(0, 12), "?", file.slice(13)]),
    new Blob([file.slice(0, offset), "?", file.slice(offset + 1)]),
  ])
    await assert.rejects(decodeBoard(malformed), /skadet tavle/);
  const fake = new Blob(["<svg/>"], { type: "image/png" });
  await assert.rejects(encodeBoard(project({ ...picture, image: fake })), /skadet tavle/);
});
