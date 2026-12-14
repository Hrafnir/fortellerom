import {
  activeReview, addReview, checkRubric, notesFor, reviewsOf, rubricLabel, validReview,
} from "./kafe-vurdering.js?v=kd44";

// A project gets a new local ID on every import. Identify the recording by its
// stable source and track timings instead, independently of film/volume edits.
async function digest(text) {
  const result = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(result), n => n.toString(16).padStart(2, "0")).join("");
}
function recordingKey(s) {
  const tracks = s.people.map(p => [p.id, p.offset, p.end, p.syncAt, p.blob?.size])
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return digest(JSON.stringify([s.group, s.created, s.duration, tracks]));
}

// A small return file contains one subject only. Omit names, drafts, selected
// tools, other assessments and media. The full editable project retains them.
function snapshot(r, notes) {
  return {
    subject: r.subject || "Generell vurdering", ...(r.teacher && { teacher: r.teacher }),
    criteria: [...r.criteria], levels: r.levels,
    students: r.students.map(({ id, scores, strengths, next, done }) =>
      ({ id, scores: [...scores], strengths, next, done })),
    notes: notes.map(({ person, t, text, category, bookmark }) =>
      ({ person, t, text, ...(category && { category }), ...(bookmark && { bookmark: true }) })),
  };
}

export async function encodeReview(s) {
  const r = activeReview(s.assessment);
  const review = snapshot(r, notesFor(s, r));
  const data = { format: "KAFEVURDERING1", source: await recordingKey(s), review };
  return new Blob([JSON.stringify({ ...data, checksum: await digest(JSON.stringify(data)) })],
    { type: "application/octet-stream" });
}

export async function readReview(file, s) {
  const invalid = Error("Filen er skadet. Velg en .kafevurdering-fil fra «Del med kollega».");
  if (!file.size || file.size > 16 * 1024 * 1024) throw invalid;
  let data;
  try { data = JSON.parse(await file.text()); } catch { throw invalid; }
  if (data?.format !== "KAFEVURDERING1") throw invalid;
  const { checksum, ...payload } = data;
  if (await digest(JSON.stringify(payload)) !== checksum) throw invalid;
  if (data.source !== await recordingKey(s))
    throw Error("Vurderingen hører til et annet opptak. Åpne samme bord og runde som kollegaen din.");
  if (!validReview(data.review, s.people, s.duration)) throw invalid;
  return snapshot(data.review, data.review.notes);
}

// Only fill an unchanged empty rubric. A different assessment under the same
// name becomes a separate copy, even if only one unsent note is different.
export function importReview(s, incoming, confirmImport) {
  const a = s.assessment;
  const all = reviewsOf(a);
  const label = r => rubricLabel(r).toLocaleLowerCase("nb");
  const present = all.find(r => label(r) === label(incoming));
  const identical = present && JSON.stringify(incoming) === JSON.stringify(snapshot(present, notesFor(s, present)));
  if (identical) throw Error("Denne vurderingen finnes allerede på bordet.");
  const empty = present && !notesFor(s, present).length &&
    present.students.every(r => !r.draft && !r.done && !r.strengths && !r.next && r.scores.every(n => n == null)) &&
    present.levels === incoming.levels && JSON.stringify(present.criteria) === JSON.stringify(incoming.criteria);
  let rubric = incoming;
  if (present && !empty) {
    let n = 2;
    do {
      rubric = { ...incoming, subject: incoming.subject.slice(0, 230) + " (" + n++ + ")" };
    } while (all.some(r => label(r) === label(rubric)));
  }
  checkRubric(a, rubric, empty ? present : undefined);
  const message = empty ? "Fyll ut den tomme vurderingen «" + rubricLabel(present) + "» fra filen?"
    : (present ? "Det finnes allerede en vurdering med dette navnet. " : "") +
      "Legg til «" + rubricLabel(rubric) + "» som egen vurdering? Alle eksisterende vurderinger beholdes.";
  if (!confirmImport(message)) return;
  const target = empty ? present : addReview(a, rubric);
  if (empty) a.activeReview = all.indexOf(target);
  for (const row of target.students)
    Object.assign(row, incoming.students.find(r => r.id === row.id));
  const entries = notesFor(s, target);
  for (const item of incoming.notes) entries.push(item);
  return target;
}
