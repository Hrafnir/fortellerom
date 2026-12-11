import assert from "node:assert/strict";
import test from "node:test";
import {
  collectFiles,
  collectTracks,
  collectionKey,
  addPreviousTracks,
  sourceMetadata,
  roundLabel,
} from "../docs/kafe-samle.js";
import {
  encodeSession,
  encodeCheckedSession,
  decodeSession,
  newSession,
} from "../docs/kafe-store.js";
import { initialShot, reviewShot, shotAt, validShot } from "../docs/kafe-cut.js";

function pupil(id, group, start, syncAt) {
  const s = newSession("Naturfag · Bord 1");
  Object.assign(s, { group, created: start, duration: 12 });
  s.people = [
    {
      id,
      name: id,
      offset: 0,
      end: 12,
      syncAt,
      blob: new Blob([id], { type: "video/webm" }),
      history: [{ t: 1, image: null }],
      drawings: [],
    },
  ];
  return s;
}
const file = (s) => new File([encodeSession(s)], s.people[0].name + ".kafe");

test("camera-only review fits one to four tracks and leaves room for used boards", () => {
  const people = [];
  for (const id of ["A", "B", "C", "D"]) {
    people.push(pupil(id, "bord", 100).people[0]);
    const shot = reviewShot(people);
    assert.ok(validShot(shot, people));
    for (const box of shot.boxes) {
      assert.ok(box.size > 0.45);
      for (const other of shot.boxes) {
        if (box !== other)
          assert.ok(Math.abs(box.x - other.x) >= box.size || Math.abs(box.y - other.y) >= box.size);
      }
    }
  }
  people[1].history[0].image = "photo";
  assert.deepEqual(reviewShot(people), initialShot(people));
  people[1].history[0].image = null;
  people[2].drawings.push({ t: 1 });
  assert.deepEqual(reviewShot(people), initialShot(people));
});

test("four checked pupil tracks stay in sync with all four cameras in the exported project", async () => {
  const sessions = ["A", "B", "C", "D"].map((id, index) => ({
    ...pupil(id, "felles/fire", 100000 + index * 125),
    sharedStart: 100000,
    expectedCount: 4,
  }));
  const files = await Promise.all(sessions.map((s) => encodeCheckedSession(s)));
  const { tables, warnings } = await collectFiles(
    files.toReversed(),
    decodeSession,
  );
  assert.deepEqual(warnings, []);
  assert.equal(tables.length, 1);
  const [{ project, commonStart, warnings: missing }] = tables;
  assert.ok(commonStart);
  assert.deepEqual(missing, []);
  assert.equal(project.expectedCount, 4);
  assert.deepEqual(
    project.people.map((p) => p.offset),
    [0, 0.125, 0.25, 0.375],
  );
  const first = initialShot(project.people);
  assert.ok(validShot(first, project.people));
  assert.equal(first.boxes.length, 4);
  for (const [i, box] of first.boxes.entries()) {
    assert.equal(box.y, first.boxes[0].y);
    if (i) assert.ok(box.x > first.boxes[i - 1].x + first.boxes[i - 1].size);
  }
  const fourth = { ...first, t: 1, focus: "D" };
  project.edit = {
    start: 0,
    end: project.duration,
    clips: [],
    cuts: [first, fourth],
  };
  const saved = await decodeSession(await encodeCheckedSession(project));
  assert.equal(shotAt(saved.edit.cuts, 2).focus, "D");
  assert.equal(await saved.people[3].blob.text(), "D");
  assert.equal(saved.people[3].history[0].t, 1.375);
  assert.ok(
    collectTracks(sessions.slice(0, 3)).warnings.some((s) =>
      s.includes("3 av 4"),
    ),
  );
  sessions[0].expectedCount = 5;
  await assert.rejects(decodeSession(file(sessions[0])), /skadet/);
});

test("files from a shared countdown retain the delay of a late recorder", async () => {
  const a = pupil("A", "felles/runde", 100010);
  const b = pupil("B", a.group, 100260);
  a.sharedStart = b.sharedStart = 100000;
  const { tables } = await collectFiles([file(a), file(b)], decodeSession);
  assert.equal(tables.length, 1);
  const [round] = tables;
  assert.equal(round.commonStart, true);
  assert.deepEqual(round.warnings, []);
  assert.deepEqual(
    round.project.people.map((p) => p.offset),
    [0, 0.25],
  );
  assert.equal(sourceMetadata(round.sessions)[1].sharedStart, 100000);
  b.sharedStart = b.created + 1;
  await assert.rejects(decodeSession(file(b)), /skadet/);
});

test("marks still align marked pupils when the third file only has a clock", async () => {
  const a = pupil("A", "r", 100000, 4),
    b = pupil("B", "r", 300000, 2),
    c = pupil("C", "r", 103000);
  c.people[0].interrupted = true;
  c.notes.push({ t: 13, text: "Etter opptaket", person: "C" });
  c.duration = 14;
  const { project, warnings, marked } = collectTracks([a, b, c]);
  assert.equal(marked, false);
  assert.deepEqual(
    project.people.map((p) => p.syncAt),
    [4, 4, undefined],
  );
  assert.deepEqual(
    project.people.map((p) => p.offset),
    [0, 2, 3],
  );
  assert.deepEqual(
    project.people.map((p) => p.history[0].t),
    [1, 3, 4],
  );
  assert.ok(warnings.some((s) => s.includes("C") && s.includes("klokkene")));
  assert.ok(warnings.some((s) => s.includes("avbrutt")));
  assert.equal((await decodeSession(encodeSession(project))).notes[0].t, 16);
});

test("mixed rounds with the same title, a damaged file and duplicate recovery copies", async () => {
  const a = pupil("A", "bord-1/runde-x", 100000, 4),
    b = pupil("B", a.group, 102000, 2),
    another = pupil("A", "bord-1/runde-y", 100000);
  const partial = {
    ...a,
    people: [{ ...a.people[0], end: 8, interrupted: true }],
  };
  const bad = new File(["broken"], "skadet.kafe");
  const files = [file(b), file(partial), bad, file(another), file(a), file(b)];
  const batch = await collectFiles(files, decodeSession);
  const repeated = await collectFiles(files.toReversed(), decodeSession);
  assert.equal(batch.tables.length, 2);
  assert.ok(batch.warnings.some((s) => s.includes("skadet.kafe")));
  assert.ok(batch.warnings.some((s) => s.includes("flere ganger")));
  const [first, second] = batch.tables;
  assert.deepEqual(
    first.project.people.map((p) => p.id),
    ["A", "B"],
  );
  assert.equal(first.project.people[0].interrupted, false);
  assert.deepEqual(
    second.project.people.map((p) => p.id),
    ["A"],
  );
  assert.deepEqual(
    batch.tables.map((t) => collectionKey(t.sessions)),
    repeated.tables.map((t) => collectionKey(t.sessions)),
  );
  assert.notEqual(collectionKey([a]), collectionKey([another]));
});

test("expected attendance follows the round, including a missing or conflicting track count", () => {
  const a = pupil("A", "r", 10000),
    b = pupil("B", "r", 10000);
  a.expectedCount = b.expectedCount = 3;
  const merged = collectTracks([a, b]);
  assert.equal(merged.project.expectedCount, 3);
  assert.ok(merged.warnings.some((s) => s.includes("2 av 3")));
  b.expectedCount = 2;
  assert.ok(
    collectTracks([a, b]).warnings.some((s) =>
      s.includes("forskjellig antall"),
    ),
  );
  delete a.expectedCount;
  assert.ok(!collectTracks([a]).warnings.some((s) => s.includes("forventede")));
});

test("a later submission recovers the original media and event timing without copying teacher edits", async () => {
  const group = "board123/ABC2345",
    a = pupil("A", group, 120000, 3),
    b = pupil("B", group, 112000, 5),
    c = pupil("C", group, 150000, 1);
  a.expectedCount = b.expectedCount = c.expectedCount = 3;
  b.people[0].name = "A";
  const old = collectTracks([a, b]).project;
  old.sourceTracks = sourceMetadata([a, b]);
  assert.ok(!("blob" in old.sourceTracks[0].person));
  old.notes.push({ person: "A", t: 2, text: "Lærerens private notat" });
  old.people[0].tools = { laser: false };
  const load = async (id) => {
    assert.equal(id, old.id);
    return old;
  };
  const input = { sessions: [c], ...collectTracks([c]) };
  const filled = await addPreviousTracks(input, [old], load);
  const direct = collectTracks([a, b, c]);
  assert.equal(collectionKey(filled.sessions), collectionKey([a, b, c]));
  assert.deepEqual(
    filled.project.people.map((p) => p.history),
    direct.project.people.map((p) => p.history),
  );
  assert.equal(filled.project.people[0].blob, a.people[0].blob);
  assert.equal(filled.project.people[0].tools, undefined);
  assert.equal(filled.project.notes.length, 0);
  assert.equal(old.notes.length, 1);
  assert.equal(roundLabel(filled.project), "Runde ABC-2345");
  assert.ok(filled.warnings.some((w) => w.includes("samme elev")));
  const ignored = await addPreviousTracks(
    input,
    [{ ...old, group: "annen-runde" }],
    () => assert.fail("Leste feil runde"),
  );
  assert.equal(ignored.sessions.length, 1);
});
