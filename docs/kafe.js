import { receiveProject, confirmProject } from "./kafe-fane.js?v=kd42";
import { acceptProjects, installHelp } from "./kafe-prosjekt.js?v=kd40";
import { progressText } from "./kafe-vurdering.js?v=kd44";
import { roundLabel } from "./kafe-samle.js?v=kd44";
import { setupRecordingBrowser } from "./kafe-gjennomgang.js?v=kd44";
import { copyLibrary } from "./kafe-elevfil.js?v=kd44";
import { el } from "./view.js";
import { clock } from "./project.js";
import { cleanCode, validCode, formatCode } from "./kafe-room.js";
import { hostRoom } from "./kafe-host.js?v=kd44";
import { joinStudent } from "./kafe-student.js?v=kd44";
import { openReview } from "./kafe-review.js?v=kd44";
import {
  listSessions,
  restore,
  deleteSession,
} from "./kafe-store.js?v=kd44";

const $ = (id) => document.getElementById(id);
let room = null;
const projectId = /^#prosjekt\/([a-f0-9-]{36})$/.exec(location.hash)?.[1];
const code = projectId ? "" : cleanCode(location.hash.slice(1));
const liveRoom = validCode(code) || new URLSearchParams(location.search).has("rom");
const demo = location.hash === "#demo";
const copies = demo ? null : copyLibrary($("pupilCopies"));
function status(t) {
  $("status").textContent = t;
}
function page(id) {
  for (const view of ["home", "host", "student", "review"])
    $(view).hidden = view !== id;
  $("pupilCopies").hidden = id === "host" || id === "review";
  $("roomHeading").hidden = id === "review" || (id === "home" && !liveRoom);
}
async function library() {
  try {
    const sessions = (await listSessions()).filter((s) => !s.pupilCopy);
    sessions.sort((a, b) => (b.lastReview || b.created) - (a.lastReview || a.created));
    $("savedProjects").hidden = !sessions.length;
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
              (s.project?.exportedAt ? " · Prosjektkopi fra " + new Date(s.project.exportedAt).toLocaleString("nb-NO") : "") +
              (s.collectionKey
                ? " (" + s.people.map((p) => p.name).join(", ") + ")"
                : "") +
              (s.active ? " · avbrutt økt" : " · " + clock(s.duration)),
          ),
        );
        if (s.assessment) text.append(el("small", "", progressText(s) + " · " + clock(s.assessment.position)));
        const open = el("button", "", s.assessment ? "Fortsett" : "Gjennomgå"),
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
  browser?.resume();
}
function review(session, persist, hint) {
  room = null;
  browser?.pause();
  $("reviewPeople").textContent = session.people.map((p) => p.name).join(" · ");
  $("exitReview").textContent = demo ? "Til demoklassen" : browser?.loaded() ? "Tilbake til bordene" : "Tilbake";
  $("nextDesk").hidden = !browser?.hasNext(session);
  page("review");
  status(
    persist === false
      ? "Lokal lagring mislyktes. Lagre prosjektet før du lukker siden."
      : hint || "",
  );
  openReview(session, { persist, status, demo, onExit(next) {
    if (demo) {location.href="./proveklasse.html?v=kd39";return;}
    home();
    if (next) browser?.next(session.assessment);
  } });
  $("reviewTitle").focus({ preventScroll: true });
  window.scrollTo(0, 0);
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

$("roomSetup").hidden = !liveRoom;
$("deskBrowser").hidden = liveRoom;
if (validCode(code)) $("joinCode").value = formatCode(code);
const browser = liveRoom || demo ? null : setupRecordingBrowser(review);
if (!demo) home();
if (browser) {
  installHelp();
  const open = files => browser.openFiles(files);
  acceptProjects(window.launchQueue, files => confirmProject(files, open), status);
  receiveProject(file => open([file]), status);
}

if (demo) {
  // A projected example must not briefly show real pupil names on the way in.
  $("home").hidden = true;
  $("pupilCopies").hidden = true;
  status("Henter tre korte prøveopptak …");
  import("./prove-data.js?v=kd44").then(m => m.exampleSession()).then(s =>
    review(s, true, "Prøveøkt med syntetisk tale. Last ned prosjektet hvis du vil beholde øvingsnotatene.")
  ).catch(e => {
    status(e.message);
    const back = el("a", "mode-link", "Tilbake til demoklassen");
    back.href = "./proveklasse.html?v=kd39";
    $("status").append(" ", back);
  });
} else if (projectId) {
  history.replaceState(null, "", "#samle");
  restore(projectId).then(s => {
    if (s.pupilCopy) throw Error("Velg et lærerprosjekt.");
    review(s, true);
  }).catch(error => status(error.message));
}
