import assert from "node:assert/strict";
import test from "node:test";
import {
  newSession,
  encodeSession,
  encodeCheckedSession,
  decodeSession,
} from "../docs/kafe-store.js";
import { localBoards, packBoard, readBoard } from "../docs/kafe-bord.js";
import { collectTracks } from "../docs/kafe-samle.js";
import { createStartCode, readStartCode } from "../docs/kafe-startkode.js";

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
test("local round codes keep the old one-to-three codes and support four pupils", () => {
  assert.equal(createStartCode("bord").count, 3);
  for (const [code, count] of [
    ["222-22BL", 1],
    ["222-23Q7", 2],
    ["222-24Y2", 3],
  ])
    assert.equal(readStartCode("test-bord-1", code).count, count);
  for (const count of [1, 2, 3, 4]) {
    const round = createStartCode("test-bord-1", count);
    assert.deepEqual(
      readStartCode("test-bord-1", round.code.toLowerCase().replace("-", " ")),
      round,
    );
    assert.equal(round.count, count);
    assert.equal(readStartCode("test-bord-1", round.code.slice(1)), null);
    const typo =
      round.code.slice(0, -1) + (round.code.endsWith("A") ? "B" : "A");
    assert.equal(readStartCode("test-bord-1", typo), null);
  }
  assert.throws(() => createStartCode("bord", 0));
  assert.throws(() => createStartCode("bord", 5));
  const a = readStartCode("a", createStartCode("a", 2).code);
  assert.notEqual(readStartCode("b", a.code)?.group, a.group);
  assert.ok(createStartCode("a".repeat(100), 3).group.length <= 100);
});
test("four-seat board files retain the chosen size even without a roster", async () => {
  const options = {
    title: "Kafé",
    format: "auto",
    resolution: 480,
    groupSize: 4,
    groups: [
      { names: ["A", "B", "C", "D"], task: "Snakk sammen", images: [] },
      { names: [], task: "Drøft", images: [] },
    ],
  };
  const boards = localBoards(options, new Map());
  for (const [i, { plan, images }] of boards.entries()) {
    const copy = await readBoard(packBoard(plan, images));
    assert.equal(copy.groupSize, 4);
    assert.deepEqual(copy.names, options.groups[i].names);
  }
  const { plan } = boards[0];
  await assert.rejects(readBoard(packBoard({ ...plan, groupSize: 5 }, [])));
  await assert.rejects(
    readBoard(packBoard({ ...plan, names: [...plan.names, "E"] }, [])),
  );
});
test("checked pupil files detect changed media and sync metadata and still support legacy files", async () => {
  const s = pupil("Eva", 1000, 0, 6);
  s.expectedCount = 2;
  s.people[0].blob = new Blob([new Uint8Array(4 * 1024 * 1024 + 1)], {
    type: "video/webm",
  });
  const file = await encodeCheckedSession(s);
  const decoded = await decodeSession(file);
  assert.equal(decoded.expectedCount, 2);
  assert.equal(decoded.people[0].syncAt, 6);
  const lastChanged = new Blob([file.slice(0, -1), new Uint8Array([1])]);
  await assert.rejects(decodeSession(lastChanged), /kontrollsum/);
  const length = new DataView(await file.slice(8, 12).arrayBuffer()).getUint32(
    0,
    true,
  );
  const header = (await file.slice(12, 12 + length).text()).replace(
    '"syncAt":6',
    '"syncAt":7',
  );
  await assert.rejects(
    decodeSession(
      new Blob([file.slice(0, 12), header, file.slice(12 + length)]),
    ),
    /kontrollsum/,
  );
  delete s.expectedCount;
  assert.equal((await decodeSession(encodeSession(s))).people[0].syncAt, 6);
});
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
