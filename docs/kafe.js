import {
  collectFiles,
  collectTracks,
  collectionKey,
  roundLabel,
  sourceMetadata,
  addPreviousTracks,
} from "./kafe-samle.js?v=sky2";
import { copyLibrary } from "./kafe-elevfil.js?v=sky2";
import { el } from "./view.js";
import { clock } from "./project.js";
import { cleanCode, validCode, formatCode } from "./kafe-room.js";
import { hostRoom } from "./kafe-host.js";
import { joinStudent } from "./kafe-student.js";
import { openReview } from "./kafe-review.js?v=sky2";
import {
  listSessions,
  restore,
  decodeSession,
  storeImported,
  deleteSession,
} from "./kafe-store.js?v=sky2";

const $ = (id) => document.getElementById(id);
let room = null;
const copies = copyLibrary($("pupilCopies"));
function status(t) {
  $("status").textContent = t;
}
function page(id) {
  for (const view of ["home", "host", "student", "review"])
    $(view).hidden = view !== id;
  $("pupilCopies").hidden = id === "host" || id === "review";
}
async function library() {
  try {
    const sessions = (await listSessions()).filter((s) => !s.pupilCopy);
    $("savedList").replaceChildren(
      ...sessions.map((s) => {
        const row = el("div", "library-row"),
          text = el("div"),
          buttons = el("div", "actions");
        text.append(
          el(
            "strong",
            "",
            [s.title, roundLabel(s), s.manualSync && "Justert synk"]
              .filter(Boolean)
              .join(" · "),
          ),
          el(
            "p",
            "",
            new Date(s.created).toLocaleString("nb-NO") +
              " · " +
              s.people.length +
              " elevspor" +
              (s.collectionKey
                ? " (" + s.people.map((p) => p.name).join(", ") + ")"
                : "") +
              (s.active ? " · avbrutt økt" : " · " + clock(s.duration)),
          ),
        );
        const open = el("button", "", "Gjennomgå"),
          remove = el("button", "subtle", "Slett");
        open.onclick = async () => {
          try {
            review(await restore(s.id), true);
          } catch (e) {
            status(e.message);
          }
        };
        remove.onclick = async () => {
          if (confirm("Slette økten og lærernotatene fra denne nettleseren?")) {
            try {
              await deleteSession(s.id);
              await library();
            } catch {
              status("Kunne ikke slette den lokale økten.");
            }
          }
        };
        buttons.append(open, remove);
        row.append(text, buttons);
        return row;
      }),
    );
    if (!sessions.length)
      $("savedList").textContent =
        "Økter du tar opp eller åpner, lagres i denne nettleseren.";
  } catch {
    $("savedList").textContent =
      "Nettleseren tillater ikke lokal øktlagring. Du kan fortsatt åpne en øktfil.";
  }
}
function home() {
  room = null;
  status("");
  page("home");
  library();
}
function review(session, persist) {
  room = null;
  for (const video of $("collectionReport").querySelectorAll("video"))
    video.pause();
  page("review");
  status(
    persist === false
      ? "Lokal lagring mislyktes. Last ned øktfilen før du lukker siden."
      : "Velg en elev for å se og høre elevens spor.",
  );
  openReview(session, { persist, status, onExit: home });
}
$("hostForm").onsubmit = (e) => {
  e.preventDefault();
  const title = $("topic").value.trim();
  if (!title) return;
  try {
    page("host");
    status("Oppretter rom …");
    room = hostRoom(title, status, review);
  } catch (e) {
    home();
    status(e.message);
  }
};
$("joinForm").onsubmit = (e) => {
  e.preventDefault();
  const code = cleanCode($("joinCode").value),
    name = $("studentName").value.trim();
  if (!validCode(code)) {
    status("Skriv inn de åtte tegnene fra lærerens romkode.");
    return;
  }
  if (!name) return;
  try {
    page("student");
    status("Kobler til lærerrommet …");
    room = joinStudent(code, name, status, copies);
  } catch (e) {
    home();
    status(e.message);
  }
};
for (const button of document.querySelectorAll(".leave"))
  button.onclick = async () => {
    if (!room) return;
    if (room.busy() && !confirm("Avslutte din deltakelse i økten?")) return;
    if (room.busy() && room.finish) {
      await room.finish();
      return;
    }
    room.close();
    home();
  };
window.addEventListener("beforeunload", (e) => {
  if (room?.busy()) e.preventDefault();
});
$("openArchive").onclick = () => $("archive").click();
$("collect").onclick = () => $("individualFiles").click();
const previewUrls = new Set();
// Used only when the browser refuses durable local storage.
const temporaryTables = new Map();

function manualSync(table, wrap, open) {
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
}

async function collectBatch(files) {
  const { tables, warnings } = await collectFiles(files, decodeSession);
  const report = $("collectionReport");
  for (const url of previewUrls) URL.revokeObjectURL(url);
  previewUrls.clear();
  report.replaceChildren(el("h3", "", "Samlede elevfiler"));
  report.hidden = false;
  for (const text of warnings) report.append(el("p", "", text));
  const existing = new Map();
  let saved = [];
  try {
    saved = await listSessions();
    for (const s of saved)
      if (s.collectionKey) existing.set(s.collectionKey, s.id);
  } catch {}
  saved.push(...temporaryTables.values());
  async function save(table) {
    const s = table.project,
      key = collectionKey(table.sessions);
    if (existing.has(key)) return existing.get(key);
    s.collectionKey = key;
    s.sourceTracks = sourceMetadata(table.sessions);
    s.manualSync = !!table.manual;
    try {
      await storeImported(s);
      existing.set(key, s.id);
      temporaryTables.delete(key);
      return s.id;
    } catch {
      temporaryTables.set(key, s);
      return null;
    }
  }
  async function open(table) {
    try {
      const id = await save(table);
      review(id ? await restore(id) : table.project, !!id);
      status(
        [
          table.project.people.length +
            " elevspor. " +
            (table.marked
              ? "Synkronisert etter felles synkmerke."
              : table.commonStart
                ? "Synkronisert etter gruppens felles start."
                : table.project.people.length > 1
                  ? "Kontroller plasseringen på tidslinjen."
                  : ""),
          ...table.warnings,
          table.manual &&
            "Den opprinnelige versjonen med eventuelle notater og filmklipp ligger fortsatt i øktlisten.",
          ...warnings,
          !id &&
            "Lagring i nettleseren mislyktes. Last ned øktfilen før du lukker fanen.",
        ]
          .filter(Boolean)
          .join(" "),
      );
    } catch (e) {
      status(e.message);
    }
  }
  const handled = [];
  for (const incoming of tables) {
    let table;
    try {
      table = await addPreviousTracks(incoming, saved, (id) => {
        for (const item of temporaryTables.values())
          if (item.id === id) return item;
        return restore(id);
      });
    } catch {
      report.append(
        el(
          "p",
          "",
          incoming.project.title +
            " – Kunne ikke lese tidligere spor fra dette bordet. Velg alle elevfilene fra runden på nytt.",
        ),
      );
      continue;
    }
    if (
      !existing.has(collectionKey(table.sessions)) &&
      saved.some((s) => s.group === table.project.group && s.collectionKey)
    ) {
      table.warnings.push(
        "En ny versjon samler elevsporene. Tidligere notater og filmklipp ligger i den forrige versjonen i øktlisten.",
      );
    }
    handled.push(table);
    const wrap = el("section", "collection-table"),
      p = table.project;
    wrap.append(
      el("h4", "", [p.title, roundLabel(p)].filter(Boolean).join(" · ")),
      el("p", "", p.people.map((v) => v.name).join(", ")),
    );
    for (const msg of table.warnings) wrap.append(el("p", "", msg));
    const btn = el("button", "", "Åpne bordet");
    btn.onclick = () => open(table);
    wrap.append(btn);
    manualSync(table, wrap, open);
    report.append(wrap);
    if (!(await save(table)))
      wrap.append(
        el(
          "p",
          "",
          "Åpne bordet og last ned øktfilen før du lukker fanen. Nettleseren kunne ikke lagre prosjektet.",
        ),
      );
  }
  const add = el("button", "subtle", "Legg til flere elevfiler");
  add.onclick = () => $("collect").click();
  report.append(add);
  if (handled.length === 1 && tables.length === 1) await open(handled[0]);
  else {
    await library();
    status(
      handled.length
        ? handled.length + " bordprosjekter er klare."
        : "Ingen lesbare elevfiler. Se filoversikten.",
    );
    report.scrollIntoView({ block: "nearest" });
  }
}

async function importFiles(e, multi) {
  const files = [...e.target.files];
  e.target.value = "";
  if (!files.length) return;
  try {
    if (multi) {
      $("collect").disabled = true;
      status("Kontrollerer elevfilene …");
      await collectBatch(files);
      return;
    }
    const s = await decodeSession(files[0]);
    let persisted = true;
    try {
      await storeImported(s);
    } catch {
      persisted = false;
    }
    review(s, persisted);
  } catch (err) {
    status(err.message);
  } finally {
    if (multi) $("collect").disabled = false;
  }
}
$("archive").onchange = (e) => importFiles(e, false);
$("individualFiles").onchange = (e) => importFiles(e, true);
const code = cleanCode(location.hash.slice(1));
if (validCode(code)) $("joinCode").value = formatCode(code);
home();
if (location.hash === "#samle") $("collect").focus();
