import { el } from "./view.js";
import { criteriaList } from "./kafe-vurdering.js?v=kd44";
import { templates, templateKey, restoreTemplate, selectedRubric } from "./kafe-fag.js?v=kd44";

export function fillScale(select, value) {
  select.replaceChildren(...[0, 2, 3, 4, 5, 6].map(n =>
    new Option(n ? n + " nivåer" : "Kun notater", String(n))));
  select.value = String(value);
}

function suggestion(id) {
  try {
    const saved = restoreTemplate(id, JSON.parse(localStorage.getItem(templateKey(id))));
    if (saved) return selectedRubric(saved.template, "", saved.levels);
  } catch { /* The built-in suggestions also work without local storage. */ }
  return { subject: id === "egne" ? "" : templates[id].name, criteria: templates[id].criteria, levels: 4 };
}

// Use the same editor when preparing the assignment and when reviewing a recording.
// All changes stay in the form until the teacher confirms.
export function editRubric(initial, onSave) {
  const dialog = el("dialog", "rubric-dialog");
  dialog.setAttribute("aria-labelledby", "rubricHeading");
  dialog.innerHTML = `
    <form>
      <h2 id="rubricHeading"></h2>
      <p class="rubric-intro"></p>
      <label>Start med en mal<select name="preset" id="rubricPreset"></select></label>
      <div class="rubric-fields">
        <label>Fag eller tittel<input name="subject" id="rubricSubject" required maxlength="240" placeholder="F.eks. Naturfag"></label>
        <label>Lærer (valgfritt)<input name="teacher" id="rubricTeacher" maxlength="80" placeholder="Navn eller initialer"></label>
      </div>
      <label>Vurderingskriterier
        <textarea name="criteria" id="criteriaText" rows="7" placeholder="Skriv ett kriterium per linje"></textarea>
      </label>
      <div class="rubric-hint">
        <small>Endre forslagene eller skriv egne. Ett kriterium per linje.</small>
        <button type="button" class="subtle" name="clear">Tøm listen</button>
      </div>
      <label>Vurderingsskala<select name="scale" id="scale"></select></label>
      <p class="rubric-error" role="alert"></p>
      <div class="dialog-actions">
        <button type="button" name="cancel">Avbryt</button>
        <button class="primary" type="submit" id="saveRubric"></button>
      </div>
    </form>`;
  const form = dialog.querySelector("form");
  const { preset, subject, teacher, criteria, scale, clear, cancel } = form.elements;
  const error = dialog.querySelector(".rubric-error");
  dialog.querySelector("h2").textContent = initial ? "Rediger vurdering" : "Legg til vurdering";
  dialog.querySelector(".rubric-intro").textContent = initial
    ? "Endringene gjelder alle elevene i denne vurderingen."
    : "Du får egne kriterier, notater og tilbakemeldinger for hver elev. Andre vurderinger beholdes.";
  dialog.querySelector("#saveRubric").textContent = initial ? "Lagre endringer" : "Legg til vurdering";
  preset.add(new Option(initial ? "Behold gjeldende kriterier" : "Velg fag eller skriv egne kriterier", ""));
  for (const [id, item] of Object.entries(templates)) preset.add(new Option(item.name, id));
  teacher.value = initial?.teacher || "";
  const drafts = new Map();
  let key = "";
  function load(r) {
    subject.value = r.subject || "";
    criteria.value = r.criteria.join("\n");
    fillScale(scale, r.levels);
    error.textContent = "";
  }
  load(initial ? { ...initial, subject: initial.subject || "Generell vurdering" } : { criteria: [], levels: 4 });
  preset.onchange = () => {
    drafts.set(key, { subject: subject.value, criteria: criteria.value.split("\n"), levels: Number(scale.value) });
    key = preset.value;
    load(drafts.get(key) || suggestion(key));
    if (!subject.value) subject.focus();
  };
  clear.onclick = () => {
    criteria.focus();
    criteria.select();
    // Replacing the selection as an edit also lets Cmd/Ctrl+Z restore the text.
    if (!document.execCommand?.("delete")) criteria.value = "";
  };
  cancel.onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  form.onsubmit = e => {
    e.preventDefault();
    try {
      if (!subject.value.trim()) throw Error("Gi vurderingen et fag eller en tittel.");
      const value = { subject: subject.value.trim(), criteria: criteriaList(criteria.value), levels: Number(scale.value) };
      if (teacher.value.trim()) value.teacher = teacher.value.trim();
      if (onSave(value) !== false) dialog.close();
    } catch (e) {
      error.textContent = e.message;
      error.scrollIntoView({ block: "nearest" });
    }
  };
  (document.fullscreenElement || document.body).append(dialog);
  dialog.showModal();
}
