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
test("room codes round trip through display and keyboard entry", () => {
  for (let i = 0; i < 50; i++) {
    const code = roomCode();
    assert.ok(validCode(code));
    assert.equal(code, cleanCode(formatCode(code).toLowerCase()));
  }
  assert.equal(validCode("OOOO0000"), false);
});
