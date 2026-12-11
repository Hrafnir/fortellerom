import test from "node:test";
import assert from "node:assert/strict";
import { newSession, encodeProject, encodeCheckedSession, decodeSession } from "../docs/kafe-store.js";
import { initialLayout } from "../docs/kafe-layout.js";
import { initialShot } from "../docs/kafe-cut.js";
import { newAssessment, criteriaList, changeCriteria, feedback, assessmentCSV, progressText } from "../docs/kafe-vurdering.js";
import { indexRecordings } from "../docs/kafe-bordoversikt.js";
import { createGroupBoard } from "../docs/kafe-gruppetavle.js";
import { deskStatus } from "../docs/klasse-bordstatus.js";

function project(count = 4) {
  const s = newSession("Vann · Bord 2");
  s.duration = 120;
  s.manualSync = true;
  s.group = "lokal/ny-økt";
  s.expectedCount = count;
  s.task = "Forklar figuren";
  s.images = [{ id: "a", title: "Figur", blob: new Blob(["diagram"], { type: "image/png" }) }];
  s.messages = [{ t: 70, text: "Bytt synspunkt" }];
  s.people = Array.from({ length: count }, (_, i) => ({
    id: "p" + i, name: "Elev " + i, gainDb: i - 1, offset: i / 10, syncAt: 1,
    history: [{ t: 0, image: "a" }, { t: 60, image: null }], end: 120,
    drawings: [], tools: { pen: true, laser: false }, interrupted: false,
    peaks: [12, 42, 9], blob: new Blob(["media" + i], { type: "video/webm" }),
  }));
  s.notes = [{ t: 4, person: "p0", text: "Intern observasjon", category: "Begrunnelse" },
    { t: 33, person: "p0", text: "Bokmerke", bookmark: true }];
  s.edit = { layout: initialLayout(s), start: 7, end: 84,
    clips: [{ start: 4, end: 9 }, { start: 11, end: 17 }],
    cuts: [initialShot(s.people), { ...initialShot(s.people), focus: s.people.at(-1).id, t: 7 }] };
  s.project = { editing: true, filmPosition: 47.35 };
  s.assessment = { ...newAssessment(s), shot: initialShot(s.people),
    layout: { ...initialLayout(s), mode: "side" }, speed: 1.25, position: 6.2 };
  Object.assign(s.assessment.students[0], {
    strengths: "Presis forklaring", next: "Vis med et eksempel",
    draft: { t: 51, text: "Påbegynt" }, category: "Begrunnelse",
    scores: [3, null, 2, 0], done: true, gainDb: 7,
  });
  return s;
}

test("a portable teacher file preserves one to four independent tracks, edits, drafts and ratings", async () => {
  for (const count of [1, 2, 3, 4]) {
    const s = project(count);
    s.delivery = { code: "never-export-this", key: "not-for-export" };
    const file = await encodeProject(s);
    const index = await indexRecordings([new File([file], "Bord.kafeprosjekt")]);
    assert.equal(index.projects.length, 1);
    assert.equal(index.tables.length, 0);
    const restored = await decodeSession(file);
    assert.notEqual(restored.id, s.id);
    assert.equal(restored.manualSync, true);
    assert.equal(restored.project.filmPosition, 47.35);
    assert.equal(restored.project.editing, true);
    assert.equal(restored.delivery, undefined);
    assert.equal((await file.text()).includes("never-export-this"), false);
    for (const key of ["edit", "assessment", "notes", "task", "messages", "expectedCount", "group", "duration"])
      assert.deepEqual(restored[key], s[key]);
    assert.equal(await restored.images[0].blob.text(), "diagram");
    for (const [index, track] of restored.people.entries()) {
      const before = s.people[index];
      assert.equal(await track.blob.text(), "media" + index);
      for (const key of ["history", "tools", "gainDb", "peaks", "offset", "syncAt"])
        assert.deepEqual(track[key], before[key]);
    }
    restored.notes[0].text = "Revidert";
    const next = await decodeSession(await encodeProject(restored));
    assert.equal(next.notes[0].text, "Revidert");
    assert.equal((await decodeSession(file)).notes[0].text, "Intern observasjon");
  }
});

test("detects media corruption, invalid assessment values and mislabelled pupil files", async () => {
  const file = await encodeProject(project());
  await assert.rejects(decodeSession(new Blob([file.slice(0, -1), "x"])), /kontrollsum/);
  const invalid = project();
  invalid.assessment.students[1].id = "p0";
  await assert.rejects(encodeProject(invalid), /skadet/);
  const scores = project();
  scores.assessment.students[0].scores[0] = 5;
  await assert.rejects(encodeProject(scores), /skadet/);
  const old = project(1);
  delete old.project;
  delete old.assessment;
  delete old.edit;
  const original = await encodeCheckedSession(old);
  const result = await indexRecordings([new File([original], "elev.kafe"),
    new File([original], "feil.kafeprosjekt")]);
  assert.equal(result.tables.length, 1);
  assert.equal(result.projects.length, 0);
  assert.equal(result.warnings.length, 1);
});

test("criteria can be reordered without moving a rating to the wrong criterion", () => {
  const s = project();
  assert.equal(progressText(s), "1 av 4 vurdert");
  changeCriteria(s.assessment, ["Begrunnelse", "Faglig forståelse", "Nytt"], 2);
  const row = s.assessment.students[0];
  assert.deepEqual(row.scores, [2, null, null]);
  assert.equal(row.done, false);
  assert.equal(row.category, "Begrunnelse");
  assert.throws(() => criteriaList("Samtale\n samtale "), /eget navn/);
});

test("feedback excludes internal notes and spreadsheet cells are safe as text", () => {
  const s = project();
  s.people[0].name = "=2+2";
  const text = feedback(s.assessment.students[0]);
  assert.match(text, /Presis forklaring/);
  assert.match(text, /Vis med et eksempel/);
  assert.doesNotMatch(text, /Intern|Påbegynt|Begrunnelse/);
  const csv = assessmentCSV([s]);
  assert.ok(csv.includes("'=2+2"));
  assert.match(csv, /Intern observasjon/);
  assert.match(csv, /Ikke observert/);
});

test("a private page selection does not drive anyone else's board until presented", () => {
  let shown;
  const sent = [];
  const board = createGroupBoard({ id: "a", name: "A", send: () => {},
    broadcast: m => sent.push(m), time: () => 0, onImages() {},
    onSelect: image => { shown = image; }, onPeers() {} });
  board.setBaseImages(project().images);
  board.select("a");
  board.follow(false);
  sent.length = 0;
  board.select(null);
  assert.equal(shown, null);
  assert.equal(sent.length, 0);
  board.follow(true);
  assert.equal(shown, "a");
  board.follow(false);
  board.select(null);
  board.present();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].choice.image, null);
  board.close();
});

test("the classroom monitor distinguishes recording and assignment progress from delivery", () => {
  const table = { count: 3, taskRevision: "latest" };
  const status = deskStatus(table, [
    { count: 3, phase: "recording", revision: "latest" },
    { count: 3, phase: "stopped", revision: "prior" },
  ]);
  assert.match(status, /2 av 3 tilkoblet/);
  assert.match(status, /1 tar opp/);
  assert.match(status, /1 av 2 har hentet oppgaven/);
  assert.doesNotMatch(status, /levert|mottatt/);
});
