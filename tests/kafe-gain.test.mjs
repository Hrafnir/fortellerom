import test from "node:test";
import assert from "node:assert/strict";
import { micLevel, updateGain } from "../docs/kafe-gain.js";
import { newSession, encodeCheckedSession, decodeSession } from "../docs/kafe-store.js";

test("gain is relative to the original recording and never unmutes another pupil", () => {
  assert.equal(micLevel({}, true), 1);
  for (const gainDb of [-24, -6, 0, 6, 12]) {
    const p = { gainDb };
    assert.ok(Math.abs(20 * Math.log10(micLevel(p, true)) - gainDb) < 1e-8);
    assert.equal(micLevel(p, false), 0);
  }
});

test("live gain changes are smoothed, cuts silence immediately, unchanged frames do nothing", () => {
  const events = [];
  const param = {
    cancelScheduledValues: (time) => events.push(["cancel", time]),
    setValueAtTime: (...args) => events.push(["set", ...args]),
    setTargetAtTime: (...args) => events.push(["smooth", ...args]),
  };
  const source = { p: {}, gain: { gain: param } };
  updateGain(source, true, 0);
  updateGain(source, true, 1);
  source.p.gainDb = 6;
  updateGain(source, true, 2);
  updateGain(source, false, 2.01);
  source.p.gainDb = 12;
  updateGain(source, false, 3);
  updateGain(source, true, 4);
  assert.deepEqual(events, [
    ["cancel", 0], ["set", 1, 0],
    ["cancel", 2], ["smooth", 10 ** 0.3, 2, 0.008],
    ["cancel", 2.01], ["set", 0, 2.01],
    ["cancel", 4], ["set", 10 ** 0.6, 4],
  ]);
});

test("each pupil retains their level after reopening, with a safe default for old files", async () => {
  const s = newSession("Lyd");
  s.duration = 8;
  s.people = ["A", "B", "C"].map((id) => ({
    id, name: id, offset: 0, end: 8, history: [], blob: null,
  }));
  s.people[0].gainDb = -24;
  s.people[1].gainDb = 12;
  const copy = await decodeSession(await encodeCheckedSession(s));
  assert.deepEqual(copy.people.map((p) => p.gainDb), [-24, 12, undefined]);
  for (const bad of [13, -25, null, 1.5, "3"]) {
    s.people[1].gainDb = bad;
    await assert.rejects(decodeSession(await encodeCheckedSession(s)), /Øktfilen/);
  }
});
