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
import { newSession, imageAt, encodeSession } from "./kafe-store.js";
import { downloadBlob } from "./kafe-film.js";

const $ = (id) => document.getElementById(id);
pupilView({ practice: true });
const session = newSession("Prøveøkt");
const image = {
  id: "fjord",
  title: "Fjordbildet",
  url: "./assets/geiranger.jpg",
};
const picture = new Image();
picture.src = image.url;
const replay = $("recorded"),
  context = $("replayBoard").getContext("2d");
const chunks = [];
let name,
  stream,
  recorder,
  person,
  selected = image.id,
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
    onMark: (mark) => person.drawings.push(mark),
    status: help,
  });
}
let board = practiceBoard();
function choose(id) {
  selected = id;
  selectPicture(board, image.id === id ? image : null, id);
  if (recorder?.state === "recording")
    person.history.push({ t: elapsed(), image: id });
}
pictureChoices([image], choose);
choose(image.id);

$("join").onsubmit = (e) => {
  e.preventDefault();
  name = $("name").value.trim();
  if (!name) {
    $("name").focus();
    return;
  }
  openDesk(
    "Bord 1 · Prøveøkt",
    name,
    "Hva legger du merke til i fjordbildet? Fortell kort, og marker gjerne noe på tavlen.",
  );
  $("pupilState").textContent = "Ved bordet";
  help(
    "Velg Tillat når nettleseren spør om kamera og mikrofon. Du starter prøveopptaket selv.",
  );
  $("camera").focus();
};

function releaseCamera() {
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
    stream = await openCamera(360, "auto");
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
    $("preview").srcObject = stream;
    $("preview").hidden = false;
    button.hidden = true;
    $("practiceStart").hidden = false;
    $("pupilState").textContent = "Klar";
    help(
      "Se at du er i bildet. Her starter du selv. I en klasseøkt starter læreren.",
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
  session.duration = person.end = elapsed();
  $("endMine").hidden = true;
  $("boardTools").hidden = true;
  $("pupilState").textContent = "Avslutter …";
  recorder.stop();
  releaseCamera();
}
$("endMine").textContent = "Avslutt prøveopptaket";
$("endMine").onclick = stop;
$("practiceStart").onclick = () => {
  if (!stream || recorder) return;
  try {
    recorder = new MediaRecorder(stream, recordingOptions(360, "auto"));
    person = {
      id: "elev",
      name,
      offset: 0,
      end: 0,
      history: [{ t: 0, image: selected }],
      drawings: [],
      interrupted: false,
    };
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    recorder.onstop = finish;
    recorder.onerror = () => {
      person.interrupted = true;
      stop();
    };
    recorder.start(1000);
    started = performance.now();
    $("practiceStart").hidden = true;
    $("endMine").hidden = false;
    $("boardTools").hidden = false;
    board.start();
    $("pupilState").textContent = "● Tar opp";
    help(
      "Snakk som du ville gjort ved bordet. Velg et bilde eller tegn på tavlen hvis du vil.",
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
    id === image.id ? picture : null,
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
function finish() {
  releaseCamera();
  if (!chunks.length) {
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
  if (!person.end) {
    board.stop();
    session.duration = person.end = elapsed();
  }
  person.blob = new Blob(chunks, { type: recorder.mimeType || chunks[0].type });
  chunks.length = 0;
  session.people = [person];
  movieUrl = URL.createObjectURL(person.blob);
  replay.src = movieUrl;
  replay.onplay = animateReplay;
  replay.ontimeupdate = replay.onseeked = replay.onpause = paintReplay;
  picture.onload = paintReplay;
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
    if (!session.images.length) {
      const r = await fetch(image.url);
      if (!r.ok) throw Error("Oppgavebildet kunne ikke hentes. Prøv igjen.");
      session.images = [
        { id: image.id, title: image.title, blob: await r.blob() },
      ];
    }
    downloadBlob(encodeSession(session), "Prøveøkt.kafe");
    $("replayMessage").textContent =
      "Øktfilen kan åpnes under «Gjennomgå øktfil» i klasserommet.";
  } catch (e) {
    $("replayMessage").textContent = e.message;
  } finally {
    b.disabled = false;
  }
};
window.addEventListener("pagehide", () => {
  if (recorder?.state === "recording") stop();
  releaseCamera();
  cancelAnimationFrame(replayFrame);
  if (movieUrl) URL.revokeObjectURL(movieUrl);
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
