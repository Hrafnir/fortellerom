import test from "node:test";
import assert from "node:assert/strict";
import {
  newSession,
  encodeSession,
  decodeSession,
  imageAt,
} from "../docs/kafe-store.js";
import {
  roomCode,
  validCode,
  cleanCode,
  formatCode,
} from "../docs/kafe-room.js";
import { initialShot, shotAt } from "../docs/kafe-cut.js";
import { visibleMarks } from "../docs/kafe-ink.js";
function fixture() {
  const s = newSession("Samtale");
  s.duration = 30;
  s.images = [
    {
      id: "fjord",
      title: "Fjorden",
      blob: new Blob(["foto"], { type: "image/jpeg" }),
    },
  ];
  s.people = ["Even", "Eva"].map((name, i) => ({
    id: name,
    name,
    offset: i * 0.12,
    end: i ? 18 : 30,
    interrupted: !!i,
    history: [
      { t: 0, image: i ? "fjord" : null },
      { t: 11.25, image: i ? null : "fjord" },
    ],
    blob: new Blob([name], { type: "video/webm;codecs=vp8,opus" }),
  }));
  s.notes = [{ t: 16, person: "Eva", text: "Begrunner valget." }];
  return s;
}
test("separate tracks retain clip limits, individual image cues and anchored notes", async () => {
  const original = fixture(),
    s = await decodeSession(encodeSession(original));
  assert.notEqual(s.id, original.id);
  assert.deepEqual(s.notes, original.notes);
  assert.equal(await s.images[0].blob.text(), "foto");
  assert.equal(await s.people[0].blob.text(), "Even");
  assert.equal(await s.people[1].blob.text(), "Eva");
  assert.equal(s.people[1].offset, 0.12);
  assert.equal(s.people[1].end, 18);
  assert.ok(s.people[1].interrupted);
  assert.equal(imageAt(s.people[0], 11.24), null);
  assert.equal(imageAt(s.people[0], 11.25), "fjord");
  assert.equal(imageAt(s.people[1], 11.25), null);
});
test("incomplete recordings and references outside the current session are rejected", async () => {
  const s = fixture(),
    file = encodeSession(s);
  await assert.rejects(decodeSession(file.slice(0, -1)));
  await assert.rejects(decodeSession(new Blob([file, "x"])));
  s.notes[0].person = "someone";
  await assert.rejects(decodeSession(encodeSession(s)));
  s.notes = [];
  s.people[1].history.push({ t: 2, image: null });
  await assert.rejects(decodeSession(encodeSession(s)));
});
test("board history, undo, teacher cues and film edits survive a file round trip", async () => {
  const s = fixture(),
    first = initialShot(s.people),
    second = { ...first, t: 8, focus: "Eva", boardFront: true };
  s.messages = [{ t: 7, text: "Bytt synspunkt" }];
  s.edit = {
    start: 2,
    end: 22,
    clips: [
      { start: 2, end: 5 },
      { start: 16, end: 22 },
    ],
    cuts: [first, second],
  };
  const pen = {
      kind: "pen",
      color: "#000000",
      t: 1,
      image: null,
      points: [
        [0, 0, 0],
        [700, 800, 520],
      ],
    },
    text = {
      kind: "text",
      color: "#224499",
      t: 3,
      image: "fjord",
      text: "Fjord",
      x: 90,
      y: 85,
    },
    undo = { kind: "undo", t: 10, image: null };
  s.people[0].drawings = [pen, text, undo];
  const copy = await decodeSession(encodeSession(s));
  assert.deepEqual(copy.edit, s.edit);
  assert.deepEqual(copy.messages, s.messages);
  assert.deepEqual(visibleMarks(copy.people[0].drawings, null, 5), [pen]);
  assert.deepEqual(visibleMarks(copy.people[0].drawings, null, 11), []);
  assert.deepEqual(visibleMarks(copy.people[0].drawings, "fjord", 11), [text]);
  assert.deepEqual(shotAt(copy.edit.cuts, 7.9), first);
  assert.deepEqual(shotAt(copy.edit.cuts, 8), second);
  s.edit.cuts[1].focus = "ukjent";
  await assert.rejects(decodeSession(encodeSession(s)));
});
test("room codes round trip through display and keyboard entry", () => {
  for (let i = 0; i < 50; i++) {
    const code = roomCode();
    assert.ok(validCode(code));
    assert.equal(code, cleanCode(formatCode(code).toLowerCase()));
  }
  assert.equal(validCode("OOOO0000"), false);
});
