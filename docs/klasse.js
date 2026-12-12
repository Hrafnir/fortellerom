import { duelSheet } from "./kafe-duellbrett.js?v=kd34";
import { placementEditor } from "./klasse-kortoppgave.js?v=kd34";
import { placementOf } from "./kafe-kort.js?v=kd34";
import { sheetPicker } from "./klasse-regnetavle.js?v=kd34";
import { taskImage } from "./kafe-regneark.js?v=kd34";
import { setupWorkspace } from "./klasse-arbeidsrom.js?v=kd34";
import { API, request, estimate, sizeText, prettyCode } from "./klasse-api.js?v=sky2";
import {
  localBoards,
  createBoardArchive,
  downloadBoardArchive,
} from "./kafe-bord.js?v=sky2";
import {
  makeGroupPublication,
  publicationFromFiles,
  groupCodePanel,
} from "./klasse-gruppekoder.js?v=sky2";
import { pupilView } from "./klasse-elevvisning.js";
import { studentMode } from "./klasse-elev.js?v=kd34";
import { seatPlanner } from "./klasse-plassering.js?v=kd30";
import { setupConversationCodes } from "./klasse-samtalekoder.js?v=kd34";
import { pupilLink } from "./kafe-tilkobling.js";
import { exportClass, zipName } from "./klasse-eksport.js";
import { el } from "./view.js";
const $ = (id) => document.getElementById(id),
  message = (t) => ($("message").textContent = t);
const hash = new URLSearchParams(location.hash.slice(1));
const invited = hash.has("gruppe") || hash.has("elev");
const serverMode =
  !invited &&
  (hash.has("teacher") || new URLSearchParams(location.search).has("server"));
let token = (serverMode && sessionStorage.getItem("klasse-teacher")) || "",
  active = null,
  common = true,
  timer,
  busy = false,
  loading = false;
if (hash.has("teacher")) {
  token = hash.get("teacher");
  sessionStorage.setItem("klasse-teacher", token);
  history.replaceState(null, "", location.pathname + "?server");
}
if (token && Number(token.split(".")[0]) <= Date.now()) {
  token = "";
  sessionStorage.removeItem("klasse-teacher");
}
const call = (path, method = "GET", data) =>
  request(path, { token, method, data });
const operate = async (fn) => {
  if (busy) return;
  busy = true;
  try {
    await fn();
  } catch (e) {
    if (e.name !== "AbortError") message(e.message);
    if (e.status === 401) $("login").hidden = false;
  } finally {
    busy = false;
  }
};
const phaseNames = {
  draft: "Utkast",
  open: "Innsjekking",
  recording: "Opptak pågår",
  stopped: "Samler inn",
  sealed: "Klar til nedlasting",
  deleting: "Sletting pågår",
};
const field = (title, control) => {
  const node = el("label", "", title);
  node.append(control);
  return node;
};
function picturePicker(input, title, task) {
  const box = input.parentElement,
    add = el("button", "", "Legg til bilder"),
    count = el("span", "picture-count"),
    list = el("ul", "picture-files"),
    actions = el("div", "actions"),
    selected = new Map();
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", title);
  input.hidden = true;
  add.type = "button";
  add.onclick = () => input.click();
  count.setAttribute("role", "status");
  list.setAttribute("aria-label", title);
  const duel = el("input");
  duel.type = "checkbox";
  duel.className = "enable-duel";
  const updateCount = () => {
    const boards = sheets().length + Number(duel.checked);
    const n = selected.size + boards;
    count.textContent = boards || [...selected.values()].some(placementOf)
      ? n + " vedlegg"
      : n === 0
        ? "Ingen bilder valgt"
        : n === 1
          ? "1 bilde valgt"
          : n + " bilder valgt";
    list.hidden = !n;
  };
  const create = el("button","prepare-cards","+ Plasseringsoppgave");
  create.type = "button";
  create.onclick = () => placementEditor(null, (file, prompt) => {
    appendFiles([file]);
    if (!task.value.trim()) task.value = prompt;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  input.onchange = () => appendFiles(input.files);
  function appendFiles(files){
    const batch = document.createDocumentFragment();
    for (const file of files) {
      const item = el("li"),
        remove = el("button", "subtle", "Fjern");
      remove.type = "button";
      remove.setAttribute("aria-label", "Fjern " + file.name);
      remove.onclick = () => {
        const neighbor = item.nextElementSibling || item.previousElementSibling;
        selected.delete(item);
        item.remove();
        updateCount();
        input.dispatchEvent(new Event("input", { bubbles: true }));
        (neighbor?.querySelector("button") || add).focus();
      };
      selected.set(item, file);
      const data = placementOf(file);
      const caption=el("span","",data ? data.title + " · " + data.count + " kort" : file.name);
      item.append(caption);
      if (data) {
        const edit=el("button","subtle","Rediger");
        edit.type="button";
        edit.onclick=()=>placementEditor(selected.get(item),next=>{
          const value=placementOf(next);
          selected.set(item,next);
          caption.textContent=value.title + " · " + value.count + " kort";
          remove.setAttribute("aria-label","Fjern "+value.title);
          input.dispatchEvent(new Event("input",{bubbles:true}));
        });
        item.append(edit);
      }
      item.append(remove);
      batch.append(item);
    }
    list.append(batch);
    input.value = "";
    updateCount();
  };
  actions.append(add);
  box.append(el("span", "picture-label", title), actions, list);
  const sheets = sheetPicker(box, actions, list, () => {
    updateCount();
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  updateCount();
  actions.append(create, count);
  if (!serverMode) {
    const option = el("label", "sheet-option");
    option.append(duel, "Tillat Koordinatduellen");
    const preview = el("a", "", "Prøv spillet ↗");
    preview.href = "./proveklasse.html?v=kd34#duell";
    preview.target = "_blank";
    preview.rel = "noopener";
    const row = el("div", "actions");
    row.append(option, preview);
    box.append(row, el("small", "", "Legger til et koordinatsystem. To elever på samme bord kan invitere hverandre og spille uten opptak."));
    duel.onchange = () => {
      if (duel.checked && !task.value.trim())
        task.value = "Forklar hvordan dere finner koordinatene til et punkt.";
      updateCount();
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
  }
  const files=()=>[...sheets(), ...selected.values(), ...(duel.checked ? [duelSheet()] : [])];
  files.material=()=>({pictures:[...selected.values()],boards:sheets.material(),duel:duel.checked});
  files.replace=({pictures=[],boards=[],duel:allowed=false}={})=>{
    duel.checked = allowed === true && !serverMode;
    selected.clear();list.replaceChildren();sheets.replace(boards);appendFiles(pictures);
  };
  return files;
}
const commonPictures = picturePicker($("commonPics"), "Bilder og tavler til alle", $("commonTask"));
const fields = Array.from({ length: 10 }, (_, i) => {
  const box = el("fieldset", "group-plan"),
    seats = el("div", "seat-list"),
    task = el("textarea"),
    pics = el("input");
  task.rows = 3;
  task.maxLength = 3000;
  pics.type = "file";
  pics.multiple = true;
  pics.accept = "image/jpeg,image/png,image/webp,image/avif";
  pics.setAttribute("aria-label", "Oppgavebilder");
  const taskField = field("Oppgave", task),
    picField = el("div", "picture-picker");
  picField.append(pics);
  const pictures = picturePicker(pics, "Bilder og tavler", task);
  box.append(el("legend", "", "Bord " + (i + 1)), seats, taskField, picField);
  $("groupPlans").append(box);
  return { seats, task, pictures, taskField, picField };
});
const planner = seatPlanner(fields.map((g) => g.seats), { allowFour: !serverMode });
function layout(isCommon) {
  common = isCommon;
  $("commonFields").hidden = !common;
  $("commonTask").required = common;
  $("common").setAttribute("aria-pressed", String(common));
  $("different").setAttribute("aria-pressed", String(!common));
  for (const g of fields) {
    g.taskField.hidden = common;
    g.picField.hidden = common;
    g.task.required = !common;
  }
}
$("common").onclick = () => layout(true);
$("different").onclick = () => layout(false);
layout(true);
$("minutes").oninput = (count) => {
  const capacity = Number.isInteger(count) ? count : !serverMode && $("conversationCount").value
    ? Number($("conversationCount").value) * planner.size
    : fields.length * planner.size;
  $("estimate").textContent =
    "Beregnet opptaksplass for " + capacity + " elever · " +
    sizeText(
      estimate(
        Math.max(0, Number($("minutes").value) || 0),
        $("resolution").value,
        capacity,
      ),
    ) +
    " ved " +
    $("resolution").value +
    "p. Faktisk størrelse varierer.";
};
$("resolution").onchange = $("minutes").oninput;
$("seatingSize").addEventListener("change", $("minutes").oninput);
$("conversationSize")?.addEventListener("change", $("minutes").oninput);
$("minutes").oninput();
function mode(student) {
  $("teacher").hidden = student;
  $("student").hidden = !student;
  $("teacherTab").setAttribute("aria-pressed", String(!student));
  $("studentTab").setAttribute("aria-pressed", String(student));
}
$("teacherTab").onclick = () => mode(false);
$("studentTab").onclick = () => {
  if (serverMode) mode(true);
  else location.href = localPupilURL();
};
mode(invited);
if (invited) {
  $("teacherTab").parentElement.hidden = true;
  document.querySelector(".topbar nav").hidden = true;
}
if (invited || serverMode) {
  pupilView({ code: hash.get("gruppe") || "" });
  studentMode(message);
}
$("login").href = API + "/laerer";
$("login").hidden = !serverMode || !!token;
$("create").hidden = !serverMode;
$("serverLink").hidden = serverMode;
$("makeGroupCodes").hidden = serverMode;
$("existingBoardSetup").hidden = serverMode;
if (serverMode) {
  $("makeGroupCodes").before($("create"));
  $("create").classList.add("primary");
  $("makeBoards").classList.remove("primary");
}
$("logout").hidden = !token;
$("logout").onclick = () => {
  sessionStorage.removeItem("klasse-teacher");
  location.reload();
};
function resetDashboard() {
  clearInterval(timer);
  active = null;
  $("dashboard").hidden = true;
  $("plan").hidden = false;
  $("library").hidden = !token;
}
async function list() {
  if (!token) return;
  const rows = await call("/classes");
  $("library").hidden = false;
  $("saved").replaceChildren(
    ...rows.map((c) => {
      const row = el("div", "library-row"),
        b = el("button", "", "Åpne");
      b.onclick = () => operate(() => open(c.id));
      row.append(
        el("strong", "", c.title),
        el("span", "", phaseNames[c.phase]),
        b,
      );
      return row;
    }),
  );
  if (!rows.length)
    $("saved").textContent = "Ingen klasseøkter på serveren ennå.";
}
$("newClass").onclick = () => {
  $("plan").hidden = false;
  $("classTitle").focus();
};
$("back").onclick = () => {
  if (busy) return;
  resetDashboard();
  list().catch((e) => message(e.message));
};
function localPupilURL(code, cloud = false) {
  return pupilLink(location.href, $("conversationMethod").value, code, cloud);
}
$("conversationSetup").hidden = serverMode || invited;
$("quickAssigned").hidden = serverMode;
if (serverMode || location.hash === "#elevfordeling" || location.hash === "#forbered")
  $("preparedSetup").open = true;
if (!serverMode && !invited) {
  const method = $("conversationMethod");
  const pref = "fortellerom-elevtilkobling";
  let cloud = false;
  function updatePupilLinks() {
    for (const link of document.querySelectorAll("a[data-pupil-link]"))
      link.href = localPupilURL(
        link.dataset.pupilLink,
        cloud && !link.closest("#preparedSetup"),
      );
    $("studentTab").onclick = () => location.href = localPupilURL(null, cloud);
    $("connectionName").textContent =
      method.value === "auto"
        ? cloud ? "Felles start og tavle via Supabase" : "Felles start og tavle via PeerJS"
        : method.value === "direct" ? "Direkte tilkobling med invitasjonsfiler" : "Hver elev starter sitt eget opptak";
  }
  method.onchange = () => {
    updatePupilLinks();
    if (cloud) return;
    try { localStorage.setItem(pref, method.value); } catch {}
  };
  const rooms = setupConversationCodes(localPupilURL, () => planner.groups(), (isCloud) => {
    cloud = isCloud;
    method.value = "auto";
    if (!cloud) {
      try {
        const saved = localStorage.getItem(pref);
        if (saved === "direct" || saved === "local") method.value = saved;
      } catch {}
    }
    $("quickAssigned").classList.toggle("primary", cloud);
    $("quickAssigned").textContent = cloud
      ? "Lag Supabase-koder til elevfordelingen"
      : "Lag lokale koder til elevfordelingen";
    $("makeGroupCodes").classList.toggle("primary", !cloud);
    $("assignedDelivery").hidden = !cloud;
    updatePupilLinks();
  }, (tables) => tables.map(({ number }) => {
    const group = fields[number - 1];
    return {
      number,
      task: (common ? $("commonTask") : group.task).value.trim(),
      files: common ? commonPictures() : group.pictures(),
    };
  }));
  setupWorkspace(rooms, planner, fields, commonPictures);
}
let selectedPublication, lastBoardDownload;
const showPublication =
  !invited &&
  !serverMode &&
  groupCodePanel(localPupilURL, (id) => {
    if (selectedPublication?.record.id === id) selectedPublication = null;
    if (lastBoardDownload?.publication?.record.id === id)
      lastBoardDownload.publication = null;
  });
$("existingBoards").onchange = () => {
  selectedPublication = null;
  $("existingBoardState").textContent = "";
};
$("shareExistingBoards").onclick = () =>
  operate(async () => {
    const input = $("existingBoards");
    const state = (text) => ($("existingBoardState").textContent = text);
    if (!input.files.length) {
      state("Velg én eller flere .kafebord-filer.");
      input.focus();
      return;
    }
    input.disabled = $("shareExistingBoards").disabled = true;
    try {
      selectedPublication ||= await publicationFromFiles(
        [...input.files],
        state,
      );
      await showPublication(selectedPublication);
      state(
        "Oppgavekodene er klare. Publiser oppgavefilene på GitHub før elevene bruker dem.",
      );
    } catch (error) {
      state(error.message);
    } finally {
      input.disabled = $("shareExistingBoards").disabled = false;
    }
  });
$("copyLocalLink").onclick = async () => {
  try {
    await navigator.clipboard.writeText(localPupilURL());
    message(
      "Elevlenken er kopiert. Del også kodene eller bordfilen med elevene.",
    );
  } catch {
    message(localPupilURL());
  }
};
async function deliverLocal(draft, withCodes) {
  if (withCodes) {
    draft.publication ||= await makeGroupPublication(
      draft.title,
      draft.boards,
      message,
    );
    await showPublication(draft.publication);
    message(
      "Oppgavekodene er klare. Publiser oppgavefilene på GitHub før elevene bruker dem.",
    );
  } else {
    draft.archive ||= await createBoardArchive(draft.boards);
    downloadBoardArchive(draft.title, draft.archive);
    message(
      "Pakk ut ZIP-filen og gi hver gruppe sin bordfil. Elevene kan velge bordfil på elevsiden.",
    );
  }
}
$("plan").onsubmit = (e) => {
  e.preventDefault();
  if (!serverMode && !["makeBoards", "makeGroupCodes"].includes(e.submitter?.id)) return;
  const withCodes = !serverMode && e.submitter?.id !== "makeBoards";
  const local = !serverMode || e.submitter?.id === "makeBoards";
  operate(async () => {
    if (!local && !token) {
      message("Logg inn som lærer før du oppretter en økt.");
      $("login").focus();
      return;
    }
    const assigned = planner.groups(),
      isCommon = common,
      selections = isCommon
        ? [commonPictures()]
        : fields.map((g) => g.pictures()),
      total = selections.reduce((sum, files) => sum + files.length, 0);
    const plan = {
      title: $("classTitle").value.trim(),
      ...(local && { groupSize: planner.size }),
      resolution: Number($("resolution").value),
      format: $("format").value,
      groups: fields.map((g, index) => ({
        task: (isCommon ? $("commonTask") : g.task).value.trim(),
        names: assigned[index],
        images: [],
      })),
    };
    const localKey = local && JSON.stringify(plan);
    const repeat =
      local &&
      lastBoardDownload?.key === localKey &&
      selections.length === lastBoardDownload.selections.length &&
      selections.every((files, i) => {
        const previous = lastBoardDownload.selections[i];
        return (
          files.length === previous.length &&
          files.every((file, j) => file === previous[j])
        );
      });
    if (repeat) {
      await deliverLocal(lastBoardDownload, withCodes);
      return;
    }
    const images = new Map();
    for (const [index, files] of selections.entries()) {
      const items = [];
      for (const file of files) {
        message("Klargjør bilde " + (images.size + 1) + " av " + total + " …");
        let image;
        try {
          image = await taskImage(file);
        } catch {
          throw Error(
            "Kunne ikke åpne «" +
              file.name +
              "». Fjern filen fra listen eller velg den på nytt som JPEG, PNG, WebP eller AVIF.",
          );
        }
        items.push({ id: image.id, title: image.title.slice(0, 100) });
        images.set(image.id, image.blob);
      }
      if (isCommon) {
        for (const g of plan.groups) g.images = items;
      } else {
        plan.groups[index].images = items;
      }
    }
    if (local) {
      lastBoardDownload = {
        key: localKey,
        selections,
        title: plan.title,
        boards: localBoards(plan, images),
      };
      await deliverLocal(lastBoardDownload, withCodes);
      return;
    }
    message("Oppretter ti bord …");
    const c = await call("/classes", "POST", plan);
    try {
      let sent = 0;
      for (const [id, blob] of images) {
        sent++;
        message("Sender bilde " + sent + " av " + images.size + " …");
        await request("/classes/" + c.id + "/image/" + id, {
          token,
          method: "PUT",
          data: blob,
        });
      }
      await call("/classes/" + c.id + "/open", "POST");
    } catch (e) {
      await open(c.id);
      throw e;
    }
    await open(c.id);
    message("Økten er åpen. Del gruppekoden eller elevlenken for hvert bord.");
  });
};
const receiptKey = (c) => "nedlasting/" + c.id + "/" + c.revision;
function render(c) {
  active = c;
  $("dashTitle").textContent = c.title;
  $("instructionForm").hidden = c.phase !== "recording";
  const last = c.messages?.at(-1);
  $("lastInstruction").textContent = last
    ? (last.group ? "Bord " + last.group : "Alle bord") + " · " + last.text
    : "";
  $("phase").textContent = phaseNames[c.phase];
  const ready = c.seats.filter((s) => s.ready).length,
    done = c.seats.filter((s) => s.done).length;
  $("countReady").textContent = ready + " / 30";
  $("countDone").textContent = done + " / " + ready;
  $("received").textContent = sizeText(
    c.seats.reduce(
      (a, s) =>
        a +
        (s.done ? s.parts.reduce((n, p) => n + p.size, 0) : s.received || 0),
      0,
    ),
  );
  $("recover").hidden = c.phase !== "stopped" || done >= ready;
  $("start").hidden = c.phase !== "open";
  $("start").disabled = !ready;
  $("stop").hidden = c.phase !== "recording";
  $("download").hidden = !["stopped", "sealed"].includes(c.phase);
  $("download").disabled = !done || done < ready;
  $("cancel").hidden = !["draft", "open"].includes(c.phase);
  $("receipt").hidden = !(
    c.phase === "deleting" ||
    (c.phase === "sealed" && localStorage.getItem(receiptKey(c)))
  );
  $("dashHint").textContent = {
    draft:
      "Utkastet er ikke åpnet. Ved avbrutt bildeopplasting kan du forkaste det og opprette økten på nytt.",
    open: "Elevene klargjør kameraet på hver sin maskin før du starter.",
    recording: "Elevsporene sendes fra elevmaskinene direkte til serveren.",
    stopped: "La elevfanene stå åpne til sporene er levert.",
    sealed:
      "ZIP-filen inneholder én .kafe-fil per bord med opptak. Filene åpnes i Kafédialog.",
    deleting: "Kvitter igjen for å fullføre en avbrutt sletting.",
  }[c.phase];
  const layout = c.groups.map((g) => {
    const box = el("article", "group-status"),
      top = el("div", "section-title"),
      pupils = c.seats.filter((s) => s.g === g.number);
    top.append(
      el("h2", "", "Bord " + g.number),
      el("span", "mini", pupils.length + " / 3"),
    );
    box.append(top, el("p", "", g.task));
    const list = el("ul");
    for (let n = 0; n < 3; n++) {
      const s = pupils.find((x) => x.seat === n);
      list.append(
        el(
          "li",
          "",
          s
            ? s.name +
                " · " +
                (s.done
                  ? s.interrupted
                    ? s.parts.length
                      ? "Avbrutt · delvis levert"
                      : "Avbrutt · uten opptak"
                    : "Levert"
                  : s.received
                    ? (c.phase === "recording" ? "Opptak mottas" : "Leverer") +
                      " · " +
                      sizeText(s.received)
                    : s.ready
                      ? "Klar"
                      : "Tilkoblet")
            : g.names[n] || "Ledig plass",
        ),
      );
    }
    box.append(list);
    if (c.phase === "open") {
      const b = el("button", "", "Kopier elevlenke");
      b.onclick = () => {
        const u = new URL("klasse.html", location.href);
        u.hash = "gruppe=" + g.code;
        navigator.clipboard
          .writeText(u.href)
          .then(() => message("Lenken til bord " + g.number + " er kopiert."))
          .catch(() => message(u.href));
      };
      box.append(el("strong", "code", prettyCode(g.code)), b);
    }
    return box;
  });
  const focused = document.activeElement;
  const index = [...$("groupStatus").querySelectorAll("button")].indexOf(
    focused,
  );
  $("groupStatus").replaceChildren(...layout);
  if (index >= 0)
    $("groupStatus")
      .querySelectorAll("button")
      [index]?.focus({ preventScroll: true });
}
async function refresh(id = active?.id) {
  if (!id || loading) return;
  loading = true;
  try {
    const c = await call("/classes/" + id);
    if (active?.id === id) render(c);
  } finally {
    loading = false;
  }
}
async function open(id) {
  clearInterval(timer);
  const c = await call("/classes/" + id);
  $("plan").hidden = true;
  $("library").hidden = true;
  $("dashboard").hidden = false;
  $("confirmed").checked = false;
  $("erase").disabled = true;
  render(c);
  timer = setInterval(() => {
    if (!busy && !document.hidden) refresh().catch((e) => message(e.message));
  }, 4500);
}
for (let number = 1; number <= fields.length; number++) {
  $("messageGroup").add(new Option("Bord " + number, String(number)));
}
$("instructionForm").onsubmit = (e) => {
  e.preventDefault();
  operate(async () => {
    const updated = await call("/classes/" + active.id + "/message", "POST", {
      group: Number($("messageGroup").value),
      text: $("instruction").value.trim(),
    });
    render({ ...active, messages: updated.messages });
    $("instruction").value = "";
    message("Beskjeden er sendt.");
  });
};
for (const action of ["start", "stop"])
  $(action).onclick = () =>
    operate(async () => {
      if (
        action === "start" &&
        active.seats.filter((s) => s.ready).length < 30 &&
        !confirm("Starte med de elevene som er klare?")
      )
        return;
      if (action === "stop" && !confirm("Avslutte opptaket for alle bord?"))
        return;
      await call("/classes/" + active.id + "/" + action, "POST");
      await refresh();
    });
$("cancel").onclick = () =>
  operate(async () => {
    if (!confirm("Forkaste denne økten før opptak? Gruppekodene blir stengt."))
      return;
    await call("/classes/" + active.id + "/delete", "POST", { cancel: true });
    resetDashboard();
    await list();
    message("Den ubrukte økten er slettet.");
  });
$("download").onclick = () =>
  operate(async () => {
    let handle;
    if (window.showSaveFilePicker)
      try {
        handle = await window.showSaveFilePicker({
          suggestedName: zipName(active.title),
          types: [
            {
              description: "Klassearkiv",
              accept: { "application/zip": [".zip"] },
            },
          ],
        });
      } catch (error) {
        if (
          error.name !== "SecurityError" &&
          error.name !== "NotSupportedError"
        )
          throw error;
      }
    const base = "/classes/" + active.id;
    await call(base + "/seal", "POST");
    const c = await call(base + "/manifest");
    $("progress").hidden = false;
    $("progress").value = 0;
    message("Henter og kontrollerer opptaksdelene …");
    try {
      await exportClass(c, token, handle, (n, total) => {
        $("progress").value = total ? n / total : 0;
      });
      localStorage.setItem(receiptKey(c), "1");
      message(
        "Alle filer er hentet og kontrollert. Åpne ZIP-filen før du kvitterer for sletting.",
      );
    } finally {
      $("progress").hidden = true;
      await refresh();
    }
  });
$("confirmed").onchange = () => ($("erase").disabled = !$("confirmed").checked);
$("erase").onclick = () =>
  operate(async () => {
    if (!$("confirmed").checked) return;
    const c = active;
    await call("/classes/" + c.id + "/delete", "POST", {
      confirm: true,
      revision: c.revision,
    });
    localStorage.removeItem(receiptKey(c));
    resetDashboard();
    await list();
    message(
      "Opptak, bilder, elevnavn, gruppeoppgaver og koder er slettet fra det aktive serverlageret.",
    );
  });
if (token)
  list().catch((e) => {
    message(e.message);
    if (e.status === 401) $("login").hidden = false;
  });

$("recover").onclick = () =>
  operate(async () => {
    if (
      !confirm(
        "Avslutte ventende elevspor nå? Delene som har nådd serveren blir med i arkivet. Elevene kan ikke ettersende flere deler.",
      )
    )
      return;
    await call("/classes/" + active.id + "/recover", "POST", { confirm: true });
    await refresh();
  });
