import {
  pupilView,
  openDesk,
  pictureChoices,
  selectPicture,
  openCamera,
  cameraHelp,
} from "./klasse-elevvisning.js";
import { recordingOptions } from "./kafe-settings.js";
import { makeBoard, drawBoard } from "./kafe-board.js";
import { imageAt } from "./kafe-store.js";
import { copyLibrary, startCopy, downloadCopy } from "./kafe-elevfil.js";
import { readBoard } from "./kafe-bord.js";
import { createStartCode, readStartCode } from "./kafe-startkode.js";
import { fetchGroupBoard, normalizeGroupCode } from "./kafe-gruppepakke.js";
import { readConversationCode } from "./kafe-samtalekode.js";
import { enablePupilPictures } from "./kafe-elevbilder.js";

import { openFraming } from "./kafe-utsnitt.js";
import { recordingClock } from "./kafe-opptakstid.js";
const $ = (id) => document.getElementById(id);
pupilView({ practice: true });
const invitation = new URLSearchParams(location.hash.slice(1)).get("gruppe");
const local =
  new URLSearchParams(location.search).has("lokal") || invitation !== null;
const copies = copyLibrary($("pupilCopies"));
let plan = {
  title: "Prøveøkt",
  group: crypto.randomUUID(),
  resolution: 360,
  format: "auto",
  task: "Velg fjordbildet eller et eget bilde. Hva legger du merke til? Fortell kort, og marker gjerne noe på tavlen.",
  images: [],
};
let images = [],
  ownImages = [],
  pictures = new Map(),
  copy,
  session,
  stoppedAt;
function showBoardImages(preferred) {
  const available = new Map();
  for (const item of [...plan.images, ...ownImages])
    available.set(item.id, item);
  for (const item of images) {
    if (available.get(item.id) !== item) {
      URL.revokeObjectURL(item.url);
      delete item.url;
    }
  }
  images = [...available.values()];
  pictures = new Map();
  for (const item of images) {
    item.url ||= URL.createObjectURL(item.blob);
  }
  pictureChoices(images, choose);
  choose(
    preferred === null || available.has(preferred)
      ? preferred
      : images[0]?.id ?? null,
  );
}
let boardFile,
  boardData,
  downloaded,
  fetching,
  conversation,
  round,
  attendance = 0;
if (local) {
  document.title = "Lokalt elevopptak · Fortellerom";
  document.querySelector("h1").textContent = "Kafédialog";
  $("student").setAttribute("aria-label", "Lokalt elevopptak");
  $("join").querySelector("h2").textContent = "Åpne bordet ditt";
  $("joinHelp").setAttribute("role", "status");
  $("name").parentElement.before($("localBoardPicker").content.cloneNode(true));
  const code = $("code"),
    picker = $("filePicker"),
    fileInput = $("boardFile");
  Object.assign(code, {
    placeholder: "XXXX-XXXX",
    maxLength: 32,
    required: true,
    spellcheck: false,
    value: invitation || "",
  });
  $("codeLabel").hidden = false;
  const choices = $("seatNames");
  let filePrompt = "";
  const instructions =
    "Skriv koden fra læreren og navnet ditt. Har du bilder til samtalen, kan du velge dem her.";
  const quickInvite = readConversationCode(invitation);
  const packageInvite = normalizeGroupCode(invitation);
  const invited = quickInvite || packageInvite;
  if (quickInvite) code.value = quickInvite.code;
  else if (packageInvite) code.value = packageInvite.match(/.{3}/g).join("-");
  $("joinHelp").textContent =
    invitation === null
      ? instructions
      : invited
        ? quickInvite
          ? "Koden er fylt ut for bord " +
            quickInvite.number +
            ". Skriv navnet ditt og trykk «Bli med»."
          : "Gruppekoden er fylt ut. Skriv navnet ditt og trykk «Bli med» for å hente oppgaven."
        : "Sjekk koden i lenken, eller skriv inn koden fra læreren.";
  if (invited) requestAnimationFrame(() => $("name").focus());
  function updateEntryMode() {
    fetching?.abort();
    const usingFile = picker.open && fileInput.files.length > 0;
    code.disabled = usingFile;
    $("codeLabel").hidden = usingFile;
    if (!usingFile) $("name").removeAttribute("list");
    else $("name").setAttribute("list", choices.id);
    $("joinHelp").textContent = picker.open
      ? filePrompt ||
        "En bordfil (.kafebord) inneholder oppgaven og erstatter gruppekoden. For PNG og andre bilder, bruk «Legg til bilder»."
      : instructions;
  }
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
      if (picker.open) $("joinHelp").textContent = filePrompt;
    } catch (e) {
      if (file === boardFile) {
        filePrompt = e.message;
        if (picker.open) $("joinHelp").textContent = filePrompt;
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
  person,
  selected = null,
  started,
  movieUrl,
  replayFrame;
const elapsed = () => (performance.now() - started) / 1000;
const timeDisplay = recordingClock($("recordingClock"), elapsed);
const help = (msg) => {
  $("uploadState").textContent = msg;
};
function practiceBoard() {
  return makeBoard($("picture"), $("boardTools"), {
    time: elapsed,
    onMark: (mark) => {
      person.drawings.push(mark);
    },
    status: help,
  });
}
let board = practiceBoard();
function choose(id) {
  selected = id;
  selectPicture(
    board,
    images.find((i) => i.id === id),
    id,
  );
  if (recorder?.state === "recording")
    person.history.push({ t: elapsed(), image: id });
}

const addPupilFiles = enablePupilPictures(
  (items) => {
    ownImages = items;
    if (!$("desk").hidden) showBoardImages(images.length ? selected : undefined);
  },
  (busy) => {
    $("joinPupil").disabled = $("practiceStart").disabled = busy;
    if (local) $("boardFile").disabled = busy;
  },
);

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
  $("ownPicturePanel").inert = true;
  if (local) $("boardFile").disabled = true;
  try {
    if (local) {
      const fromFile = $("filePicker").open && $("boardFile").files.length > 0;
      conversation = fromFile ? null : readConversationCode($("code").value);
      if (conversation) {
        round = conversation;
        plan = {
          title: "Kafédialog · Bord " + conversation.number,
          group: conversation.group,
          resolution: 360,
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
          throw Error(
            "Sjekk koden fra læreren. En samtalekode har 8 tegn, og en kode til en publisert oppgave har 12 tegn.",
          );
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
    btn.textContent = "Bli med";
  }
  if (local && !conversation) {
    $("join").hidden = true;
    $("rollCall").hidden = false;
    $("roundTitle").focus();
    $("roundPlan").textContent = plan.title + " · " + name;
    $("roundTask").textContent = plan.task;
    $("roundImageCount").hidden = !plan.images.length;
    $("roundImageCount").textContent =
      plan.images.length === 1
        ? "1 oppgavebilde"
        : plan.images.length + " oppgavebilder";
    $("roundCount").value = String(plan.names?.length || 3);
    return;
  }
  enterDesk();
};

function enterDesk() {
  $("recordingClock").hidden = false;
  openDesk(local ? plan.title : "Bord 1 · Prøveøkt", name, plan.task || "");
  $("prompt").after($("ownPicturePanel"));
  showBoardImages(ownImages[0]?.id);
  if (conversation) {
    $("generatedCode").parentElement.hidden = true;
    $("prompt").previousElementSibling.textContent = "Bilder og tavle";
    $("prompt").textContent =
      "Velg bilder til samtalen, eller bruk den blanke tavlen.";
  } else if (local) {
    $("rollCall").hidden = true;
    $("generatedCode").textContent = round.code;
    $("roundSize").textContent =
      round.count + (round.count === 1 ? " elev" : " elever") + " ved bordet";
  }
  $("pupilState").textContent = "Ved bordet";
  help(
    conversation
      ? "Klargjør kamera og mikrofon. Når alle ved bordet er klare, starter dere på samme signal."
      : "Velg Tillat når nettleseren spør om kamera og mikrofon. Du starter opptaket selv.",
  );
  $("camera").focus();
}

function resetAttendance() {
  attendance = 0;
  $("attendanceCount").textContent =
    "0 av " + $("roundCount").value + " har bekreftet.";
}
$("createRound").onclick = () => {
  $("roundChoice").hidden = true;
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
      "Les startkoden for de andre ved bordet. Klargjør deretter kamera og mikrofon.",
    );
  }
};
$("enterRound").onclick = () => {
  $("roundChoice").hidden = true;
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
  $("attendance").hidden =
    $("roundEntry").hidden =
    $("roundError").hidden =
      true;
  $("roundTitle").focus();
};

function releaseCamera() {
  framing?.close();
  framing = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  $("preview").srcObject = null;
  $("preview").hidden = true;
}
function cameraSetup(message) {
  timeDisplay.stop(0);
  releaseCamera();
  $("ownPicturePanel").hidden = false;
  $("pupilState").textContent = "Ved bordet";
  $("practiceStart").hidden = true;
  $("camera").hidden = false;
  help(message);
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
    button.hidden = true;
    $("practiceStart").hidden = false;
    $("pupilState").textContent = "Klar";
    help(
      local
        ? "Velg utsnitt. Gi de andre ved bordet et klarsignal. Når alle er klare, trykker hver av dere «Start mitt opptak»."
        : "Velg utsnittet du vil ha med, og start når du er klar.",
    );
    $("practiceStart").focus();
  } catch (e) {
    cameraSetup(cameraHelp(e));
  } finally {
    button.disabled = false;
  }
};
function stop() {
  if (recorder?.state !== "recording") return;
  board.stop();
  stoppedAt = elapsed();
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
$("endMine").onclick = stop;
$("practiceStart").onclick = () => {
  if (!stream || recorder || (local && !round)) return;
  try {
    const frame = framing.commit();
    recorder = new MediaRecorder(
      frame.stream,
      recordingOptions(plan.resolution, plan.format, frame),
    );
    copy = startCopy({
      ...plan,
      ...(local && { group: round.group, expectedCount: round.count }),
      autoDownload: local,
      created: Date.now(),
      name,
      images: images.map(({ id, title, blob }) => ({ id, title, blob })),
      selected,
      library: copies,
    });
    person = copy.person;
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
    timeDisplay.start();
    $("ownPicturePanel").hidden = true;
    $("markState").textContent = "";
    $("syncMark").hidden = !local;
    $("practiceStart").hidden = true;
    $("endMine").hidden = false;
    $("boardTools").hidden = false;
    board.start();
    $("pupilState").textContent = "● Tar opp";
    help(
      local
        ? "Se at det står «Tar opp» på alle skjermene. Én teller høyt til tre. Alle trykker «Sett synkmerke» på tre."
        : "Snakk som du ville gjort ved bordet. Velg et bilde eller tegn på tavlen hvis du vil.",
    );
    (local ? $("syncMark") : $("endMine")).focus();
  } catch (e) {
    recorder = null;
    cameraSetup("Opptaket kunne ikke starte. " + cameraHelp(e));
  }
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
  timeDisplay.stop(stoppedAt);
  board.stop();
  releaseCamera();
  session = await copy.finish(stoppedAt, person.interrupted);
  if (!session) {
    $("syncMark").hidden = true;
    recorder = null;
    board = practiceBoard();
    choose(selected);
    $("boardTools").hidden = true;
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
  for (const item of images) {
    if (!used.has(item.id)) continue;
    const picture = new Image();
    picture.onload = paintReplay;
    pictures.set(item.id, picture);
    picture.src = item.url;
  }
  paintReplay();
  $("student").hidden = true;
  $("replay").hidden = false;
  $("replayTitle").focus();
  if (local)
    $("replayMessage").textContent =
      "Gi .kafe-filen fra Nedlastinger til læreren. Du kan laste den ned igjen her.";
  if (person.interrupted)
    $("replayMessage").textContent =
      "Opptaket ble avbrutt. Du kan spille av og laste ned delen som ble tatt opp.";
}
$("again").onclick = () => location.reload();
$("downloadPractice").onclick = async () => {
  const b = $("downloadPractice");
  b.disabled = true;
  try {
    await downloadCopy(session);
    $("replayMessage").textContent = local
      ? "Gi elevfilen til læreren. Alle ved bordet leverer hver sin fil."
      : "Øktfilen kan åpnes under «Gjennomgå øktfil» i klasserommet.";
  } catch (e) {
    $("replayMessage").textContent = e.message;
  } finally {
    b.disabled = false;
  }
};
window.addEventListener("beforeunload", (e) => {
  if (
    recorder &&
    !session &&
    (recorder.state === "recording" || stoppedAt !== undefined)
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
  if (recorder?.state === "recording") {
    person.interrupted = true;
    stop();
  }
  releaseCamera();
  cancelAnimationFrame(replayFrame);
  if (movieUrl) URL.revokeObjectURL(movieUrl);
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
