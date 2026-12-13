import test from "node:test";
import assert from "node:assert/strict";
import { decodeTavlefilm, encodeTavlefilm, projectAt } from "../docs/tavlefilm-fil.js";
import { decodeBoard, encodeBoard } from "../docs/tavle-fil.js";
import { lessonTimeline } from "../docs/tavle-tidslinje.js";
import { viewAt } from "../docs/kafe-plan.js";
import { visibleMarks } from "../docs/kafe-ink.js";

const image = "regne-1", color = "#184e41";
const formula = {
  kind: "math", formula: crypto.randomUUID(), grouped: true, source: "1/2",
  x: 25, y: 200, w: 80, widths: [80], t: 0, image, color,
};
const photo = new Blob([Uint8Array.of(255, 216, 255, 217)], { type: "image/jpeg" });

function lesson(type = "audio/webm;codecs=opus") {
  const pages = [
    { id: image, kind: "math", title: "Brøker", marks: [formula] },
    { id: "b", kind: "image", title: "Foto", image: photo, marks: [] },
    { id: "c", kind: "blank", title: "Tegning", marks: [] },
  ];
  const timeline = lessonTimeline({ title: "Slik deler vi", pages, selected: image });
  timeline.writing({ kind: "math", x: 25, y: 200, color, image, text: "2/", formula: formula.formula }, 0.5);
  timeline.mark({ ...formula, source: "2/4", t: 1 });
  timeline.writing(null, 1);
  timeline.mark({ kind: "undo", image, t: 1.2 });
  timeline.mark({ kind: "redo", image, t: 1.5 });
  timeline.mark({ kind: "pen", image, color, t: 2, points: [[40, 40, 0], [50, 50, 500], [60, 60, 900]] });
  timeline.mark({ kind: "view", image, t: 4, x: 1000, y: -600, ms: 1000 });
  timeline.visit(pages[1], 5);
  timeline.mark({ kind: "laser", image: "b", x: 10, y: 20, ox: 300, oy: -50, t: 5 });
  timeline.visit(pages[2], 6);
  timeline.visit(pages[0], 7);
  timeline.mark({ kind: "undo", image, t: 7 });
  const blob = new Blob(["recording"], { type });
  const session = timeline.finish({ duration: 8, blob });
  session.people[0].gainDb = 4;
  session.edit.clips = [{ start: 5, end: 8 }, { start: 1, end: 2 }];
  session.edit.cuts.push({ ...session.edit.cuts[0], t: 2, boardFront: true });
  return session;
}

test("portable lesson retains microphone or camera, source events, drafts, gain, cuts and ordered clips", async () => {
  for (const type of ["audio/webm;codecs=opus", "video/webm;codecs=vp8,opus", "video/mp4", "audio/mp4"]) {
    const s = lesson(type);
    const saved = await encodeTavlefilm(s);
    const restored = await decodeTavlefilm(saved);
    const p = restored.people[0];
    assert.equal(p.blob.type, type);
    assert.equal(await p.blob.text(), "recording");
    assert.deepEqual(await restored.images[1].blob.arrayBuffer(), await photo.arrayBuffer());
    assert.equal(restored.images[1].blob.type, photo.type);
    // Compare the non-binary data separately from the blob slices above.
    assert.deepEqual(JSON.parse(JSON.stringify(restored)), JSON.parse(JSON.stringify(s)));
    assert.equal(visibleMarks(p.drawings, image, 1.3)[0].source, "1/2");
    assert.equal(visibleMarks(p.drawings, image, 1.5)[0].source, "2/4");
    assert.equal(visibleMarks(p.drawings, "b", 5.1)[0].kind, "laser");
    assert.deepEqual(viewAt(p.drawings, image, 3.5), { x: 500, y: -300 });
    assert.deepEqual(await decodeTavlefilm(await encodeTavlefilm(restored)), restored);
  }
});

test("an editable snapshot ends at the current point in a stroke, pan or page change", async () => {
  const s = await decodeTavlefilm(await encodeTavlefilm(lesson()));
  const halfway = projectAt(s, 2.5);
  assert.equal(halfway.pages.length, 1);
  assert.deepEqual(halfway.pages[0].marks.at(-1).points, [[40, 40, 0], [50, 50, 0]]);
  assert.ok(halfway.pages[0].marks.every(m => m.t === 0));
  assert.deepEqual(await decodeBoard(await encodeBoard(halfway)), halfway);
  assert.deepEqual(viewAt(projectAt(s, 3.5).pages[0].marks, image, 0), { x: 500, y: -300 });
  const onPhoto = projectAt(s, 5);
  assert.equal(onPhoto.selected, "b");
  assert.equal(onPhoto.pages.length, 2);
  assert.deepEqual(onPhoto.pages[1].marks, []);
  const last = projectAt(s, 8);
  assert.equal(last.selected, image);
  assert.equal(last.pages.length, 3);
  assert.equal(last.pages[0].marks.at(-1).kind, "undo");
  assert.deepEqual(s.people[0].drawings[4].points.at(-1), [60, 60, 900]);
});

test("only visited pages and permitted editing fields are shared", async () => {
  const s = lesson();
  s.images.push({ id: "x", kind: "blank", title: "PRIVATE" });
  s.notes = [{ text: "PRIVATE" }];
  s.people[0].token = "PRIVATE";
  s.people[0].drawings[0].extra = "PRIVATE";
  s.edit.layout.extra = "PRIVATE";
  s.edit.cuts[0].boxes[0].extra = "PRIVATE";
  const file = await encodeTavlefilm(s);
  assert.ok(!(await file.text()).includes("PRIVATE"));
  assert.deepEqual((await decodeTavlefilm(file)).images.map(i => i.id), [image, "b", "c"]);
});

test("reject missing media, inconsistent times, dangling pages, bad drafts and invalid edits", async () => {
  for (const alter of [
    (s, p) => p.blob = new Blob([]),
    (s, p) => p.blob = photo,
    (s, p) => p.drafts[0].entry.card = "foreign",
    (s, p) => p.drafts[0].entry.image = "unknown",
    (s, p) => p.history[0].t = 1,
    (s, p) => p.history[1].t = 7.9,
    (s, p) => p.history[1].image = "missing",
    (s, p) => p.drawings[0].t = -1,
    (s, p) => p.drawings[2].t = Infinity,
    (s, p) => p.drawings.at(-1).t = 9,
    (s, p) => p.drawings[6].x = 2000,
    (s, p) => p.gainDb = 40,
    s => s.edit.clips[0].end = 9,
    s => s.edit.clips[1].start = 4,
    s => s.edit.cuts[1].t = 0,
    s => s.edit.cuts[0].boxes[0].x = 1,
    s => s.edit.layout.board = "missing",
  ]) {
    const s = lesson();
    alter(s, s.people[0]);
    await assert.rejects(encodeTavlefilm(s), Error, String(alter));
  }
});

test("a changed index, board, media block or checksum prevents opening the lesson", async () => {
  const s = lesson();
  s.people[0].blob = new Blob([new Uint8Array(4 * 1024 * 1024)], { type: "audio/webm" });
  const file = await encodeTavlefilm(s);
  const replace = (at, data) => new Blob([file.slice(0, at), data, file.slice(at + data.length)]);
  const header = new DataView(await file.slice(8, 12).arrayBuffer()).getUint32(0, true);
  const index = await file.slice(12, 12 + header).text();
  // Both mutations are valid in isolation. The digest should still detect
  // a changed level or a damaged pixel block inside the nested board.
  const gain = index.replace('"gainDb":4', '"gainDb":5');
  assert.notEqual(gain, index);
  const photoEnd = 12 + header + JSON.parse(index).boardSize;
  for (const bad of [
    replace(0, "BADFILE1"), replace(8, Uint8Array.of(255, 255, 255, 255)), replace(12, "?"),
    replace(12, gain), replace(photoEnd - 1, "!"),
    file.slice(0, 9), file.slice(0, -1), new Blob([file, "!"]),
    replace(file.size - 35, "!"), replace(file.size - 32, "X".repeat(32)),
  ]) await assert.rejects(decodeTavlefilm(bad), /skadet opptak/);
  assert.equal((await decodeTavlefilm(file)).people[0].blob.size, 4 * 1024 * 1024);
});
