import test from "node:test";
import assert from "node:assert/strict";
import { drawBoardLayers } from "../docs/kafe-board.js";
import { sameRevision, sharedMath } from "../docs/kafe-fellesregning.js";
import { makeFormula, validMath } from "../docs/kafe-regning.js";
import { writingEntry } from "../docs/kafe-skriving.js";
import { newSession, encodeCheckedSession, decodeSession } from "../docs/kafe-store.js";

const image = "board";
const ctx = {
  canvas: { width: 1440, height: 810 }, save() {}, restore() {}, scale() {},
  fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
  measureText(text) { return { width: text.length * 15 }; },
};
const make = (text, rev, t, edit) => ({
  ...makeFormula(ctx, [], { text, edit, color: "#143f37", left: 100, row: 200 }),
  mathRev: rev, mathKey: crypto.randomUUID(), t, image,
});
const start = make("2+2=", 1, 1);
const correction = make("2+2=4", 2, 3, start);
const revision = make("4=2+2", 3, 5, correction);

function display(layers, t = Infinity, live = false) {
  const drawn = [];
  drawBoardLayers({ ...ctx, fillText: text => drawn.push(text) }, null, layers, image, t, live ? () => null : undefined);
  return drawn;
}

test("a second pupil can correct a line, the author can resume it and playback respects undo per pupil", async () => {
  const s = newSession("Samarbeid");
  s.duration = 10;
  s.images = [{ id: image, title: "Regnetavle 1", blob: new Blob([Uint8Array.of(255,216,255,217)], { type: "image/jpeg" }) }];
  s.people = [
    [start, revision, { kind: "undo", t: 6, image }, { kind: "redo", t: 7, image }],
    [correction],
  ].map((drawings, i) => ({
    id: "elev" + i, name: "Elev " + i, offset: 0, end: 10, history: [{ image, t: 0 }],
    drawings, blob: new Blob(["test"], { type: "video/webm" }),
  }));
  const { people } = await decodeSession(await encodeCheckedSession(s));
  for (const layers of [people, [...people].reverse()]) {
    for (const [t, text] of [[1,start.source], [3,correction.source], [5,revision.source], [6,correction.source], [7,revision.source]])
      assert.deepEqual(display(layers, t), [text]);
  }
  assert.deepEqual(display([people[0], { ...people[1], tools: { math: false } }], 4), [start.source]);
  assert.deepEqual(display([people[1]]), [correction.source]);
});

test("reconnected layers and concurrent changes resolve by revision and edit ID, not clocks or peer order", () => {
  const recent = { ...correction, t: 0 };
  const other = { ...make("4=1+3", 2, 4, start), mathKey: "f".repeat(36) };
  const early = { ...recent, mathKey: "0".repeat(36) };
  for (const pair of [[start, recent], [recent, start]])
    assert.deepEqual(sharedMath(pair, []).visible, [recent]);
  for (const pair of [[early, other], [other, early]])
    assert.deepEqual(sharedMath(pair, []).visible, [other]);
  assert.ok(sameRevision(recent, JSON.parse(JSON.stringify(correction))));
  assert.ok(!sameRevision(other, early));
  const { mathRev, mathKey, ...legacy } = start;
  assert.ok(validMath(legacy));
  assert.deepEqual(sharedMath([correction, legacy], []).visible, [correction]);
});

test("live corrections mask the matching formula only and disappear from playback and after a newer commit", () => {
  const writing = writingEntry({ ...start, text: "2+2=3", selection: [0,1] });
  const layers = [{ drawings: [start] }, { drawings: [], writing }];
  assert.equal(writing.selection, undefined);
  assert.deepEqual(display(layers, 2, true), [writing.text]);
  assert.deepEqual(display(layers, 2), [start.source]);
  assert.deepEqual(display([...layers, { drawings: [correction] }], 4, true), [correction.source]);
  const draft = writingEntry({ ...start, mathRev: 0, text: "2+" });
  const taken = { ...start, takenFrom: draft.mathKey };
  assert.ok(validMath(taken));
  assert.deepEqual(display([{ drawings: [], writing: draft }, { drawings: [taken] }], 1, true), [taken.source]);
});

test("draft IDs and revisions are validated without relaxing the stored formula format", () => {
  for (const fields of [{ mathKey: "?" }, { mathRev: -1 }, { mathRev: 1.1 }, { mathRev: 1e12 }, { mathKey: null }, { takenFrom: "?" }]) {
    assert.equal(validMath({ ...start, ...fields }), false);
    assert.equal(writingEntry({ ...start, ...fields, text: "2+" }), undefined);
  }
  assert.equal(validMath({ ...start, mathRev: 0 }), false);
  assert.equal(validMath({ ...start, source: "1/" }), false);
  assert.ok(writingEntry({ ...start, mathRev: 0, text: "1/" }));
});
