import { el, icon } from "./view.js";
import { editRubric, fillScale } from "./kafe-nyvurdering.js?v=kd44";
import { checkRubric, maxReviews, rubricLabel } from "./kafe-vurdering.js?v=kd44";
import {
  makeTemplate, restoreTemplate, savedTemplate, selectedRubric, subjects,
  subjectIds, subjectName, templateKey, templates, visibleSections,
} from "./kafe-fag.js?v=kd44";

const $ = id => document.getElementById(id);

export function setupRubric() {
  const subject = $("subject"), extra = $("planCriteria"), scale = $("planScale");
  const notice = $("criteriaNotice"), count = $("criteriaCount");
  const teacher = $("planTeacher"), add = $("addReview"), rows = $("reviewRows");
  const drafts = new Map();
  let current, reviews = [];

  for (const [id, preset] of Object.entries(templates))
    subject.add(new Option(preset.name, id));

  function withReviews(main) {
    const name = teacher.value.trim();
    if (name) main.teacher = name;
    if (reviews.length) main.reviews = reviews;
    checkRubric(main, main, main);
    return main;
  }

  function rubric() {
    return withReviews(selectedRubric(current.template, extra.value, Number(scale.value)));
  }

  function changed() {
    notice.textContent = "";
    $("stepIssue").textContent = "";
    try {
      const main = rubric();
      count.textContent = rubricLabel(main) + " · " + main.criteria.length + " valgt";
    } catch (e) {
      count.textContent = "Sjekk valgene";
      notice.textContent = e.message;
      $("gradeSettings").open = true;
    }
  }

  function editReview(index) {
    editRubric(reviews[index] ?? null, review => {
      const main = { subject: subjectName(current.template), teacher: teacher.value.trim(), reviews };
      checkRubric(main, review, reviews[index]);
      const editing = !!reviews[index];
      reviews = reviews.slice();
      reviews[index] = review;
      renderReviews();
      changed();
      if (editing || add.disabled) queueMicrotask(() => rows.children[index].querySelector("button").focus());
    });
  }

  function renderReviews() {
    add.disabled = reviews.length >= maxReviews - 1;
    rows.replaceChildren(...reviews.map((review, index) => {
      const row = el("div", "review-row");
      const label = rubricLabel(review);
      const info = el("div"), n = review.criteria.length;
      const scale = review.levels ? review.levels + " nivåer" : "Kun notater";
      info.append(el("strong", "", label),
        el("small", "", n + (n === 1 ? " kriterium" : " kriterier") + " · " + scale));
      const actions = el("div", "actions");
      const edit = el("button", "", "Endre"), remove = el("button", "subtle", "Fjern");
      edit.type = remove.type = "button";
      edit.setAttribute("aria-label", "Endre vurdering · " + label);
      edit.setAttribute("aria-haspopup", "dialog");
      edit.onclick = () => editReview(index);
      remove.setAttribute("aria-label", "Fjern vurdering · " + label);
      remove.onclick = () => {
        if (!confirm("Fjerne vurderingen «" + label + "» fra oppgaven?")) return;
        reviews = reviews.filter(r => r !== review);
        renderReviews();
        changed();
        add.focus();
      };
      actions.append(edit, remove);
      row.append(info, actions);
      return row;
    }));
  }
  add.prepend(icon("plus"));
  add.onclick = () => editReview(reviews.length);

  function suggestion(row) {
    const item = el("div", "criterion");
    const label = el("label"), check = el("input"), text = el("span", "", row.text);
    check.type = "checkbox";
    check.checked = row.selected;
    check.onchange = () => {
      row.selected = check.checked;
      changed();
    };
    label.append(check, text);
    const edit = el("button", "subtle");
    edit.type = "button";
    edit.append(icon("pencil"));
    edit.title = "Endre kriterium";
    const updateLabel = () => edit.setAttribute("aria-label", "Endre kriterium · " + row.text);
    updateLabel();
    edit.onclick = () => {
      const input = el("input");
      input.type = "text";
      input.value = row.text;
      input.maxLength = 160;
      input.setAttribute("aria-label", "Kriterium");
      item.replaceChildren(input);
      let cancelled = false;
      input.onblur = () => {
        if (!cancelled && input.value.trim() && input.value.trim() !== row.text) {
          row.text = text.textContent = input.value.trim();
          row.selected = check.checked = true;
          updateLabel();
          changed();
        }
        item.replaceChildren(label, edit);
      };
      input.onkeydown = e => {
        if (e.isComposing || !["Enter", "Escape"].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        cancelled = e.key === "Escape";
        input.blur();
        edit.focus();
      };
      input.focus();
      input.select();
    };
    item.append(label, edit);
    return item;
  }

  function suggestions() {
    const template = current.template;
    const mix = template.id === "tverrfaglig";
    $("subjectMix").hidden = !mix;
    for (const check of $("mixOptions").querySelectorAll("input"))
      check.checked = template.included.includes(check.value);
    const groups = visibleSections(template);
    $("criteriaHelp").hidden = !groups.length;
    $("criteriaHelp").textContent = mix
      ? "Fagene her får én samlet vurdering med tre felles kriterier og to forslag per fag. Bruk «Legg til vurdering» for å vurdere fag hver for seg."
      : "Velg hva du vil lytte etter. Bruk blyanten for å endre et forslag.";
    $("suggestions").hidden = !groups.length;
    $("suggestions").replaceChildren(...groups.map(id => {
      const group = el("fieldset");
      const title = id === "mine" ? "Mine lagrede kriterier"
        : id === "tverrfaglig" ? "På tvers av fag" : templates[id].name;
      const items = el("div", "criterion-grid");
      items.append(...template.sections[id].map(suggestion));
      group.append(el("legend", "", title), items);
      return group;
    }));
    changed();
  }

  for (const id of subjectIds) {
    const label = el("label"), check = el("input");
    check.type = "checkbox";
    check.value = id;
    check.onchange = () => {
      current.template.included = Array.from($("mixOptions").querySelectorAll("input:checked"), input => input.value);
      suggestions();
    };
    label.append(check, subjects[id].name);
    $("mixOptions").append(label);
  }

  function choose(id) {
    if (current) current.levels = Number(scale.value);
    if (!drafts.has(id)) {
      let saved;
      try { saved = restoreTemplate(id, JSON.parse(localStorage.getItem(templateKey(id)))); } catch {}
      drafts.set(id, saved ? { ...saved, saved: true } : {
        template: makeTemplate(id), levels: current?.levels ?? 4,
      });
    }
    current = drafts.get(id);
    fillScale(scale, current.levels);
    suggestions();
    if (current.saved && !notice.textContent) notice.textContent = "Din mal er i bruk.";
  }

  subject.onchange = () => {
    $("gradeSettings").open = ["tverrfaglig", "egne"].includes(subject.value);
    choose(subject.value);
  };
  extra.oninput = teacher.oninput = scale.onchange = changed;
  $("saveCriteria").onclick = () => {
    try {
      const data = savedTemplate(current.template, extra.value, Number(scale.value));
      localStorage.setItem(templateKey(subject.value), JSON.stringify(data));
      current.saved = true;
      notice.textContent = "Malen er lagret for «" + templates[subject.value].name + "».";
    } catch (e) {
      notice.textContent = e.name === "Error" ? e.message : "Nettleseren kunne ikke lagre malen. Du kan fortsatt bruke kriteriene.";
    }
  };
  $("resetCriteria").onclick = () => {
    const id = subject.value;
    if (!confirm("Tilbakestille malen for «" + templates[id].name +
      "»? Endringer i forslagene og den lagrede malen fjernes. Teksten i «Egne kriterier» beholdes.")) return;
    try { localStorage.removeItem(templateKey(id)); } catch {
      notice.textContent = "Nettleseren kunne ikke fjerne malen.";
      return;
    }
    drafts.delete(id);
    current = null;
    choose(id);
    if (!notice.textContent) notice.textContent = "Malen er tilbakestilt.";
  };

  subject.value = "generell";
  choose(subject.value);
  rubric.exportPlan = () => withReviews({
    id: subject.value, ...savedTemplate(current.template, extra.value, Number(scale.value)),
  });
  rubric.applyPlan = data => {
    const imported = restoreTemplate(data.id, data);
    if (!imported) throw Error("Kriteriene i oppgavemalen kunne ikke leses.");
    const main = { subject: subjectName(imported.template), teacher: data.teacher, reviews: [] };
    for (const review of data.reviews ?? []) {
      checkRubric(main, review);
      main.reviews.push(review);
    }
    drafts.clear();
    current = null;
    extra.value = "";
    teacher.value = data.teacher ?? "";
    reviews = main.reviews;
    renderReviews();
    subject.value = data.id;
    drafts.set(data.id, imported);
    choose(data.id);
    $("gradeSettings").open = false;
  };
  return rubric;
}
