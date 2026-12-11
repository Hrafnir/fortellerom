import test from "node:test";
import assert from "node:assert/strict";
import { initialLayout, boardRect, cameraCell } from "../docs/kafe-layout.js";
import { newSession, encodeCheckedSession, decodeSession } from "../docs/kafe-store.js";
import { initialShot } from "../docs/kafe-cut.js";
import { makeStage } from "../docs/kafe-stage.js";

function example(n = 3) {
  const s = newSession("Bord");
  s.duration = 30;
  s.images.push({ id: "a", title: "Kart", blob: new Blob(["a"], { type: "image/jpeg" }) });
  s.people = Array.from({ length: n }, (_, i) => ({
    id: "p" + i, name: "P" + i,
    history: [{ t: 0, image: "a" }, { t: 7, image: null }],
    drawings: [], offset: 0, end: 30, blob: null,
  }));
  return s;
}

test("split layouts reserve the entire board and never overlap any cameras", () => {
  for (const n of [1, 2, 3, 4]) {
    const layout = initialLayout(example(n));
    assert.equal(layout.mode, "top");
    for (const mode of ["top", "side", "cameras", "board"]) {
      for (const split of [0.3, 0.67, 0.85]) {
        Object.assign(layout, { mode, split });
        const b = boardRect(layout);
        const rectangles = b ? [{ ...b, width: b.size, height: b.size }] : [];
        for (let i = 0; i < n; i++) {
          const cell = cameraCell(layout, i, n);
          if (mode === "board") assert.equal(cell, null);
          else rectangles.push(cell);
        }
        const epsilon = 1e-10;
        for (const a of rectangles) {
          assert.ok(a.width > 0 && a.height > 0 && a.x >= 0 && a.y >= 0);
          assert.ok(a.x + a.width <= 1 + epsilon && a.y + a.height <= 1 + epsilon);
          for (const c of rectangles) if (a !== c) {
            assert.ok(a.x + a.width <= c.x + epsilon || c.x + c.width <= a.x + epsilon ||
              a.y + a.height <= c.y + epsilon || c.y + c.height <= a.y + epsilon);
          }
        }
      }
    }
  }
});

test("one pupil can shrink independently, including with a missing recording", () => {
  const layout = initialLayout(example());
  const left = cameraCell(layout, 0, 2);
  const before = cameraCell(layout, 1, 2, 2);
  layout.sizes[2] = 0.5;
  const after = cameraCell(layout, 1, 2, 2);
  assert.deepEqual(cameraCell(layout, 0, 2), left);
  assert.equal(after.width, before.width / 2);
  assert.equal(after.height, before.height / 2);
  assert.equal(after.x + after.width / 2, before.x + before.width / 2);
});

test("old microphone cuts do not cover a board, authored camera positions are preserved", () => {
  const s = example();
  s.edit = { cuts: [initialShot(s.people)], start: 0, end: 30, clips: [] };
  s.edit.cuts[0].boxes.reverse();
  assert.equal(initialLayout(s).mode, "top");
  s.edit.cuts[0].boardFront = true;
  assert.equal(initialLayout(s).mode, "free");
  s.edit.cuts[0].boardFront = false;
  s.edit.cuts[0].boxes[0].x = 0.4;
  assert.equal(initialLayout(s).mode, "free");
  delete s.edit;
  s.images = [];
  s.people.forEach((p) => p.history = []);
  assert.equal(initialLayout(s).mode, "cameras");
  s.people[0].drawings = [{}];
  assert.equal(initialLayout(s).mode, "top");
});

test("layout, pinned image or blank board, and sizes round trip with the checksum", async () => {
  const s = example();
  const layout = initialLayout(s);
  layout.mode = "free";
  layout.freeBoard = { size: 0.6, x: 0.5, y: 1 };
  assert.deepEqual(boardRect(layout), { x: 0.2, y: 0.4, size: 0.6 });
  layout.sizes[0] = 0.65;
  s.edit = { cuts: [initialShot(s.people)], start: 0, end: 30, clips: [], layout };
  for (const pin of [{}, { board: "a" }, { board: null }]) {
    s.edit.layout = { ...layout, ...pin };
    const copy = await decodeSession(await encodeCheckedSession(s));
    assert.deepEqual(copy.edit.layout, s.edit.layout);
  }
  for (const patch of [{ mode: "bad" }, { board: "unknown" }, { split: 0.92 },
    { sizes: [1, 1] }, { sizes: [0, 1, 1] }, { freeBoard: { x: -1, y: 0, size: 1 } }]) {
    s.edit.layout = { ...layout, ...patch };
    await assert.rejects(decodeSession(await encodeCheckedSession(s)), /Øktfilen/);
  }
});

test("manual board stays pinned across seeks and speaker cuts in preview and export", () => {
  const s = example(2);
  s.images = [];
  const layout = { ...initialLayout(s), mode: "board" };
  const first = initialShot(s.people);
  s.edit = { layout, cuts: [first, { ...first, t: 4, focus: "p1" }] };
  s.people[1].history = [{ t: 0, image: "b" }];
  s.people[0].drawings = [null, "a", "b"].map((image) => ({
    t: 0, image, kind: "text", text: image || "blank", color: "#223344", x: 0, y: 0,
  }));
  const written = [];
  const ctx = { fillRect() {}, measureText: () => ({ width: 20 }), strokeText() {},
    fillText: (text) => written.push(text) };
  ctx.canvas = { width: 1280, height: 720, getContext: () => ctx };
  const stage = makeStage(s, ctx.canvas, () => {}, () => {});
  stage.draw(1);
  stage.draw(5);
  layout.board = null;
  stage.draw(1, first);
  stage.draw(5);
  layout.board = "a";
  stage.draw(10);
  delete layout.board;
  stage.draw(5);
  assert.deepEqual(written, ["a", "b", "blank", "blank", "a", "b"]);
});
