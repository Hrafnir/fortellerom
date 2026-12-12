import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  angleAt,
  constrainLine,
  endpoints,
  lineBetween,
  nearestAnchor,
} from "../docs/kafe-geometri.js";
import {
  latestCards,
  slotRect,
  placementFile,
  readPlacement,
  restorePicture,
  paintCards,
} from "../docs/kafe-kort.js?v=kd34";
import { validMark, visibleMarks } from "../docs/kafe-ink.js";
import { writingEntry } from "../docs/kafe-skriving.js";
import { taskImage } from "../docs/kafe-regneark.js";
import { newSession, encodeCheckedSession, decodeSession } from "../docs/kafe-store.js";

const line = {
  object: "s",
  image: null,
  t: 1,
  form: "line",
  color: "#334466",
  kind: "shape",
  ...lineBetween([365, 148], [365, 370]),
  square: -2,
  notes: { p0: "A", p1: "B", v0: "h = 2 m" },
};

test("an altitude snaps vertically and endpoint names retain the order of a reversed line", () => {
  assert.deepEqual(constrainLine([365, 148], [371, 370], "auto"), [365, 370]);
  assert.deepEqual(constrainLine([30, 30], [60, 700], "free"), [60, 700]);
  assert.deepEqual(constrainLine([30, 30], [60, 700], "free", true), [30, 700]);
  assert.deepEqual(constrainLine([30, 30], [60, 700], "horizontal"), [60, 30]);
  assert.ok(validMark(line, []));
  for (const b of [
    [200, 600],
    [600, 200],
    [200, 200],
    [600, 600],
    [400, 650],
    [400, 100],
    [200, 400],
  ]) {
    const a = [400, 400];
    assert.deepEqual(endpoints({ ...line, ...lineBetween(a, b) }), [a, b]);
  }
  assert.deepEqual(nearestAnchor([line], [371, 372]), [365, 370]);
  assert.deepEqual(nearestAnchor([line], [364, 264]), [365, 259]);
  assert.deepEqual(endpoints({ ...line, x: 465 }), [
    [465, 148],
    [465, 370],
  ]);
  assert.equal(writingEntry(line).notes.v0, "h = 2 m");
  for (const bad of [{ square: 3 }, { notes: { p2: "X" } }, { notes: { v0: "x".repeat(37) } }])
    assert.equal(validMark({ ...line, ...bad }, []), false);
});

test("angles use 16:9 geometry, work in either direction and reject empty or invalid rays", () => {
  const v = [200, 800],
    a = [200, 200],
    b = [650, 800];
  assert.equal(angleAt(v, a, b).sweep, 90);
  assert.equal(angleAt(b, a, v).sweep, 36.9);
  assert.deepEqual(angleAt(b, a, v), angleAt(b, v, a));
  assert.equal(angleAt(b, a, b), undefined);
  const angle = {
    object: "v",
    kind: "shape",
    image: null,
    t: 1,
    color: "#abc123",
    form: "angle",
    x: 650,
    y: 800,
    w: 0,
    h: 0,
    flip: false,
    reverse: false,
    ...angleAt(b, a, v),
    notes: { name: "α" },
  };
  assert.ok(validMark(angle, []));
  assert.ok(validMark({ ...angle, form: "point", radius: 5 }, []));
  assert.equal(validMark({ ...angle, sweep: 181 }, []), false);
  assert.equal(validMark({ ...angle, radius: Infinity }, []), false);
});

const move = (rev, x, key = crypto.randomUUID()) => ({
  kind: "shape",
  form: "rect",
  color: "#184f44",
  object: "kort_4",
  flip: false,
  reverse: false,
  angle: 0,
  image: "cafe",
  t: rev,
  ...slotRect(6, 4),
  x,
  y: 420,
  card: { count: 6, slot: 4, rev, key },
});

test("the same word can pass between pupils, be undone, muted and played back without duplicates", () => {
  const a = move(1, 20),
    b = move(2, 350),
    c = move(2, 560);
  const history = [b, { image: "cafe", kind: "undo", t: 3 }, { image: "cafe", kind: "redo", t: 4 }];
  const at = (time, tools) => latestCards([...visibleMarks(history, "cafe", time, tools), a]);
  assert.deepEqual(at(1), [a]);
  assert.deepEqual(at(2), [b]);
  assert.deepEqual(at(3), [a]);
  assert.deepEqual(at(4), [b]);
  assert.deepEqual(at(4, { shape: false }), [a]);
  assert.deepEqual(latestCards([b, c, a]), latestCards([c, b, a]));
  assert.equal(writingEntry(a).card.slot, 4);
  for (const bad of [
    { w: 122 },
    { object: "kort_5" },
    { card: { ...a.card, count: 22 } },
    { card: { ...a.card, slot: -1 } },
  ])
    assert.equal(validMark({ ...a, ...bad }, [{ id: "cafe" }]), false);
  const log = [];
  paintCards(
    {
      canvas: { width: 960, height: 540 },
      save() {},
      restore() {},
      fillRect() {},
      drawImage(...args) {
        log.push(args);
      },
    },
    { naturalWidth: 1440, naturalHeight: 810 },
    [a, b],
    [],
  );
  assert.equal(log.length, 1);
  assert.equal(log[0][5], 336);
});

test("card positions, angular markings and labels survive the normal recording format", async () => {
  const s = newSession("Prøve"),
    moved = move(1, 40);
  s.duration = 10;
  s.images = [{ id: "cafe", title: "En el café", blob: new Blob(["picture"], { type: "image/jpeg" }) }];
  s.people = [
    {
      id: "a",
      name: "A",
      offset: 0,
      end: 10,
      history: [{ t: 0, image: "cafe" }],
      drawings: [line, moved],
      blob: new Blob(["clip"], { type: "video/webm" }),
    },
  ];
  const restored = await decodeSession(await encodeCheckedSession(s));
  assert.deepEqual(restored.people[0].drawings, [line, moved]);
});

test("the teacher's JPEG carries only task settings and rendered cards, also after template import", async () => {
  const jpeg = new Blob([new Uint8Array([255, 216, 255, 217])], { type: "image/jpeg" });
  const data = {
    mode: "text",
    title: "Ord og bilder",
    words: ["el pan"],
    background: "A\nB",
    images: 1,
    count: 2,
  };
  const file = placementFile(jpeg, data);
  assert.deepEqual(await readPlacement(file), data);
  assert.equal(await readPlacement(jpeg), undefined);
  assert.equal(await readPlacement(placementFile(jpeg, { ...data, count: 0 })), undefined);
  const image = await taskImage(await restorePicture(file, "Bilde 1.jpg"));
  assert.equal(image.title, "Ord og bilder");
  assert.deepEqual(await readPlacement(image.blob), data);
  for (let count = 1; count <= 16; count++)
    for (let i = 0; i < count; i++) {
      const r = slotRect(count, i);
      assert.ok(r.x >= 700 && r.x + r.w <= 1000 && r.y >= 70 && r.y + r.h <= 1000);
    }
});

test("the downloadable example is an editable Spanish assignment with six cards and no roster", async () => {
  const f = await readFile(new URL("../docs/eksempler/en-el-cafe.kafemal", import.meta.url));
  assert.equal(f.subarray(0, 8).toString(), "KAFEMAL1");
  const end = 12 + f.readUInt32BE(8);
  const header = JSON.parse(f.subarray(12, end).toString());
  assert.equal(header.rubric.id, "spansk");
  assert.equal(header.tasks.length, 1);
  assert.equal(header.names, undefined);
  assert.deepEqual(header.tasks[0].pictures, [f.length - end]);
  const cards = await readPlacement(new Blob([f.subarray(end)]));
  assert.equal(cards.count, 6);
  assert.ok(cards.words.includes("el helado"));
});

test("Fordøyelsessystemet has nine editable labels and three specific science criteria", async () => {
  const { digestion, digestionTask } = await import("../docs/kafe-fordoyelse.js");
  const { digestionSlots } = await import("../docs/kafe-kortplasser.js");
  const file = await readFile(new URL("../docs/eksempler/fordoyelsessystemet.kafemal", import.meta.url));
  const end = 12 + file.readUInt32BE(8);
  const header = JSON.parse(file.subarray(12, end).toString());
  assert.equal(header.rubric.id, "naturfag");
  assert.equal(header.rubric.criteria.length, 3);
  assert.equal(header.names, undefined);
  assert.equal(header.tasks[0].text, digestionTask);
  assert.deepEqual(header.tasks[0].pictures, [file.length - end]);
  const restored = await readPlacement(new Blob([file.subarray(end)]));
  assert.deepEqual(restored, digestion);
  assert.equal(new Set(restored.words).size, 9);
  assert.equal(digestionSlots.length, restored.count);
  for (const [x, y] of digestionSlots) {
    assert.ok(x > 95 && x < 1008 - 95 && y > 49 && y < 810 - 49);
    assert.equal(digestionSlots.filter(([a, b]) => Math.abs(x - a) < 190 && Math.abs(y - b) < 98).length, 1);
  }
});
