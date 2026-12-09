import assert from "node:assert/strict";
import test from "node:test";
import {
  newSession,
  encodeSession,
  decodeSession,
} from "../docs/kafe-store.js";
import { packBoard, readBoard } from "../docs/kafe-bord.js";
import { collectTracks } from "../docs/kafe-samle.js";

const photo = {
  id: "fjord",
  title: "Fjorden",
  blob: new Blob(["fjorden"], { type: "image/jpeg" }),
};
function pupil(name, created, offset, mark) {
  const s = newSession("Bord 1");
  Object.assign(s, {
    created,
    task: "Beskriv bildet.",
    group: "samme-bord",
    images: [photo],
    duration: offset + 14,
  });
  s.people = [
    {
      id: name,
      name,
      offset,
      end: s.duration,
      syncAt: mark == null ? undefined : offset + mark,
      history: [
        { t: offset, image: "fjord" },
        { t: offset + 4, image: null },
      ],
      drawings: [{ kind: "undo", image: null, t: offset + 6 }],
      blob: new Blob([name], { type: "video/webm" }),
    },
  ];
  s.notes = [{ person: name, t: offset + 8, text: "Eksempel" }];
  return s;
}
test("independent clocks align video, board events and annotations on a shared mark", async () => {
  const a = pupil("Even", 1e6, 0, 6),
    b = pupil("Eva", 7e6, 2, 2),
    c = pupil("Ina", 4e6, 0, 5);
  const files = await Promise.all(
    [a, b, c].map((s) => decodeSession(encodeSession(s))),
  );
  const { project, marked } = collectTracks(files);
  const merged = await decodeSession(encodeSession(project));
  assert.ok(marked);
  assert.deepEqual(
    merged.people.map((p) => p.offset),
    [0, 4, 1],
  );
  assert.deepEqual(
    merged.people.map((p) => p.syncAt),
    [6, 6, 6],
  );
  assert.equal(merged.duration, 18);
  assert.equal(merged.images.length, 1);
  assert.equal(merged.task, a.task);
  assert.equal(merged.people[1].history[1].t, 8);
  assert.equal(merged.people[1].drawings[0].t, 10);
  assert.equal(merged.notes[1].t, 12);
  assert.equal(await merged.people[2].blob.text(), "Ina");
});
test("fallback uses capture time with late starts and retains incomplete tracks", () => {
  const a = pupil("Even", 1000, 2.5),
    b = pupil("Eva", 7000, 0, 1);
  a.people[0].interrupted = true;
  const { project, marked } = collectTracks([b, a]);
  assert.equal(marked, false);
  assert.equal(project.created, 3500);
  assert.deepEqual(
    project.people.map((p) => p.offset),
    [3.5, 0],
  );
  assert.equal(project.people[1].interrupted, true);
  assert.throws(() => collectTracks([a, a]), /to ganger/);
  b.group = "annet";
  assert.throws(() => collectTracks([a, b]), /forskjellige bord/);
  delete a.group;
  assert.throws(() => collectTracks([a]), /elevfiler/);
});
test("all task materials travel in one board file and truncated files fail cleanly", async () => {
  const plan = {
    group: "bord",
    title: "Bord 1",
    task: "Snakk",
    names: ["Ina"],
    resolution: 480,
    format: "auto",
  };
  const file = packBoard(plan, [photo]);
  const b = await readBoard(file);
  assert.equal(b.group, plan.group);
  assert.deepEqual(b.names, plan.names);
  assert.equal(await b.images[0].blob.text(), "fjorden");
  await assert.rejects(readBoard(file.slice(0, -1)), /bordfilen/);
  const invalid = pupil("Ina", 1000, 0, 3);
  invalid.people[0].syncAt = 200;
  await assert.rejects(decodeSession(encodeSession(invalid)));
});

test("a board preserves all images when their metadata exceeds 64 KiB", async () => {
  const plan = {
    group: "gruppe",
    title: "Mange bilder",
    task: "Velg et bilde.",
    resolution: 360,
    format: "auto",
  };
  const images = Array.from({ length: 1000 }, (_, i) => ({
    id: "b-" + i,
    title: "Oppgavebilde " + i + " " + "x".repeat(52),
    blob: new Blob([String(i)], { type: "image/jpeg" }),
  }));
  const file = packBoard(plan, images);
  const prefix = await file.slice(9, 13).arrayBuffer();
  assert.ok(new DataView(prefix).getUint32(0, true) > 65536);
  const read = await readBoard(file);
  assert.deepEqual(
    read.images.map((i) => i.title),
    images.map((i) => i.title),
  );
  assert.equal(await read.images.at(-1).blob.text(), "999");
  await assert.rejects(readBoard(file.slice(0, -1)), /bordfilen/);
  await assert.rejects(
    readBoard(packBoard(plan, [images[0], images[0]])),
    /bordfilen/,
  );
});
