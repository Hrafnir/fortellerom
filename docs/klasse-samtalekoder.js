import {
  createConversationCode,
  readConversationCode,
} from "./kafe-samtalekode.js";
import { el } from "./view.js";

const prefix = "fortellerom-samtalekoder/";
const $ = (id) => document.getElementById(id);
function setLabel(set) {
  return (
    new Date(set.created).toLocaleString("nb-NO", {
      dateStyle: "short",
      timeStyle: "medium",
    }) +
    " · " +
    set.tables.length +
    " bord"
  );
}
export function setupConversationCodes(pupilURL, assignedTables) {
  const sets = new Map();
  let active;
  const count = $("conversationCount"),
    result = $("conversationResult");
  for (let i = 1; i <= 10; i++) count.add(new Option(i, i));
  count.value = "10";
  const status = (text) => ($("conversationState").textContent = text);
  const link = (code) => {
    const url = new URL(pupilURL);
    url.hash = "gruppe=" + code;
    return url.href;
  };
  async function copy(text, message) {
    try {
      await navigator.clipboard.writeText(text);
      status(message);
    } catch {
      status(text);
    }
  }
  function show(set) {
    active = set;
    result.hidden = !set;
    if (!set) return;
    $("conversationTitle").textContent = "Samtalekoder · " + setLabel(set);
    $("conversationSets").replaceChildren(
      ...[...sets.values()]
        .sort((a, b) => b.created - a.created)
        .map((item) => new Option(setLabel(item), item.id)),
    );
    $("conversationSets").value = set.id;
    $("conversationCodes").replaceChildren(
      ...set.tables.map((t) => {
        const row = el("div", "conversation-row");
        const heading = el("div");
        heading.append(el("strong", "", "Bord " + t.number));
        if (t.names?.length)
          heading.append(el("small", "", t.names.join(", ")));
        const code = el("code", "group-share-code", t.code);
        const open = el("a", "", "Åpne bord " + t.number);
        open.href = link(t.code);
        open.target = "_blank";
        open.rel = "noopener noreferrer";
        row.append(heading, code, open);
        return row;
      }),
    );
  }
  try {
    for (const key of Object.keys(localStorage).filter((k) =>
      k.startsWith(prefix),
    )) {
      try {
        const set = JSON.parse(localStorage.getItem(key));
        if (
          set?.id === key.slice(prefix.length) &&
          Number.isFinite(set.created) &&
          Array.isArray(set.tables) &&
          set.tables.length &&
          set.tables.every(
            (t) => readConversationCode(t.code)?.number === t.number,
          )
        )
          sets.set(set.id, set);
      } catch {
        /* Other saved sets are still usable. */
      }
    }
  } catch {
    /* Codes can still be generated without browser storage. */
  }
  const latest = () =>
    [...sets.values()].sort((a, b) => b.created - a.created)[0];
  show(latest());
  function generate(tables) {
    const used = new Set(
      [...sets.values()].flatMap((set) => set.tables.map((t) => t.code)),
    );
    const set = {
      id: crypto.randomUUID(),
      created: Date.now(),
      tables: tables.map(({ number, names }) => {
        let code;
        do {
          code = createConversationCode(number, names?.length || 0);
        } while (used.has(code));
        used.add(code);
        return { number, names, code };
      }),
    };
    sets.set(set.id, set);
    show(set);
    $("makeConversationCodes").textContent = "Lag nye samtalekoder";
    $("conversationTitle").focus();
    try {
      localStorage.setItem(prefix + set.id, JSON.stringify(set));
      status("Kodene er klare til å deles.");
    } catch {
      status(
        "Kopier kodene før du lukker fanen. Nettleseren kunne ikke lagre dem.",
      );
    }
  }
  if (active) $("makeConversationCodes").textContent = "Lag nye samtalekoder";
  $("conversationForm").onsubmit = (event) => {
    event.preventDefault();
    generate(
      Array.from({ length: Number(count.value) }, (_, i) => ({
        number: i + 1,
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
          "Fyll inn elevene ved bordene, eller bruk «Lag samtalekoder» øverst.";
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
    status("");
  };
  $("copyConversationCodes").onclick = () => {
    const lines = active.tables.map((t) => "Bord " + t.number + " · " + t.code);
    copy(
      [pupilURL, "", ...lines].join("\n"),
      "Elevlenken og samtalekodene er kopiert.",
    );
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
    if (!active) $("makeConversationCodes").textContent = "Lag samtalekoder";
    status("Kodesettet er fjernet fra denne maskinen.");
  };
}
