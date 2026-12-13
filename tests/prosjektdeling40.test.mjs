import test from "node:test";
import assert from "node:assert/strict";
import { newSession, encodeCheckedSession, decodeSession, encodeProject } from "../docs/kafe-store.js";
import { collectTracks } from "../docs/kafe-samle.js";
import { indexRecordings } from "../docs/kafe-bordoversikt.js";
import { initialShot } from "../docs/kafe-cut.js";
import { initialLayout } from "../docs/kafe-layout.js";
import { newAssessment } from "../docs/kafe-vurdering.js";
import { filmRanges } from "../docs/filmklipp.js";

async function track(i) {
  const id = "elev" + i;
  const session = {
    ...newSession("Presentasjon · Bord 3"),
    task: "Forklar figurene.",
    group: "lokal/bord3",
    created: 100000 + i * 250,
    sharedStart: 100000,
    expectedCount: 3,
    duration: 20,
    images: [{ id, title: "Figur " + i, blob: new Blob(["bilde" + i], { type: "image/png" }) }],
    people: [{
      id, name: "Elev " + i, offset: 0, end: 20,
      blob: new Blob(["opptak" + i], { type: i === 2 ? "video/mp4" : "video/webm" }),
      history: [{ t: 0, image: id }, { t: 6, image: null }],
      drawings: [{ image: id, t: 2, kind: "pen", points: [[20, 70, 0], [28, 83, 30]], color: "#105697" }],
    }],
  };
  return decodeSession(await encodeCheckedSession(session));
}

test("a colleague can continue a merged submission and send back a separate editable project", async () => {
  const { project: teacher } = collectTracks(await Promise.all([0, 1, 2].map(track)));
  const layout = initialLayout(teacher);
  const shot = initialShot(teacher.people);
  teacher.edit = {
    start: 0, end: teacher.duration,
    clips: [{ start: 14, end: 18 }, { start: 1, end: 5 }],
    cuts: [shot, { ...shot, focus: "elev2", t: 12 }],
    layout: { ...layout, board: "elev1" },
  };
  teacher.assessment = { ...newAssessment(teacher), subject: "Naturfag", position: 9 };
  teacher.assessment.students[1].scores = [3, 1, null, null];
  teacher.notes.push({ t: 8, text: "God begrunnelse", person: "elev1" });
  teacher.project = { editing: false, filmPosition: 15 };
  teacher.people[2].tools = { pen: false };

  const attachment = new File([await encodeProject(teacher)], "Gruppe 3.kafeprosjekt");
  const opened = await indexRecordings([attachment]);
  assert.deepEqual(opened.warnings, []);
  assert.equal(opened.tables.length, 0);
  assert.equal(opened.projects.length, 1);
  const colleague = await decodeSession(opened.projects[0].file);
  assert.notEqual(colleague.id, teacher.id);
  assert.deepEqual(colleague.people.map(p => p.offset), [0, 0.25, 0.5]);
  assert.deepEqual(colleague.people.map(p => p.drawings[0].t), [2, 2.25, 2.5]);
  assert.deepEqual(filmRanges(colleague.edit), teacher.edit.clips);
  assert.deepEqual(colleague.assessment, teacher.assessment);
  assert.deepEqual(colleague.notes, teacher.notes);
  assert.equal(colleague.project.filmPosition, 15);

  colleague.people[2].tools.pen = true;
  colleague.edit.clips.reverse();
  colleague.assessment.students[1].scores[2] = 4;
  colleague.notes.push({ t: 16, text: "Bruker fagbegreper", person: "elev2" });
  const returned = await decodeSession(await encodeProject(colleague));
  assert.notEqual(returned.id, colleague.id);
  assert.deepEqual(returned.assessment, colleague.assessment);
  assert.deepEqual(returned.notes, colleague.notes);
  assert.deepEqual(returned.edit, colleague.edit);
  assert.equal(returned.people[2].tools.pen, true);
  assert.deepEqual(await Promise.all(returned.images.map(img => img.blob.text())), ["bilde0", "bilde1", "bilde2"]);
  assert.deepEqual(await Promise.all(returned.people.map(p => p.blob.text())), ["opptak0", "opptak1", "opptak2"]);
  assert.deepEqual((await decodeSession(attachment)).edit.clips, teacher.edit.clips);
});
