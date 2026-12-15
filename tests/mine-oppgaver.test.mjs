import test from "node:test";
import assert from "node:assert/strict";
import { makeTemplate, savedTemplate } from "../docs/kafe-fag.js";
import { deleteMyTask, importMyTask, listMyTasks, readMyTask, saveMyTask } from "../docs/mine-oppgaver.js";

function assignment() {
  return {
    title: "Naturfag på to bord",
    minutes: 21, size: 3, count: 2, resolution: 480, common: false,
    rubric: {
      id: "naturfag", ...savedTemplate(makeTemplate("naturfag"), "Gir eksempler", 4),
      teacher: "Privat lærer",
      reviews: [{ subject: "Norsk", teacher: "Privat lærer 2", criteria: ["Lytter aktivt"], levels: 0 }],
    },
    tasks: ["Finn karbon.", "Tegn et vannmolekyl."].map(text => ({ text, pictures: [], boards: [] })),
    names: ["Privat elev"], classCode: "Hemmelig kode",
  };
}

// Node has Blob but no IndexedDB. Model just the requests used by this store.
function localStore(t) {
  const rows = new Map();
  const store = {
    add(row) { assert.ok(!rows.has(row.id)); rows.set(row.id, row); return {}; },
    getAll() { return { result: [...rows.values()] }; },
    get(id) {
      const request = { result: rows.get(id) };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
    put(row) { rows.set(row.id, row); },
    delete(id) { rows.delete(id); },
  };
  const db = {
    transaction() {
      const tx = { objectStore: () => store };
      queueMicrotask(() => queueMicrotask(() => tx.oncomplete?.()));
      return tx;
    },
    close() {},
  };
  globalThis.indexedDB = {
    open() {
      const request = { result: db };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  };
  t.after(() => { delete globalThis.indexedDB; });
  return store;
}

test("a personal template preserves separate tables and criteria without a roster, teachers or codes", async t => {
  localStore(t);
  const data = assignment();
  const row = await saveMyTask(data);
  assert.ok(row.file instanceof Blob);
  assert.equal((await row.file.slice(0, 8).text()), "KAFEMAL1");
  assert.doesNotMatch(JSON.stringify(row) + await row.file.text(), /Privat|Hemmelig/);
  const restored = await readMyTask((await listMyTasks())[0]);
  assert.deepEqual(restored.tasks, data.tasks);
  assert.equal(restored.common, false);
  assert.equal(restored.count, 2);
  assert.equal(restored.minutes, data.minutes);
  assert.equal(row.subject, "Naturfag");
  assert.deepEqual(restored.rubric.criteria, data.rubric.criteria);
  assert.deepEqual(restored.rubric.reviews[0].criteria, ["Lytter aktivt"]);
});

test("save as new never overwrites a namesake and only the current version can be updated or deleted", async t => {
  localStore(t);
  const first = await saveMyTask(assignment());
  const copy = await saveMyTask(assignment());
  assert.notEqual(first.id, copy.id);
  const next = await saveMyTask({ ...assignment(), title: "Revidert" }, first);
  assert.equal(next.id, first.id);
  assert.notEqual(next.version, first.version);
  await assert.rejects(saveMyTask(assignment(), first), /endret eller slettet/);
  globalThis.confirm = () => false;
  t.after(() => { delete globalThis.confirm; });
  assert.equal(await deleteMyTask(next), false);
  globalThis.confirm = () => true;
  await assert.rejects(deleteMyTask(first), /endret eller slettet/);
  assert.equal((await listMyTasks()).length, 2);
  assert.equal(await deleteMyTask(next), true);
  await assert.rejects(saveMyTask(assignment(), next), /endret eller slettet/);
  assert.deepEqual(await listMyTasks(), [copy]);
});

test("invalid files, missing titles and full storage do not report success", async t => {
  const store = localStore(t);
  await assert.rejects(importMyTask(new Blob(["not a template"])), /Ugyldig/);
  await assert.rejects(saveMyTask({ ...assignment(), title: "  " }), /tittel/);
  store.add = () => { throw new DOMException("", "QuotaExceededError"); };
  await assert.rejects(saveMyTask(assignment()), /ikke nok plass/);
  assert.deepEqual(await listMyTasks(), []);
});
