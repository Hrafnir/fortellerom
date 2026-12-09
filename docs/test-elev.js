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
import { shareLocalBoard } from "./kafe-lokaltavle.js";
import { readBoard } from "./kafe-bord.js";

import { openFraming } from "./kafe-utsnitt.js";
const $ = (id) => document.getElementById(id);
pupilView({ practice: true });
const local = new URLSearchParams(location.search).has("lokal");
const copies = copyLibrary($("pupilCopies"));
let plan = {
  title: "Prøveøkt",
  group: crypto.randomUUID(),
  resolution: 360,
  format: "auto",
  task: "Hva legger du merke til i fjordbildet? Fortell kort, og marker gjerne noe på tavlen.",
};
let images = [],
  pictures = new Map(),
  copy,
  session,
  stoppedAt;
function setImages(items) {
  images = items;
  pictures = new Map();
  for (const item of items) {
    item.url = URL.createObjectURL(item.blob);
  }
  pictureChoices(images, choose);
  choose(items[0]?.id || null);
}
const fileInput = document.createElement("input");
let boardFile, boardData, sharing;
const shareToggle = document.createElement("input"),
  shareState = document.createElement("p");
function closeSharing() {
  sharing?.close();
  sharing = null;
}
function updateSharing() {
  closeSharing();
  if (!shareToggle.checked || recorder?.state !== "recording") {
    shareState.textContent = shareToggle.checked
      ? "Tavlen kobles til når du starter opptaket."
      : "Med nettilgang kan elever med samme bordfil dele tavlebidrag mens de tar opp.";
    return;
  }
  try {
    sharing = shareLocalBoard({
      group: plan.group,
      key: person.id,
      name,
      images,
      time: elapsed,
      update: (peers) => board.setPeers(peers),
      status: (text) => {
        shareState.textContent = text;
      },
    });
  } catch (e) {
    shareState.textContent = e.message;
  }
}
if (local) {
  shareToggle.type = "checkbox";
  const shareLabel = document.createElement("label");
  shareLabel.className = "check";
  shareLabel.append(shareToggle, "Del tavlebidrag med gruppen");
  shareState.className = "board-help";
  shareState.setAttribute("role", "status");
  shareState.textContent =
    "Med nettilgang kan elever med samme bordfil dele tavlebidrag mens de tar opp.";
  $("picture").before(shareLabel, shareState);
  shareToggle.onchange = updateSharing;
  document.title = "Lokalt elevopptak · Fortellerom";
  document.querySelector("h1").textContent = "Ta opp med bordfil";
  $("student").setAttribute("aria-label", "Lokalt elevopptak");
  $("join").querySelector("h2").textContent = "Åpne bordet ditt";
  $("joinHelp").textContent =
    "Velg bordfilen fra læreren og skriv navnet ditt. Opptaket lagres på denne maskinen.";
  const label = document.createElement("label");
  label.textContent = "Bordfil fra læreren";
  Object.assign(fileInput, {
    type: "file",
    accept: ".kafebord",
    required: true,
  });
  const choices = document.createElement("datalist");
  choices.id = "seatNames";
  $("name").setAttribute("list", choices.id);
  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    boardFile = file;
    choices.replaceChildren();
    boardData = file && readBoard(file);
    if (!file) return;
    try {
      const b = await boardData;
      if (file !== boardFile) return;
      choices.replaceChildren(...(b.names || []).map((n) => new Option(n)));
      $("joinHelp").textContent = b.title + " · " + b.task;
    } catch (e) {
      if (file === boardFile) $("joinHelp").textContent = e.message;
    }
  };
  label.append(fileInput, choices);
  $("name").parentElement.before(label);
  $("name").value = "";
  $("practiceStart").textContent = "Start mitt opptak";
  $("replayTitle").textContent = "Opptaket ditt";
  $("again").textContent = "Til nytt opptak";
  $("downloadPractice").textContent = "Last ned elevfil til læreren";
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
const help = (msg) => {
  $("uploadState").textContent = msg;
};
function practiceBoard() {
  return makeBoard($("picture"), $("boardTools"), {
    time: elapsed,
    onMark: (mark) => {
      person.drawings.push(mark);
      sharing?.mark(mark);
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

$("join").onsubmit = async (e) => {
  e.preventDefault();
  name = $("name").value.trim();
  if (!name) {
    $("name").focus();
    return;
  }
  const btn = $("join").querySelector("button");
  btn.disabled = true;
  try {
    if (local) {
      plan = await (boardFile === fileInput.files[0] && boardData
        ? boardData
        : readBoard(fileInput.files[0]));
      setImages(plan.images);
    } else {
      const response = await fetch("./assets/geiranger.jpg");
      if (!response.ok)
        throw Error("Prøvebildet kunne ikke hentes. Prøv igjen.");
      setImages([
        { id: "fjord", title: "Fjordbildet", blob: await response.blob() },
      ]);
    }
  } catch (e) {
    $("joinHelp").textContent = e.message;
    return;
  } finally {
    btn.disabled = false;
  }
  openDesk(local ? plan.title : "Bord 1 · Prøveøkt", name, plan.task);
  $("pupilState").textContent = "Ved bordet";
  help(
    "Velg Tillat når nettleseren spør om kamera og mikrofon. Du starter opptaket selv.",
  );
  $("camera").focus();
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
  releaseCamera();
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
    help("Velg utsnittet du vil ha med, og start når du er klar.");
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
  closeSharing();
  stoppedAt = elapsed();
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
  $("syncMark").hidden = true;
  $("markState").textContent = "Synkmerket er satt.";
};
$("endMine").onclick = stop;
$("practiceStart").onclick = () => {
  if (!stream || recorder) return;
  try {
    const frame = framing.commit();
    recorder = new MediaRecorder(
      frame.stream,
      recordingOptions(plan.resolution, plan.format, frame),
    );
    started = performance.now();
    copy = startCopy({
      ...plan,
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
    if (local && shareToggle.checked) updateSharing();
    $("markState").textContent = "";
    $("syncMark").hidden = !local;
    $("practiceStart").hidden = true;
    $("endMine").hidden = false;
    $("boardTools").hidden = false;
    board.start();
    $("pupilState").textContent = "● Tar opp";
    help(
      local
        ? "Når alle tar opp, teller én i gruppen til tre. Trykk «Sett synkmerke» samtidig på tre, og begynn samtalen."
        : "Snakk som du ville gjort ved bordet. Velg et bilde eller tegn på tavlen hvis du vil.",
    );
    $("endMine").focus();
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
  board.stop();
  closeSharing();
  releaseCamera();
  session = await copy.finish(stoppedAt ?? elapsed(), person.interrupted);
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
  if (person.interrupted)
    $("replayMessage").textContent =
      "Opptaket ble avbrutt. Du kan spille av delen som ble tatt opp.";
}
$("again").onclick = () => location.reload();
$("downloadPractice").onclick = async () => {
  const b = $("downloadPractice");
  b.disabled = true;
  try {
    downloadCopy(session);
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
  )
    e.preventDefault();
});
window.addEventListener("pagehide", () => {
  if (recorder?.state === "recording") stop();
  releaseCamera();
  cancelAnimationFrame(replayFrame);
  if (movieUrl) URL.revokeObjectURL(movieUrl);
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
