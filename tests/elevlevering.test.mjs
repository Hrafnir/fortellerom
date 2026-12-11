import test from "node:test";
import assert from "node:assert/strict";
import { deliverCopy, deliveryTarget } from "../docs/kafe-elevlevering.js";
import {
  decodeSession,
  encodeCheckedSession,
  newSession,
} from "../docs/kafe-store.js";
import {
  createConversationCode,
  readConversationCode,
} from "../docs/kafe-samtalekode.js";

function sample() {
  const code = createConversationCode(2, 3, undefined, 480, true);
  return {
    ...newSession("Bord 2"),
    group: readConversationCode(code).group + "/" + crypto.randomUUID(),
    delivery: {
      classId: crypto.randomUUID(),
      code,
      expires: Date.now() + 60000,
    },
    pupilCopy: true,
    duration: 2,
    people: [
      {
        id: crypto.randomUUID(),
        name: "Test",
        offset: 0,
        end: 2,
        history: [{ t: 0, image: null }],
        drawings: [],
        blob: new Blob(["test"], { type: "video/webm" }),
      },
    ],
  };
}

test("pupil upload is scoped to the original class and reuses the local checked file", async () => {
  const copy = sample();
  const file = await encodeCheckedSession(copy);
  const parsed = await decodeSession(file);
  assert.equal(parsed.group, copy.group);
  assert.equal(parsed.delivery, undefined);
  assert.equal(
    await file.text().then((t) => t.includes(copy.delivery.classId)),
    false,
  );
  const calls = [];
  const upload = async (args) => {
    calls.push(args);
    return { ok: true };
  };
  await deliverCopy(copy, upload, undefined, file);
  await deliverCopy(copy, upload);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].blob, file);
  assert.equal(calls[0].classId, copy.delivery.classId);
  assert.equal(calls[0].id, copy.id);
  assert.equal(copy.delivery.sent, true);
});

test("a missing receipt does not mark the local copy as delivered, and retries keep the same ID", async () => {
  const copy = sample();
  const attempts = [];
  const upload = async ({ id, blob }) => {
    attempts.push({ id, data: await blob.arrayBuffer() });
    return { ok: attempts.length > 1 };
  };
  await assert.rejects(deliverCopy(copy, upload), /bekreftelse/);
  assert.ok(!copy.delivery.sent);
  const saved = structuredClone(copy);
  await deliverCopy(saved, upload);
  assert.equal(saved.delivery.sent, true);
  assert.deepEqual(attempts[0], attempts[1]);
});

test("no implicit upload of a local, expired, unrelated or unfinished recording", async () => {
  const copy = sample();
  const code = createConversationCode(2, 3, undefined, 480, false);
  const local = {
    ...copy,
    delivery: { ...copy.delivery, code },
    group: readConversationCode(code).group,
  };
  assert.equal(deliveryTarget(local), null);
  let count = 0;
  for (const c of [
    local,
    { ...copy, group: "other" },
    { ...copy, delivery: undefined },
    { ...copy, active: true },
    { ...copy, pupilCopy: false },
    { ...copy, delivery: { ...copy.delivery, expires: Date.now() - 1 } },
  ]) {
    await assert.rejects(
      deliverCopy(c, async () => {
        count++;
        return { ok: true };
      }),
    );
  }
  assert.equal(count, 0);
});
