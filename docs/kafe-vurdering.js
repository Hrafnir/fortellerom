import { clock } from "./project.js";
import { validGain } from "./kafe-gain.js?v=tavle1";
import { validLayout } from "./kafe-layout.js?v=tavle1";
import { validShot } from "./kafe-cut.js?v=bord1";
import { readConversationCode } from "./kafe-samtalekode.js?v=sky2";

export const speeds = [0.75, 1, 1.25, 1.5, 2];
export const defaultCriteria = ["Faglig forståelse", "Fagbegreper", "Begrunnelse", "Samhandling"];

export function criteriaList(text) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length > 24 || lines.some(line => line.length > 160))
    throw Error("Bruk inntil 24 kriterier med maks 160 tegn i hvert.");
  if (new Set(lines.map(line => line.toLocaleLowerCase("nb"))).size !== lines.length)
    throw Error("Gi hvert kriterium et eget navn.");
  return lines;
}

export function deskCode(group) {
  if (!group?.startsWith("samtale/")) return null;
  return readConversationCode(group.split("/")[1]);
}

// Only the teacher's browser associates a code pair with a class plan.
function planKey(code) {
  return "kafe-plan-v2/" + code.replace("-", "");
}

export function rememberPlan(tables, plan) {
  for (const table of tables) localStorage.setItem(planKey(table.code), JSON.stringify(plan));
}

export function planFor(session) {
  const desk = deskCode(session.group);
  if (!desk) return;
  try {
    const plan = JSON.parse(localStorage.getItem(planKey(desk.code)));
    if (plan && Math.abs(session.created - plan.created) < 8 * 86400000) return plan;
  } catch {
    // Private sessions can still be assessed when browser storage is blocked.
  }
}

// The original assessment stays in place. Its playback and audio settings are
// shared across subjects; extra reviews only hold their own rubric and work.
export const reviewsOf = a => [a, ...(a.reviews || [])];
export const activeReview = a => a.activeReview ? a.reviews[a.activeReview - 1] : a;
export const notesFor = (session, review) => review === session.assessment ? session.notes : review.notes;
export const rubricLabel = r => [r.subject || "Generell vurdering", r.teacher].filter(Boolean).join(" · ");
export const maxReviews = 12;

function students(people) {
  return people.map(({ id }) => ({ id, scores: [], strengths: "", next: "", done: false }));
}

export function checkRubric(a, rubric, except) {
  if (!validRubric(rubric)) throw Error("Kontroller fag, lærer, kriterier og skala.");
  const all = reviewsOf(a);
  if (!except && all.length >= maxReviews) throw Error("Bordet har allerede 12 vurderinger.");
  if (all.some(r => r !== except &&
    rubricLabel(r).toLocaleLowerCase("nb") === rubricLabel(rubric).toLocaleLowerCase("nb")))
    throw Error("Denne vurderingen finnes allerede. Bruk et annet lærernavn eller en annen fagtittel.");
}

export function addReview(a, rubric) {
  checkRubric(a, rubric);
  const { subject, teacher, criteria, levels } = rubric;
  const review = { subject, ...(teacher && { teacher }), criteria: [...criteria], levels,
    students: students(a.students), notes: [] };
  a.activeReview = (a.reviews ||= []).push(review);
  return review;
}

export function newAssessment(session) {
  const plan = planFor(session);
  const a = {
    ...(plan?.subject && { subject: plan.subject }),
    ...(plan?.teacher && { teacher: plan.teacher }),
    criteria: plan?.criteria || [...defaultCriteria],
    levels: plan?.levels ?? 4,
    speed: 1,
    position: 0,
    focus: (session.people.find(p => p.blob) || session.people[0]).id,
    students: students(session.people),
  };
  for (const review of plan?.reviews || []) addReview(a, review);
  if (a.reviews) a.activeReview = 0;
  return a;
}

export function changeCriteria(state, criteria, levels) {
  // A row keeps its rating when reordered. A renamed criterion needs a fresh rating.
  for (const row of state.students) {
    row.scores = criteria.map(name => {
      const score = row.scores[state.criteria.indexOf(name)];
      return score <= levels ? score ?? null : null;
    });
    if (row.category && !criteria.includes(row.category)) delete row.category;
    row.done = false;
  }
  state.criteria = criteria;
  state.levels = levels;
}

const shortText = value => typeof value === "string" && value.length <= 4000;
export function validRubric(a, legacy = false) {
  return !!a && Array.isArray(a.criteria) &&
    ((legacy && a.subject === undefined) ||
      (shortText(a.subject) && !!a.subject.trim() && a.subject.length <= 240)) &&
    (a.teacher === undefined || (shortText(a.teacher) && !!a.teacher.trim() && a.teacher.length <= 80)) &&
    [0, 2, 3, 4, 5, 6].includes(a.levels) &&
    a.criteria.length <= 24 && new Set(a.criteria).size === a.criteria.length &&
    a.criteria.every(c => shortText(c) && c.trim() && c.length <= 160);
}

const within = (t, duration) => Number.isFinite(t) && t >= 0 && t <= duration + 0.01;
function validRows(a, people, duration) {
  const ids = new Set(people.map(p => p.id));
  return Array.isArray(a.students) && a.students.length === ids.size &&
    a.students.every(row => row && ids.delete(row.id) &&
      shortText(row.strengths) && shortText(row.next) && typeof row.done === "boolean" &&
      Array.isArray(row.scores) && row.scores.length <= a.criteria.length &&
      row.scores.every(score => score === null || (Number.isInteger(score) && score >= 0 && score <= a.levels)) &&
      (row.category === undefined || a.criteria.includes(row.category)) &&
      (row.gainDb === undefined || validGain(row.gainDb)) &&
      (row.draft === undefined || (shortText(row.draft?.text) && within(row.draft.t, duration))));
}

export function validReview(review, people, duration) {
  return validRubric(review) && review.reviews === undefined && review.activeReview === undefined &&
    validRows(review, people, duration) && Array.isArray(review.notes) &&
    review.notes.every(n => n && people.some(p => p.id === n.person) &&
      within(n.t, duration) && shortText(n.text) && n.text.length > 0 &&
      (n.category === undefined || (shortText(n.category) && n.category.length > 0 && n.category.length <= 160)) &&
      (n.bookmark === undefined || typeof n.bookmark === "boolean"));
}

export function validAssessment(a, people, images, duration) {
  if (!validRubric(a, true) || !validRows(a, people, duration)) return false;
  if (a.reviews !== undefined && (!Array.isArray(a.reviews) || a.reviews.length >= maxReviews ||
    !a.reviews.every(r => validReview(r, people, duration)))) return false;
  const all = reviewsOf(a);
  return (a.activeReview === undefined ||
      (Number.isInteger(a.activeReview) && a.activeReview >= 0 && a.activeReview < all.length)) &&
    new Set(all.map(r => rubricLabel(r).toLocaleLowerCase("nb"))).size === all.length &&
    people.some(p => p.id === a.focus) && speeds.includes(a.speed) && within(a.position, duration) &&
    validLayout(a.layout, people, images) &&
    (a.shot === undefined || validShot(a.shot, people));
}

export function reviewProgress({ students: rows }) {
  const done = rows.filter(row => row.done).length;
  return done === rows.length ? "Ferdig vurdert" : done + " av " + rows.length + " vurdert";
}

export function progressText(s) {
  if (!s.assessment) return "";
  const all = reviewsOf(s.assessment);
  if (all.length === 1) return reviewProgress(s.assessment);
  return reviewProgress({ students: all.flatMap(r => r.students) }) + " · " + all.length + " vurderinger";
}

export function feedback(row) {
  return [
    row.strengths.trim() && "Dette mestrer du\n" + row.strengths.trim(),
    row.next.trim() && "Dette kan du jobbe videre med\n" + row.next.trim(),
  ].filter(Boolean).join("\n\n");
}

function cell(value) {
  let text = String(value ?? "");
  if (/^\s*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function assessmentCSV(sessions) {
  const entries = sessions.flatMap(session => reviewsOf(session.assessment).map(a => ({ session, a })));
  const criteria = [...new Set(entries.flatMap(({ a }) => a.criteria))];
  const withSubject = entries.some(({ a }) => a.subject);
  const withTeacher = entries.length > sessions.length || entries.some(({ a }) => a.teacher);
  const rows = [["Økt", ...(withSubject ? ["Fag"] : []), ...(withTeacher ? ["Lærer"] : []),
    "Klassekode", "Dato og tid", "Elev", "Status", ...criteria,
    "Mestring", "Videre arbeid", "Private observasjoner"]];
  for (const { session, a } of entries) {
    for (const p of session.people) {
      const row = a.students.find(r => r.id === p.id);
      const notes = notesFor(session, a).filter(n => n.person === p.id)
        .sort((x, y) => x.t - y.t)
        .map(n => [clock(n.t), n.category, n.text].filter(Boolean).join(" · "));
      rows.push([session.title, ...(withSubject ? [a.subject || "Generell vurdering"] : []),
        ...(withTeacher ? [a.teacher] : []), deskCode(session.group)?.code.slice(0, 4),
        new Date(session.created).toLocaleString("nb-NO"), p.name,
        row.done ? "Ferdig" : "Pågår",
        ...criteria.map(c => {
          const score = row.scores[a.criteria.indexOf(c)];
          if (score == null) return "";
          return score ? score + " av " + a.levels : "Ikke observert";
        }), row.strengths, row.next, notes.join("\n")]);
    }
  }
  return "\uFEFF" + rows.map(row => row.map(cell).join(";")).join("\r\n");
}
