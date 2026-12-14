import { extractHtmlProject } from "./kafe-htmlfil.js?v=kd41";
import {
  activeReview, newAssessment, planFor, progressText, reviewsOf, rubricLabel,
} from "./kafe-vurdering.js?v=kd44";
import { exportRows } from "./kafe-vurderingspanel.js?v=kd44";
import { el, icon } from "./view.js";
import { clock } from "./project.js";
import { indexRecordings } from "./kafe-bordoversikt.js?v=kd44";
import { openClassZip } from "./kafe-zip.js?v=bord1";
import {
  collectTracks, collectionKey, sourceMetadata, addPreviousTracks,
} from "./kafe-samle.js?v=kd44";
import {
  decodeSession, listSessions, restore, storeImported,
} from "./kafe-store.js?v=kd44";

const $ = (id) => document.getElementById(id);
const person = (item) => item.session.people[0];
const uid = (item) => person(item).id;
const stamp = (time) => new Date(time).toLocaleTimeString("nb-NO", {
  hour: "2-digit", minute: "2-digit", second: "2-digit",
});
const day = (time) => new Date(time).toLocaleDateString("nb-NO", {
  day: "numeric", month: "short", year: "numeric",
});
const count = (desk) => desk.rounds.reduce((n, r) => n + r.tracks.length, 0);
const sum = (rows, key) => rows.reduce((n, row) => n + row[key], 0);

function roundStatus(table, round, saved) {
  // Count planned reviews before the first visit. An opened project owns its
  // own criteria and can have more (or fewer) reviews than the class plan.
  const setup = saved?.assessment || planFor(round.tracks[0].session) || {};
  const parts = reviewsOf(setup).map((rubric, index) => {
    const students = saved ? rubric.students : [];
    const remaining = round.tracks.filter(t => !students.some(r => r.id === uid(t) && r.done));
    return {
      rubric, index, remaining, pending: students.find(r => !r.done),
      done: round.tracks.length - remaining.length,
    };
  });
  return {
    table, round, saved, parts,
    total: round.tracks.length * parts.length,
    done: sum(parts, "done"),
  };
}

// Follow the teacher to the next table only when both projects identify
// exactly one matching review. Never copy a rubric, a score or a note.
function teacherMatch(previous) {
  const { subject, teacher } = activeReview(previous);
  const matches = r => r.subject === subject && r.teacher === teacher;
  if (subject && reviewsOf(previous).filter(matches).length === 1) return matches;
}

async function dropped(entry) {
  if (entry.isFile) return [await new Promise((ok, fail) => entry.file(ok, fail))];
  const reader = entry.createReader(), all = [];
  for (;;) {
    const batch = await new Promise((ok, fail) => reader.readEntries(ok, fail));
    if (!batch.length) return all;
    for (const child of batch) all.push(...await dropped(child));
  }
}

async function unpack(files) {
  const recordings = [], warnings = [];
  for (const file of files) {
    if (file.name.startsWith("._") || file.webkitRelativePath?.includes("__MACOSX/")) continue;
    if (/\.(?:kafe|kafeprosjekt)$/i.test(file.name)) recordings.push(file);
    if (/\.html$/i.test(file.name) && (!file.webkitRelativePath || /kaf[eé](?:dialog|prosjekt)/i.test(file.name))) {
      try {
        recordings.push(await extractHtmlProject(file));
      } catch (e) {
        warnings.push(file.name + " – " + e.message);
      }
    }
    if (/\.zip$/i.test(file.name)) {
      try {
        const archive = await openClassZip(file);
        recordings.push(...archive.files);
        warnings.push(...archive.warnings);
      } catch (e) {
        warnings.push(file.name + " – " + e.message);
      }
    }
  }
  if (!recordings.length)
    throw Error(warnings.join(" ") || "Fant ingen opptak. Velg en ZIP-fil, et elevopptak eller en prosjektfil (.kafeprosjekt eller .html).");
  return { recordings, warnings };
}

async function verified(item) {
  if (!item.file) return item.session; // A previously verified, saved project.
  try {
    const s = await decodeSession(item.file);
    if (s.group !== item.session.group || s.sharedStart !== item.session.sharedStart ||
        s.people.length !== item.session.people.length ||
        s.people.some((p, i) => p.id !== item.session.people[i].id))
      throw Error("Filen er endret. Velg den på nytt.");
    return s;
  } catch (e) {
    throw Error(item.file.name + " – " + e.message);
  }
}

export function setupRecordingBrowser(review) {
  // A teacher card is a suggestion only. Never combine files by their names.
  function requestedDesk() {
    const route = /^#samle\/([A-Z2-9]{4})(?:\/(10|[1-9]))?$/.exec(location.hash);
    return route && { classCode: route[1], number: Number(route[2]) || null };
  }
  let target = requestedDesk();
  let files = [], tables = [], desk, attempt, busy = false, previewUrl, returnTo, matchTeacher;
  const selected = new Map(), currentRound = new Map(), temporary = new Map();
  const previewUrls = new Set();
  const workspace = $("deskWorkspace"), detail = $("deskDetail"),
    drop = $("fileDrop"), picker = $("individualFiles"), directory = $("directory");
  const choose = $("openSelected");
  const picked = () => attempt.tracks.filter((t) => selected.get(attempt.key).has(uid(t)));
  const progress = (text) => {
    $("importProgress").textContent = text;
    $("importProgress").hidden = !text;
  };
  const notice = (texts) => {
    const box = $("importIssues");
    box.replaceChildren(...texts.map((t) => el("p", "", t)));
    box.hidden = !texts.length;
  };
  async function run(fn) {
    if (busy) return;
    busy = true;
    const regions = [workspace, drop, $("overviewGrades"), $("fileActions"), $("readyProjects"), $("savedProjects")];
    for (const region of regions) region.inert = true;
    try {
      return await fn();
    } catch (e) {
      notice([e.message || "Kunne ikke lese filene. Velg dem på nytt."]);
      $("importIssues").scrollIntoView({ block: "nearest" });
    } finally {
      progress("");
      for (const region of regions) region.inert = false;
      busy = false;
    }
  }

  function initial() {
    $("browserTitle").textContent = target?.number
      ? "Åpne opptak fra bord " + target.number : "Åpne opptak eller prosjekt";
    $("browserSubtitle").textContent = target
      ? "Klasse " + target.classCode + " · Velg hele klassen eller marker filene fra " +
        (target.number ? "bord " + target.number : "ett bord") + "."
      : "Fortsett i et lærerprosjekt, eller samle opptak fra ett eller flere bord.";
    $("dropHelp").textContent = target?.number
      ? "Du kan også velge filene som starter med Bord-" +
        String(target.number).padStart(2, "0") + "-opptak."
      : "Velg en prosjektfil (.kafeprosjekt eller .html) eller flere elevfiler (.kafe) samtidig.";
    $("fileActions").hidden = workspace.hidden = $("readyProjects").hidden = true;
    drop.hidden = false;
    document.title = "Åpne nedlastet økt · Kafédialog";
  }
  function reset(request = null) {
    clearSync();
    files = [];
    $("checkResult").hidden = $("overviewGrades").hidden = true;
    tables = [];
    target = request;
    desk = attempt = returnTo = null;
    selected.clear();
    currentRound.clear();
    for (const id of ["deskList", "attempts", "recordings", "readyProjects", "previousTracks"])
      $(id).replaceChildren();
    if (!target) history.replaceState(null, "", "#samle");
    notice([]);
    initial();
    $("collect").focus();
  }
  window.addEventListener("hashchange", () => {
    if (busy || $("home").hidden || !location.hash.startsWith("#samle")) return;
    const request = requestedDesk();
    const match = request && tables.find((table) =>
      table.classCode === request.classCode && (!request.number || request.number === table.number));
    if (match) {
      target = null;
      showDesk(match);
    } else if (request) {
      reset(request);
    }
  });
  function input(control) {
    control.onchange = () => {
      const inputFiles = [...control.files];
      control.value = "";
      if (inputFiles.length) run(() => load(inputFiles));
    };
  }
  input(picker);
  input(directory);
  input($("projectFile"));
  $("openProject").onclick = () => $("projectFile").click();
  $("openProject").prepend(icon("file"));
  $("collect").prepend(icon("file"));
  $("collect").onclick = $("addFiles").onclick = () => picker.click();
  $("chooseDirectory").prepend(icon("folder"));
  $("chooseDirectory").hidden = !("webkitdirectory" in directory);
  $("chooseDirectory").onclick = () => directory.click();
  $("changeFolder").onclick = () => reset();
  $("addFiles").prepend(icon("plus"));
  const browser = $("deskBrowser");
  browser.ondragover = (e) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    browser.classList.add("dragging");
    e.dataTransfer.dropEffect = "copy";
  };
  browser.ondragleave = (e) => {
    if (!browser.contains(e.relatedTarget)) browser.classList.remove("dragging");
  };
  browser.ondrop = (e) => {
    e.preventDefault();
    browser.classList.remove("dragging");
    const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
    const plain = [...e.dataTransfer.files];
    run(async () => {
      progress("Leser filene …");
      await load(entries.length ? (await Promise.all(entries.map(dropped))).flat() : plain);
    });
  };

  async function load(inputFiles) {
    progress("Finner bord og leser opptaksinformasjon …");
    const batch = await unpack(inputFiles);
    const next = [...files, ...batch.recordings];
    const result = await indexRecordings(next);
    const problems = [...batch.warnings, ...result.warnings];
    if (!result.tables.length && !result.projects.length) {
      notice(problems.length ? problems : ["Fant ingen lesbare opptak."]);
      return;
    }
    // A late file joins the selection only if every earlier track was
    // selected. Keep deliberate exclusions and ask again for ambiguous takes.
    for (const table of tables) {
      for (const r of table.rounds) {
        const ids = selected.get(r.key);
        if (ids && r.tracks.every((t) => ids.has(uid(t)))) selected.delete(r.key);
      }
    }
    files = next;
    $("checkResult").hidden = true;
    tables = result.tables;
    drop.hidden = true;
    $("fileActions").hidden = false;
    const total = tables.reduce((n, table) => n + count(table), 0);
    const classes = [...new Set(tables.map((t) => t.classCode))];
    const singleClass = classes.length === 1 && classes[0];
    const title = singleClass ? "Klasse " + singleClass : tables.length ? "Bordoversikt" : "Lagrede økter";
    $("browserTitle").textContent = title;
    document.title = title + " · Kafédialog";
    $("browserSubtitle").textContent = tables.length
      ? total + " opptak fordelt på " + tables.length + " bord"
      : "Velg økten du vil åpne.";
    const match = target && tables.find((t) => t.classCode === target.classCode &&
      (!target.number || t.number === target.number));
    if (target && tables.length && !match)
      problems.unshift("Fant ingen filer fra " +
        (target.number ? "bord " + target.number + " i " : "") + "klasse " + target.classCode +
        ". Velg et annet bord eller legg til flere filer.");
    notice(problems);
    const previous = desk && tables.find((t) => t.key === desk.key);
    workspace.hidden = !tables.length;
    $("verifyFiles").hidden = !tables.length;
    const focusDesk = match || previous || (target ? null : tables[0]);
    if (match) target = null;
    showDesk(focusDesk);
    showProjects(result.projects);
    await updateReviews();
    $("browserTitle").scrollIntoView({ block: "nearest" });
    if (!tables.length && result.projects.length === 1 && !problems.length)
      return openProject(result.projects[0]);
  }

  function showProjects(projects) {
    const box = $("readyProjects");
    box.hidden = !projects.length;
    box.replaceChildren(el("h2", "", "Øktfiler"));
    for (const item of projects) {
      const row = el("div", "library-row"), info = el("div");
      const open = el("button", "", "Åpne øktfil");
      info.append(el("strong", "", item.session.title),
        el("p", "", item.file.name + " · " + clock(item.session.duration)));
      open.onclick = () => run(() => openProject(item));
      row.append(info, open);
      box.append(row);
    }
  }
  async function openProject(item) {
    progress("Kontrollerer øktfilen …");
    const project = await verified(item);
    let saved = true;
    try { await storeImported(project); } catch { saved = false; }
    review(project, saved, project.project ? "Prosjektet er åpnet som en egen kopi. Lagre en ny prosjektfil når du er ferdig." : "");
    return true;
  }

  function showDesk(next) {
    if (desk?.key !== next?.key) matchTeacher = null;
    desk = next;
    const list = $("deskList");
    list.replaceChildren();
    let previousClass, lastNumber = 0;
    const several = new Set(tables.map((t) => t.classCode)).size > 1;
    for (const table of tables) {
      if (previousClass !== table.classCode) {
        previousClass = table.classCode;
        lastNumber = 0;
        if (several) list.append(el("strong", "class-divider",
          previousClass ? "Klasse " + previousClass : "Lokale opptak"));
      }
      // Only show gaps inside a known class. An import of just board 8
      // carries no information about recordings at the other seven tables.
      if (previousClass && lastNumber && table.number > lastNumber + 1) {
        for (let n = lastNumber + 1; n < table.number; n++) {
          const gap = el("div", "desk-choice empty-desk");
          gap.append(el("span", "", "Bord " + n), el("small", "", "Ingen filer"));
          list.append(gap);
        }
      }
      lastNumber = table.number;
      const button = el("button", "desk-choice");
      button.dataset.table = table.number || "";
      button.setAttribute("aria-pressed", String(table === desk));
      button.append(el("span", "", table.label), el("small", "", table.progress ||
        (table.rounds.length > 1 ? table.rounds.length + " runder" : count(table) + " opptak")));
      button.onclick = () => {
        target = null;
        showDesk(table);
        list.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
        if (matchMedia("(max-width: 740px)").matches)
          detail.scrollIntoView({ block: "nearest" });
      };
      list.append(button);
    }
    $("trackOptions").hidden = !desk;
    $("attempts").hidden = true;
    clearSync();
    if (!desk) {
      attempt = null;
      $("deskTitle").textContent = "Velg bord";
      $("roundStamp").textContent = "";
      $("roundHelp").textContent = "Velg et bord i oversikten for å se opptakene.";
      return;
    }
    showRound(desk.rounds.find((r) => r.key === currentRound.get(desk.key)) || desk.rounds[0]);
  }

  function showRound(round) {
    attempt = round;
    currentRound.set(desk.key, round.key);
    const { tracks, expected } = round;
    $("deskTitle").textContent = desk.label;
    $("roundStamp").textContent = day(round.created) + " · " + stamp(round.created);
    const attempts = $("attempts");
    attempts.hidden = desk.rounds.length === 1;
    attempts.replaceChildren();
    if (!attempts.hidden) {
      attempts.append(el("strong", "", "Velg runde"));
      const choices = el("div", "attempt-list");
      for (const [i, r] of desk.rounds.entries()) {
        const btn = el("button", "attempt");
        btn.setAttribute("aria-pressed", String(round === r));
        btn.append(el("span", "", "Runde " + (desk.rounds.length - i)),
          el("small", "", stamp(r.created) + " · " + clock(Math.max(...r.tracks.map((t) => t.session.duration)))));
        btn.title = r.tracks.map((t) => person(t).name).join(", ");
        btn.onclick = () => {
          showRound(r);
          attempts.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
        };
        choices.append(btn);
      }
      attempts.append(choices);
    }
    const ambiguous = tracks.length > (expected || 4) ||
      (!round.shared && desk.classCode && tracks.length > 1 &&
        !tracks.every((t) => Number.isFinite(person(t).syncAt)) &&
        Math.max(...tracks.map((t) => t.session.created)) >
          Math.min(...tracks.map((t) => t.session.created + t.session.duration * 1000))) ||
      new Set(tracks.map((t) => person(t).name.trim().toLocaleLowerCase("nb"))).size < tracks.length;
    if (!selected.has(round.key)) selected.set(round.key, new Set(ambiguous ? [] : tracks.map(uid)));
    const help = $("roundHelp");
    help.classList.toggle("caution", ambiguous || (expected && tracks.length < expected));
    help.textContent = ambiguous
      ? "Det kan være flere forsøk her. Kryss av for opptakene som hører sammen."
      : expected && tracks.length < expected
        ? "Fant " + tracks.length + " av " + expected + " forventede opptak. Du kan åpne dem nå eller legge til flere filer."
        : "Velg opptakene du vil se sammen.";
    $("recordings").replaceChildren(...tracks.map(trackRow));
    updateSelection();
    offerSavedTracks(round);
  }

  function trackRow(item) {
    const p = person(item), row = el("div", "recording-row");
    const label = el("label", "recording-label"), input = el("input");
    input.type = "checkbox";
    input.checked = selected.get(attempt.key).has(p.id);
    input.setAttribute("aria-label", "Ta med " + p.name + " · " + (item.file?.name || "lokalt spor"));
    input.onchange = () => {
      const selection = selected.get(attempt.key);
      if (input.checked) selection.add(p.id);
      else selection.delete(p.id);
      updateSelection();
    };
    const text = el("span", "track-identity");
    text.append(el("strong", "", p.name),
      el("small", "", item.file?.name || "Fra et tidligere åpnet prosjekt"));
    if (p.interrupted) text.append(el("small", "interrupted", "Avbrutt opptak"));
    const duration = el("span", "track-duration", clock(p.end - p.offset));
    duration.title = "Opptaket startet " + stamp(item.session.created);
    label.append(input, text, duration);
    const preview = el("button", "preview-track");
    preview.append(icon("play"));
    preview.title = "Forhåndsvis " + p.name;
    preview.setAttribute("aria-label", preview.title);
    preview.onclick = () => run(async () => {
      progress("Kontrollerer opptaket …");
      const s = await verified(item);
      $("previewName").textContent = p.name;
      previewUrl = URL.createObjectURL(s.people[0].blob);
      $("previewVideo").src = previewUrl;
      $("previewDialog").showModal();
    });
    row.append(label, preview);
    return row;
  }
  $("previewDialog").onclose = () => {
    const video = $("previewVideo");
    video.pause();
    video.removeAttribute("src");
    video.load();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
  };

  function clearSync() {
    for (const video of $("syncTools").querySelectorAll("video")) video.pause();
    for (const url of previewUrls) URL.revokeObjectURL(url);
    previewUrls.clear();
    $("syncTools").replaceChildren();
  }
  function updateSelection() {
    const items = picked(), n = items.length;
    const all = n === attempt.tracks.length;
    $("selectionCount").textContent = n + " av " + attempt.tracks.length + " valgt";
    $("selectTracks").textContent = all ? "Fjern valg" : "Velg alle";
    $("selectTracks").onclick = () => {
      selected.set(attempt.key, new Set(all ? [] : attempt.tracks.map(uid)));
      for (const box of $("recordings").querySelectorAll("input")) box.checked = !all;
      updateSelection();
      $("selectTracks").focus({ preventScroll: true });
    };
    choose.disabled = !n;
    choose.replaceChildren(icon("play"), n > 1 ? "Åpne " + n + " opptak sammen" : "Åpne opptak");
    const marks = items.every((t) => Number.isFinite(person(t).syncAt));
    const sync = $("syncInfo");
    sync.textContent = n < 2 ? "" : marks ? "Felles synkmerke" :
      attempt.shared ? "Felles start" : "Sjekk synkroniseringen";
    clearSync();
    if (n > 1) {
      const adjust = el("button", "subtle", "Juster synkmerker");
      adjust.onclick = () => run(async () => {
        const sessions = await verifyPicked();
        adjust.remove();
        manualSync({ sessions }, $("syncTools"), (table) => run(() => openTable(table)), previewUrls);
      });
      $("syncTools").append(adjust);
    }
  }

  // A late arrival can be combined with a previous review, but a teacher's
  // explicit selection always wins. Never put a deselected track back silently.
  async function offerSavedTracks(round) {
    const box = $("previousTracks");
    box.hidden = true;
    box.replaceChildren();
    const group = round.tracks[0].session.group;
    const current = new Set(round.tracks.map(uid));
    const previous = (await listSessions().catch(() => [])).filter((s) =>
      s.group === group && !s.manualSync && s.sourceTracks?.some(({ person }) =>
        !current.has(person.id)) && s.sourceTracks.every((t) =>
        t.sharedStart === round.tracks[0].session.sharedStart));
    if (attempt !== round || !previous.length) return;
    const add = el("button", "", "Hent flere spor fra samme runde på denne maskinen");
    add.onclick = () => run(async () => {
      const result = await addPreviousTracks({
        project: { group }, sessions: round.tracks.map((t) => t.session),
      }, previous, restore);
      for (const s of result.sessions) {
        const id = s.people[0].id;
        if (current.has(id)) continue;
        round.tracks.push({ file: null, session: s });
        selected.get(round.key).add(id);
      }
      showDesk(desk);
      await updateReviews();
    });
    box.append(add);
    box.hidden = false;
  }

  async function verifyPicked() {
    const items = picked(), sessions = [];
    for (const item of items) {
      progress("Kontrollerer opptak " + (sessions.length + 1) + " av " + items.length + " …");
      try {
        sessions.push(await verified(item));
      } catch (e) {
        throw Error(e.message + " Fjern krysset ved filen for å åpne resten.");
      }
    }
    return sessions;
  }

  async function openTable(table) {
    clearSync();
    progress("Åpner opptakene sammen …");
    const key = collectionKey(table.sessions);
    const saved = (await listSessions().catch(() => [])).find((s) => s.collectionKey === key);
    let project = temporary.get(key) || table.project;
    let stored = false;
    if (saved) {
      try { project = await restore(saved.id); stored = true; }
      catch { throw Error("Kunne ikke åpne den lagrede versjonen. Kontroller økten i denne nettleseren."); }
    } else {
      const plan = planFor(project);
      if (plan?.title) project.title = (plan.title + " · " + desk.label).slice(0, 120);
      project.collectionKey = key;
      project.sourceTracks = sourceMetadata(table.sessions);
      project.manualSync = !!table.manual;
      try {
        await storeImported(project);
        stored = true;
        temporary.delete(key);
      } catch { temporary.set(key, project); }
    }
    if (matchTeacher) {
      const assessment = project.assessment || newAssessment(project);
      const options = reviewsOf(assessment);
      const targets = options.filter(matchTeacher);
      if (options.length > 1 && targets.length === 1) {
        project.assessment = assessment;
        assessment.activeReview = options.indexOf(targets[0]);
      }
      matchTeacher = null;
    }
    const hint = [
      table.sessions.length > 1 && (table.marked
        ? "Synkronisert med felles merke." : table.commonStart
          ? "Synkronisert med felles start." : ""),
      ...table.warnings,
    ].filter(Boolean).join(" ");
    returnTo = choose;
    review(project, stored, hint);
  }
  async function openPicked() {
    const sessions = await verifyPicked();
    if (sessions.length) await openTable({ sessions, ...collectTracks(sessions) });
  }
  choose.onclick = () => run(openPicked);
  // Match the original recording identities, even when a class reuses a table number.
  let reviews = [];
  async function updateReviews() {
    const sessions = (await listSessions().catch(() => [])).filter(s => s.assessment);
    const matches = [];
    const gradeRows = [];
    for (const table of tables) {
      const found = [], rows = [];
      for (const round of table.rounds) {
        const ids = new Set(round.tracks.map(uid));
        const saved = sessions.filter(s => s.group === round.tracks[0].session.group &&
          s.people.every(p => ids.has(p.id)));
        saved.sort((a,b) => (b.lastReview || 0) - (a.lastReview || 0));
        if (saved.length) found.push(saved[0]);
        rows.push(roundStatus(table, round, saved[0]));
      }
      if (rows.some(row => row.parts.length > 1)) {
        const done = sum(rows, "done"), total = sum(rows, "total");
        table.progress = done === total ? "Ferdig vurdert" : done + " av " + total + " vurdert";
      } else {
        table.progress = found.length === 1 ? progressText(found[0]) :
          found.length ? found.length + " av " + table.rounds.length + " runder åpnet" : "";
      }
      gradeRows.push(...rows);
      matches.push(...found);
    }
    reviews = matches;
    const overview = $("overviewGrades");
    overview.replaceChildren();
    overview.hidden = !gradeRows.length;
    const multiple = gradeRows.some(row => row.parts.length > 1);
    const total = sum(gradeRows, "total"),
      done = sum(gradeRows, "done"),
      unfinished = gradeRows.find((r) => r.done < r.total);
    if (total) {
      const title = el("strong", "", done + " av " + total +
        (multiple ? " vurderinger ferdige" : " elevspor vurdert"));
      const meter = el("progress");
      meter.max = total;
      meter.value = done;
      meter.setAttribute("aria-label", multiple ? "Ferdige vurderinger" : "Ferdig vurderte elevspor");
      overview.append(
        title,
        meter,
        el(
          "span",
          "",
          gradeRows.filter((r) => r.done === r.total).length +
            " av " +
            gradeRows.length +
            " bordrunder ferdige",
        ),
      );
      if (unfinished) {
        const { table, round, saved, parts } = unfinished;
        const active = saved && activeReview(saved.assessment);
        const part = parts.find(p => p.rubric === active && p.pending) || parts.find(p => p.pending);
        const pending = part?.pending;
        const next = el("button", "primary", [
          "Fortsett", table.label,
          parts.length > 1 && part && rubricLabel(part.rubric),
          pending && saved.people.find(p => p.id === pending.id).name,
        ].filter(Boolean).join(" · "));
        next.type = "button";
        next.onclick = () =>
          run(async () => {
            showDesk(table);
            showRound(round);
            if (!pending) {
              // Go straight to review only for an unambiguous complete table.
              if (
                picked().length === round.tracks.length &&
                (!round.expected || picked().length === round.expected)
              )
                return openPicked();
              $("deskTitle").scrollIntoView({ block: "center" });
              requestAnimationFrame(() => $("deskTitle").focus({ preventScroll: true }));
              return;
            }
            const s = await restore(saved.id);
            if (parts.length > 1) {
              s.assessment.activeReview = part.index;
              if (s.project) s.project.editing = false;
            }
            if (s.assessment.focus !== pending.id || (part.rubric !== active && pending.draft)) {
              s.assessment.focus = pending.id;
              if (s.assessment.shot) s.assessment.shot.focus = pending.id;
              s.assessment.position = Math.max(0, (pending.draft?.t ?? 0) - 5);
            }
            returnTo = choose;
            review(s, true);
          });
        overview.append(next);
      }
      const breakdown = el("details");
      breakdown.append(el("summary", "", "Se status for hvert bord"));
      for (const { table, round, parts } of gradeRows) {
        for (const { rubric, done, remaining } of parts) {
          const label = [
            table.classCode,
            table.label,
            table.rounds.length > 1 && stamp(round.created),
            parts.length > 1 && rubricLabel(rubric),
            done + " av " + round.tracks.length + " vurdert",
          ].filter(Boolean).join(" · ");
          const names = remaining.map(t => person(t).name);
          breakdown.append(el("p", "", label + (names.length ? " — gjenstår " + names.join(", ") : " ✓")));
        }
      }
      overview.append(breakdown);
    }
    $("classCSV").hidden = !reviews.length;
    $("classCSV").textContent = "Vurderinger · " + reviews.length + " bordrunder (CSV)";
    if (desk) {
      const buttons = $("deskList").querySelectorAll("button.desk-choice");
      tables.forEach((t, i) => {
        if (t.progress && buttons[i]) buttons[i].lastElementChild.textContent = t.progress;
      });
    }
  }
  $("classCSV").onclick = () => {
    if (reviews.length) exportRows(reviews, $("browserTitle").textContent);
  };
  $("verifyFiles").onclick = () => run(async () => {
    const box = $("checkResult");
    box.hidden = false;
    box.replaceChildren();
    let n = 0, checked = 0;
    for (const table of tables) {
      for (const round of table.rounds) {
        const issues = [];
        const names = new Set();
        for (const item of round.tracks) {
          progress("Kontrollerer opptak " + (++n) + " …");
          try {
            const session = await verified(item);
            const p = session.people[0];
            const name = p.name.trim().toLocaleLowerCase("nb");
            if (names.has(name)) issues.push("sjekk gjentatt navn " + p.name);
            names.add(name);
            if (p.interrupted) issues.push(p.name + " avbrutt");
            if (p.end - p.offset < 10) issues.push(p.name + " under ti sekunder");
            const media = await inspectTrack(p.blob);
            if (media) issues.push(p.name + " · " + media);
            checked++;
          } catch (error) { issues.push(error.message); }
        }
        if (round.expected && names.size !== round.expected)
          issues.push(names.size + " navn av " + round.expected + " forventet");
        if (!round.shared && round.tracks.length > 1 &&
            !round.tracks.every(t => Number.isFinite(person(t).syncAt))) issues.push("sjekk synkronisering");
        const heading = table.label + " · " + stamp(round.created) + " · ";
        box.append(el("p", issues.length ? "attention" : "", heading +
          (issues.join(" · ") || names.size + " elevspor kontrollert")));
      }
    }
    box.prepend(el("strong", "", checked + " av " + n + " elevfiler lest. Kontroller lyd og fravær før sletting."));
  });
  function nextTable() {
    const candidate = tables[tables.indexOf(desk) + 1];
    return candidate && desk && candidate.classCode === desk.classCode ? candidate : null;
  }
  initial();
  return {
    openFiles(inputFiles) {
      if (busy || $("home").hidden) {
        $("status").textContent = "En annen økt er i bruk. Åpne prosjektfilen i et nytt vindu.";
        return;
      }
      return run(() => load(inputFiles));
    },
    hasNext: session => !!nextTable() && !!returnTo && session.group === attempt?.tracks[0].session.group,
    next(previous) {
      const next = nextTable();
      if (!next) return;
      showDesk(next);
      // A missing track or several rounds can require a manual selection first.
      matchTeacher = previous && teacherMatch(previous);
      if (next.rounds.length === 1 && picked().length === attempt.tracks.length &&
          (!attempt.expected || picked().length === attempt.expected)) choose.click();
      else $("deskTitle").focus();
    },
    loaded: () => tables.length > 0,
    pause() {
      matchTeacher = null;
      for (const v of $("syncTools").querySelectorAll("video")) v.pause();
    },
    resume() {
      if (tables.length) void updateReviews();
      if (!returnTo || !attempt) return;
      updateSelection();
      returnTo.focus({ preventScroll: true });
      returnTo = null;
      $("deskTitle").scrollIntoView({ block: "nearest" });
    },
  };
}

function manualSync(table, wrap, open, previewUrls) {
  if (table.sessions.length < 2) return;
  const details = el("details"),
    fields = [];
  details.append(
    el("summary", "", "Juster synkmerker"),
    el(
      "p",
      "",
      "Finn samme lyd eller bevegelse i hvert opptak. Stans videoen der og velg «Sett merke her».",
    ),
  );
  for (const s of table.sessions) {
    const p = s.people[0],
      row = el("div", "library-row"),
      video = el("video"),
      label = el("label", "", p.name + " · sekunder inn i opptaket"),
      input = el("input"),
      set = el("button", "subtle", "Sett merke her");
    video.controls = true;
    video.preload = "none";
    video.width = 180;
    video.setAttribute("aria-label", "Opptak fra " + p.name);
    input.type = "number";
    input.step = "any";
    input.min = "0";
    input.max = String(Math.max(0, p.end - p.offset));
    input.required = true;
    if (Number.isFinite(p.syncAt))
      input.value = (p.syncAt - p.offset).toFixed(3);
    set.onclick = () => {
      video.pause();
      input.value = Math.min(video.currentTime, Number(input.max)).toFixed(3);
      input.focus();
    };
    label.append(input);
    row.append(video, label, set);
    details.append(row);
    fields.push({ s, p, input, video });
  }
  details.ontoggle = () => {
    if (!details.open) {
      for (const { video } of fields) video.pause();
      return;
    }
    for (const { p, video } of fields) {
      if (video.getAttribute("src")) continue;
      video.src = URL.createObjectURL(p.blob);
      previewUrls.add(video.src);
    }
  };
  const apply = el("button", "", "Åpne med disse synkmerkene");
  apply.onclick = async () => {
    for (const { input } of fields) if (!input.reportValidity()) return;
    const sessions = fields.map(({ s, p, input, video }) => {
      video.pause();
      return {
        ...s,
        people: [{ ...p, syncAt: p.offset + input.valueAsNumber }],
      };
    });
    details.open = false;
    await open({ sessions, ...collectTracks(sessions), manual: true });
  };
  details.append(apply);
  wrap.append(details);
  details.open = true;
}

async function inspectTrack(blob) {
  const video = document.createElement("video");
  video.muted = true;
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise(resolve => {
      const timer = setTimeout(() => resolve("sjekk avspilling"), 6000);
      function done(message) {
        clearTimeout(timer);
        resolve(message);
      }
      video.onerror = () => done("kan ikke åpne video");
      video.onloadeddata = () => {
        if (!video.videoWidth) done("mangler kamerabilde");
        else if (video.audioTracks?.length === 0) done("mangler lydspor");
        else done("");
      };
      video.src = url;
    });
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
