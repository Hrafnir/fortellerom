import { el, icon } from "./view.js";
import { fillScale } from "./kafe-vurderingspanel.js?v=kd30";
import {
  makeTemplate, restoreTemplate, savedTemplate, selectedRubric, subjects,
  subjectIds, templateKey, templates, visibleSections,
} from "./kafe-fag.js?v=fag1";

const $ = id => document.getElementById(id);

export function setupRubric() {
  const subject = $("subject"), extra = $("planCriteria"), scale = $("planScale");
  const notice = $("criteriaNotice"), count = $("criteriaCount");
  const drafts = new Map();
  let current;

  for (const [id, preset] of Object.entries(templates))
    subject.add(new Option(preset.name, id));

  function rubric() {
    return selectedRubric(current.template, extra.value, Number(scale.value));
  }

  function changed() {
    notice.textContent = "";
    $("stepIssue").textContent = "";
    try {
      count.textContent = rubric().subject + " · " + rubric().criteria.length + " valgt";
    } catch (e) {
      count.textContent = "Sjekk valgene";
      notice.textContent = e.message;
    }
  }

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
      ? "Tre felles kriterier og to fra hvert valgt fag er forhåndsvalgt. Du kan endre utvalget og bruke blyanten til å tilpasse teksten."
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
    choose(subject.value);
    $("gradeSettings").open = ["tverrfaglig", "egne"].includes(subject.value);
  };
  extra.oninput = scale.onchange = changed;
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
  rubric.exportPlan = () => ({id:subject.value,...savedTemplate(current.template,extra.value,Number(scale.value))});
  rubric.applyPlan = data => {
    const imported=restoreTemplate(data.id,data);
    if(!imported)throw Error("Kriteriene i oppgavemalen kunne ikke leses.");
    drafts.clear();current=null;extra.value="";subject.value=data.id;
    drafts.set(data.id,imported);choose(data.id);$("gradeSettings").open=false;
  };
  return rubric;
}
