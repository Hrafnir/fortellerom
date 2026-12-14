import { el, icon } from "./view.js";
import { clock } from "./project.js";
import { downloadBlob } from "./kafe-film.js?v=kd38";
import {
  activeReview, addReview, assessmentCSV, changeCriteria, checkRubric, feedback, maxReviews,
  notesFor, reviewProgress, reviewsOf, rubricLabel,
} from "./kafe-vurdering.js?v=kd44";
import { editRubric } from "./kafe-nyvurdering.js?v=kd44";
import { encodeReview, importReview, readReview } from "./kafe-vurderingsfil.js?v=kd44";

const $ = id => document.getElementById(id);

export function exportRows(sessions, title) {
  downloadBlob(new Blob([assessmentCSV(sessions)], { type: "text/csv;charset=utf-8" }),
    "Lærervurdering - " + title.replace(/[\\/:*?"<>|]/g, "-") + ".csv");
}

function referenceCard(session, review, pupil, jump) {
  const box = $("referenceContent");
  const row = review.students.find(r => r.id === pupil.id);
  const status = el("div", "pane-title");
  status.append(el("strong", "", pupil.name), el("small", "", row.done ? "Ferdig vurdert" : "Pågår"));
  box.replaceChildren(status);
  if (review.criteria.length) {
    box.append(el("h3", "", "Kriterier"));
    for (const [index, name] of review.criteria.entries()) {
      const line = el("div", "reference-score");
      line.append(el("span", "", name));
      const score = row.scores[index];
      if (review.levels) line.append(el("strong", "", score == null ? "–" :
        score === 0 ? "Ikke observert" : score + " av " + review.levels));
      box.append(line);
    }
  }
  for (const [title, text] of [["Dette mestrer du", row.strengths], ["Videre arbeid", row.next]]) {
    if (text) box.append(el("h3", "", title), el("p", "", text));
  }
  const entries = notesFor(session, review).filter(n => pupil.id === n.person).sort((x, y) => x.t - y.t);
  if (entries.length) {
    box.append(el("h3", "", "Private notater"));
    for (const n of entries) {
      const go = el("button", "", clock(n.t));
      go.prepend(icon("play"));
      go.onclick = () => jump(n);
      go.title = "Gå til fem sekunder før observasjonen";
      const entry = el("div", "reference-note");
      entry.append(go, el("p", "", [n.category, n.text].filter(Boolean).join(" · ")));
      box.append(entry);
    }
  }
  if (!entries.length && !feedback(row) && !row.scores.some(n => n != null))
    box.append(el("p", "quiet", "Ingen vurdering registrert for denne eleven ennå."));
}

export function assessmentPanel(session, { save, jump, time, nextPupil, pause, signal }) {
  const root = session.assessment;
  let a = activeReview(root);
  let reference = reviewsOf(root).find(r => r !== a);
  let comparing = !!reference;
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
        ? root.reviews?.length ? "Vurderingen er ferdig" : "Bordet er vurdert"
        : "Marker ferdig";
    $("finishNext").disabled = !next && row.done;
    $("studentDone").checked = row.done;
    $("reviewProgress").textContent = reviewProgress(a);
    for (const b of $("trackList").children)
      b.classList.toggle("assessed", a.students.find((r) => r.id === b.dataset.id).done);
  }
  function notes() {
    const entries = notesFor(session, a);
    const visible = entries.filter(n => $("allNotes").checked || row.id === n.person)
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
        entries.splice(entries.indexOf(n), 1);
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
    notesFor(session, a).push({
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
  }
  const choose = $("activeAssessment"), other = $("referenceAssessment");
  const compare = $("compareAssessments");
  function compareView() {
    compare.setAttribute("aria-expanded", String(comparing));
    compare.textContent = comparing ? "Skjul sammenligning" : "Sammenlign";
    $("referencePane").hidden = !comparing;
    if (comparing) referenceCard(session, reference, person(row.id), jump);
    else $("referenceContent").replaceChildren();
  }
  function selectReview() {
    const all = reviewsOf(root);
    const option = r => new Option(rubricLabel(r), String(all.indexOf(r)));
    choose.replaceChildren(...all.map(option));
    choose.value = String(all.indexOf(a));
    choose.disabled = all.length === 1;
    choose.title = rubricLabel(a);
    other.replaceChildren(...all.filter(r => r !== a).map(option));
    other.value = String(all.indexOf(reference));
    other.disabled = all.length === 2;
    other.title = reference ? rubricLabel(reference) : "";
    compare.hidden = all.length === 1;
    $("addAssessment").disabled = all.length >= maxReviews;
    $("reviewFileInfo").textContent = "Filen for «" + rubricLabel(a) +
      "» inkluderer private notater og vurderinger av alle ved bordet. Kladder og video utelates.";
    $("reviewFileStatus").textContent = "";
    $("allNotes").checked = false;
    criteria();
    show(row?.id ?? root.focus);
  }
  function activate(review, added = false) {
    if (a !== review && (added || review === reference)) reference = a;
    if (added) {
      comparing = !!reference;
      tab("levels");
    }
    a = review;
    root.activeReview = reviewsOf(root).indexOf(a);
    selectReview();
    save();
  }
  choose.onchange = () => activate(reviewsOf(root)[Number(choose.value)]);
  other.onchange = () => {
    reference = reviewsOf(root)[Number(other.value)];
    other.title = rubricLabel(reference);
    compareView();
  };
  compare.onclick = () => {
    comparing = !comparing;
    compareView();
  };
  $("addAssessment").replaceChildren(icon("plus"), "Legg til vurdering");
  $("addAssessment").onclick = () => {
    pause();
    editRubric(null, rubric => activate(addReview(root, rubric), true));
  };
  $("editAssessment").replaceChildren(icon("pencil"));
  $("editAssessment").onclick = $("criteriaEdit").onclick = () => {
    pause();
    editRubric(a, rubric => {
      checkRubric(root, rubric, a);
      const { subject, teacher, levels, criteria: names } = rubric;
      if (a.levels !== levels || JSON.stringify(a.criteria) !== JSON.stringify(names)) {
        if (a.students.some(r => r.done || r.scores.some(v => v != null)) &&
          !confirm("Endre «" + rubricLabel(a) + "» for hele bordet? Elevene åpnes for ny vurdering i dette faget. Poeng for fjernede eller omdøpte kriterier og nivåer utenfor skalaen fjernes.")) return false;
        changeCriteria(a, names, levels);
      }
      a.subject = subject;
      if (teacher) a.teacher = teacher;
      else delete a.teacher;
      selectReview();
      save();
    });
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
  $("shareAssessment").open = false;
  const fileInput = $("reviewFile"), result = $("reviewFileStatus");
  $("saveReviewFile").onclick = async () => {
    const source = a;
    const filename = [session.title, rubricLabel(a)].join(" - ").replace(/[\\/:*?"<>|]/g, "-").slice(0, 120);
    try {
      const file = await encodeReview(session);
      if (signal.aborted || source !== a) return;
      downloadBlob(file, filename + ".kafevurdering");
      result.textContent = "Send filen via skolens delingsløsning til en kollega som har prosjektet.";
    } catch { result.textContent = "Kunne ikke lage vurderingsfilen. Prøv «Lagre prosjekt»."; }
  };
  $("openReviewFile").onclick = () => {
    pause();
    fileInput.click();
  };
  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    if (!file) return;
    fileInput.value = "";
    try {
      const incoming = await readReview(file, session);
      if (signal.aborted) return;
      const target = importReview(session, incoming, message => confirm(message));
      if (!target) return;
      activate(target, true);
      result.textContent = "Hentet «" + rubricLabel(target) + "».";
      choose.focus();
    } catch (e) {
      if (!signal.aborted) result.textContent = e.message;
    }
  };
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
    compareView();
  }
  selectReview();
  return { show, showTime, newNote() { tab("observe"); note.focus(); } };
}
