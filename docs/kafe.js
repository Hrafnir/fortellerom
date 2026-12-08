import { el } from "./view.js";
import { clock } from "./project.js";
import { cleanCode, validCode, formatCode } from "./kafe-room.js";
import { hostRoom } from "./kafe-host.js";
import { joinStudent } from "./kafe-student.js";
import { openReview } from "./kafe-review.js";
import {
  listSessions,
  restore,
  decodeSession,
  storeImported,
  deleteSession,
} from "./kafe-store.js";

const $ = (id) => document.getElementById(id);
let room = null;
function status(t) {
  $("status").textContent = t;
}
function page(id) {
  for (const view of ["home", "host", "student", "review"])
    $(view).hidden = view !== id;
}
async function library() {
  try {
    const sessions = await listSessions();
    $("savedList").replaceChildren(
      ...sessions.map((s) => {
        const row = el("div", "library-row"),
          text = el("div"),
          buttons = el("div", "actions");
        text.append(
          el("strong", "", s.title),
          el(
            "p",
            "",
            new Date(s.created).toLocaleString("nb-NO") +
              " · " +
              s.people.length +
              " elevspor" +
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
    room = joinStudent(code, name, status);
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
$("archive").onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const s = await decodeSession(file);
    let persisted = true;
    try {
      await storeImported(s);
    } catch {
      persisted = false;
    }
    review(s, persisted);
  } catch (err) {
    status(err.message);
  }
};
const code = cleanCode(location.hash.slice(1));
if (validCode(code)) $("joinCode").value = formatCode(code);
home();
