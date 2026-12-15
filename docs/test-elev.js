import { mathEditor } from "./kafe-regneverktoy.js?v=kd43";
import { newSheet, pupilSheet, readSheets } from "./kafe-regneark.js?v=kd43";
import { microphoneMeter } from "./kafe-lydspor.js?v=2";
import {
  pupilView,
  openDesk,
  pictureChoices,
  selectPicture,
  openCamera,
  cameraHelp,
} from "./klasse-elevvisning.js?v=regn1";
import { isPage, newPage, orderedPages } from "./kafe-elevtavler.js?v=tavle1";
import { recordingOptions } from "./kafe-settings.js";
import { receiptTag } from "./kafe-status.js?v=kd30";
import { readBackdrop } from "./kafe-bakgrunn.js?v=kd43";
import { makeBoard, drawBoard } from "./kafe-board.js?v=kd43";
import { imageAt } from "./kafe-store.js?v=kd44";
import { copyLibrary, startCopy, downloadCopy } from "./kafe-elevfil.js?v=kd46";
import { pupilDelivery } from "./kafe-elevlevering.js?v=kd46";
import { lookupTable, uploadSubmission } from "./kafe-sky.js?v=sky3";
import { fetchTask } from "./kafe-oppgaver.js?v=kd43";
import {
  watchTask,
  showPrompt,
  updateTask,
  recordingImages,
} from "./kafe-elevoppgave.js?v=regn1";
import { readBoard } from "./kafe-bord.js?v=kd38";
import { createStartCode, readStartCode } from "./kafe-startkode.js?v=sky2";
import {
  fetchGroupBoard,
  normalizeGroupCode,
} from "./kafe-gruppepakke.js?v=kd38";
import { readConversationCode } from "./kafe-samtalekode.js?v=sky2";
import { checkRoom, wrongCodes } from "./kafe-tilkobling.js";
import { setupCodePair, readCodePair } from "./klasse-kodefelt.js?v=sky2";
import { enablePupilPictures } from "./kafe-elevbilder.js";
import { openGroupDesk } from "./klasse-gruppebord.js?v=kd46";

import { openFraming } from "./kafe-utsnitt.js?v=kd30";
import { recordingClock } from "./kafe-opptakstid.js";
const $ = (id) => document.getElementById(id);
pupilView({ practice: true });
const invitation = new URLSearchParams(location.hash.slice(1)).get("gruppe");
const entry = new URLSearchParams(location.search);
const privateLink = entry.get("sky") === "1";
const local =
  entry.get("prove") !== "1" ||
  privateLink ||
  entry.has("lokal") ||
  invitation !== null;
if (!local) document.title = "Prøv som elev · Fortellerom";
const delivery = local ? pupilDelivery(uploadSubmission) : null;
const copies = copyLibrary($("pupilCopies"), delivery);
let plan = {
  title: "Prøveøkt",
  group: crypto.randomUUID(),
  resolution: 480,
  format: "auto",
  task: "Velg fjordbildet eller et eget bilde. Hva legger du merke til? Fortell kort, og marker gjerne noe på tavlen.",
  images: [],
};
let images = [],
  ownImages = [],
  receivedImages = [],
  pictures = new Map(),
  groupDesk,
  stopTaskUpdates,
  picturesBusy = false,
  copy,
  session,
  stoppedAt;
const ownPages = [];
const ownBackgrounds = () => [...ownImages, ...ownPages];

// The teacher's prepared sheets alone determine calculator access,
// including when pupils write maths on a photograph or a blank page.
function calculatorAllowed() {
  return !local || plan.images.some(i => i.sheet?.calculator);
}

function mathSheet(id) {
  const prepared = plan.images.find(i => i.id === id)?.sheet ?? images.find(i=>i.id===id)?.sheet;
  if (!prepared && !pupilSheet(id)) return;
  return { terms: prepared?.terms || [], backdrop: prepared?.backdrop, calculator: calculatorAllowed() };
}

async function createPage(button, math = false, duplicate = false) {
  button.disabled = true;
  try {
    const origin = duplicate && images.find((i) => i.id === selected);
    const edits = duplicate ? board.copyMarks() : [];
    const page = math
      ? await newSheet(images.filter((i) => mathSheet(i.id)).length + 1)
      : await newPage(images);
    if (recorder && recorder.state !== "recording") return;
    if (origin) {
      if (!origin.blob) throw Error("Vent til bildet er ferdig lastet.");
      page.blob = origin.blob;
      if (math) page.sheet = mathSheet(selected);
      page.placement = plan.images.find(i => i.id === selected)?.placement ?? origin.placement;
      if (!math) {
        page.id = crypto.randomUUID();
        page.title = ("Kopi · " + origin.title).slice(0, 150);
      }
    }
    ownPages.push(page);
    if (groupDesk) {
      groupDesk.setOwnImages(ownBackgrounds());
      if (selected !== page.id) groupDesk.select(page.id);
    } else showBoardImages(page.id);
    if (duplicate) board.pasteMarks(edits, page.id);
    $("choices")
      .querySelector('[data-image="' + page.id + '"]')
      ?.focus();
  } catch (e) {
    help(e.message || "Kunne ikke lage en ny tavle. Prøv igjen.");
  } finally {
    button.disabled = false;
  }
}

function renderGallery(items, shared) {
  const available = new Map(
    items.filter((i) => !i.hidden).map((i) => [i.id, i]),
  );
  const pages = orderedPages([...available.values()]);
  for (const page of pages) available.set(page.id, page);
  for (const item of images) {
    if (item.url && available.get(item.id) !== item) {
      URL.revokeObjectURL(item.url);
      delete item.url;
    }
  }
  images = [...available.values()];
  const sheets = images.filter(item => mathSheet(item.id));
  const photos = images.filter(item => !isPage(item) && !mathSheet(item.id));
  for (const item of [...photos, ...sheets]) {
    item.url ||= URL.createObjectURL(item.blob);
  }
  pictureChoices(
    photos,
    shared ? (id) => groupDesk.select(id) : choose,
    shared ? (id) => groupDesk.hide(id, true) : undefined,
    { items: [...pages, ...sheets], create: createPage, math: button => createPage(button, true) },
  );
  const restore = $("hiddenPictures");
  if (restore) {
    const hidden = items.filter((i) => i.hidden);
    restore.hidden = !hidden.length;
    restore.replaceChildren();
    for (const item of hidden) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Vis igjen · " + item.title;
      button.onclick = () => {
        if (shared) groupDesk.hide(item.id, false);
        else {
          item.hidden = false;
          showBoardImages(selected);
        }
      };
      restore.append(button);
    }
    for (const b of $("choices").querySelectorAll("button[data-image]"))
      b.setAttribute(
        "aria-pressed",
        String((b.dataset.image || null) === selected),
      );
  }
  if (recorder?.state === "recording")
    copy.session.images = recordingImages(copy.session, available);
}
function showBoardImages(preferred) {
  renderGallery([...plan.images, ...receivedImages, ...ownBackgrounds()], false);
  choose(
    preferred === null || images.some((item) => item.id === preferred)
      ? preferred
      : (images[0]?.id ?? null),
  );
}
let boardFile,
  boardData,
  downloaded,
  fetching,
  conversation,
  cloudRoom,
  taskRevision, liveTag,
  round,
  attendance = 0;
if (local) {
  document.title = "Kafédialog · Fortellerom";
  document.querySelector("h1").parentElement.hidden = true;
  $("student").setAttribute("aria-label", "Elevopptak");
  $("join").querySelector("h2").textContent = privateLink
    ? "Åpne det private bordet ditt"
    : "Åpne bordet ditt";
  $("joinHelp").setAttribute("role", "status");
  $("name").parentElement.before($("localBoardPicker").content.cloneNode(true));
  $("joinPupil").before($("groupConnectionPicker").content);
  // Enter must submit a normal join, never silently choose the offline fallback.
  $("joinPupil").after($("submissionFallback"));
  const suggestedMethod = entry.get("modus");
  if (suggestedMethod === "direkte") $("joinMethod").value = "direct";
  if (suggestedMethod === "separat") $("joinMethod").value = "local";
  $("joinMethod").onchange = () => {
    const pair =
      !$("taskPicker").open &&
      readConversationCode($("classCode").value + $("groupCode").value);
    $("submissionInfo").hidden =
      !pair?.cloud || !$("submissionFallback").hidden;
    $("submissionInfo").textContent = pair?.cloud
      ? "Du får en lokal kopi. Når du avslutter, sendes navn, lyd, video og tavle til læreren via privat lagring. Serverkopien slettes når læreren kvitterer eller senest etter sju dager."
      : "";
    $("ownPictureLabel").textContent =
      $("joinMethod").value === "local"
        ? "Bilder til tavlen (valgfritt)"
        : "Bilder å dele med gruppen (valgfritt)";
    const automatic =
      pair?.cloud || privateLink
        ? "Navnet ditt og tavlen deles med gruppen. Dere starter sammen."
        : pair || $("taskPicker").open
          ? "Lokalt opptak. Dere finner hverandre via PeerJS og deler filene med læreren selv."
          : "Skriv inn kodene for å se hvordan dere kobles sammen.";
    $("methodHelp").textContent =
      privateLink && pair && !pair.cloud
        ? wrongCodes
        : {
            auto: automatic,
            direct:
              "Bruk samme nett og del en invitasjon og et svar ved bordet.",
            local:
              "Hver elev styrer sin egen tavle og starter sitt eget opptak på avtalt signal.",
          }[$("joinMethod").value];
  };
  const code = $("code"),
    task = $("taskPicker"),
    picker = $("filePicker"),
    fileInput = $("boardFile");
  $("codeLabel").firstChild.textContent = "Oppgavekode (12 tegn)";
  picker.before($("codeLabel"));
  Object.assign(code, {
    placeholder: "XXX-XXX-XXX-XXX",
    maxLength: 32,
    required: true,
    spellcheck: false,
  });
  const choices = $("seatNames");
  task.hidden = privateLink;
  let filePrompt = "";
  const instructions =
    "Skriv først klassekoden, så bordkoden. Begge har fire tegn.";
  const quickInvite = readConversationCode(invitation);
  const packageInvite = normalizeGroupCode(invitation);
  const invited = quickInvite || packageInvite;
  setupCodePair(quickInvite, instructions);
  function codesChanged() {
    $("submissionFallback").hidden = true;
    $("joinPupil").textContent = "Bli med";
    if ($("ownPictureLabel")) $("joinMethod").onchange();
  }
  $("codePair").addEventListener("input", codesChanged);
  $("codePair").addEventListener("paste", codesChanged);
  if (packageInvite && !privateLink) {
    code.value = packageInvite.match(/.{3}/g).join("-");
    task.open = true;
  }
  updateEntryMode();
  if (privateLink && invitation !== null && !quickInvite?.cloud)
    $("joinHelp").textContent = wrongCodes;
  else if (quickInvite)
    $("joinHelp").textContent =
      "Begge kodene er fylt ut for bord " +
      quickInvite.number +
      ". Skriv navnet ditt og trykk «Bli med».";
  else if (invitation !== null && !packageInvite)
    $("joinHelp").textContent =
      "Lenken er ugyldig. Be læreren om klassekode og bordkode.";
  if (invited) requestAnimationFrame(() => $("name").focus());
  const returnHelp = document.createElement("details");
  returnHelp.innerHTML = '<summary>Falt du ut av samtalen?</summary>' +
    '<p>Bruk samme koder og navn som før. Trykk «Bli med». Hvis du bytter maskin eller nettleser, ' +
    'må en medelev bekrefte at du er tilbake. Klargjør kameraet og velg «Fortsett mitt opptak». ' +
    'De andre trenger ikke å starte på nytt.</p>';
  $("joinPupil").after(returnHelp);
  function updateEntryMode() {
    fetching?.abort();
    codesChanged();
    const usingFile = task.open && picker.open && fileInput.files.length > 0;
    $("codePair").hidden = task.open;
    $("classCode").disabled = $("groupCode").disabled = task.open;
    $("codeLabel").hidden = code.disabled = !task.open || usingFile;
    if (!usingFile) $("name").removeAttribute("list");
    else $("name").setAttribute("list", choices.id);
    const help = $("joinHelp");
    if (!task.open) help.textContent = instructions;
    else if (picker.open)
      help.textContent =
        filePrompt ||
        "Velg bordfilen fra læreren. For PNG og andre bilder, bruk «Legg til bilder».";
    else
      help.textContent = code.value
        ? "Oppgavekoden er fylt ut. Skriv navnet ditt og trykk «Bli med» for å hente oppgaven."
        : "Skriv oppgavekoden fra læreren eller velg en bordfil. Lukk dette feltet for å bruke klassekode og bordkode.";
  }
  task.ontoggle = updateEntryMode;
  picker.ontoggle = updateEntryMode;
  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    boardFile = boardData = undefined;
    filePrompt = "";
    choices.replaceChildren();
    if (
      file &&
      (file.type.startsWith("image/") ||
        /\.(png|jpe?g|webp|avif)$/i.test(file.name))
    ) {
      fileInput.value = "";
      picker.open = false;
      task.open = !!code.value;
      updateEntryMode();
      await addPupilFiles([file]);
      return;
    }
    if (file) picker.open = true;
    updateEntryMode();
    if (!file) return;
    boardFile = file;
    boardData = readBoard(file);
    try {
      const b = await boardData;
      if (file !== boardFile) return;
      choices.replaceChildren(...(b.names || []).map((n) => new Option(n)));
      filePrompt = b.title + " · " + b.task;
      if (task.open && picker.open) $("joinHelp").textContent = filePrompt;
    } catch (e) {
      if (file === boardFile) {
        filePrompt = e.message;
        if (task.open && picker.open) $("joinHelp").textContent = filePrompt;
      }
    }
  };
  $("name").value = "";
  const roundInfo = document.createElement("p");
  roundInfo.innerHTML =
    'Startkode <strong id="generatedCode"></strong> · <span id="roundSize"></span>';
  $("myName").after(roundInfo);
  $("practiceStart").textContent = "Start mitt opptak";
  $("replayTitle").textContent = "Opptaket ditt";
  $("again").textContent = "Til nytt opptak";
  $("downloadPractice").textContent = "Last ned elevfil til læreren";
  $("downloadPractice").className = "primary";
  $("again").className = "";
}
const replay = $("recorded"),
  context = $("replayBoard").getContext("2d");
let name,
  stream,
  recorder,
  framing,
  meter,
  person,
  selected = null,
  started,
  pendingRecorder,
  boardEpoch,
  boardStart = 0,
  beforeStart = [],
  movieUrl,
  replayFrame;
const elapsed = () => (performance.now() - started) / 1000;
const boardTime = () => (performance.now() - boardEpoch) / 1000;
function recordedMark(mark) {
  return boardEpoch === undefined
    ? mark
    : { ...mark, t: Math.max(0, mark.t - boardStart) };
}
const timeDisplay = recordingClock($("recordingClock"), elapsed);
const help = (msg) => {
  $("uploadState").textContent = msg;
};
function practiceBoard() {
  return makeBoard($("picture"), $("boardTools"), {
    mathEditor,
    time: () => boardEpoch === undefined ? (recorder ? elapsed() : 0) : boardTime(),
    onWriting: (entry) => groupDesk?.writing(entry),
    onMark: (mark) => {
      if (recorder?.state === "recording")
        person.drawings.push(recordedMark(mark));
      else if (!recorder) beforeStart.push(mark);
      groupDesk?.mark(mark);
    },
    status: help,
  });
}
let board = practiceBoard();
const desk=$("desk");
const reminder = document.createElement("p");
reminder.className = "attention";
reminder.id = "stayReminder";
reminder.hidden = true;
reminder.textContent = "Bli i samtalen til alle ved bordet er ferdige, også når du er ferdig med din del.";
$("endMine").before(reminder);
const leaveDialog = $("leaveDialog");
desk.append(leaveDialog);
function actionButton(text, anchor, callback) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "board-action";
  b.textContent = text;
  b.onclick = () => callback(b);
  anchor.before(b);
  return b;
}
const bar = document.createElement("div");
bar.className = "actions board-actions";
$("picture").closest(".board-space").before(bar);
bar.append(
  actionButton("Dupliser tavle", $("picture"), (b) => createPage(b, !!mathSheet(selected), true)),
);
bar.firstChild.title = "Kopier bakgrunnen og dine egne bidrag. Originalen beholdes.";
const full = actionButton("Fullskjerm", $("picture"), async () => {
  if (document.fullscreenElement) {
    await document.exitFullscreen();
    return;
  }
  if (!desk.classList.contains("focus-board") && desk.requestFullscreen) {
    try {
      await desk.requestFullscreen();
      return;
    } catch {}
  }
  desk.classList.toggle("focus-board");
  syncFull();
});
full.classList.add("desk-expand");
bar.append(full);
function syncFull() {
  const open = !!document.fullscreenElement || desk.classList.contains("focus-board");
  full.textContent = open ? "Avslutt fullskjerm" : "Fullskjerm";
  if (open) $("picture").scrollIntoView({ block: "center" });
}
document.addEventListener("fullscreenchange", syncFull);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && desk.classList.contains("focus-board")) {
    desk.classList.remove("focus-board");
    syncFull();
  }
});
const mini = actionButton("Skjul kamerabilde", $("endMine"), (b) => {
  const small = desk.classList.toggle("mini-camera");
  b.textContent = small ? "Vis kamerabilde" : "Skjul kamerabilde";
  b.setAttribute("aria-pressed", String(small));
});
mini.id = "miniCamera";
function choose(id) {
  const changed = selected !== id;
  selected = id;
  const sheet = mathSheet(id);
  const placement = plan.images.find(i => i.id === id)?.placement ?? images.find(i => i.id === id)?.placement;
  selectPicture(
    board,
    images.find((i) => i.id === id),
    id, sheet ?? { terms: [], calculator: calculatorAllowed(), overlay: true, placement },
  );
  if (!groupDesk && !recorder) {
    const available = !!sheet || !!placement || !local;
    $("boardTools").hidden = !available;
    if (available) board.start();
    else board.stop();
  }
  if (changed && recorder?.state === "recording")
    person.history.push({ t: elapsed(), image: id });
}

const addPupilFiles = enablePupilPictures(
  (items) => {
    ownImages = items;
    if (groupDesk) groupDesk.setOwnImages(ownBackgrounds());
    else if (!$("desk").hidden)
      showBoardImages(images.length ? selected : undefined);
  },
  (busy) => {
    picturesBusy = busy;
    $("joinPupil").disabled = busy;
    if (groupDesk) {
      if (busy && !recorder) groupDesk.withdraw();
      groupDesk.updateStart();
    } else $("practiceStart").disabled = busy;
    if (local) $("boardFile").disabled = busy;
  },
);
$("practiceStart").before($("deskChecks").content);
$("practiceStart").before($("uploadState"));
$("groupName").after($("recordingClock"));
if (local) {
  $("joinMethod").onchange();
  $("ownPicturePanel").hidden = true;
  const options = document.createElement("details");
  options.id = "joinOptions";
  options.innerHTML = "<summary>Andre måter å bli med på</summary>";
  $("join").append(options);
  options.append($("taskPicker"), $("joinMethod").parentElement);
  options.open = $("taskPicker").open || $("joinMethod").value !== "auto";
  options.ontoggle = () => {
    if (!options.open && $("taskPicker").open) $("taskPicker").open = false;
  };
} else {
  $("join").querySelector("h2").textContent = "Prøv en kafédialog";
  $("joinPupil").textContent = "Gå til prøvebordet";
  document.querySelector("h1").parentElement.hidden = true;
}

$("join").onsubmit = async (e) => {
  e.preventDefault();
  name = $("name").value.trim();
  if (!name) {
    $("name").focus();
    return;
  }
  const btn = $("joinPupil");
  if (btn.disabled) return;
  btn.disabled = true;
  cloudRoom = undefined;
  $("ownPicturePanel").inert = true;
  if (local) $("boardFile").disabled = true;
  try {
    if (local) {
      const task = $("taskPicker").open;
      const fromFile =
        task && $("filePicker").open && $("boardFile").files.length > 0;
      conversation = task ? null : readCodePair();
      if (privateLink && !conversation?.cloud) throw Error(wrongCodes);
      if (conversation) {
        if (conversation.cloud) {
          const offline =
            e.submitter === $("continueOffline") &&
            !$("submissionFallback").hidden &&
            $("continueOffline").value === conversation.code;
          $("submissionFallback").hidden = true;
          if (offline) {
            $("joinMethod").value = "local";
            $("joinMethod").onchange();
          } else {
            btn.textContent = "Sjekker innlevering …";
            $("join").inert = true;
            try {
              const info = await lookupTable(conversation.code);
              const room = { ...info, code: conversation.code };
              checkRoom(conversation, room, privateLink);
              cloudRoom = room;
            } catch (error) {
              $("submissionInfo").hidden = true;
              $("lookupFailure").textContent =
                (error.status === 404
                  ? "Sjekk kodene med læreren. Innleveringen kan være stengt. "
                  : "Fikk ikke kontakt med innleveringen. Sjekk nettet og trykk «Prøv igjen». ") +
                "Du kan også gjøre et eget opptak og gi .kafe-filen til læreren. Da deler dere ikke tavle.";
              $("continueOffline").value = conversation.code;
              $("submissionFallback").hidden = false;
              return;
            } finally {
              $("join").inert = false;
            }
          }
        }
        // The registered size is authoritative for older cloud sessions.
        if (cloudRoom && [1, 2, 3, 4].includes(cloudRoom.count))
          conversation.count = cloudRoom.count;
        round = conversation;
        plan = {
          title: "Kafédialog · Bord " + conversation.number,
          group: conversation.group,
          resolution: cloudRoom?.resolution ?? conversation.resolution ?? 480,
          format: "auto",
          images: [],
        };
      } else if (fromFile) {
        const file = $("boardFile").files[0];
        if (!file) throw Error("Velg bordfilen fra læreren.");
        plan = await (boardFile === file && boardData
          ? boardData
          : readBoard(file));
      } else {
        const code = normalizeGroupCode($("code").value);
        if (!code) {
          $("code").focus();
          throw Error("Sjekk oppgavekoden fra læreren. Den skal ha 12 tegn.");
        }
        if (downloaded?.code !== code) {
          const controller = new AbortController();
          fetching = controller;
          $("code").readOnly = $("name").readOnly = true;
          $("joinHelp").textContent = "Henter oppgaven og bildene …";
          btn.textContent = "Henter oppgaven …";
          const board = await fetchGroupBoard(code, {
            signal: controller.signal,
            onProgress(part, total) {
              if (!controller.signal.aborted && total > 1)
                $("joinHelp").textContent =
                  "Henter oppgaven · del " + part + " av " + total;
            },
          });
          if (controller.signal.aborted) return;
          downloaded = { code, board };
        }
        plan = downloaded.board;
        $("joinHelp").textContent = plan.title + " · " + plan.task;
      }
      await readSheets(plan);
    } else if (entry.get("regn") === "1") {
      plan.task = "Prøv å forkorte 12/18. Vis faktoriseringen før du stryker like faktorer. Du kan prøve tavlen uten kamera.";
      plan.images = [await newSheet(1)];
    } else {
      const response = await fetch("./assets/geiranger.jpg");
      if (!response.ok)
        throw Error("Prøvebildet kunne ikke hentes. Prøv igjen.");
      plan.images = [
        { id: "fjord", title: "Fjordbildet", blob: await response.blob() },
      ];
    }
  } catch (e) {
    if (!fetching?.signal.aborted) $("joinHelp").textContent = e.message;
    return;
  } finally {
    fetching = null;
    $("code").readOnly = $("name").readOnly = false;
    btn.disabled = false;
    $("ownPicturePanel").inert = false;
    if (local) $("boardFile").disabled = false;
    btn.textContent =
      local && !$("submissionFallback").hidden ? "Prøv igjen" : "Bli med";
  }
  if (local && !conversation && $("joinMethod").value === "local") {
    showRollCall(plan.names?.length || plan.groupSize || 3);
    return;
  }
  if (local && !conversation)
    round = {
      group: plan.group,
      count: plan.names?.length || plan.groupSize || 3,
    };
  enterDesk();
};

function showRollCall(count) {
  $("desk").hidden = $("join").hidden = $("recordingClock").hidden = true;
  $("rollCall").hidden = false;
  $("roundTitle").focus();
  $("roundPlan").textContent = plan.title + " · " + name;
  $("roundTask").textContent = plan.task;
  $("roundImageCount").hidden = !plan.images.length;
  $("roundImageCount").textContent =
    plan.images.length === 1
      ? "1 vedlegg"
      : plan.images.length + " vedlegg";
  $("roundCount").value = String(count);
  $("roundBack").hidden = boardEpoch !== undefined;
}

function takeSeparateRecordings(count, sharedImages) {
  if (!groupDesk || recorder) return;
  groupDesk.withdraw();
  board.stop();
  $("boardMode")?.remove();
  groupDesk.close();
  groupDesk = null;
  $("groupReadiness").remove();
  $("groupLobby").remove();
  $("joinMethod").value = "local";
  $("joinMethod").onchange();
  $("addOwnPictures").textContent = "Legg til bilder";
  $("boardTools").hidden = true;
  $("practiceStart").textContent = "Start mitt opptak";
  $("practiceStart").disabled = picturesBusy;

  const localFiles = new Map(
    [...plan.images, ...ownBackgrounds()].map((i) => [i.id, i]),
  );
  receivedImages = sharedImages.filter((i) => !localFiles.has(i.id));
  for (const item of sharedImages) {
    const file = localFiles.get(item.id);
    if (file) file.hidden = item.hidden;
  }
  if (conversation) {
    round = { ...conversation, count };
    enterDesk();
  } else {
    // The task can be reused. Every separate recording needs the same fresh
    // round code before it can be collected with the others at this table.
    round = null;
    showRollCall(count);
  }
}

function receiveTask(next) {
  taskRevision = next.revision;
  if (recorder?.state === "recording")
    updateTask(plan, next, copy.session, elapsed());
  else updateTask(plan, next);
  showPrompt($("prompt"), plan);
  if (groupDesk) {
    groupDesk.setBaseImages(plan.images);
    if (pupilSheet(selected)) choose(selected);
  } else showBoardImages(images.length || recorder ? selected : undefined);
}

function followTeacher() {
  stopTaskUpdates ??= watchTask(cloudRoom, (...args) => fetchTask(...args).then(readSheets), receiveTask, {
    feedback: $("taskFeedback"),
    status: $("taskStatus"),
    retry: $("retryTask"),
  });
}

function enterDesk() {
  $("recordingClock").hidden = false;
  openDesk(local ? plan.title : "Bord 1 · Prøveøkt", name, plan.task || "");
  $("prompt").after($("ownPicturePanel"));
  $("ownPicturePanel").hidden = false;
  const shared = local && $("joinMethod").value !== "local";
  if (conversation) {
    const notice = $("submissionInfo");
    $("myName").after(notice);
    notice.hidden = false;
    notice.textContent =
      plan.resolution +
      "p · " +
      (cloudRoom
        ? "Du får en lokal kopi. Når du avslutter, leveres navn, lyd, video og tavle privat til læreren."
        : "Lagres bare på din maskin. Gi .kafe-filen til læreren etterpå.");
    $("generatedCode").parentElement.hidden = true;
    $("prompt").setAttribute("aria-live", "polite");
    $("prompt").after($("taskFeedback"));
    showPrompt($("prompt"), plan);
  } else if (shared) {
    $("generatedCode").parentElement.hidden = true;
  } else if (local) {
    $("rollCall").hidden = true;
    $("generatedCode").parentElement.hidden = false;
    $("generatedCode").textContent = round.code;
    $("roundSize").textContent =
      round.count + (round.count === 1 ? " elev" : " elever") + " ved bordet";
  }
  if (shared) {
    const hidden = document.createElement("div");
    hidden.id = "hiddenPictures";
    hidden.setAttribute("role", "group");
    hidden.setAttribute("aria-label", "Skjulte bilder");
    hidden.hidden = true;
    $("choices").after(hidden);
    boardEpoch = performance.now();
    let sharedImages = [];
    groupDesk = openGroupDesk({
      group: round.group,
      cloudRoom,
      privateLink,
      code:
        conversation?.code ||
        (!$("code").disabled && downloaded?.code.match(/.{3}/g).join("-")),
      name,
      count: round.count || 3,
      method: $("joinMethod").value,
      baseImages: plan.images,
      ownImages: ownBackgrounds(),
      time: boardTime,
      onImages(items) {
        sharedImages = items;
        renderGallery(items, true);
      },
      onSelect: choose,
      onPeers: (peers) => board.setPeers(peers),
      onStart: startRecording,
      onResume: showReturn,
      getStatus: () => ({
        phase: recorder?.state === "recording" ? "recording"
          : stoppedAt !== undefined ? "stopped" : "waiting",
        revision: taskRevision || null, name, tag:liveTag||null, failed:!!session?.delivery && !session.delivery.sent && !delivery?.pending,
      }),
      onSeparate: (count) => takeSeparateRecordings(count, sharedImages),
      canStart: () => !!framing && !picturesBusy && !recorder,
      prepare: prepareRecorder,
    });
    $("practiceStart").before($("groupReadiness"));
    $("choices").before($("sharedView").content.cloneNode(true));
    $("followGroup").onchange = () => {
      const follow = $("followGroup").checked;
      groupDesk.follow(follow);
      $("presentPage").hidden = $("soloHelp").hidden = follow;
    };
    $("presentPage").onclick = () => {
      groupDesk.present();
      $("followGroup").checked = true;
      $("presentPage").hidden = $("soloHelp").hidden = true;
    };
    $("boardTools").hidden = false;
    board.start();
    $("ownPictureLabel").textContent = "Del bilder med gruppen";
    $("addOwnPictures").textContent = "Del bilder";
  } else
    showBoardImages(boardEpoch === undefined ? ownImages[0]?.id : selected);
  if (cloudRoom) followTeacher();
  $("pupilState").textContent = framing ? "Kamera på" : "Ved bordet";
  help(
    shared
      ? "Slå på kamera og mikrofon. Alle ved bordet trykker «Jeg er klar» på sin maskin."
      : local
        ? "Alle ved bordet skal velge «Ta opp hver for oss». " +
          (framing ? "" : "Klargjør kamera og mikrofon. ") +
          "Når alle er klare, trykker hver elev «Start mitt opptak» på samme signal."
        : entry.get("regn") === "1"
          ? "Regnetavlen er klar. Kamera og mikrofon trengs bare hvis du vil prøve å ta opp."
          : "Velg Tillat når nettleseren spør om kamera og mikrofon. Du starter opptaket selv.",
  );
  (framing ? $("practiceStart") : $("camera")).focus();
}

function resetAttendance() {
  attendance = 0;
  $("attendanceCount").textContent =
    "0 av " + $("roundCount").value + " har bekreftet.";
}
$("createRound").onclick = () => {
  $("roundChoice").hidden = true;
  $("roundBack").hidden = false;
  $("attendance").hidden = false;
  resetAttendance();
  $("roundCount").focus();
};
$("roundCount").onchange = resetAttendance;
$("confirmAttendance").onclick = (event) => {
  if (event.detail > 1 || $("attendance").hidden) return;
  const count = Number($("roundCount").value);
  attendance++;
  $("attendanceCount").textContent =
    attendance + " av " + count + " har bekreftet.";
  if (attendance === count) {
    round = createStartCode(plan.group, count);
    enterDesk();
    help(
      "Les startkoden for de andre ved bordet. Alle skal velge «Ta opp hver for oss» og bruke denne startkoden.",
    );
  }
};
$("enterRound").onclick = () => {
  $("roundChoice").hidden = true;
  $("roundBack").hidden = false;
  $("roundEntry").hidden = false;
  $("roundCode").focus();
};
$("roundEntry").onsubmit = (event) => {
  event.preventDefault();
  round = readStartCode(plan.group, $("roundCode").value);
  if (!round) {
    $("roundError").textContent =
      "Sjekk startkoden og at alle har åpnet oppgaven for samme bord.";
    $("roundError").hidden = false;
    $("roundCode").select();
    return;
  }
  enterDesk();
};
$("roundBack").onclick = () => {
  if (!$("roundChoice").hidden) {
    $("rollCall").hidden = true;
    $("join").hidden = false;
    $("name").focus();
    return;
  }
  $("roundChoice").hidden = false;
  $("roundBack").hidden = boardEpoch !== undefined;
  $("attendance").hidden =
    $("roundEntry").hidden =
    $("roundError").hidden =
      true;
  $("roundTitle").focus();
};

function releaseCamera() {
  pendingRecorder = null;
  meter?.close();
  meter = null;
  $("desk").classList.remove("in-session");
  framing?.close();
  framing = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  $("preview").srcObject = null;
  $("preview").hidden = true;
}
function cameraSetup(message) {
  groupDesk?.withdraw();
  timeDisplay.stop(0);
  releaseCamera();
  $("ownPicturePanel").hidden = false;
  if (groupDesk) {
    $("ownPicturePanel").inert = false;
    $("choices").inert = false;
    $("hiddenPictures").inert = false;
  }
  $("pupilState").textContent = "Ved bordet";
  $("practiceStart").hidden = true;
  $("camera").hidden = false;
  help(message);
}
function showReturn(start) {
  if (start && cloudRoom && conversation)
    copies.offerInterrupted(conversation.group + "/" + start.runId, cloudRoom.classId);
  $("pupilState").textContent = "Tilbake ved bordet";
  help("Gruppen har startet. Klargjør kamera og mikrofon og velg «Fortsett mitt opptak». " +
    "Du starter en ny del på samme tidslinje. Sjekk tidligere deler under «Elevfiler på denne maskinen».");
}
$("camera").onclick = async () => {
  const button = $("camera");
  button.disabled = true;
  help("Velg Tillat i nettleseren for å fortsette.");
  try {
    stream = await openCamera(plan.resolution, plan.format);
    for (const t of stream.getTracks())
      t.onended = () => {
        if (recorder?.state === "recording") {
          person.interrupted = true;
          stop();
        } else if (!recorder)
          cameraSetup(
            "Kameraet eller mikrofonen ble koblet fra. Koble til utstyret og prøv igjen.",
          );
      };
    framing = await openFraming($("preview"), stream);
    meter = microphoneMeter(stream, $("micLevel"), $("meterLabel"));
    button.hidden = true;
    $("practiceStart").hidden = false;
    groupDesk?.updateStart();
    $("pupilState").textContent = groupDesk ? "Kamera på" : "Klar";
    help(
      groupDesk?.started
        ? "Sjekk mikrofonen og velg «Fortsett mitt opptak». Bare ditt opptak starter."
        : groupDesk
        ? "Si noe og se at måleren beveger seg. Trykk «Jeg er klar». Når alle er klare, teller vi ned fra fem."
        : local
          ? "Velg utsnitt. Gi de andre ved bordet et klarsignal. Når alle er klare, trykker hver av dere «Start mitt opptak»."
          : "Velg utsnittet du vil ha med, og start når du er klar.",
    );
    $("practiceStart").focus({preventScroll:true});
    $("practiceStart").scrollIntoView({block:"center"});
  } catch (e) {
    cameraSetup(cameraHelp(e));
  } finally {
    button.disabled = false;
  }
};
function stop() {
  if (recorder?.state !== "recording") return;
  leaveDialog.close();
  reminder.hidden = true;
  board.stop();
  if (groupDesk) {
    $("ownPicturePanel").inert = true;
    $("choices").inert = true;
    $("hiddenPictures").inert = true;
  }
  stoppedAt = elapsed();
  groupDesk?.setFinished(true);
  timeDisplay.stop(stoppedAt);
  $("syncMark").hidden = true;
  $("endMine").hidden = true;
  $("boardTools").hidden = true;
  $("pupilState").textContent = "Avslutter …";
  recorder.stop();
  releaseCamera();
}
$("endMine").textContent = local
  ? "Avslutt mitt opptak"
  : "Avslutt prøveopptaket";
$("syncMark").onclick = () => {
  if (recorder?.state !== "recording") return;
  person.syncAt = elapsed();
  recorder.requestData();
  $("syncMark").hidden = true;
  $("markState").textContent = "Synkmerket er satt. Dere kan begynne samtalen.";
};
function askToLeave() {
  if (!local) return stop();
  if (recorder?.state === "recording" && !leaveDialog.open) leaveDialog.showModal();
}
$("endMine").onclick = askToLeave;
$("stayAtDesk").onclick = () => leaveDialog.close();
$("confirmLeave").onclick = stop;
document.querySelector(".topbar").addEventListener("click", (event) => {
  if (!local || recorder?.state !== "recording" || !event.target.closest("a") ||
      event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  // Stop through the normal save and delivery flow even on in-app navigation.
  event.preventDefault();
  askToLeave();
});
function prepareRecorder() {
  try {
    if (!pendingRecorder) {
      const frame = framing.commit();
      pendingRecorder = new MediaRecorder(
        frame.stream,
        recordingOptions(plan.resolution, plan.format, frame),
      );
    }
    return true;
  } catch (e) {
    cameraSetup("Kameraet kunne ikke klargjøres. " + cameraHelp(e));
    return false;
  }
}
function startRecording(shared) {
  if (!stream || recorder || (local && !round)) return;
  if (!prepareRecorder()) return;
  try {
    if (shared) board.stop();
    recorder = pendingRecorder;
    pendingRecorder = null;
    const group = shared
      ? (conversation ? conversation.group : "felles") + "/" + shared.runId
      : round?.group;
    copy = startCopy({
      ...plan,
      delivery: cloudRoom && {
        code: cloudRoom.code,
        classId: cloudRoom.classId,
        expires: cloudRoom.expires,
      },
      ...(local && { group, expectedCount: shared?.count || round.count }),
      autoDownload: local,
      created: shared
        ? shared.scheduledAt + Math.max(0, performance.now() - shared.due)
        : Date.now(),
      sharedStart: shared?.scheduledAt,
      name,
      images: images.map(({ id, title, blob }) => ({ id, title, blob })),
      selected,
      library: copies,
    });
    person = copy.person;
    liveTag=null;
    if (cloudRoom) {
      const id = copy.session.id;
      receiptTag(id).then(tag => { if (copy?.session.id === id) liveTag = tag; });
    }
    stoppedAt = undefined;
    recorder.ondataavailable = (e) => {
      copy.append(e.data, stoppedAt ?? elapsed(), recorder.mimeType);
    };
    recorder.onstop = finish;
    recorder.onerror = () => {
      person.interrupted = true;
      stop();
    };
    recorder.start(1000);
    started = performance.now();
    groupDesk?.setFinished(false);
    meter?.record(person, started);
    if (boardEpoch !== undefined || beforeStart.length) {
      if (boardEpoch !== undefined) boardStart = (started - boardEpoch) / 1000;
      const ids = new Set([null, ...images.map((item) => item.id)]);
      for (const mark of beforeStart) {
        if (!ids.has(mark.image) || mark.kind === "laser") continue;
        person.drawings.push(
          mark.kind === "pen"
            ? { ...mark, t: 0, points: mark.points.map(([x, y]) => [x, y, 0]) }
            : { ...mark, t: 0 },
        );
      }
      beforeStart = [];
    }
    timeDisplay.start();
    $("desk").classList.add("in-session");
    $("ownPicturePanel").hidden = !shared;
    $("markState").textContent = "";
    $("syncMark").hidden = !local || !!shared;
    $("practiceStart").hidden = true;
    $("endMine").hidden = false;
    reminder.hidden = !local;
    $("boardTools").hidden = false;
    board.start();
    $("pupilState").textContent = "● Tar opp";
    help(
      shared
        ? "Gruppen tar opp. Velg en side eller tegn på tavlen."
        : local
          ? "Se at det står «Tar opp» på alle skjermene. Én teller høyt til tre. Alle trykker «Sett synkmerke» på tre."
          : "Snakk som du ville gjort ved bordet. Velg et bilde eller tegn på tavlen hvis du vil.",
    );
    if (local && !shared) $("syncMark").focus({ preventScroll: true });
  } catch (e) {
    recorder = null;
    cameraSetup("Opptaket kunne ikke starte. " + cameraHelp(e));
  }
}
$("practiceStart").onclick = () => {
  if (groupDesk) groupDesk.vote();
  else startRecording();
};
function paintReplay() {
  const id = imageAt(person, replay.currentTime);
  drawBoard(
    context,
    pictures.get(id) || null,
    person.drawings,
    id,
    replay.currentTime,
  );
}
function animateReplay() {
  cancelAnimationFrame(replayFrame);
  paintReplay();
  if (!replay.paused && !replay.ended)
    replayFrame = requestAnimationFrame(animateReplay);
}
async function finish() {
  stoppedAt ??= elapsed();
  stopTaskUpdates?.();
  stopTaskUpdates = undefined;
  timeDisplay.stop(stoppedAt);
  board.stop();
  releaseCamera();
  session = await copy.finish(stoppedAt, person.interrupted);
  if (!session) {
    $("syncMark").hidden = true;
    recorder = null;
    if (groupDesk) {
      groupDesk.setFinished(false);
      board.start();
    } else board = practiceBoard();
    choose(selected);
    if (cloudRoom) followTeacher();
    $("boardTools").hidden = !groupDesk;
    $("endMine").hidden = true;
    cameraSetup(
      "Opptaket ble tomt. Prøv igjen og snakk i noen sekunder før du avslutter.",
    );
    return;
  }
  $("syncMark").hidden = true;
  movieUrl = URL.createObjectURL(person.blob);
  replay.onloadedmetadata = () => {
    if (replay.videoHeight)
      replay.style.maxWidth =
        Math.round((340 * replay.videoWidth) / replay.videoHeight) + "px";
  };
  replay.src = movieUrl;
  replay.onplay = animateReplay;
  replay.ontimeupdate = replay.onseeked = replay.onpause = paintReplay;
  const used = new Set(person.history.map((cue) => cue.image));
  for (const item of session.images) {
    if (!used.has(item.id)) continue;
    const picture = new Image();
    picture.onload = paintReplay;
    readBackdrop(picture, item.blob).then(paintReplay);
    pictures.set(item.id, picture);
    picture.src = URL.createObjectURL(item.blob);
  }
  paintReplay();
  if(document.fullscreenElement===desk)await document.exitFullscreen().catch(()=>{});
  desk.classList.remove("focus-board","mini-camera");
  $("student").hidden = true;
  $("replay").hidden = false;
  $("returnPanel").hidden = !groupDesk?.started;
  $("replayTitle").focus();
  if (session.delivery) {
    $("downloadPractice").textContent = "Last ned sikkerhetskopi";
    $("downloadPractice").className = "";
    $("replayMessage").textContent = session.localStatus || "Sjekk at sikkerhetskopien ligger i Nedlastinger.";
  } else if (local)
    $("replayMessage").textContent =
      "Gi .kafe-filen fra Nedlastinger til læreren. Du kan laste den ned igjen her.";
  if (person.interrupted)
    $("replayMessage").textContent =
      "Opptaket ble avbrutt. Du kan spille av og laste ned delen som ble tatt opp.";
}
$("returnDesk").onclick = () => {
  if (!groupDesk?.started || !session || $("replay").hidden) return;
  replay.pause();
  replay.onloadedmetadata = replay.onplay = replay.ontimeupdate = replay.onseeked = replay.onpause = null;
  replay.removeAttribute("src");
  replay.load();
  cancelAnimationFrame(replayFrame);
  URL.revokeObjectURL(movieUrl);
  movieUrl = undefined;
  for (const picture of pictures.values()) {
    picture.onload = null;
    URL.revokeObjectURL(picture.src);
  }
  pictures.clear();
  delivery?.leaveReplay();
  session = recorder = person = copy = stoppedAt = liveTag = undefined;
  $("replay").hidden = true;
  $("student").hidden = false;
  $("boardTools").hidden = false;
  board.start();
  groupDesk.setFinished(false);
  cameraSetup("");
  showReturn();
  if (cloudRoom) followTeacher();
  $("camera").focus();
};
$("again").onclick = () => {
  if (groupDesk?.started && !groupDesk.finished &&
      !confirm("Vent til alle er ferdige. Er du sikker på at du vil forlate samtalen?")) return;
  location.reload();
};
$("downloadPractice").onclick = async () => {
  const b = $("downloadPractice");
  b.disabled = true;
  try {
    await downloadCopy(session);
    $("replayMessage").textContent = session.delivery
      ? "Nedlastingen av sikkerhetskopien er startet."
      : local
        ? "Gi elevfilen til læreren. Alle ved bordet leverer hver sin fil."
        : "Velg «Åpne nedlastet økt» i klasserommet for å se opptaket.";
  } catch (e) {
    $("replayMessage").textContent = e.message;
  } finally {
    b.disabled = false;
  }
};
window.addEventListener("beforeunload", (e) => {
  if (
    delivery?.pending ||
    (recorder &&
      !session &&
      (recorder.state === "recording" || stoppedAt !== undefined))
  ) {
    e.preventDefault();
    e.returnValue = "";
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && recorder?.state === "recording")
    recorder.requestData();
});
window.addEventListener("pagehide", () => {
  stopTaskUpdates?.();
  if (recorder?.state === "recording") {
    person.interrupted = true;
    stop();
  }
  releaseCamera();
  groupDesk?.close();
  for (const picture of pictures.values()) URL.revokeObjectURL(picture.src);
  cancelAnimationFrame(replayFrame);
  if (movieUrl) URL.revokeObjectURL(movieUrl);
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
