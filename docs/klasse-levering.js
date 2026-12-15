import { downloadZip } from "./vendor/client-zip-2.6.0.js";
import { downloadSubmission, teacherCall } from "./kafe-sky.js?v=sky3";
import { publishTasks } from "./kafe-oppgaver.js?v=kd43";
import { sizeText } from "./klasse-api.js";
import {
  credential,
  forgetLogin,
  saveLogin,
  savedLogin,
} from "./klasse-nokkel.js";

const $ = (id) => document.getElementById(id);
const formatDate = (t) =>
  new Date(t).toLocaleString("nb-NO", {
    dateStyle: "short",
    timeStyle: "short",
  });
const bytesIn = (files) => files.reduce((n, file) => n + file.bytes, 0);

export function registrationFor(set) {
  return {
    classCode: set.classCode,
    resolution: set.resolution,
    tables: set.tables.map(({ number, code, names, count }) => ({
      number,
      code,
      count: names?.length || count || 0,
    })),
  };
}

// The ZIP only contains complete, individually verified files. It is safe to
// download this snapshot even while other pupils are still uploading.
export function readyFilesVersion(manifest) {
  if (!manifest?.files?.length) return null;
  const files = manifest.files.map(({ id, bytes, parts }) => [
    id,
    bytes,
    parts,
  ]);
  if (new Set(files.map(([id]) => id)).size !== files.length) return null;
  return JSON.stringify(files.sort(([a], [b]) => a.localeCompare(b)));
}

// A deletion receipt is stricter. A newly stopped upload also invalidates any
// previous receipt, so its loss must be explicitly acknowledged by the teacher.
export function manifestVersion(manifest) {
  const ready = readyFilesVersion(manifest);
  if (!ready || manifest.pending !== 0) return null;
  const stalled = manifest.unfinished || [];
  if (!stalled.length) return ready;
  if (stalled.some((f) => f.active !== false || !f.id)) return null;
  return JSON.stringify([ready, stalled.map((f) => f.id).sort()]);
}

export function uploadSummary({ unfinished = [], pending = 0 }) {
  const active = unfinished.filter((u) => u.active);
  const stopped = unfinished.filter((u) => !u.active);
  const tables = (items) =>
    items.length
      ? " (bord " +
        [...new Set(items.map((f) => f.number))]
          .sort((a, b) => a - b)
          .join(", ") +
        ")"
      : "";
  return (
    (pending ? " · " + pending + " under opplasting" + tables(active) : "") +
    (stopped.length
      ? " · " + stopped.length + " stoppet" + tables(stopped)
      : "")
  );
}

function readyCount(n) {
  return n + (n === 1 ? " ferdig opptak" : " ferdige opptak");
}

// Pull only one verified pupil file at a time. Names and paths in the ZIP never
// come from a pupil-supplied string. All .kafe files sit in the same folder.
export async function* classroomFiles(files, load, progress) {
  const seats = new Map();
  let verified = 0;
  const ordered = [...files].sort(
    (a, b) => a.number - b.number || a.created - b.created,
  );
  for (const file of ordered) {
    const seat = (seats.get(file.number) || 0) + 1;
    seats.set(file.number, seat);
    const blob = await load(file, (n) => progress(verified + n));
    if (!blob?.size || blob.size !== file.bytes)
      throw Error("En elevfil var ufullstendig. Prøv å laste ned på nytt.");
    const name =
      "Bord-" +
      String(file.number).padStart(2, "0") +
      "-opptak-" +
      seat +
      ".kafe";
    yield { name, input: blob };
    verified += blob.size;
    progress(verified);
  }
}

async function saveDestination(name) {
  if (!window.showSaveFilePicker) return;
  try {
    return await window.showSaveFilePicker({
      suggestedName: name,
      types: [
        { description: "Klassearkiv", accept: { "application/zip": [".zip"] } },
      ],
    });
  } catch (e) {
    if (!["SecurityError", "NotSupportedError"].includes(e.name)) throw e;
  }
}

async function saveArchive(entries, total, handle, name) {
  const response = downloadZip(entries);
  if (handle) {
    await response.body.pipeTo(await handle.createWritable());
    return;
  }
  let dir, tmp, file;
  try {
    try {
      dir = await navigator.storage?.getDirectory?.();
    } catch {}
    if (dir) {
      tmp = "kafedialog-" + crypto.randomUUID() + ".tmp";
      const h = await dir.getFileHandle(tmp, { create: true });
      await response.body.pipeTo(await h.createWritable());
      file = await h.getFile();
    } else {
      if (total > 500e6)
        throw Error(
          "Nettleseren kan ikke lagre så store filer. Bruk Chrome eller Edge på en datamaskin.",
        );
      file = await response.blob();
    }
    const url = URL.createObjectURL(file),
      a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      if (tmp) dir.removeEntry(tmp).catch(() => {});
    }, 120000);
  } catch (e) {
    if (tmp) await dir.removeEntry(tmp).catch(() => {});
    throw e;
  }
}

function displayUsage(usage) {
  function meter(id, used, limit, estimate) {
    const bar = $(id + "Meter");
    bar.max = limit;
    bar.value = Math.min(used, limit);
    const left = Math.max(0, limit - used);
    $(id + "Details").textContent =
      sizeText(used) +
      " av " +
      sizeText(limit) +
      " · " +
      (estimate ? "inntil " : "ca. ") +
      sizeText(left) +
      " igjen";
  }
  meter("storage", usage.storageBytes, usage.storageLimit, false);
  meter("traffic", usage.egressBytes, usage.egressLimit, true);
  const day = (iso) =>
    new Date(iso).toLocaleDateString("nb-NO", {
      day: "numeric",
      month: "short",
    });
  $("quotaInfo").textContent =
    "Lagring viser alle filer i Rebus Platform nå. Supabase beregner snittet over tid. " +
    "Trafikk omfatter bare registrerte nedlastinger i Kafédialog fra " +
    day(usage.periodStart) +
    " til " +
    day(usage.periodEnd) +
    " Andre tjenester og prosjekter deler kvotene og kan redusere det som er igjen.";
}

export function setupDelivery({
  onClasses,
  onDeleted,
  onModeChange,
  onLoginStart,
}) {
  let key,
    selected,
    manifest,
    receipt,
    loading = false,
    busy = false,
    loginPending = false,
    savedInBrowser = false;
  let generation = 0;
  const status = (text) => ($("deliveryStatus").textContent = text);
  const access = (text) => ($("teacherAccessStatus").textContent = text);
  const enabled = () => !!key && $("cloudDelivery").checked;
  function mode() {
    $("teacherAccess").hidden = !!key;
    $("teacherAccount").hidden = !key;
    $("teacherMode").textContent = enabled()
      ? "Automatisk innlevering er på"
      : key
        ? "Privat innlevering er slått av · Bare lokal lagring"
        : "Lokal lagring · Bruk lærernøkkelen for å dele oppgaver og motta opptak automatisk.";
    $("teacherMode").classList.toggle("connected", enabled());
    $("deliveryMode").textContent = enabled()
      ? "Elevene beholder en lokal kopi. Serverkopiene slettes når du kvitterer, eller sju dager etter at du opprettet økten. Bruk bare med skolens godkjenning."
      : "Nye opptak lagres bare hos elevene. Be dem dele filene med deg etterpå.";
  }
  function updateButtons() {
    $("refreshDeliveries").disabled = busy || loading;
    $("downloadDeliveries").disabled =
      busy || loading || !readyFilesVersion(manifest);
    $("deliveryReceipt").hidden = !receipt;
    $("deleteDeliveries").disabled = !canDelete();
    $("confirmSaved").disabled = busy;
    $("confirmStalled").disabled = busy;
  }
  function canDelete() {
    return (
      !busy &&
      !loading &&
      receipt &&
      receipt.version === manifestVersion(manifest) &&
      $("confirmSaved").checked &&
      (!receipt.stalledIds.length || $("confirmStalled").checked)
    );
  }
  function lock(value) {
    busy = value;
    if ($("editGroups")) $("editGroups").disabled = value;
    for (const id of [
      "makeConversationCodes",
      "quickAssigned",
      "publishTask",
      "conversationSets",
      "connectTeacher",
      "rememberTeacher",
      "retryTeacher",
      "continueLocal",
      "recoverLogin",
      "forgetTeacher",
      "refreshUsage",
      "cloudDelivery",
      "teacherKeyFile",
      "retryRegistration",
      "cancelRegistration",
      "forgetConversation",
    ])
      $(id).disabled = value;
    $("makeConversationCodes").disabled = $("quickAssigned").disabled =
      value || loginPending;
    updateButtons();
  }
  const receiptKey = () => "fortellerom-kafe-kvittering/" + selected.classCode;
  function resetReceipt(discard = false) {
    if (discard) {
      try {
        sessionStorage.removeItem(receiptKey());
      } catch {}
    }
    receipt = null;
    $("confirmSaved").checked = false;
    $("confirmStalled").checked = false;
  }
  function offerReceipt({ files, unfinished = [] }, version) {
    receipt = {
      version,
      ids: files.map((f) => f.id),
      stalledIds: unfinished.map((f) => f.id),
    };
    $("stalledWarning").hidden = !unfinished.length;
    const incomplete = selected.tables
      .filter(
        (t) =>
          files.filter((f) => f.number === t.number).length <
          (t.count || t.names?.length || 3),
      )
      .map((t) => t.number);
    $("receiptSummary").textContent =
      files.length +
      (files.length === 1 ? " kontrollert fil i " : " kontrollerte filer i ") +
      "Kafédialog-" +
      selected.classCode +
      ".zip. " +
      (incomplete.length
        ? "Sjekk om noen mangler ved bord " + incomplete.join(", ") + ". "
        : "") +
      "Når du kvitterer, stenger innleveringen og alle serverkopiene for denne klassen slettes.";
    status(
      "Velg «Åpne nedlastet økt» for å kontrollere ZIP-filen og gjennomgå ett bord om gangen.",
    );
  }
  function showManifest(data) {
    manifest = data;
    const root=$("conversationCodes");
    root.lastManifest=data;
    root.dispatchEvent(new CustomEvent("classreceipts",{detail:data}));
    const version = manifestVersion(data);
    if (receipt && receipt.version !== version) {
      resetReceipt(true);
      status(
        "Innleveringene er endret. Last ned hele klassen på nytt før du kvitterer.",
      );
    }
    const { files, pending, expires, unfinished = [] } = data;
    if (!busy && !receipt && version) {
      try {
        if (sessionStorage.getItem(receiptKey()) === version)
          offerReceipt(data, version);
      } catch {}
    }
    const n = files.length;
    $("downloadDeliveries").textContent =
      n && (pending || unfinished.length)
        ? "Last ned " + readyCount(n) + " (.zip)"
        : "Last ned hele klassen (.zip)";
    $("deliverySummary").textContent =
      n +
      " opptak mottatt" +
      (n ? " · " + sizeText(bytesIn(files)) : "") +
      uploadSummary(data) +
      (pending || unfinished.length ? "." : "") +
      (pending && n ? " Du kan laste ned de ferdige opptakene nå." : "") +
      (unfinished.some((u) => !u.active)
        ? " Stoppede opplastinger har stått stille i minst 15 minutter. Be de berørte elevene prøve igjen eller gi deg den lokale .kafe-filen."
        : "");
    $("deliveryExpiry").textContent =
      (n
        ? "Beregn minst " +
          sizeText(2 * bytesIn(files)) +
          " ledig plass til ZIP-filen og de utpakkede opptakene. "
        : "") +
      "Serverkopiene slettes automatisk " +
      formatDate(expires) +
      ".";
    for (const table of selected.tables) {
      const count = files.filter((f) => f.number === table.number).length;
      const expected = table.count || table.names?.length;
      const details = unfinished
        .filter((u) => u.number === table.number)
        .map(
          (u) =>
            (u.active ? "Laster opp" : "Stoppet") +
            " · " + sizeText(u.stored) + " av " + sizeText(u.bytes),
        );
      const line = $("tableDelivery" + table.number);
      const slots = document.createElement("span");
      slots.dataset.initial = expected ? String(expected) : "";
      slots.textContent = expected ? " · " + expected + (expected === 1 ? " plass" : " plasser") : "";
      line.replaceChildren(count + " opptak", slots, ...details.map(detail => " · " + detail));
    }
    updateButtons();
  }
  function readManifest() {
    return teacherCall(key, "manifest", { classCode: selected.classCode });
  }
  async function refresh() {
    if (busy || loading || !selected) return;
    const current = ++generation;
    loading = true;
    updateButtons();
    try {
      const data = await readManifest();
      if (generation !== current) return;
      showManifest(data);
    } catch (e) {
      if (generation !== current) return;
      $("deliverySummary").textContent =
        "Kunne ikke oppdatere innleveringene. " + e.message;
      manifest = null;
      $("conversationCodes").lastManifest=null;
      $("conversationCodes").dispatchEvent(new CustomEvent("classreceipts",{detail:{}}));
    } finally {
      if (generation === current) {
        loading = false;
        updateButtons();
      }
    }
  }
  function select(set) {
    generation++;
    loading = false;
    $("conversationCodes").lastManifest=null;
    selected = set?.cloud && key ? set : null;
    $("classDelivery").hidden = !selected;
    manifest = null;
    resetReceipt();
    status("");
    $("deliverySummary").textContent = "Henter innleveringer …";
    $("deliveryExpiry").textContent = "";
    updateButtons();
    if (selected) refresh();
  }

  async function login(candidate, saved) {
    if (busy) return;
    const remember = saved?.remember ?? $("rememberTeacher").checked;
    loginPending = true;
    onLoginStart();
    lock(true);
    $("loginProblem").hidden = true;
    $("teacherMode").textContent = "Kobler til innlevering …";
    access("");
    try {
      if (!/^[a-f0-9]{64}$/.test(candidate))
        throw Error("Sjekk lærernøkkelen. Den skal inneholde 64 tegn.");
      const data = await teacherCall(candidate, "list");
      if (saved && savedLogin()?.key !== candidate)
        throw Error("Den lagrede nøkkelen er endret. Last siden på nytt.");
      const scope =
        !saved || saved.legacy
          ? saveLogin(candidate, remember)
          : remember
            ? "browser"
            : "tab";
      key = candidate;
      savedInBrowser = scope === "browser";
      loginPending = false;
      if (!savedInBrowser)
        access(
          scope === "page"
            ? "Nettleseren blokkerer lagring. Koble til på nytt når du laster siden på nytt."
            : "Nøkkelen gjelder bare i denne fanen. Ta vare på nøkkelfilen.",
        );
      $("teacherKey").value = $("teacherKeyFile").value = "";
      $("teacherAccess").open = false;
      $("recoverLogin").hidden = true;
      $("cloudDelivery").checked = true;
      mode();
      displayUsage(data.usage);
      lock(false);
      onClasses(data.classes);
    } catch (e) {
      key = null;
      savedInBrowser = false;
      loginPending = true;
      mode();
      $("teacherMode").textContent = "Kunne ikke koble til innlevering";
      access(e.message + " Prøv igjen eller velg lokal lagring.");
      $("teacherAccess").open = !saved || e.status === 403;
      $("recoverLogin").hidden = !savedLogin();
      $("retryTeacher").hidden = !saved;
      $("loginProblem").hidden = false;
    } finally {
      lock(false);
    }
  }
  $("teacherLogin").onsubmit = async (e) => {
    e.preventDefault();
    const file = $("teacherKeyFile").files[0];
    try {
      if (file?.size > 4096)
        throw Error("Velg tekstfilen som inneholder lærernøkkelen.");
      await login((file ? await file.text() : $("teacherKey").value).trim());
    } catch (e) {
      access(e.message);
    }
  };
  $("teacherKeyFile").onchange = () => {
    if ($("teacherKeyFile").files.length) $("teacherKey").value = "";
  };
  $("teacherKey").oninput = () => {
    $("teacherKeyFile").value = "";
  };
  $("cloudDelivery").onchange = () => {
    mode();
    onModeChange();
  };
  function leaveAccount(text) {
    key = null;
    savedInBrowser = loginPending = false;
    $("teacherKey").value = $("teacherKeyFile").value = "";
    $("rememberTeacher").checked = true;
    $("loginProblem").hidden = true;
    access(text);
    lock(false);
    mode();
    onClasses([]);
  }
  $("forgetTeacher").onclick = $("recoverLogin").onclick = () => {
    forgetLogin();
    leaveAccount(
      "Du er logget ut. Serverkopiene følger fortsatt fristen for sletting.",
    );
  };
  $("continueLocal").onclick = () =>
    leaveAccount("Lokal lagring er valgt for denne økten.");
  function restore() {
    const saved = savedLogin();
    if (saved) login(saved.key, saved);
    else onModeChange();
  }
  $("retryTeacher").onclick = () => {
    if (savedLogin()) restore();
    else leaveAccount("Den lagrede nøkkelen er fjernet.");
  };
  window.addEventListener("storage", (event) => {
    if (
      savedInBrowser &&
      (event.key === credential || event.key === null) &&
      savedLogin()?.key !== key
    )
      leaveAccount(
        "Lærertilgangen er endret i en annen fane. Last siden på nytt.",
      );
  });
  $("refreshUsage").onclick = async () => {
    lock(true);
    try {
      const data = await teacherCall(key, "list");
      displayUsage(data.usage);
      access("Forbruket er oppdatert.");
    } catch (e) {
      access(e.message);
    } finally {
      lock(false);
    }
  };
  $("refreshDeliveries").onclick = refresh;
  $("confirmSaved").onchange = updateButtons;
  $("confirmStalled").onchange = updateButtons;
  $("downloadDeliveries").onclick = async () => {
    if (busy || loading || !readyFilesVersion(manifest)) return;
    const partial = !manifestVersion(manifest);
    lock(true);
    resetReceipt(true);
    updateButtons();
    const progress = $("deliveryProgress");
    const name =
      "Kafédialog-" + selected.classCode + (partial ? "-ferdige.zip" : ".zip");
    let savedCount = 0;
    try {
      const handle = await saveDestination(name);
      const before = await readManifest();
      showManifest(before);
      const version = readyFilesVersion(before);
      if (!version) throw Error("Ingen ferdige opptak å laste ned ennå.");
      const files = before.files;
      progress.value = 0;
      progress.max = bytesIn(files);
      progress.hidden = false;
      status("Laster ned og kontrollerer hver elevfil. Hold fanen åpen.");
      const entries = classroomFiles(
        files,
        (file, fn) => downloadSubmission(key, selected.classCode, file, fn),
        (n) => {
          progress.value = n;
        },
      );
      await saveArchive(entries, progress.max, handle, name);
      savedCount = files.length;
      const after = await readManifest();
      showManifest(after);
      const receiptVersion = manifestVersion(before);
      const saved = "ZIP-filen inneholder " + readyCount(savedCount) + ". ";
      if (readyFilesVersion(after) !== version)
        return status(
          saved + "Nye filer kom til underveis. Last ned på nytt for å få med alle.",
        );
      if (partial || !receiptVersion || manifestVersion(after) !== receiptVersion)
        return status(
          saved +
            "Ingen serverkopier er slettet. Last ned på nytt når opplastingene er ferdige for å kunne kvittere.",
        );
      offerReceipt(after, receiptVersion);
      try {
        sessionStorage.setItem(receiptKey(), receiptVersion);
      } catch {}
    } catch (e) {
      status(
        savedCount
          ? "ZIP-filen er klar. Kunne ikke sjekke for nye innleveringer. Oppdater og last ned på nytt før du kvitterer."
          : e.name === "AbortError"
            ? "Nedlastingen ble avbrutt."
            : "Kunne ikke fullføre nedlastingen. " + e.message,
      );
    } finally {
      progress.hidden = true;
      lock(false);
    }
  };
  $("deleteDeliveries").onclick = async () => {
    if (!canDelete()) return;
    lock(true);
    status("Sletter serverkopiene …");
    const classCode = selected.classCode;
    try {
      const result = await teacherCall(key, "delete", {
        classCode,
        ids: receipt.ids,
        stalledIds: receipt.stalledIds,
      });
      if (!result.ok) throw Error("Prøv igjen.");
      resetReceipt(true);
      lock(false);
      onDeleted(classCode);
      access(
        "Innleveringen for " +
          classCode +
          " er stengt og serverkopiene er slettet.",
      );
      const owner = key;
      teacherCall(owner, "list")
        .then((data) => {
          if (key === owner) displayUsage(data.usage);
        })
        .catch(() => {});
    } catch (e) {
      if (e.status === 409) resetReceipt(true);
      status(
        "Slettingen er ikke bekreftet. " +
          e.message +
          " Oppdater eller prøv på nytt.",
      );
      $("confirmSaved").checked = false;
    } finally {
      lock(false);
    }
  };
  setInterval(() => {
    if (!document.hidden && selected) refresh();
  }, 20000);
  mode();
  return {
    enabled,
    select,
    restore,
    async setSeats(set, tables) {
      if (busy || !enabled() || selected !== set) throw Error("Velg økten på nytt.");
      lock(true);
      try {
        const response = await teacherCall(key, "setSeats", { classCode: set.classCode, tables });
        if (!response.ok) throw Error("Kunne ikke bekrefte antall plasser. Prøv igjen.");
      } finally {
        lock(false);
      }
    },
    refreshSeats() {
      if (selected && manifest) {
        if (receipt) offerReceipt(manifest, receipt.version);
        showManifest(manifest);
      }
    },
    async register(set, tasks, progress) {
      if (!key) throw Error("Koble til med lærernøkkelen først.");
      lock(true);
      try {
        const result = await teacherCall(key, "register", registrationFor(set));
        if (!result.ok) throw Error("Prøv igjen.");
        return await publishTasks(key, set, tasks, progress);
      } finally {
        lock(false);
      }
    },
    async publish(set, tasks, progress) {
      if (busy || !enabled() || selected !== set) throw Error("Velg økten på nytt.");
      lock(true);
      try {
        return await publishTasks(key, set, tasks, progress);
      } finally {
        lock(false);
      }
    },
  };
}
