import assert from "node:assert/strict";
import test from "node:test";
import { sheetPhoto } from "../docs/kafe-bakgrunn.js";
import { initialShot } from "../docs/kafe-cut.js";
import { makeStage } from "../docs/kafe-stage.js";
import { decodeSession, encodeSession, newSession } from "../docs/kafe-store.js";
import { panOffset, workAreas } from "../docs/kafe-utsyn.js";

const text = { kind: "text", t: 1, image: null, color: "#123456", x: 80, y: 200, text: "Svar" };

test("hand movement is relative to the board rectangle in all player layouts", () => {
  const start = { x: -500, y: 1400 };
  const full = panOffset(start, [0.5, 0.5], [0.25, 0.75], 1);
  assert.deepEqual(full, { x: -250, y: 1150 });
  assert.deepEqual(panOffset(start, [0.5, 0.5], [0.375, 0.625], 0.5), full);
});

test("work areas reflect the current time, board, pupil filters and undo", () => {
  const drawings = [
    { kind: "view", t: 0, image: null, x: 600, y: 0 },
    { ...text, ox: 600 },
    { ...text, t: 2, ox: 600 },
    { ...text, t: 3, oy: -500 },
    { ...text, t: 4, ox: -2300, image: "photo" },
    { kind: "undo", t: 4, image: null },
  ];
  const person = { name: "Siri", drawings };
  const backdrop = [{ ...text, image: "math-draft", t: 0, oy: -1250 }];
  const areas = (t) => workAreas({ t, id: null, layers: [person], backdrop });
  assert.deepEqual(areas(0), [{ point: { x: 0, y: -1250 }, time: 0, name: "Oppgaven" }]);
  assert.deepEqual(areas(2)[1], { point: { x: 600, y: 0 }, time: 1, name: "Siri" });
  assert.equal(areas(3).length, 3);
  assert.deepEqual(areas(4), areas(2));
  person.tools = { text: false };
  assert.deepEqual(areas(4), areas(0));
});

function scene(image = null) {
  const session = newSession("Tavle");
  session.duration = 8;
  session.people = ["Siri", "Noah"].map(name => ({
    id: name, name, blob: null, offset: 0, end: 8, history: [{ t: 0, image }], drawings: [],
  }));
  session.people[0].drawings.push({ kind: "view", t: 1, image, x: 500, y: -100 });
  return session;
}

function surface() {
  const painted = [];
  const ctx = {
    fillRect() {}, save() {}, restore() {}, strokeText() {},
    measureText: () => ({ width: 40 }),
    fillText(label, x, y) { painted.push([label, x, y]); },
  };
  ctx.canvas = { width: 1000, height: 500, getContext: () => ctx };
  return { canvas: ctx.canvas, painted };
}

test("reopening and exporting follow the selected pupil, independent of manual review", async () => {
  const s = scene();
  s.people[1].drawings.push({ ...text, ox: 500, oy: -100 });
  const restored = await decodeSession(encodeSession(s));
  const shot = initialShot(restored.people);
  const { canvas, painted } = surface();
  const stage = makeStage(restored, canvas, () => {}, assert.fail);
  stage.draw(2, shot);
  stage.draw(2, shot, false, () => ({ x: 350, y: -50 }));
  stage.draw(2, { ...shot, focus: "Noah" });
  stage.draw(2, shot);
  assert.deepEqual(painted, [["Svar", 80, 100], ["Svar", 230, 75], ["Svar", 580, 50], ["Svar", 80, 100]]);
  assert.deepEqual(restored.people[0].drawings, s.people[0].drawings);
  stage.close();
});

test("film preparation waits for a teacher's off-screen work inside the JPEG", async t => {
  const s = scene("photo");
  const backdrop = [{ ...text, image: "math-draft", t: 0, ox: 500, oy: -100 }];
  const photo = new Blob([new Uint8Array([255, 216, 255, 217])]);
  const data = sheetPhoto(photo, { terms: [], calculator: false, backdrop });
  s.images.push({ id: "photo", blob: new Blob(data, { type: "image/jpeg" }) });
  const { canvas, painted } = surface();
  globalThis.Image = class { complete = true; };
  globalThis.AudioContext = class {
    state = "running";
    createMediaStreamDestination() { return { stream: { getTracks: () => [] } }; }
    async close() {}
  };
  t.after(() => { delete globalThis.Image; delete globalThis.AudioContext; });
  const stage = makeStage(s, canvas, () => {}, assert.fail);
  t.after(() => stage.close());
  await stage.prepare(2, initialShot(s.people));
  assert.deepEqual(painted, [["Svar", 80, 100]]);
});
