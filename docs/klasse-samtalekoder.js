import { rememberPlan } from "./kafe-vurdering.js?v=kd44";
import {
  createClassCode,
  createConversationCode,
  isCodePart,
  readConversationCode,
} from "./kafe-samtalekode.js?v=sky2";
import { el, icon } from "./view.js";
import { setupDelivery } from "./klasse-levering.js?v=kd50";
import { matchingSets } from "./kafe-tilkobling.js";

const prefix = "fortellerom-samtalekoder/";
const $ = (id) => document.getElementById(id);
function storeSet(set) {
  if (set.cloud) {
    const names = Object.fromEntries(set.tables.map((t) => [t.code, t.names]));
    sessionStorage.setItem(prefix + set.id, JSON.stringify(names));
  } else localStorage.setItem(prefix + set.id, JSON.stringify(set));
}
function setLabel(set) {
  return (
    set.classCode +
    " · " +
    new Date(set.created).toLocaleString("nb-NO", {
      dateStyle: "short",
      timeStyle: "medium",
    }) +
    " · " +
    set.tables.length +
    " bord · " +
    (set.cloud ? "Privat innlevering" : "Lokalt")
  );
}
function taskLabel(table) {
  const count = table.imageCount || 0;
  const parts = [];
  if (table.hasTask) parts.push("Oppgavetekst");
  if (count) parts.push(count === 1 ? "1 bilde" : count + " bilder");
  return parts.length ? parts.join(" og ") + " delt" : "Ingen oppgave delt";
}
export function setupConversationCodes(pupilURL, assignedTables, updateLinks, getTasks) {
  const sets = new Map();
  let active, pending;
  const count = $("conversationCount"),
    result = $("conversationResult");
  for (let i = 1; i <= 10; i++) count.add(new Option(i, i));
  count.value = "10";
  const status = (text) => ($("conversationState").textContent = text);
  const taskStatus = (text) => ($("taskStatus").textContent = text);
  const materials = (set) => getTasks(set.tables).filter((t) => t.task || t.files.length);
  function updateTaskControls() {
    $("taskSharing").hidden = !delivery.enabled();
    $("openTaskSetup").hidden = $("publishTask").hidden = !active?.cloud;
    $("taskHint").textContent = active?.cloud
      ? "Send til den åpne klassen med knappen under. Lager du nye klassekoder, følger valgte oppgaver og bilder med."
      : "Valgte oppgaver og bilder deles automatisk når du oppretter økten.";
    taskStatus("");
    if (!active?.cloud) return;
    $("publishTask").textContent = "Send oppgave og bilder til " + active.classCode;
    $("openTaskSetup").textContent = active.tables.some(t => t.taskRevision)
      ? "Endre oppgave og bilder" : "Del oppgave og bilder med " + active.classCode;
  }
  $("openTaskSetup").onclick = () => {
    $("preparedSetup").open = true;
    $("common").scrollIntoView({ block: "center" });
    $("common").focus({ preventScroll: true });
  };
  function changed() {
    if (!active?.cloud) return;
    taskStatus(materials(active).length
      ? "Valgt på denne maskinen. Trykk på send-knappen for å dele endringene."
      : "");
  }
  $("plan").addEventListener("input", (event) => {
    if (event.target.closest(".picture-picker") || event.target.id === "commonTask" ||
        event.target.matches("#groupPlans textarea")) changed();
  });
  for (const id of ["common", "different"]) $(id).addEventListener("click", changed);
  $("publishTask").onclick = async () => {
    const set = active;
    if (!set?.cloud) return;
    const tasks = materials(set);
    if (!tasks.length) {
      taskStatus("Skriv en oppgave eller velg bilder til minst ett av bordene i " + set.classCode + ".");
      return;
    }
    const replacing = tasks.filter((t) =>
      set.tables.some((d) => d.number === t.number && d.taskRevision));
    if (replacing.length && !confirm(
      "Erstatte oppgavetekst og bilder ved bord " + replacing.map((t) => t.number).join(", ") +
      " i " + set.classCode + "? Bare innholdet du nå har valgt blir synlig for elevene.",
    )) return;
    try {
      const n = await delivery.publish(set, tasks, taskStatus);
      for (const t of set.tables) $("tableTask" + t.number).textContent = taskLabel(t);
      taskStatus("Delt med " + n + " av " + set.tables.length + " bord i " + set.classCode +
        ". Elevene får oppgaven automatisk.");
    } catch (e) {
      taskStatus("Kunne ikke bekrefte delingen. " + e.message);
    }
  };
  const quality = $("conversationResolution");
  quality.onchange = () => {
    $("resolution").value = quality.value;
    $("resolution").dispatchEvent(new Event("change"));
  };
  $("resolution").addEventListener("change", () => {
    quality.value = $("resolution").value;
  });
  const delivery = setupDelivery({
    onLoginStart() {
      pending = null;
      $("registrationProblem").hidden = true;
      show(null);
      updateLinks(true);
      $("connectionName").hidden = $("conversationForm").hidden = true;
      status("");
    },
    onModeChange: changeMode,
    onClasses(classes) {
      for (const [id, set] of sets) if (set.cloud) sets.delete(id);
      for (const item of classes.filter((c) => !c.deleting)) {
        const id = "sky-" + item.classCode;
        // Names never leave this browser as part of the register request.
        let local;
        try {
          local = JSON.parse(sessionStorage.getItem(prefix + id));
        } catch {}
        const set = {
          ...item,
          id,
          cloud: true,
          tables: item.tables.map((t) => ({
            ...t,
            names: local?.[t.code],
          })),
        };
        sets.set(id, set);
      }
      changeMode();
    },
    onDeleted(classCode) {
      const id = "sky-" + classCode;
      sets.delete(id);
      try {
        sessionStorage.removeItem(prefix + id);
      } catch {}
      status("");
      show(latest());
    },
  });
  const visibleSets = () => matchingSets(sets, delivery.enabled());
  const latest = () => visibleSets()[0];
  function changeMode() {
    pending = null;
    $("connectionName").hidden = $("conversationForm").hidden = false;
    $("registrationProblem").hidden = true;
    status("");
    show(null);
    updateLinks(delivery.enabled());
    show(latest());
    if (delivery.enabled() && !active)
      status("Innlevering er aktivert. Lag nye samtalekoder for å åpne bordene.");
  }
  async function copy(text, message) {
    try {
      await navigator.clipboard.writeText(text);
      status(message);
    } catch {
      status(text);
    }
  }
  function show(set) {
    if (set && set.cloud !== delivery.enabled()) set = null;
    active = set;
    queueMicrotask(() => result.dispatchEvent(new Event("tablesChanged")));
    updateTaskControls();
    result.hidden = !set;
    $("makeConversationCodes").textContent = delivery.enabled()
      ? set
        ? "Lag nye Supabase-koder"
        : "Lag Supabase-koder"
      : set
        ? "Lag nye lokale koder"
        : "Lag lokale koder";
    delivery.select(null);
    if (!set) {
      $("classCodeDisplay").textContent = "";
      $("conversationCodes").replaceChildren();
      $("conversationSets").replaceChildren();
      return;
    }
    const visible = visibleSets();
    $("conversationTitle").textContent =
      "Samtalekoder · " + set.tables.length + " bord";
    $("conversationHistory").hidden = visible.length < 2;
    $("forgetConversation").hidden = set.cloud;
    $("classDeliveryLabel").textContent =
      set.resolution +
      "p · " +
      (set.cloud
        ? "Automatisk innlevering og lokal kopi"
        : "Bare lokal lagring");
    $("conversationClass").classList.toggle("local-only", !set.cloud);
    $("classCodeDisplay").textContent = set.classCode;
    // Keep classroom codes in the URL fragment, never send names or room keys.
    const reviewLink = "./kafe.html?v=kd42#samle/" + set.classCode;
    $("reviewDownloads").href = reviewLink;
    $("conversationSets").replaceChildren(
      ...visible.map((item) => new Option(setLabel(item), item.id)),
    );
    $("conversationSets").value = set.id;
    $("conversationCodes").replaceChildren(
      ...set.tables.map((t) => {
        const row = el("details", "desk3");
        row.id="deskTile"+t.number;
        const summary=el("summary");
        row.append(summary);
        const heading = el("div");
        heading.append(el("strong", "", "Bord " + t.number));
        const code = el("div", "conversation-digits");
        code.append(
          el("small", "", "Bordkode"),
          el("code", "group-share-code", t.code.slice(-4)),
        );
        const open = el("a", "pupil-at-table", "Elevlenke");
        open.setAttribute("aria-label", "Åpne bord " + t.number + " som elev");
        open.dataset.pupilLink = t.code;
        open.href = pupilURL(t.code, set.cloud);
        open.target = "_blank";
        open.rel = "noopener noreferrer";
        const review = el("a", "review-table");
        review.href = reviewLink + "/" + t.number;
        review.target = "_blank";
        review.rel = "noopener";
        review.setAttribute("aria-label",  "Åpne nedlastede filer fra bord " + t.number);
        review.append(icon("play"), "Åpne filer");
        const actions = el("div", "table-links");
        actions.append(review, open);
        summary.append(heading, code, el("small", "desk-names"),
          el("span","desk-status",set.cloud?"Venter på elever":"Lokale opptak"));
        row.append(el("div","desk-advice"),el("div","desk-people"),actions);
        if (set.cloud) {
          const state = el("small", "table-delivery", "Henter status …");
          state.id = "tableDelivery" + t.number;
          const task = el("small", "table-task", taskLabel(t));
          task.id = "tableTask" + t.number;
          const live = el("div", "live-board");
          live.id = "liveBoard" + t.number;
          live.hidden = true;
          summary.append(state);
          row.append(task,live);
        }
        return row;
      }),
    );
    if (set.cloud) delivery.select(set);
  }
  try {
    for (const key of Object.keys(localStorage).filter((k) =>
      k.startsWith(prefix),
    )) {
      try {
        const set = JSON.parse(localStorage.getItem(key));
        if (
          set?.id === key.slice(prefix.length) &&
          set.cloud === false &&
          [360, 480, 720].includes(set.resolution) &&
          Number.isFinite(set.created) &&
          isCodePart(set.classCode) &&
          Array.isArray(set.tables) &&
          set.tables.length &&
          set.tables.every((t) => {
            const parsed = readConversationCode(t.code);
            return (
              parsed &&
              parsed.cloud === false &&
              parsed.resolution === set.resolution &&
              parsed.code === t.code &&
              parsed.number === t.number &&
              t.code.startsWith(set.classCode + "-")
            );
          })
        )
          sets.set(set.id, set);
      } catch {
        /* Other saved sets are still usable. */
      }
    }
  } catch {
    /* Codes can still be generated without browser storage. */
  }
  delivery.restore();
  function generate(tables, plan) {
    if ($("makeConversationCodes").disabled || $("conversationForm").hidden)
      return;
    const resolution = Number(quality.value);
    const cloud = delivery.enabled();
    const usedClasses = new Set([...sets.values()].map((set) => set.classCode));
    let classCode;
    do {
      classCode = createClassCode(resolution, cloud);
    } while (usedClasses.has(classCode));
    const set = {
      id: cloud ? "sky-" + classCode : crypto.randomUUID(),
      created: Date.now(),
      classCode,
      cloud,
      resolution,
      tables: tables.map(({ number, names, count = names?.length || 3 }) => ({
        number,
        names,
        count,
        code: createConversationCode(
          number,
          count,
          classCode,
          resolution,
          cloud,
        ),
      })),
    };
    if (plan) set.plan = { ...plan, created: set.created };
    return activate(set);
  }
  async function activate(set) {
    pending = null;
    $("registrationProblem").hidden = true;
    if (set.cloud) {
      show(null);
      status("Åpner privat innlevering …");
      try {
        await delivery.register(set, materials(set), status);
      } catch (e) {
        pending = set;
        $("registrationProblem").hidden = false;
        status(
          "Kunne ikke bekrefte privat innlevering. Ingen koder er delt. " +
            e.message,
        );
        $("retryRegistration").focus();
        return;
      }
    }
    sets.set(set.id, set);
    show(set);
    result.dispatchEvent(new Event("tablesCreated"));
    const shared = set.tables.filter((t) => t.taskRevision).length;
    if (shared) taskStatus("Delt med " + shared + " av " + set.tables.length + " bord i " + set.classCode + ".");
    $("conversationTitle").focus();
    try {
      if (set.plan) rememberPlan(set.tables, set.plan);
      storeSet(set);
      status(
        set.cloud
          ? "Privat innlevering er åpen. Del elevlenken og kodene."
          : "Dette er lokale koder. Elevene må dele de nedlastede filene med deg.",
      );
    } catch {
      status(
        "Kopier kodene før du lukker fanen. Nettleseren kunne ikke lagre dem.",
      );
    }
  }
  async function saveGroups(set, { groups, changes }) {
    if (active !== set || set.cloud !== delivery.enabled()) throw Error("Åpne økten på nytt.");
    if (set.cloud && changes.length) await delivery.setSeats(set, changes);
    // Keep the same objects, monitor subscriptions, links and open cards.
    set.tables.forEach((table, i) => Object.assign(table, groups[i]));
    try {
      storeSet(set);
      status("Gruppene er lagret. Bruk de samme kodene." +
        (!set.cloud && changes.length ? " Be elevene velge riktig antall ved bordet før start." : ""));
    } catch {
      status(set.cloud
        ? "Plassene er oppdatert. Nettleseren kunne ikke huske navnene ved ny innlasting."
        : "Gruppene er oppdatert på siden. Nettleseren kunne ikke lagre dem til neste gang.");
    }
    if (changes.length && set.cloud) delivery.refreshSeats();
    $("showDeskNames").dispatchEvent(new Event("change"));
  }
  $("retryRegistration").onclick = () => {
    if (pending) activate(pending);
  };
  $("cancelRegistration").onclick = () => {
    pending = null;
    $("registrationProblem").hidden = true;
    status("");
    show(latest());
  };
  $("conversationForm").onsubmit = (event) => {
    event.preventDefault();
    generate(
      Array.from({ length: Number(count.value) }, (_, i) => ({
        number: i + 1,
        count: Number($("conversationSize").value),
      })),
    );
  };
  $("quickAssigned").onclick = () => {
    try {
      const tables = assignedTables()
        .map((names, i) => ({ number: i + 1, names }))
        .filter((t) => t.names.length);
      if (!tables.length) {
        $("seatMessage").textContent =
          "Fyll inn elevene ved bordene, eller lag koder øverst på siden.";
        $("names").focus();
        return;
      }
      generate(tables);
    } catch (e) {
      $("seatMessage").textContent = e.message;
    }
  };
  $("conversationSets").onchange = (event) => {
    show(sets.get(event.target.value));
    $("conversationHistory").open = false;
    status("");
  };
  $("copyConversationCodes").onclick = () => {
    if (!active || active.cloud !== delivery.enabled()) return;
    const lines = [
      pupilURL(null, active.cloud),
      "",
      "Klassekode " + active.classCode,
      "",
      "Bordkoder",
      ...active.tables.map(
        (t) => "Bord " + t.number + " · " + t.code.slice(-4),
      ),
    ];
    copy(lines.join("\n"), "Elevlenken og samtalekodene er kopiert.");
  };
  $("forgetConversation").onclick = () => {
    if (
      !confirm(
        "Fjerne disse samtalekodene fra oversikten på denne maskinen? Elevene kan fortsatt bruke koder du har delt.",
      )
    )
      return;
    try {
      localStorage.removeItem(prefix + active.id);
    } catch {
      status("Nettleseren kunne ikke fjerne kodene. Prøv igjen.");
      return;
    }
    sets.delete(active.id);
    show(latest());
    status("Kodesettet er fjernet fra denne maskinen.");
  };
  return {
    active: () => active, sets: visibleSets, enabled: delivery.enabled,
    show, generate, getTasks, saveGroups, suspend: () => delivery.select(null),
  };
}
