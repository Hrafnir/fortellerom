import assert from "node:assert/strict";
import test from "node:test";
import { indexRecordings } from "../docs/kafe-bordoversikt.js";
import {
  createConversationCode,
  readConversationCode,
} from "../docs/kafe-samtalekode.js";
import { collectTracks } from "../docs/kafe-samle.js";
import { createStartCode } from "../docs/kafe-startkode.js";
import {
  decodeSession,
  encodeCheckedSession,
  encodeSession,
  newSession,
} from "../docs/kafe-store.js";

function desk(number, classCode = "ABCD") {
  return readConversationCode(createConversationCode(number, 3, classCode))
    .group;
}

function pupil(group, id, created, extra = {}) {
  const session = newSession("Kafédialog");
  session.people.push({
    id,
    name: id,
    offset: 0,
    end: 10,
    history: [],
    blob: new Blob([id], { type: "video/webm" }),
  });
  return Object.assign(
    session,
    { group, created, expectedCount: 3, duration: 10 },
    extra,
  );
}
const file = (session, name = "elev.kafe") =>
  new File([encodeSession(session)], name);

test("nine files at the same physical table stay in three separate synchronized attempts", async () => {
  const table = desk(1),
    files = [];
  for (const attempt of [1, 2, 3]) {
    const sharedStart = 10000 * attempt;
    for (const [i, id] of ["Ada", "Bo", "Ina"].entries()) {
      const s = pupil(table + "/" + attempt, id, sharedStart + 200 * i, {
        sharedStart,
      });
      files.push(file(s, "Bord-01-opptak-" + (i * 3 + attempt) + ".kafe"));
    }
  }
  const { tables, warnings } = await indexRecordings(files.toReversed());
  assert.deepEqual(warnings, []);
  assert.equal(tables.length, 1);
  assert.equal(tables[0].label, "Bord 1");
  assert.equal(tables[0].classCode, "ABCD");
  const { rounds } = tables[0];
  assert.deepEqual(
    rounds.map((r) => r.created),
    [30000, 20000, 10000],
  );
  for (const round of rounds) {
    assert.ok(round.shared);
    assert.equal(round.expected, 3);
    const { project, commonStart } = collectTracks(
      round.tracks.map((t) => t.session),
    );
    assert.ok(commonStart);
    assert.deepEqual(
      project.people.map((p) => p.offset),
      [0, 0.2, 0.4],
    );
  }
});

test("actual code pairs take precedence over file names and table numbers sort numerically", async () => {
  const renamed = file(pupil(desk(8), "A", 1), "Bord-01-opptak-1.kafe");
  const { tables } = await indexRecordings([
    file(pupil(desk(10), "B", 2)),
    file(pupil(desk(8, "EFGH"), "A", 1)),
    file(pupil(desk(3), "C", 3)),
    renamed,
  ]);
  assert.deepEqual(
    tables.map((t) => [t.classCode, t.number]),
    [
      ["ABCD", 3],
      ["ABCD", 8],
      ["ABCD", 10],
      ["EFGH", 8],
    ],
  );
  assert.equal(tables[1].rounds[0].tracks[0].file, renamed);
  assert.equal(tables[1].rounds[0].shared, false);
});

test("duplicate IDs keep the most complete copy, while equal names and damaged siblings are safe", async () => {
  const group = desk(6);
  const first = pupil(group, "p1", 123);
  const peer = pupil(group, "p2", 456);
  const partial = pupil(group, "p1", 123);
  first.people[0].name = peer.people[0].name = partial.people[0].name = "Kim";
  partial.people[0].end = 5;
  partial.people[0].interrupted = true;
  const longer = file(first, "hel.kafe");
  const { tables, warnings } = await indexRecordings([
    file(partial, "delvis.kafe"),
    new File(["bad"], "skadet.kafe"),
    new File(["skip"], "info.txt"),
    longer,
    file(peer),
  ]);
  assert.equal(warnings.length, 2);
  assert.ok(warnings.some((w) => w.includes("skadet.kafe")));
  assert.ok(warnings.some((w) => w.includes("delvis.kafe")));
  const [{ tracks }] = tables[0].rounds;
  assert.equal(tracks.length, 2);
  assert.ok(tracks.some((t) => t.file === longer));
});

test("local round codes, manual tracks and finished projects remain distinguishable", async () => {
  const title = "Spørsmål · Bord 7";
  const one = createStartCode("board", 3),
    two = createStartCode("board", 2);
  const complete = pupil("board", "Test 1", 100);
  complete.people.push(pupil("board", "Test 2", 100).people[0]);
  const files = [
    file(pupil(one.group, "A", 500, { title })),
    file(pupil(two.group, "B", 2000, { title, expectedCount: 2 })),
    file(pupil(undefined, "Solo", 4000)),
    file(complete),
  ];
  const { tables, projects } = await indexRecordings(files);
  assert.equal(tables.length, 1);
  assert.equal(tables[0].number, 7);
  assert.equal(tables[0].classCode, "");
  assert.deepEqual(
    tables[0].rounds.map((r) => r.expected),
    [2, 3],
  );
  assert.deepEqual(
    projects.map((p) => p.file),
    files.slice(2),
  );
});

test("listing reads the header only, but opening a checked file detects damaged video data", async () => {
  const checked = await encodeCheckedSession(pupil(desk(2), "A", 500));
  const bytes = new Uint8Array(await checked.arrayBuffer());
  bytes[bytes.length - 1] ^= 1;
  const bad = new File([bytes], "opptak.kafe");
  const { tables } = await indexRecordings([bad]);
  const [track] = tables[0].rounds[0].tracks;
  assert.equal(track.session.people[0].name, "A");
  await assert.rejects(decodeSession(track.file), /kontrollsum/);
});
