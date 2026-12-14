import test from "node:test";
import assert from "node:assert/strict";
import { newSession, encodeProject, encodeCheckedSession, decodeSession } from "../docs/kafe-store.js";
import { initialShot } from "../docs/kafe-cut.js";
import { initialLayout } from "../docs/kafe-layout.js";
import { encodeReview, importReview, readReview } from "../docs/kafe-vurderingsfil.js";
import { makeTemplate, savedTemplate } from "../docs/kafe-fag.js";
import { encodeTemplate, readTemplate } from "../docs/klasse-mal.js";
import { createConversationCode, readConversationCode } from "../docs/kafe-samtalekode.js";
import {
  activeReview, addReview, assessmentCSV, changeCriteria, newAssessment, rememberPlan, reviewsOf,
} from "../docs/kafe-vurdering.js";

function recording() {
  const s = newSession("Vannets kretsløp");
  s.duration = 30;
  s.people = ["Ada", "Bo"].map((name, i) => ({
    id: "p" + i, name, offset: 0, end: 30, history: [],
    blob: new Blob(["opptak" + i], { type: "video/webm" }),
  }));
  return s;
}

// Construct the old file shape independently of today's assessment defaults.
function legacyProject() {
  const s = recording();
  s.edit = { start: 0, end: 30, layout: initialLayout(s), clips: [], cuts: [initialShot(s.people)] };
  s.assessment = {
    subject: "Norsk", criteria: ["Begrunnelse", "Ordvalg"], levels: 4,
    focus: "p0", position: 8, speed: 1.25,
    students: [
      { id: "p0", strengths: "God flyt", next: "Varier språket", scores: [4, 3], done: true },
      { id: "p1", strengths: "", next: "", scores: [], done: false },
    ],
  };
  s.notes = [{ person: "p0", t: 5, text: "Norsknotat", category: "Ordvalg" }];
  return s;
}

function science() {
  return { subject: "Naturfag", teacher: "Siri", criteria: ["Fordamping", "Begrunnelse"], levels: 3 };
}

test("colleagues exchange one review without drafts, media, pupil names or other teachers' work", async () => {
  const s = legacyProject();
  const extra = addReview(s.assessment, science());
  const other = await decodeSession(await encodeProject(s));
  other.assessment.activeReview = 0;
  other.assessment.students[0].next = "Lokalt arbeid i norsk";
  extra.notes.push({ t: 6, person: "p1", text: "Fagnotat" });
  Object.assign(extra.students[1], { done: true, strengths: "Styrke", scores: [null, 3],
    draft: { t: 7, text: "Ikke sendt" } });
  const file = await encodeReview(s);
  assert.doesNotMatch(await file.text(), /Ada|Norsk|God flyt|Ikke sendt|opptak0/);
  const incoming = await readReview(file, other);
  const before = structuredClone(other.assessment);
  assert.equal(importReview(other, incoming, () => false), undefined);
  assert.deepEqual(other.assessment, before);
  const received = importReview(other, incoming, () => true);
  assert.equal(other.assessment.reviews.length, 1);
  assert.deepEqual(received.notes, extra.notes);
  assert.equal(received.students[1].strengths, "Styrke");
  assert.equal(received.students[1].draft, undefined);
  assert.equal(other.assessment.students[0].next, "Lokalt arbeid i norsk");
  assert.throws(() => importReview(other, incoming, () => true), /allerede/);
  const revised = structuredClone(incoming);
  revised.students[1].strengths = "Annen vurdering";
  const copy = importReview(other, revised, () => true);
  assert.equal(copy.subject, "Naturfag (2)");
  assert.equal(received.students[1].strengths, "Styrke");
  assert.equal((await decodeSession(await encodeProject(other))).assessment.reviews.length, 2);
  await assert.rejects(readReview(file, { ...s, created: s.created + 1 }), /annet opptak/);
  await assert.rejects(readReview(new Blob([(await file.text()).replace("Fagnotat", "Endret")]), s), /skadet/);
});

test("a shared task template keeps separate scales for repeated subjects while dropping teacher names", async () => {
  const rubric = { id: "norsk", ...savedTemplate(makeTemplate("norsk"), "", 4),
    teacher: "Liv", reviews: [science(), { ...science(), levels: 5, teacher: "Kim" }] };
  const file = await encodeTemplate({ rubric, title: "Vann", minutes: 10, size: 3, count: 2, resolution: 480,
    common: true, tasks: [{ text: "Forklar", pictures: [], boards: [] }] });
  assert.doesNotMatch(await file.text(), /Liv|Siri|Kim/);
  const opened = await readTemplate(file);
  assert.deepEqual(reviewsOf(opened.rubric).map(r => r.levels), [4, 3, 5]);
  assert.notEqual(opened.rubric.reviews[0].teacher, opened.rubric.reviews[1].teacher);
  assert.deepEqual(opened.rubric.reviews[0].criteria, science().criteria);
});

test("a plan saved before sharing gives each teacher independent criteria and pupil rows", t => {
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
  } });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else delete globalThis.localStorage;
  });

  const code = createConversationCode(1, 2);
  const plan = {
    created: Date.now(), subject: "Norsk", teacher: "Liv", criteria: ["Ordvalg"], levels: 4,
    reviews: [science(), { subject: "Naturfag", teacher: "Kim", criteria: ["Vannets faser"], levels: 0 }],
  };
  rememberPlan([{ code }], plan);
  const s = recording();
  s.group = readConversationCode(code).group + "/runde";
  const a = newAssessment(s);
  assert.equal(activeReview(a), a);
  assert.deepEqual(reviewsOf(a).map(({ subject, teacher, criteria, levels }) =>
    ({ subject, teacher, criteria, levels })), [
    { subject: "Norsk", teacher: "Liv", criteria: ["Ordvalg"], levels: 4 }, ...plan.reviews,
  ]);
  for (const review of reviewsOf(a)) {
    assert.deepEqual(review.students.map(row => row.id), ["p0", "p1"]);
  }
  a.reviews[0].students[0].done = true;
  a.reviews[0].notes.push({ person: "p0", t: 1, text: "Siris observasjon" });
  assert.equal(a.students[0].done, false);
  assert.equal(a.reviews[1].students[0].done, false);
  assert.deepEqual(a.reviews[1].notes, []);
  assert.deepEqual(s.notes, []);
});

test("a colleague adds a subject to an older project and both reviews survive reopening", async () => {
  const original = legacyProject();
  const s = await decodeSession(await encodeProject(original));
  const a = s.assessment;
  assert.deepEqual(reviewsOf(a), [a]);
  assert.equal(activeReview(a), a);
  addReview(a, science());
  const extra = activeReview(a);
  assert.equal(a.activeReview, 1);
  assert.equal(extra, a.reviews[0]);
  assert.deepEqual(extra.notes, []);
  assert.equal(extra.students[0].done, false);
  assert.equal(extra.students[0].strengths, "");
  Object.assign(extra.students[0], {
    scores: [3, 1], strengths: "Forklarer damp", next: "Vis forsøket",
    draft: { t: 9, text: "Utkast" }, category: "Fordamping", done: true,
  });
  extra.notes.push({ person: "p0", t: 7, text: "Naturfagnotat", bookmark: true });
  changeCriteria(extra, ["Begrunnelse", "Fordamping", "Kondens"], 3);
  assert.deepEqual(extra.students[0].scores, [1, 3, null]);
  assert.equal(extra.students[0].done, false);
  assert.deepEqual(a.students, original.assessment.students);
  assert.deepEqual(a.criteria, original.assessment.criteria);
  assert.deepEqual(s.notes, original.notes);

  const restored = await decodeSession(await encodeProject(s));
  assert.deepEqual(restored.assessment, a);
  assert.deepEqual(activeReview(restored.assessment), extra);
  assert.deepEqual(restored.notes, original.notes);
  assert.deepEqual(restored.edit, original.edit);
  restored.assessment.activeReview = 0;
  assert.equal(activeReview(restored.assessment), restored.assessment);
});

test("the project reader checks each review against its own scale, the roster and the timeline", async () => {
  const invalid = {
    "missing subject": (a, r) => delete r.subject,
    "blank subject": (a, r) => r.subject = "  ",
    "long teacher name": (a, r) => r.teacher = "a".repeat(81),
    "invalid primary teacher": a => a.teacher = 42,
    "unknown review": a => a.activeReview = 2,
    "too many reviews": (a, r) => a.reviews = Array(12).fill(r),
    "duplicate pupil": (a, r) => r.students[1].id = "p0",
    "missing pupil": (a, r) => r.students.pop(),
    "score above three": (a, r) => r.students[0].scores = [4],
    "unrelated criterion": (a, r) => r.students[0].category = "Ordvalg",
    "unknown pupil": (a, r) => r.notes.push({ person: "p2", t: 1, text: "Notat" }),
    "late note": (a, r) => r.notes.push({ person: "p0", t: 31, text: "Notat" }),
  };
  await Promise.all(Object.entries(invalid).map(async ([label, corrupt]) => {
    const s = legacyProject();
    addReview(s.assessment, science());
    corrupt(s.assessment, activeReview(s.assessment));
    await assert.rejects(decodeSession(await encodeCheckedSession(s)), /skadet/, label);
  }));
});

test("CSV keeps shared criteria, feedback and private observations with the right pupil and teacher", () => {
  const s = legacyProject();
  s.assessment.teacher = "Liv";
  addReview(s.assessment, science());
  const extra = activeReview(s.assessment);
  Object.assign(extra.students[0], { scores: [2, 1], strengths: "Forklarer damp" });
  extra.notes.push({ person: "p0", t: 7, text: "Naturfagnotat" });
  const [header, ...rows] = assessmentCSV([s]).slice(1).split("\r\n").map(line => line.slice(1, -1).split('";"'));
  const fields = ["Elev", "Fag", "Lærer", "Begrunnelse", "Ordvalg", "Fordamping", "Mestring",
    "Status", "Private observasjoner"];
  const data = rows.map(row => fields.map(field => row[header.indexOf(field)]));
  assert.deepEqual(data.sort(), [
    ["Ada", "Norsk", "Liv", "4 av 4", "3 av 4", "", "God flyt", "Ferdig", "0:05 · Ordvalg · Norsknotat"],
    ["Ada", "Naturfag", "Siri", "1 av 3", "", "2 av 3", "Forklarer damp", "Pågår", "0:07 · Naturfagnotat"],
    ["Bo", "Norsk", "Liv", "", "", "", "", "Pågår", ""],
    ["Bo", "Naturfag", "Siri", "", "", "", "", "Pågår", ""],
  ].sort());
});
