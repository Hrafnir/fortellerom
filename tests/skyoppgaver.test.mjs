import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fetchTask, publishTasks } from "../docs/kafe-oppgaver.js";
import { base } from "../docs/kafe-sky.js";

const room = {
  classId: crypto.randomUUID(),
  code: "ABCD-WXYZ",
  roomSecret: "test",
};
const jpeg = Uint8Array.of(255, 216, 255, 217);
const sha = createHash("sha256").update(jpeg).digest("hex");
const image = {
  sha,
  title: "Atom",
  bytes: jpeg.length,
  url:
    base +
    "/storage/v1/object/sign/kafedialog-elevfiler/" +
    room.classId +
    "/oppgaver/" +
    sha +
    "?token=test",
};
const task = {
  revision: crypto.randomUUID(),
  task: "Forklar atomet",
  images: [image],
};

test("pupil verifies and downloads the assignment once per revision", async (t) => {
  const revisions = [null, task.revision];
  const calls = t.mock.method(globalThis, "fetch", async (url, options) => {
    if (options.method === "POST") {
      const body = JSON.parse(options.body);
      assert.deepEqual(body, {
        action: "task",
        ...room,
        revision: revisions.shift(),
      });
      assert.equal(options.headers["x-kafe-teacher"], undefined);
      return Response.json(
        body.revision === task.revision ? { unchanged: true } : task,
      );
    }
    assert.equal(String(url), image.url);
    assert.equal(options.credentials, "omit");
    assert.equal(options.headers, undefined);
    assert.equal(options.redirect, "error");
    return new Response(jpeg);
  });
  const result = await fetchTask(room, null);
  assert.equal(result.task, task.task);
  assert.equal(result.revision, task.revision);
  const [picture] = result.images;
  assert.equal(picture.id, "oppgave-" + sha);
  assert.equal(picture.title, image.title);
  assert.equal(picture.blob.type, "image/jpeg");
  assert.deepEqual(new Uint8Array(await picture.blob.arrayBuffer()), jpeg);
  assert.equal(await fetchTask(room, result.revision), null);
  assert.equal(calls.mock.callCount(), 3);
});

test("a signed path belonging to another class is rejected before fetching it", async (t) => {
  const wrong = {
    ...image,
    url: image.url.replace(room.classId, crypto.randomUUID()),
  };
  const calls = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ ...task, images: [wrong] }),
  );
  await assert.rejects(fetchTask(room, null), /Ugyldig bilde/);
  assert.equal(calls.mock.callCount(), 1);
});

test("a matching JPEG header and length cannot hide a bad checksum", async (t) => {
  t.mock.method(globalThis, "fetch", async (_, options) =>
    options.method === "POST"
      ? Response.json(task)
      : new Response(Uint8Array.of(255, 216, 0, 217)),
  );
  await assert.rejects(fetchTask(room, null), /skadet/);
});

test("publish text to the selected tables only, without sending the roster", async (t) => {
  const key = "a".repeat(64),
    previous = crypto.randomUUID();
  const set = {
    classCode: "ABCD",
    tables: [
      {
        number: 1,
        code: "ABCD-WXYZ",
        names: ["Elev A"],
        taskRevision: previous,
      },
      { number: 2, code: "ABCD-VJHK", names: ["Elev B"] },
      { number: 3, code: "ABCD-TUAB", names: ["Elev C"] },
    ],
  };
  let sent;
  t.mock.method(globalThis, "fetch", async (_, { headers, body }) => {
    assert.equal(headers["x-kafe-teacher"], key);
    sent = JSON.parse(body);
    return Response.json({ ok: true, revision: sent.revision });
  });
  const tasks = [1, 3].map((number) => ({
    number,
    task: task.task,
    files: [],
  }));
  assert.equal(await publishTasks(key, set, tasks), 2);
  assert.ok(sent.revision);
  assert.deepEqual(sent, {
    action: "setTasks",
    classCode: set.classCode,
    revision: sent.revision,
    tables: [
      { number: 1, code: "ABCD-WXYZ", task: task.task, previous, images: [] },
      {
        number: 3,
        code: "ABCD-TUAB",
        task: task.task,
        previous: null,
        images: [],
      },
    ],
  });
  assert.notEqual(sent.revision, previous);
  assert.deepEqual(
    set.tables.map((d) => d.taskRevision),
    [sent.revision, undefined, sent.revision],
  );
});
