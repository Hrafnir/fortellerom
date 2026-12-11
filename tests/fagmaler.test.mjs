import test from "node:test";
import assert from "node:assert/strict";
import { makeTemplate, selectedRubric, restoreTemplate, savedTemplate, subjectIds, subjectName, subjects, templateKey } from "../docs/kafe-fag.js";
import { assessmentCSV, newAssessment, rememberPlan, validAssessment, defaultCriteria } from "../docs/kafe-vurdering.js";
import { createClassCode, createConversationCode, readConversationCode } from "../docs/kafe-samtalekode.js";
import { initialLayout } from "../docs/kafe-layout.js";

test("each subject has five editable criteria, independent of other sessions", () => {
  for (const id of ["sprak", "norsk", "engelsk", "spansk", "fransk", "tysk", "samfunnsfag", "matematikk", "naturfag", "krle"]) {
    const template = makeTemplate(id);
    const original = selectedRubric(template, "", 4);
    assert.equal(original.subject, subjects[id].name);
    assert.equal(original.criteria.length, 5);
    template.sections[id][0].text = "Spør om et eksempel";
    template.sections[id][1].selected = false;
    const edited = selectedRubric(template, "  Oppsummerer argumentene  \n\nBegrunner valget", 3);
    assert.equal(edited.criteria.length, 6);
    assert.equal(edited.criteria[0], "Spør om et eksempel");
    assert.equal(edited.criteria.at(-1), "Begrunner valget");
    assert.equal(edited.levels, 3);
    assert.deepEqual(selectedRubric(makeTemplate(id), "", 4), original);
  }
  assert.deepEqual(selectedRubric(makeTemplate("egne"), "Mitt kriterium", 0).criteria, ["Mitt kriterium"]);
  assert.deepEqual(selectedRubric(makeTemplate("generell"), "", 4).criteria, defaultCriteria);
});

test("combining subjects keeps cross-disciplinary and selected subject criteria without unrelated suggestions", () => {
  const template = makeTemplate("tverrfaglig");
  const core = selectedRubric(template, "", 4).criteria;
  assert.equal(core.length, 3);
  template.included = ["matematikk", "naturfag"];
  assert.equal(subjectName(template), "Tverrfaglig · Matematikk + Naturfag");
  assert.deepEqual(selectedRubric(template, "", 4).criteria, [
    ...core, ...subjects.matematikk.criteria.slice(0, 2), ...subjects.naturfag.criteria.slice(0, 2),
  ]);
  template.sections.matematikk[2].selected = true;
  template.sections.naturfag[0].selected = false;
  const saved = savedTemplate(template, "Sammenligner tall fra to forsøk", 3);
  const restored = restoreTemplate(template.id, JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(selectedRubric(restored.template, "", restored.levels),
    selectedRubric(template, "Sammenligner tall fra to forsøk", 3));
  restored.template.included = ["matematikk"];
  const reduced = selectedRubric(restored.template, "", 3);
  assert.equal(reduced.criteria.length, 7);
  assert.ok(!reduced.criteria.includes(subjects.naturfag.criteria[1]));
  assert.equal(template.included.length, 2);
  assert.notEqual(templateKey(template.id), templateKey("matematikk"));
});

test("preserve legacy preferences, reject invalid templates and apply validation to the whole selection", () => {
  const saved = { criteria: ["Muntlig presisjon"], levels: 0 };
  assert.equal(templateKey("generell"), "kafe-standardkriterier-v2");
  const original = restoreTemplate("generell", saved);
  assert.deepEqual(selectedRubric(original.template, "", 0).criteria, saved.criteria);
  assert.equal(restoreTemplate("naturfag", saved), null);
  assert.equal(restoreTemplate("generell", { criteria: ["A", "a"], levels: 4 }), null);
  const math = makeTemplate("matematikk");
  assert.throws(() => selectedRubric(math, math.sections.matematikk[0].text.toUpperCase(), 4), /eget navn/);
  assert.throws(() => selectedRubric(math, "a".repeat(161), 4), /160/);
  const all = makeTemplate("tverrfaglig");
  all.included = subjectIds;
  assert.equal(selectedRubric(all, "Min observasjon", 4).criteria.length, 24);
  assert.throws(() => selectedRubric(all, "Et kriterium\nEt annet", 4), /24/);
});

test("one plan supplies every table and carries the subject into assessment and CSV", () => {
  const values = new Map();
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
  } });
  try {
    const created = Date.now();
    const classCode = createClassCode(480, true);
    const tables = [1, 2, 3].map(n => ({ code: createConversationCode(n, 3, classCode, 480, true) }));
    const template = makeTemplate("engelsk");
    const rubric = selectedRubric(template, "Viser til minst to kilder", 5);
    rememberPlan(tables.slice(0, 2), { ...rubric, created });
    template.sections.engelsk[0].text = "Senere endring";
    const sessions = tables.map(({ code }) => {
      const group = readConversationCode(code).group + "/runde";
      const s = { title: "Økt", group, created, duration: 60, notes: [], images: [],
        people: [{ id: "a", name: "Elev", offset: 0, end: 60, history: [] }] };
      s.assessment = newAssessment(s);
      s.assessment.layout = initialLayout(s);
      return s;
    });
    for (const s of sessions.slice(0, 2)) {
      assert.equal(s.assessment.subject, "Engelsk");
      assert.equal(s.assessment.levels, 5);
      assert.deepEqual(s.assessment.criteria, rubric.criteria);
      assert.ok(validAssessment(s.assessment, s.people, [], 60));
      assert.ok(!validAssessment({ ...s.assessment, subject: 42 }, s.people, [], 60));
    }
    assert.equal(sessions[2].assessment.subject, undefined);
    assert.deepEqual(sessions[2].assessment.criteria, defaultCriteria);
    const csv = assessmentCSV(sessions);
    assert.match(csv, /"Økt";"Fag";/);
    assert.equal(csv.split('"Engelsk"').length - 1, 2);
    assert.match(csv, /Viser til minst to kilder/);
    assert.doesNotMatch(assessmentCSV([sessions[2]]), /"Fag";/);
  } finally {
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else delete globalThis.localStorage;
  }
});
