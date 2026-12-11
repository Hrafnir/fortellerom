import test from "node:test";
import assert from "node:assert/strict";
import {
  watchTask,
  showPrompt,
  updateTask,
  recordingImages,
} from "../docs/kafe-elevoppgave.js";
import {
  newSession,
  encodeCheckedSession,
  decodeSession,
  imageAt,
} from "../docs/kafe-store.js";

function controls() {
  return {
    feedback: { hidden: true },
    status: {},
    retry: { hidden: true },
  };
}
function image(id) {
  return { id, title: id, blob: new Blob([id], { type: "image/jpeg" }) };
}

test("open the teacher's task immediately, retry without losing it and ignore late replies", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const ui = controls(),
    prompt = { previousElementSibling: {} },
    plan = { images: [] },
    calls = [],
    room = { taskRevision: "first" };
  let resolve;
  const stop = watchTask(
    room,
    async (current, revision) => {
      assert.equal(current, room);
      calls.push(revision);
      if (calls.length === 2) throw Error("offline");
      if (calls.length === 4)
        return new Promise((done) => {
          resolve = done;
        });
      return {
        revision: calls.length === 1 ? "first" : "second",
        task: calls.length === 1 ? "Forklar periodesystemet" : "Forklar atomet",
        images: [image("Periodesystemet"), image("Atom")],
      };
    },
    (next) => {
      updateTask(plan, next);
      showPrompt(prompt, plan);
    },
    ui,
  );
  assert.equal(ui.feedback.hidden, false);
  await Promise.resolve();
  assert.deepEqual(calls, [null]);
  assert.equal(prompt.textContent, "Forklar periodesystemet");
  assert.equal(
    prompt.previousElementSibling.textContent,
    "Oppgaven fra læreren",
  );
  assert.equal(plan.images.length, 2);
  t.mock.timers.tick(12000);
  await Promise.resolve();
  assert.equal(ui.retry.hidden, false);
  assert.match(ui.status.textContent, /kan fortsette/);
  assert.equal(prompt.textContent, "Forklar periodesystemet");
  await ui.retry.onclick();
  assert.equal(ui.feedback.hidden, true);
  assert.equal(prompt.textContent, "Forklar atomet");
  t.mock.timers.tick(60000);
  assert.deepEqual(calls, [null, "first", "first", "second"]);
  stop();
  resolve({ revision: "late", task: "Etter opptak", images: [] });
  await new Promise((done) => setImmediate(done));
  t.mock.timers.tick(60000);
  assert.equal(calls.length, 4);
  assert.equal(prompt.textContent, "Forklar atomet");
});

test("wait for a first publication, skip unchanged replies and leave old or local tables alone", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const ui = controls(),
    calls = [],
    updates = [];
  const load = async (_, revision) => {
    calls.push(revision);
    return revision
      ? null
      : { revision: "first", task: "", images: [image("Atom")] };
  };
  const show = (next) => updates.push(next);
  for (const room of [undefined, {}])
    assert.equal(watchTask(room, load, show, ui), undefined);
  const stop = watchTask({ taskRevision: null }, load, show, ui);
  assert.deepEqual(calls, []);
  t.mock.timers.tick(12000);
  await Promise.resolve();
  t.mock.timers.tick(12000);
  await Promise.resolve();
  stop();
  assert.deepEqual(calls, [null, "first"]);
  assert.equal(updates.length, 1);
  const prompt = { previousElementSibling: {} };
  showPrompt(prompt, updates[0]);
  assert.match(prompt.textContent, /bilde fra læreren/);
});

test("the pupil file still plays old and new slides after a mid-recording replacement", async () => {
  const plan = {
    task: "Før",
    images: [image("a"), image("b"), image("unused")],
  };
  const session = newSession("Kafédialog");
  session.task = plan.task;
  session.images = plan.images;
  session.duration = 6;
  const person = {
    id: "1",
    name: "Elev",
    offset: 0,
    end: 6,
    blob: new Blob(["opptak"], { type: "video/webm" }),
    history: [{ t: 0, image: "a" }],
    drawings: [{ t: 1, kind: "laser", image: "b", x: 10, y: 10 }],
  };
  session.people = [person];
  const second = { task: "Etter", images: [image("c")] };
  updateTask(plan, second, session, 3);
  updateTask(plan, second, session, 4);
  session.images = recordingImages(
    session,
    new Map(plan.images.map((i) => [i.id, i])),
  );
  person.history.push({ t: 3, image: "c" });
  const restored = await decodeSession(await encodeCheckedSession(session));
  assert.deepEqual(
    restored.images.map((i) => i.id),
    ["a", "b", "c"],
  );
  assert.equal(imageAt(restored.people[0], 2), "a");
  assert.equal(imageAt(restored.people[0], 5), "c");
  assert.equal(restored.task, "Før");
  assert.deepEqual(restored.messages, [{ t: 3, text: "Etter" }]);
});
