import { sheetCalculator } from "./kafe-regneark.js?v=kd43";
import { el } from "./view.js";
import { clock } from "./project.js";
import { listSessions } from "./kafe-store.js?v=kd44";
import { planFor, progressText, reviewsOf, rubricLabel } from "./kafe-vurdering.js?v=kd44";
import { setupRubric } from "./klasse-fag.js?v=kd44";
import { drawDeskNames, monitorClass } from "./klasse-bordstatus.js?v=kd50";
import { editGroups } from "./klasse-grupper.js?v=kd50";
import { openBank, combinedText } from "./oppgavebank.js?v=kd48";
import { saveMyTaskDialog } from "./mine-oppgaver.js?v=kd48";

const $ = id => document.getElementById(id);
const date = t => new Date(t).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
function row(title, detail, action) {
  const item = el("div", "session-row");
  const info = el("div");
  info.append(el("strong", "", title), el("small", "", detail));
  item.append(info, action);
  return item;
}

async function recent() {
  const sessions = (await listSessions().catch(() => []))
    .filter(s => !s.pupilCopy && s.people.length)
    .sort((a, b) => (b.lastReview || b.created) - (a.lastReview || a.created));
  $("recent").hidden = !sessions.length;
  $("recentRows").replaceChildren(...sessions.slice(0, 5).map(s => {
    const link = el("a", "action", s.assessment ? "Fortsett" : "Åpne");
    link.href = "./kafe.html?v=kd42#prosjekt/" + encodeURIComponent(s.id);
    const info = [s.project?.exportedAt ? "Prosjektkopi" : "", date(s.lastReview || s.created),
      s.people.map(p => p.name).join(", "), progressText(s),
      s.assessment && clock(s.assessment.position) + " / " + clock(s.duration)];
    return row(s.title, info.filter(Boolean).join(" · "), link);
  }));
}

export function setupWorkspace(rooms, planner, fields, commonPictures) {
  const teacher = $("teacher"), title = document.querySelector("main h1");
  const plan = $("plan"), setup = $("conversationSetup"), result = $("conversationResult");
  let page = "home", step = 0, taskTarget, stopMonitor, urls = [], reused = false;
  teacher.classList.add("workspace-teacher");
  $("teacherTab").parentElement.hidden = true;
  const header = teacher.querySelector(":scope > .section-title");
  document.querySelector(".topbar nav").prepend(...header.querySelectorAll(".mode-link"));
  header.hidden = true;
  teacher.prepend($("teacherWorkspace").content);
  title.tabIndex = -1;
  title.before($("toHome"));
  $("accessSlot").append($("teacherDelivery"));
  $("older").append($("serverLink"));
  setup.querySelector("h2").hidden = true;
  setup.querySelector(":scope > p").hidden = true;
  $("preparedSetup").open = true;
  $("preparedSetup").querySelector("summary").hidden = true;
  plan.querySelector("h2").hidden = true;
  $("quickAssigned").hidden = true;
  $("seatingSize").parentElement.hidden = true;
  $("seatingTitle").hidden = true;

  // Keep the original controls and their listeners. Neither of the two forms
  // nests inside the other, including for the older offline export options.
  plan.prepend($("workSteps"));
  $("taskFields").append(plan.querySelector(":scope > .setup"), $("common").parentElement, $("commonFields"));
  $("groupOptions").append($("conversationCount").parentElement, $("conversationSize").parentElement);
  $("assignSeats").append($("elevfordeling"));
  $("tableFields").append($("groupPlans"));
  $("optionFields").append($("conversationResolution").parentElement, $("conversationMethod").parentElement);
  $("recordOptions").append($("connectionName"), $("estimate"));
  const localActions = $("makeGroupCodes").parentElement;
  const extra = localActions.nextElementSibling;
  plan.append($("advancedLocal"));
  $("advancedLocal").append(plan.querySelector(".record-settings"), localActions, extra, $("copyLocalLink").parentElement);
  $("advancedLocal").before($("taskSharing"));
  $("preparedSetup").append($("conversationForm"), $("existingBoardSetup"));
  $("conversationForm").prepend($("prevStep"));
  $("conversationForm").after($("registrationProblem"));
  teacher.insertBefore($("conversationState"), setup);
  $("conversationCodes").before($("monitorTools"), $("monitorState"));
  $("monitorTools").prepend($("deskIssues"));
  $("monitorTools").prepend($("openTaskSetup"));
  $("codeScreen").querySelector("form").onsubmit = e => { e.preventDefault(); $("codeScreen").close(); };
  // A new, empty setup must not send material or a roster from an earlier class.
  $("cleanPlan").onclick = () => {
    if (!confirm("Tømme oppsettet i denne fanen? Allerede opprettede økter og lagrede prosjekter beholdes.")) return;
    history.replaceState(null, "", location.pathname + location.search + "#forbered");
    location.reload();
  };
  function deliverySummary() {
    $("deliveryChoice").textContent = rooms.enabled()
      ? "Automatisk innlevering · Oppgaven sendes til bordene. Elevene beholder en kopi."
      : "Lokal lagring · Korte koder deler ikke oppgaven. Elevene må levere filene til deg.";
    $("setupDelivery").classList.toggle("local3", !rooms.enabled());
    $("editDelivery").textContent = !$("setupAccess").hidden ? "Lukk" :
      rooms.enabled() ? "Endre" : "Aktiver innlevering";
    $("editDelivery").setAttribute("aria-expanded", String(!$("setupAccess").hidden));
  }
  $("editDelivery").onclick = () => {
    $("setupAccess").hidden = !$("setupAccess").hidden;
    if (!rooms.enabled()) $("teacherAccess").open = true;
    deliverySummary();
  };
  function readyState() {
    $("newSession").disabled = $("conversationForm").hidden || $("makeConversationCodes").disabled;
  }
  const readiness = new MutationObserver(readyState);
  readiness.observe($("makeConversationCodes"), { attributes: true, attributeFilter: ["disabled"] });
  readiness.observe($("conversationForm"), { attributes: true, attributeFilter: ["hidden"] });
  readyState();
  $("classTitle").required = false;
  $("classTitle").placeholder = "F.eks. Energi og miljø (valgfritt)";
  $("taskFields").querySelector(".setup").id = "taskNameFields";
  $("names").placeholder = "Lim inn navn fra Excel, én elev per rad";
  $("advancedLocal").querySelector(".record-settings").firstElementChild.hidden = true;
  $("minutes").parentElement.before($("subjectField"), $("teacherField"));
  const rubric = setupRubric();

  const common = () => !$("commonFields").hidden;
  function showGroups() {
    const named = !!$("names").value.trim();
    const updating = page === "update";
    $("separateHint").hidden = common() || updating;
    $("conversationCount").parentElement.hidden = named;
    $("tableFields").hidden = common() && (!$("assignSeats").open || updating);
    fields.forEach(({ seats }, index) => {
      seats.hidden = updating || !$("assignSeats").open;
      seats.parentElement.hidden = updating
        ? !taskTarget?.tables.some(t => t.number === index + 1)
        : !$("assignSeats").open && index >= Number($("conversationCount").value);
    });
  }
  for (const id of ["common", "different"]) $(id).addEventListener("click", showGroups);
  $("assignSeats").ontoggle = showGroups;
  $("names").addEventListener("input", showGroups);
  $("groupPlans").addEventListener("change", showGroups);
  $("conversationCount").onchange = () => { showGroups(); $("minutes").oninput(); };

  function tables() {
    const named = planner.groups().map((names, i) => ({ number: i + 1, names })).filter(t => t.names.length);
    return named.length ? named : Array.from({ length: Number($("conversationCount").value) },
      (_, i) => ({ number: i + 1, count: planner.size }));
  }
  function currentTemplate() {
    if (!$("minutes").checkValidity()) throw Error("Velg mellom 1 og 480 minutter.");
    const groups = tables();
    const tasks = common()
      ? [{ text: $("commonTask").value, ...commonPictures.material() }]
      : groups.map(t => fields[t.number - 1]).map(g => ({ text: g.task.value, ...g.pictures.material() }));
    return {
      title: $("classTitle").value,
      minutes: Number($("minutes").value),
      size: planner.size,
      count: groups.length,
      resolution: Number($("conversationResolution").value),
      common: common(),
      rubric: rubric.exportPlan(),
      tasks,
    };
  }
  let myTask;
  const save = el("button", "", "Lagre i Mine oppgaver"), saved = el("small");
  save.id = "saveMyTask";
  save.type = "button";
  save.setAttribute("aria-haspopup", "dialog");
  saved.id = "myTaskStatus";
  saved.setAttribute("role", "status");
  save.onclick = async () => {
    saved.textContent = "";
    try {
      const data = currentTemplate();
      if (!data.tasks.some(t => t.text.trim() || t.pictures.length || t.boards.length))
        throw Error(data.common ? "Skriv en oppgave eller legg til et bilde eller en tavle først."
          : "Legg inn en oppgave på minst ett bord i steg 2.");
      const row = await saveMyTaskDialog(data, myTask);
      if (row) {
        myTask = row;
        saved.textContent = "«" + row.title + "» lagret i Mine oppgaver i denne nettleseren.";
      }
    } catch (e) {
      saved.textContent = e.message;
    }
  };
  plan.addEventListener("input", () => { saved.textContent = ""; });
  $("shareTemplate").onclick = async () => {
    const b = $("shareTemplate"),
      message = $("templateSaved");
    b.disabled = true;
    try {
      if (
        !confirm(
          "Sjekk at oppgavetekst, bilder, tavler og kriterier ikke inneholder personopplysninger. Last ned malen?",
        )
      )
        return;
      message.textContent = "Lager oppgavemal …";
      const { saveTemplate } = await import("./klasse-mal.js?v=kd44");
      await saveTemplate(currentTemplate());
      message.textContent =
        "Malen er sendt til Nedlastinger. Kollegaen velger «Åpne oppgavemal» på lærersiden.";
    } catch (e) {
      message.textContent = e.message;
    } finally {
      b.disabled = false;
    }
  };
  $("openTemplate").onclick = () => $("templateFile").click();
  $("templateFile").onchange = () => {
    const file = $("templateFile").files[0];
    $("templateFile").value = "";
    if (file) openTemplate(file);
  };
  $("openBank").onclick = () => openBank({ use: applyTemplate });
  function addBankButton({ task, pictures, picField }, target) {
    const add = el("button", "from-bank", "Fra oppgavebanken");
    add.type = "button";
    add.setAttribute("aria-haspopup", "dialog");
    const status = el("small", "bank-result");
    status.setAttribute("role", "status");
    picField.querySelector(".actions").prepend(add);
    picField.append(status);
    add.onclick = () => {
      const originalPage = page, originalRoom = taskTarget;
      status.textContent = "";
      openBank({
        target,
        use(data, attachmentsOnly) {
          if (originalPage !== page || originalRoom !== taskTarget || !add.getClientRects().length)
            throw Error("Oppsettet har endret seg. Åpne oppgavebanken på nytt.");
          const item = data.tasks[0];
          const text = attachmentsOnly ? task.value : combinedText(task.value, item, task.maxLength);
          pictures.append(item);
          task.value = text;
          task.dispatchEvent(new Event("input", { bubbles: true }));
          status.textContent = (attachmentsOnly ? "Vedlegg fra «" : "«") + data.title +
            "» er lagt til. " + (page === "update" ? "Se over oppgaven før du sender den." : "");
          return true;
        },
      });
    };
  }
  addBankButton({
    task: $("commonTask"), pictures: commonPictures, picField: $("commonPics").parentElement,
  }, "i fellesoppgaven");
  fields.forEach((field, i) => addBankButton(field, "på bord " + (i + 1)));
  async function openTemplate(file) {
    $("openTemplate").disabled = $("openBank").disabled = true;
    try {
      $("templateProblem").textContent = "Leser oppgavemalen …";
      const { readTemplate } = await import("./klasse-mal.js?v=kd44");
      const data = await readTemplate(file);
      $("templateProblem").textContent = "";
      applyTemplate(data);
    } catch (e) {
      $("templateProblem").textContent = e.message;
    } finally {
      $("openTemplate").disabled = $("openBank").disabled = false;
    }
  }
  function applyTemplate(data, _attachmentsOnly, personal) {
    if (
      !confirm(
        "Åpne «" +
          (data.title || "Oppgavemal") +
          "» som ny økt? Dette erstatter skjemaet og klasselisten i denne fanen. Lagrede økter beholdes.",
      )
    )
      return;
    planner.clear();
    $("assignSeats").open = false;
    $("conversationSize").value = String(data.size);
    $("conversationSize").dispatchEvent(new Event("change"));
    $("conversationCount").value = String(data.count);
    $("classTitle").value = data.title;
    $("minutes").value = String(data.minutes);
    $("conversationResolution").value = String(data.resolution);
    $("resolution").value = String(data.resolution);
    rubric.applyPlan(data.rubric);
    $(data.common ? "common" : "different").click();
    const shared = data.common ? data.tasks[0] : undefined;
    $("commonTask").value = shared?.text || "";
    commonPictures.replace(shared);
    fields.forEach((g, i) => {
      const item = data.common ? undefined : data.tasks[i];
      g.task.value = item?.text || "";
      g.pictures.replace(item);
    });
    reused = false;
    myTask = personal;
    saved.textContent = "";
    for (const note of plan.querySelectorAll(".bank-result")) note.textContent = "";
    $("templateSaved").textContent = "";
    view("setup");
    return true;
  }
  function clearPreview() {
    $("taskPreview").replaceChildren();
    urls.forEach(url => URL.revokeObjectURL(url));
    urls = [];
  }
  function previewRubrics(main) {
    const reviews = reviewsOf(main), previews = $("reviewPreviews");
    previews.replaceChildren(...reviews.map((r, index) => {
      const details = el("details");
      const scale = r.levels ? r.levels + " nivåer" : "Kun notater";
      const title = el("summary", "", rubricLabel(r) + " · " + scale);
      const items = el("ul");
      items.append(...r.criteria.map(name => el("li", "", name)));
      if (!index) {
        details.id = "rubricPreview";
        title.id = "rubricTitle";
        items.id = "rubricItems";
      }
      details.open = previews.children[index]?.open || false;
      details.append(title, r.criteria.length ? items : el("p", "hint", "Ingen kriterier valgt."));
      return details;
    }), el("small", "", "Bare for lærere. Åpne elevfilene i denne nettleseren for å hente kriteriene automatisk."));
    const n = reviews.reduce((sum, review) => sum + review.criteria.length, 0);
    return (reviews.length > 1 ? reviews.length + " vurderinger · " : "") +
      n + (n === 1 ? " vurderingskriterium" : " vurderingskriterier");
  }
  function preview() {
    const groups = tables(), tasks = rooms.getTasks(groups), cloud = rooms.enabled();
    const count = groups.reduce((n, t) => n + (t.names?.length ?? t.count), 0);
    $("minutes").oninput(count);
    const prepared = tasks.filter(t => t.task || t.files.length);
    $("confirmTitle").textContent = $("classTitle").value.trim() || "Kafédialog";
    $("confirmSummary").textContent = groups.length + " bord · " + count + " plasser · " +
      $("minutes").value + " min · " + $("conversationResolution").value + "p · " +
      previewRubrics(rubric());
    const explain = $("shareExplanation");
    explain.classList.toggle("attention", !cloud);
    explain.textContent = cloud
      ? "Privat innlevering og lokal kopi. " + (prepared.length
        ? "Oppgave eller bilder sendes til " + prepared.length + " av " + groups.length + " bord."
        : "Elevene får en ren tavle uten oppgavetekst.")
      : "Bare lokal lagring. Elevene må selv dele opptakene med deg. " +
        (prepared.length ? "Korte lokale koder deler ikke oppgaver eller bilder. Aktiver innlevering øverst eller bruk bordfiler under flere valg." : "");
    clearPreview();
    if (prepared.length) {
      for (const t of (common() ? prepared.slice(0, 1) : prepared)) {
        const item = el("article", "preview-task");
        item.append(el("strong", "", common() ? "Oppgave til alle" : "Bord " + t.number), el("p", "", t.task));
        const calculator = t.files.map(sheetCalculator).find(value => value !== undefined);
        if (calculator !== undefined)
          item.append(el("p", "quiet", "Regnetavle · Kalkulator " + (calculator ? "på" : "av")));
        for (const file of t.files) {
          const img = el("img");
          img.alt = img.title = file.name;
          img.src = URL.createObjectURL(file);
          urls.push(img.src);
          item.append(img);
        }
        $("taskPreview").append(item);
      }
    }
    $("makeConversationCodes").textContent = cloud ? "Opprett økt og del" : "Lag lokale koder";
    $("makeConversationCodes").classList.add("primary");
  }
  $("conversationResolution").addEventListener("change", preview);
  function move(next) {
    $("stepIssue").textContent = "";
    if (next > 0) {
      try {
        if (!$("minutes").checkValidity()) throw Error("Velg mellom 1 og 480 minutter.");
        rubric();
      } catch (e) {
        move(0);
        $("gradeSettings").open = true;
        $("stepIssue").textContent = e.message;
        $("stepIssue").scrollIntoView({ block: "nearest" });
        return;
      }
    }
    if (next === 2) {
      try { preview(); } catch (e) {
        move(1);
        $("assignSeats").open = true;
        $("stepIssue").textContent = e.message;
        return;
      }
    } else clearPreview();
    step = next;
    const update = page === "update";
    $("reuse").hidden = update || !reused || step !== 0;
    ["task", "desk", "start"].forEach((id, i) => {
      $(id + "Page").hidden = update ? i === 2 : step !== i;
      $(id + "Step").setAttribute("aria-pressed", String(step === i));
    });
    $("taskStep").parentElement.hidden = $("taskNameFields").hidden = $("gradeSettings").hidden =
      $("reviewSettings").hidden = update;
    $("groupOptions").hidden = $("assignSeats").hidden = $("sizeHint").hidden = update;
    $("stepActions").hidden = update || step === 2;
    if (step === 2) $("shareTemplate").before(save, saved);
    else $("nextStep").before(saved, save);
    $("advancedLocal").hidden = $("existingBoardSetup").hidden = update || step !== 2;
    $("nextStep").textContent = step ? "Se over og del →" : "Velg bord →";
    $("taskSharing").hidden = !update;
    if (page === "setup" && !$("registrationProblem").hidden && step !== 2) $("cancelRegistration").click();
    $("assignedDelivery").hidden = true;
    $("conversationForm").classList.toggle("inactive-form", step !== 2 || update);
    if (page === "setup") $("setupDelivery").scrollIntoView({ block: "start" });
    showGroups();
  }
  ["task", "desk", "start"].forEach((id, i) => $(id + "Step").onclick = () => move(i));
  $("nextStep").onclick = () => move(step + 1);
  $("prevStep").onclick = () => move(1);
  plan.addEventListener("keydown", e => {
    if (e.key === "Enter" && e.target.matches("input:not([type=file])")) {
      e.preventDefault();
      if (page === "setup" && step < 2) move(step + 1);
    }
  });
  $("conversationForm").onsubmit = async e => {
    e.preventDefault();
    if (page !== "setup" || step !== 2 || $("makeConversationCodes").disabled) return;
    try {
      const choices = tables();
      if (!rooms.enabled() && rooms.getTasks(choices).some(t => t.task || t.files.length) &&
        !confirm("Lokale koder deler ikke oppgavene eller bildene dine. Lage kodene likevel?")) return;
      await rooms.generate(choices, { ...rubric(), title: $("classTitle").value.trim() });
    } catch (error) { $("stepIssue").textContent = error.message; }
  };
  const label = set => set.plan?.title ||
    planFor({ group: "samtale/" + set.tables[0].code, created: set.created })?.title || "Kafédialog";
  function list() {
    const sets = rooms.sets();
    $("sessionList").hidden = !sets.length;
    $("sessionRows").replaceChildren(...sets.map(set => {
      const open = el("button", "", "Åpne");
      open.onclick = () => { rooms.show(set); view("monitor"); };
      return row(label(set) + " · " + set.classCode, [date(set.created),
        set.tables.length + " bord", set.cloud ? "Privat innlevering" : "Lokale koder"].join(" · "), open);
    }));
  }
  const deskNames = $("showDeskNames"), screenNames = $("showScreenNames");
  function assignedNames() {
    for (const table of rooms.active()?.tables || []) drawDeskNames(table);
  }
  deskNames.onchange = () => {
    screenNames.checked = deskNames.checked;
    // While monitoring, the same event also refreshes individual statuses.
    if (!stopMonitor) assignedNames();
  };
  screenNames.onchange = () => {
    deskNames.checked = screenNames.checked;
    deskNames.dispatchEvent(new Event("change"));
  };
  function stop() {
    stopMonitor?.();
    stopMonitor = null;
    if ($("codeScreen").open) $("codeScreen").close();
    $("screenTables").replaceChildren();
    assignedNames();
    $("deskIssues").hidden=true;
    $("watchClass").textContent = "Følg bordene";
    for(const row of result.querySelectorAll(".desk3")){
      row.classList.remove("attention3");
      if(row.querySelector(".live-board")) row.querySelector(".desk-status").textContent="Oppfølging av";
      row.querySelector(".desk-advice").textContent=row.querySelector(".desk-people").textContent="";
    }
    $("watchClass").setAttribute("aria-pressed", "false");
    $("monitorState").hidden = true;
    for (const line of result.querySelectorAll(".live-board")) line.hidden = true;
  }
  function monitor() {
    stop();
    const set = rooms.active();
    if (!set) return view("home");
    result.firstTile=$("conversationCodes").firstElementChild;
    title.textContent = label(set);
    $("watchClass").hidden = $("goToDelivery").hidden = !set.cloud;
    $("conversationTitle").textContent = "Bord og koder · " + set.tables.length + " bord";
    if(set.cloud)$("watchClass").click();
  }
  function view(next) {
    stop();
    clearPreview();
    page = next;
    const creating = next === "setup", updating = next === "update";
    $("setupDelivery").hidden = !creating;
    $("setupAccess").hidden = true;
    $(creating ? "setupAccess" : "accessSlot").append($("teacherDelivery"));
    deliverySummary();
    $("teacherHome").hidden = next !== "home";
    $("toHome").hidden = next === "home";
    $("conversationState").hidden = next === "home";
    setup.hidden = next !== "monitor";
    $("preparedSetup").hidden = !(creating || updating);
    $("preparedSetup").open = true;
    title.textContent = creating ? "Ny økt" : updating ? "Del med " + taskTarget.classCode : "Mine økter";
    if (creating || updating) move(0);
    if (next === "monitor") monitor();
    if (next === "home") { rooms.suspend(); list(); recent(); }
    $("toHome").textContent = updating ? "← Tilbake til bordene" : "← Mine økter";
    title.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  $("conversationResult").addEventListener("tablesChanged", () => {
    if (page === "home") { rooms.suspend(); list(); }
    else if (page === "monitor" && result.firstTile !== $("conversationCodes").firstElementChild) monitor();
    else if (page === "update" && rooms.active() !== taskTarget) view("home");
    else if (page === "setup") {
      $("taskSharing").hidden = true;
      if (rooms.enabled()) $("setupAccess").hidden = true;
      deliverySummary();
      if (step === 2 && !$("conversationForm").hidden) preview();
    }
  });
  $("conversationResult").addEventListener("tablesCreated", () => { reused = true; view("monitor"); });
  $("editGroups").onclick = () => editGroups(rooms.active(), rooms.saveGroups);
  $("openTaskSetup").onclick = () => {
    taskTarget = rooms.active();
    reused = true;
    view("update");
    $("taskHint").textContent = "Velg hele oppgaven, også bildene. Deling erstatter tidligere innhold på de valgte bordene.";
  };
  $("newSession").onclick = () => {
    if ($("conversationForm").hidden || $("makeConversationCodes").disabled) {
      $("teacherMode").scrollIntoView({ block: "center" });
      return;
    }
    $("conversationState").textContent = "";
    view("setup");
  };
  $("toHome").onclick = () => {
    if ($("makeConversationCodes").disabled) return;
    if (!$("registrationProblem").hidden) $("cancelRegistration").click();
    view(page === "update" ? "monitor" : "home");
  };
  $("projectCodes").onclick = () => {
    const set = rooms.active();
    screenNames.checked = deskNames.checked;
    $("screenCode").textContent = "Klassekode " + set.classCode;
    const url = new URL(result.querySelector("a[data-pupil-link]").href);
    $("pupilAddress").textContent = url.host + url.pathname;
    $("screenTables").replaceChildren(...set.tables.map(t => {
      const table = el("div");
      const names = el("small", "desk-names", $("deskTile" + t.number).querySelector(".desk-names").textContent);
      names.id = "screenNames" + t.number;
      table.append(el("span", "", "Bord " + t.number), el("strong", "", t.code.slice(-4)), names);
      return table;
    }));
    $("codeScreen").showModal();
  };
  $("watchClass").onclick = () => {
    if (stopMonitor) return stop();
    $("watchClass").textContent = "Sett oppfølging på pause";
    $("watchClass").setAttribute("aria-pressed", "true");
    $("monitorState").hidden = false;
    stopMonitor = monitorClass(rooms.active(), $("monitorState"));
  };
  window.addEventListener("pagehide", stop);
  window.addEventListener("pageshow", () => { if (page === "home") recent(); else if(page==="monitor")monitor(); });
  window.addEventListener("focus", () => { if (page === "home") recent(); });
  view("home");
  if (location.hash === "#oppgavebank" || location.hash.startsWith("#oppgavebank/"))
    openBank({ use: applyTemplate, entry: location.hash.split("/")[1] });
  if (location.hash === "#forbered" || location.hash === "#elevfordeling") {
    view("setup");
    if (location.hash === "#elevfordeling") {
      $("assignSeats").open = true;
      move(1);
    }
  }
}
