import test from "node:test";
import assert from "node:assert/strict";
import { validMark, visibleMarks } from "../docs/kafe-ink.js";
import { gridPosition, hit, linePrefix, polygon, drawConnections } from "../docs/kafe-objekt.js";
import { newSession, encodeCheckedSession, decodeSession } from "../docs/kafe-store.js";
import { makeTemplate, savedTemplate } from "../docs/kafe-fag.js";
import { encodeTemplate, readTemplate } from "../docs/klasse-mal.js";
import { deskSummary, receiptTag } from "../docs/kafe-status.js";

const box = {
  kind: "text",
  object: "a",
  color: "#284da2",
  image: null,
  t: 0,
  x: 50,
  y: 30,
  w: 240,
  h: 180,
  angle: 0,
  paper: "mint",
  size: 42,
  text: "Begrep",
};
const mark = {
  kind: "shape",
  form: "polygon",
  object: "p",
  angle: 15,
  flip: false,
  reverse: false,
  color: "#284da2",
  image: null,
  t: 1,
  ...polygon([
    [0, 0],
    [240, 80],
    [80, 200],
  ]),
};

test("list prefixes continue a numbered or bullet list and stop on an empty item", () => {
  assert.equal(linePrefix("9) Punkt"), "10) ");
  assert.equal(linePrefix("2. Punkt"), "3. ");
  for (const bullet of ["*", "-", "•"]) {
    assert.equal(linePrefix(bullet + " Norge"), "• ");
    assert.equal(linePrefix(bullet + " "), "");
  }
  assert.equal(linePrefix("3) "), "");
  assert.equal(linePrefix("3.14"), null);
  assert.equal(linePrefix("3*4"), null);
});

test("new marks reject invalid references, sizes and malformed polygons", () => {
  for (const m of [box, mark, { ...box, object: "b", parent: "a" }]) assert.ok(validMark(m, []));
  for (const bad of [
    { ...box, parent: "a" },
    { ...box, w: 980 },
    { ...box, text: " " },
    { ...box, text: "x".repeat(1201) },
    { ...box, kind: "laser" },
    { ...mark, form: "constructor" },
    { ...mark, vertices: [[0, 1]] },
    {
      ...mark,
      vertices: [
        [0, 0],
        [1, 2],
        [1, 1001],
      ],
    },
    { ...mark, angle: NaN },
    { ...mark, object: "" },
    { ...mark, image: "missing" },
  ])
    assert.equal(validMark(bad, []), false);
  assert.deepEqual(gridPosition(37, 101), [25, 120]);
  assert.equal(
    polygon([
      [0, 0],
      [1, 1],
    ]),
    null,
  );
  assert.equal(hit({ ...box, angle: 90 }, 170, 120), true);
  assert.equal(hit({ ...box, angle: 90 }, 50, 120), false);
});

test("seeking, deletion, undo, redo and teacher filters use the correct revision", () => {
  const edit = { ...box, t: 2, text: "Endret" },
    removal = { ...box, t: 3, removed: true };
  const actions = [
    box,
    mark,
    edit,
    removal,
    { kind: "undo", t: 4, image: null },
    { kind: "redo", t: 5, image: null },
  ];
  assert.deepEqual(visibleMarks(actions, null, 1), [box, mark]);
  assert.deepEqual(visibleMarks(actions, null, 2), [mark, edit]);
  assert.deepEqual(visibleMarks(actions, null, 3), [mark]);
  assert.deepEqual(visibleMarks(actions, null, 4, { shape: false }), [edit]);
  assert.deepEqual(visibleMarks(actions, null, 4, { text: false }), [mark]);
  assert.deepEqual(visibleMarks(actions, null, 5), [mark]);
  assert.deepEqual(visibleMarks(actions, "another", 5), []);
});

test("mind map connections move with their endpoints and disappear with either endpoint", () => {
  const child = { ...box, object: "b", x: 650, parent: "a" };
  const lines = [];
  const ctx = {
    canvas: { width: 1000, height: 562.5 },
    save() {},
    restore() {},
    beginPath() {},
    stroke() {},
    moveTo(x) {
      lines.push(x);
    },
    lineTo(x) {
      lines.push(x);
    },
  };
  drawConnections(ctx, [child]);
  drawConnections(ctx, [box]);
  assert.deepEqual(lines, []);
  drawConnections(ctx, [child, box]);
  drawConnections(ctx, [child, { ...box, x: 120 }]);
  assert.deepEqual(lines, [650, 290, 650, 360]);
});

test("old plain text and editable objects share a checksummed recording with independent filters", async () => {
  const session = newSession("Økt");
  session.duration = 5;
  const legacy = { kind: "text", image: null, t: 0, x: 200, y: 300, color: "#214433", text: "Fra før" };
  const drawings = [legacy, box, mark, { ...box, object: "b", parent: "a", t: 2, text: "1) En\n2) To" }];
  session.people = [
    {
      id: "e",
      name: "Elev",
      offset: 0,
      end: 5,
      history: [{ t: 0, image: null }],
      drawings,
      tools: { shape: false, text: true },
      blob: new Blob(["film"], { type: "video/webm" }),
    },
  ];
  const restored = await decodeSession(await encodeCheckedSession(session));
  assert.deepEqual(restored.people[0].drawings, drawings);
  assert.deepEqual(restored.people[0].tools, session.people[0].tools);
});

test("a shared lesson includes active criteria, excludes private classroom data, and rejects broken files", async () => {
  const template = makeTemplate("matematikk");
  template.sections.matematikk[0] = { selected: false, text: "Privat utkast" };
  const rubric = { id: "matematikk", ...savedTemplate(template, "Vis tankegangen", 4) };
  const source = {
    title: "Beregning",
    minutes: 15,
    size: 3,
    count: 2,
    resolution: 480,
    common: false,
    rubric,
    tasks: ["Første", "Andre"].map((text) => ({
      text,
      pictures: [],
      boards: [],
      names: ["Privat elev"],
    })),
    teacherKey: "Privat nøkkel",
    classCode: "HØST",
    notes: ["Privat notat"],
  };
  const file = await encodeTemplate(source);
  assert.doesNotMatch(await file.text(), /Privat|HØST/);
  const restored = await readTemplate(file);
  assert.deepEqual(
    restored.tasks.map((t) => t.text),
    ["Første", "Andre"],
  );
  assert.ok(restored.rubric.criteria.includes("Vis tankegangen"));
  assert.equal(restored.rubric.levels, 4);
  await assert.rejects(readTemplate(file.slice(0, -1)), /skadet/);
  await assert.rejects(readTemplate(new Blob([file, "x"])), /skadet/);
  await assert.rejects(encodeTemplate({ ...source, count: 3 }));
});

test("a second submission cannot confirm a different pupil, and lost live status is not a receipt", async () => {
  const anna = { name: "Anna", id: "a", tag: await receiptTag("aa"), phase: "stopped" };
  const bob = { name: "Bob", id: "b", tag: await receiptTag("bb"), phase: "stopped" };
  const known = new Map([
    ["a", anna],
    ["b", bob],
  ]);
  const inspect = (receipt) => deskSummary({ count: 2 }, [], known, receipt);
  assert.equal(anna.tag.length, 32);
  assert.deepEqual(inspect(undefined).missing, []);
  const duplicate = inspect({ tags: [anna.tag, await receiptTag("cc")] });
  assert.deepEqual(duplicate.missing, ["Bob"]);
  assert.equal(duplicate.issue, "Sjekk levering");
  assert.equal(inspect({ tags: [anna.tag, bob.tag] }).issue, "");
  assert.equal(inspect({ tags: [anna.tag], stalled: true }).issue, "Sjekk opplastingen");
  assert.equal(inspect({ tags: [anna.tag, bob.tag, "x"] }).issue, "Sjekk antall forsøk");
});

test("absence suggestion requires a waiting group where everyone present is ready", () => {
  const waiting = { phase: "waiting", count: 3, ready: true };
  const summarize = (second) => deskSummary({ count: 3 }, [waiting, second], new Map(), undefined);
  assert.equal(summarize(waiting).issue, "Sjekk fravær");
  assert.equal(summarize({ ...waiting, ready: false }).issue, "");
  assert.equal(summarize({ ...waiting, phase: "recording" }).issue, "");
});
