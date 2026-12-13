import { el, icon } from "./view.js";
import { clock } from "./project.js";
import { downloadBlob } from "./kafe-film.js?v=kd38";
import { assessmentCSV, changeCriteria, criteriaList, feedback, progressText } from "./kafe-vurdering.js?v=fag1";

const $ = id => document.getElementById(id);

export function exportRows(sessions, title) {
  downloadBlob(new Blob([assessmentCSV(sessions)], { type: "text/csv;charset=utf-8" }),
    "Lærervurdering - " + title.replace(/[\\/:*?"<>|]/g, "-") + ".csv");
}

export function fillScale(select, value) {
  select.replaceChildren(...[0, 2, 3, 4, 5, 6].map(n =>
    new Option(n ? n + " nivåer" : "Kun notater", String(n))));
  select.value = String(value);
}

export function assessmentPanel(session, { save, jump, time, nextPupil }) {
  const a = session.assessment;
  $("assessmentSubject").textContent = a.subject || "";
  $("assessmentSubject").hidden = !a.subject;
  const note = $("note"), category = $("noteCategory");
  const person = id => session.people.find(p => p.id === id);
  let row, lastSecond;
  function tab(name) {
    for (const id of ["observe", "levels", "feedback"]) {
      $(id + "Tab").setAttribute("aria-pressed", String(name === id));
      $(id + "View").hidden = name !== id;
    }
  }
  for (const id of ["observe", "levels", "feedback"])
    $(id + "Tab").onclick = () => tab(id);
  tab("observe");

  function showTime() {
    const at = row.draft?.t ?? time();
    if (lastSecond === Math.floor(at)) return;
    lastSecond = Math.floor(at);
    $("noteTarget").textContent = person(row.id).name + " · " + clock(at);
  }
  const nextRow = () => {
    const i = a.students.indexOf(row);
    return [...a.students.slice(i + 1), ...a.students.slice(0, i)].find((r) => !r.done);
  };
  function progress() {
    const next = nextRow();
    $("finishNext").textContent = next
      ? (row.done ? "Neste · " : "Ferdig → ") + person(next.id).name
      : row.done
        ? "Bordet er vurdert"
        : "Marker ferdig";
    $("finishNext").disabled = !next && row.done;
    $("studentDone").checked = row.done;
    $("reviewProgress").textContent = progressText(session);
    for (const b of $("trackList").children)
      b.classList.toggle("assessed", a.students.find((r) => r.id === b.dataset.id).done);
  }
  function notes() {
    const visible = session.notes.filter(n => $("allNotes").checked || row.id === n.person)
      .sort((x, y) => x.t - y.t);
    const list = $("notes"), markers = $("noteMarkers");
    list.replaceChildren();
    markers.replaceChildren();
    if (!visible.length) list.append(el("p", "quiet", "Ingen notater ennå."));
    for (const n of visible) {
      const item = el("div", "note-row");
      const title = clock(n.t) + " · " + person(n.person).name;
      const go = el("button", "subtle", title);
      go.prepend(icon("play"));
      go.title = "Gå til fem sekunder før observasjonen";
      go.onclick = () => jump(n);
      const marker = el("button", n.bookmark ? "pin marked" : "pin");
      marker.title = title + " · " + n.text;
      marker.setAttribute("aria-label", marker.title);
      marker.style.left = (n.t / Math.max(session.duration, 0.01)) * 100 + "%";
      marker.onclick = go.onclick;
      markers.append(marker);
      const remove = el("button", "subtle icon");
      remove.append(icon("trash"));
      remove.setAttribute("aria-label", "Slett " + title);
      remove.onclick = () => {
        if (!confirm("Slette dette notatet eller bokmerket?")) return;
        session.notes.splice(session.notes.indexOf(n), 1);
        notes();
        save();
      };
      const edit = el("button", "subtle icon");
      edit.append(icon("pencil"));
      edit.setAttribute("aria-label", "Rediger " + title);
      edit.onclick = () => {
        const field = el("textarea");
        field.maxLength = 4000;
        field.value = n.text;
        field.setAttribute("aria-label", "Notat ved " + title);
        const ok = el("button", "", "Lagre"), cancel = el("button", "", "Avbryt");
        ok.onclick = () => {
          if (!field.value.trim()) return field.focus();
          n.text = field.value.trim();
          notes();
          save();
        };
        cancel.onclick = notes;
        item.replaceChildren(field, ok, cancel);
        field.focus();
      };
      item.append(go, edit, remove);
      if (n.category) item.append(el("small", "", n.category));
      item.append(el("p", "", n.text));
      list.append(item);
    }
  }
  $("allNotes").checked = false;
  $("allNotes").onchange = notes;
  function add(bookmark) {
    const text = bookmark ? "Bokmerke" : note.value.trim();
    if (!text) return note.focus();
    session.notes.push({
      t: bookmark ? time() : row.draft?.t ?? time(),
      person: row.id, text,
      ...(bookmark && { bookmark: true }),
      ...(!bookmark && category.value && { category: category.value }),
    });
    if (!bookmark) {
      delete row.draft;
      note.value = "";
      showTime();
    }
    notes();
    save();
  }
  note.oninput = () => {
    if (note.value.trim()) row.draft = { t: row.draft?.t ?? time(), text: note.value };
    else delete row.draft;
    showTime();
    save();
  };
  category.onchange = () => {
    if (category.value) row.category = category.value;
    else delete row.category;
    save();
  };
  $("bookmarkNow").onclick = () => add(true);
  $("noteForm").onsubmit = e => {
    e.preventDefault();
    add(false);
  };

  function ratings() {
    const box = $("ratings");
    box.replaceChildren();
    if (!a.criteria.length) box.append(el("p", "quiet", "Velg «Endre kriterier og skala» for å legge til kriterier."));
    for (const [index, name] of a.criteria.entries()) {
      const group = el("fieldset");
      group.append(el("legend", "", name));
      for (let level = 1; level <= a.levels + 1; level++) {
        const value = level > a.levels ? 0 : level;
        const button = el("button", "", value ? String(value) : "Ikke observert");
        button.setAttribute("aria-pressed", String(row.scores[index] === value));
        button.onclick = () => {
          row.scores[index] = row.scores[index] === value ? null : value;
          for (const b of group.querySelectorAll("button"))
            b.setAttribute("aria-pressed", String(b === button && row.scores[index] !== null));
          save();
        };
        if (a.levels) group.append(button);
      }
      const write = el("button", "icon", "");
      write.append(icon("pencil"));
      write.title = "Skriv notat om " + name;
      write.setAttribute("aria-label", write.title);
      write.onclick = () => {
        tab("observe");
        category.value = name;
        category.onchange();
        note.focus();
      };
      group.append(write);
      box.append(group);
    }
  }
  function criteria() {
    category.replaceChildren(new Option("Generelt notat", ""),
      ...a.criteria.map(c => new Option(c, c)));
    category.hidden = !a.criteria.length;
    category.value = row?.category || "";
    $("criteriaText").value = a.criteria.join("\n");
    fillScale($("scale"), a.levels);
    $("criteriaEdit").open = false;
    $("criteriaError").textContent = "";
  }
  $("criteriaForm").onsubmit = event => {
    event.preventDefault();
    try {
      const names = criteriaList($("criteriaText").value);
      const levels = Number($("scale").value);
      if (a.levels === levels && JSON.stringify(a.criteria) === JSON.stringify(names))
        return criteria();
      if (a.students.some(r => r.done || r.scores.some(v => v != null)) &&
        !confirm("Endre for hele bordet? Elevene åpnes for ny vurdering. Poeng for fjernede eller omdøpte kriterier og nivåer utenfor skalaen fjernes.")) return;
      changeCriteria(a, names, levels);
      criteria();
      show(row.id);
      save();
    } catch (e) {
      $("criteriaError").textContent = e.message;
    }
  };
  for (const [field, key] of [["strengths", "strengths"], ["nextStep", "next"]]) {
    $(field).oninput = () => {
      row[key] = $(field).value;
      $("copyFeedback").disabled = !feedback(row);
      $("copyResult").textContent = "";
      save();
    };
  }
  $("copyFeedback").onclick = async () => {
    const source = row;
    try {
      await navigator.clipboard.writeText(feedback(source));
      if (source === row) $("copyResult").textContent = "Tilbakemeldingen er kopiert.";
    } catch {
      if (source === row) $("copyResult").textContent = "Marker teksten og kopier den manuelt.";
    }
  };
  function phrases(id, field, options) {
    const select = $(id),
      target = $(field);
    select.replaceChildren(
      new Option("Velg en formulering …", ""),
      ...options.map((s) => new Option(s, s)),
    );
    select.onchange = () => {
      if (!select.value) return;
      const next = [target.value.trimEnd(), select.value].filter(Boolean).join("\n");
      select.value = "";
      if (next.length > target.maxLength) {
        $("copyResult").textContent = "Teksten er for lang. Kort den ned før du legger til mer.";
        return;
      }
      target.value = next;
      target.oninput();
      target.focus();
      target.setSelectionRange(next.length, next.length);
    };
  }
  phrases("positiveChoice", "strengths", [
    "Du forklarer hvordan du tenker, og gjør det lett å følge resonnementet ditt.",
    "Du bygger videre på det en medelev sier og tilfører et nytt perspektiv.",
    "Du bruker fagbegreper presist når du forklarer eksemplene dine.",
    "Du bruker tavlen til å vise sammenhenger som er viktige for forklaringen.",
  ]);
  phrases("nextChoice", "nextStep", [
    "Vis med et konkret eksempel hvorfor du mener dette.",
    "Spør en medelev hvordan de kom fram til svaret, og sammenlign løsningene deres.",
    "Forklar med egne ord hva fagbegrepene betyr.",
    "Bruk tavlen til å vise ett steg om gangen, og forklar hvorfor hvert steg er nødvendig.",
  ]);
  $("finishNext").onclick = () => {
    const next = nextRow();
    row.done = true;
    progress();
    save();
    if (next) {
      nextPupil(next.id);
      tab("observe");
    }
  };
  $("studentDone").onchange = () => {
    row.done = $("studentDone").checked;
    progress();
    save();
  };
  $("exportGrades").onclick = () => exportRows([session], session.title);
  function show(id) {
    row = a.students.find(r => r.id === id);
    lastSecond = undefined;
    note.value = row.draft?.text || "";
    category.value = row.category || "";
    $("strengths").value = row.strengths;
    $("nextStep").value = row.next;
    $("copyFeedback").disabled = !feedback(row);
    $("copyResult").textContent = "";
    ratings();
    progress();
    notes();
    showTime();
  }
  criteria();
  show(a.focus);
  return { show, showTime, newNote() { tab("observe"); note.focus(); } };
}
