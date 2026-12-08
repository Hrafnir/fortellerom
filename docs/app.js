import {
  newProject,
  newScene,
  defaultCamera,
  cameraRect,
  colors,
  clock,
  duration,
  readDraft,
  writeDraft,
  importFile,
  exportFile,
  maxScenes,
} from "./project.js";
import { drawScene, paintText, releaseUrls, urlFor, el, icon } from "./view.js";
import { createRecorder } from "./recorder.js";
import { createPlayer } from "./player.js";

const $ = (id) => document.getElementById(id);
document
  .querySelectorAll("[data-icon]")
  .forEach((node) => node.replaceWith(icon(node.dataset.icon)));
let project = newProject(),
  selected = 0,
  mode = "audio",
  tab = "content",
  imported = null,
  pendingTake = null,
  reviewURL = null;
let saveTimer,
  saving = false,
  revision = 0,
  savedRevision = 0,
  toastTimer,
  clockTimer,
  ready = false;
const current = () => project.scenes[selected];
const sceneLabel = (s, i) => s.title.trim() || "Scene " + (i + 1);

function notice(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    $("toast").hidden = true;
  }, 6500);
}
function status(message, check = false) {
  $("saveStatus").replaceChildren(
    ...(check ? [icon("check")] : []),
    document.createTextNode(message),
  );
}
async function flush() {
  if (saving || savedRevision === revision) return;
  saving = true;
  const written = revision;
  try {
    await writeDraft(project);
    savedRevision = written;
    if (written === revision) status("Kladd lagret på enheten", true);
  } catch {
    status("Kladden kunne ikke lagres. Bruk «Lagre fil».");
  } finally {
    saving = false;
    if (revision !== written) flush();
  }
}
function changed() {
  revision++;
  status("Lagrer kladd …");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 280);
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) flush();
});
window.addEventListener("beforeunload", (e) => {
  if (
    ready &&
    (savedRevision !== revision || recorder.state !== "idle" || pendingTake)
  ) {
    e.preventDefault();
    e.returnValue = "";
  }
});

const player = createPlayer({
  onClose: () => {
    imported = null;
    releaseUrls([project]);
  },
  onEdit: (item) => {
    if (
      !confirm(
        "Bruke denne filen som redigerbar kladd? Den erstatter kladden på denne enheten.",
      )
    )
      return false;
    replaceProject(item);
    return true;
  },
});
const recorder = createRecorder({
  onChange: () => {
    drawEditor();
    renderControls();
  },
  onError: (message) => {
    notice(message);
    $("recordHint").textContent = message;
  },
  onTake: (take) => {
    pendingTake = take;
    const media = el(take.kind === "video" ? "video" : "audio");
    media.controls = true;
    media.playsInline = true;
    reviewURL = URL.createObjectURL(take.blob);
    media.src = reviewURL;
    $("reviewMedia").replaceChildren(media);
    $("review").showModal();
  },
});
function renderList() {
  const nodes = project.scenes.map((s, i) => {
    const button = el("button", "scene-card");
    button.type = "button";
    button.dataset.index = i;
    button.setAttribute("aria-current", String(i === selected));
    button.setAttribute(
      "aria-label",
      "Scene " + (i + 1) + ", " + sceneLabel(s, i),
    );
    button.disabled = recorder.state !== "idle";
    const thumb = el("div", "thumb");
    thumb.setAttribute("aria-hidden", "true");
    drawScene(thumb, s, { mini: true, showCamera: s.take?.kind === "video" });
    const info = el("span", "scene-info");
    info.append(
      el("strong", "", i + 1 + ". " + sceneLabel(s, i)),
      el("small", "", clock(duration(s))),
    );
    button.append(thumb, info);
    return button;
  });
  $("sceneList").replaceChildren(...nodes);
  $("sceneCount").textContent = String(nodes.length);
}
function drawEditor() {
  const s = current(),
    stream = recorder.stream;
  let video = null;
  if (stream?.getVideoTracks().length) {
    video = el("video");
    video.playsInline = true;
    video.muted = true;
    video.autoplay = true;
    video.srcObject = stream;
  } else if (s.take?.kind === "video") {
    video = el("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    video.src = urlFor(s.take.blob);
    const frameAt = Math.min(s.take.end, s.take.start + 0.05);
    video.addEventListener(
      "loadedmetadata",
      () => {
        video.currentTime = frameAt;
      },
      { once: true },
    );
  }
  const showCamera = !!video || mode === "video" || tab === "camera";
  const old = $("stage").querySelector("video");
  if (old) {
    old.pause();
    old.srcObject = null;
    old.removeAttribute("src");
    old.load();
  }
  drawScene($("stage"), s, { media: video, showCamera, editable: true });
  syncCamera();
}
function syncCamera() {
  const c = current().camera,
    box = $("stage").querySelector(".camera-box");
  if (box) Object.assign(box.style, cameraRect(c));
  $("camSize").value = c.size;
  $("camX").value = c.x;
  $("camY").value = c.y;
  $("camSizeVal").value = Math.round(c.size) + " % av scenebredden";
}
function renderControls() {
  const s = current(),
    busy = recorder.state !== "idle",
    n = project.scenes.length;
  for (const id of [
    "newProject",
    "openFile",
    "saveFile",
    "rename",
    "present",
    "playScene",
    "duplicate",
    "addScene",
    "micMode",
    "camMode",
    "contentTab",
    "cameraTab",
  ])
    $(id).disabled = busy;
  $("moveUp").disabled = busy || selected === 0;
  $("moveDown").disabled = busy || selected === n - 1;
  $("deleteScene").disabled = busy || n === 1;
  $("addScene").disabled = busy || n >= maxScenes;
  $("duplicate").disabled = $("addScene").disabled;
  $("sceneList")
    .querySelectorAll("button")
    .forEach((b) => (b.disabled = busy));
  $("contentPanel")
    .querySelectorAll("input,textarea,select,button")
    .forEach((x) => (x.disabled = busy));
  $("micMode").setAttribute("aria-pressed", String(mode === "audio"));
  $("camMode").setAttribute("aria-pressed", String(mode === "video"));
  const recording = recorder.state === "recording";
  $("record").disabled = recorder.state === "stopping";
  $("record").classList.toggle("live", recording);
  const labels = {
    idle: s.take ? "Ta opp på nytt" : "Ta opp",
    requesting: "Avbryt",
    recording: "Stopp",
    stopping: "Avslutter …",
  };
  $("recordText").textContent = labels[recorder.state];
  clearInterval(clockTimer);
  if (recording) {
    const tick = () => {
      $("recordStatus").textContent = "Tar opp · " + clock(recorder.elapsed);
    };
    tick();
    clockTimer = setInterval(tick, 250);
  } else
    $("recordStatus").textContent =
      recorder.state === "requesting"
        ? "Venter på tilgang …"
        : s.take
          ? (s.take.kind === "video" ? "Kamera og lyd" : "Lydopptak") +
            " · " +
            clock(duration(s))
          : "Ingen opptak";
  $("recordHint").textContent = busy
    ? "Avslutt opptaket før du bytter scene."
    : s.take
      ? "Du kan høre gjennom et nytt forsøk før du velger hvilket opptak du vil bruke."
      : "Ta opp det du vil si til denne scenen.";
  $("trim").hidden = !s.take || busy;
  $("silentDurationField").hidden = !!s.take;
  $("projectStats").textContent =
    n +
    (n === 1 ? " scene" : " scener") +
    " · " +
    clock(project.scenes.reduce((total, s) => total + duration(s), 0));
  $("sceneTime").textContent = clock(duration(s));
}
function renderFields() {
  const s = current();
  $("sceneTitle").value = s.title;
  $("sceneBody").value = s.body;
  $("textPosition").value = s.position;
  $("silentDuration").value = s.silentDuration;
  $("contentPanel").hidden = tab !== "content";
  $("cameraPanel").hidden = tab !== "camera";
  $("contentTab").setAttribute("aria-pressed", String(tab === "content"));
  $("cameraTab").setAttribute("aria-pressed", String(tab === "camera"));
  $("swatches")
    .querySelectorAll("button")
    .forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.theme === s.theme)),
    );
  if (s.take) {
    $("trimStart").value = Number(s.take.start.toFixed(2));
    $("trimEnd").value = Number(s.take.end.toFixed(2));
    $("trimStart").max = s.take.end;
    $("trimEnd").max = s.take.duration;
  }
}
function render() {
  $("projectName").textContent = project.title;
  $("activeLabel").textContent = "Scene " + (selected + 1);
  renderFields();
  renderList();
  drawEditor();
  renderControls();
}
function select(i) {
  selected = i;
  mode = current().take?.kind || "audio";
  tab = "content";
  $("trim").open = false;
  render();
}
function replaceProject(item) {
  project = item;
  select(0);
  changed();
  releaseUrls([project, imported]);
}
const themes = {
  fjord: "Fjordbilde",
  skog: "Skoggrønn",
  hav: "Havblå",
  plomme: "Plomme",
  natt: "Midnattsblå",
};
for (const [value, name] of Object.entries(themes)) {
  const b = el("button");
  b.title = name;
  b.setAttribute("aria-label", name);
  b.dataset.theme = value;
  if (value === "fjord")
    b.style.backgroundImage = 'url("./assets/geiranger.jpg")';
  else b.style.backgroundColor = colors[value];
  $("swatches").append(b);
}
$("swatches").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const s = current();
  if (s.theme === b.dataset.theme) return;
  s.theme = b.dataset.theme;
  s.image = null;
  render();
  changed();
  releaseUrls([project]);
};
$("sceneList").onclick = (e) => {
  const b = e.target.closest("button");
  if (b) select(Number(b.dataset.index));
};
$("addScene").onclick = () => {
  project.scenes.splice(selected + 1, 0, newScene());
  select(selected + 1);
  changed();
  $("sceneTitle").focus();
};
$("duplicate").onclick = () => {
  const s = current();
  project.scenes.splice(selected + 1, 0, {
    ...s,
    id: crypto.randomUUID(),
    camera: { ...s.camera },
    take: s.take && { ...s.take },
  });
  select(selected + 1);
  changed();
};
function moveScene(delta) {
  const [s] = project.scenes.splice(selected, 1);
  project.scenes.splice(selected + delta, 0, s);
  select(selected + delta);
  changed();
}
$("moveUp").onclick = () => moveScene(-1);
$("moveDown").onclick = () => moveScene(1);
$("deleteScene").onclick = () => {
  if (
    !confirm(
      "Slette «" + sceneLabel(current(), selected) + "» og opptaket på scenen?",
    )
  )
    return;
  project.scenes.splice(selected, 1);
  select(Math.min(selected, project.scenes.length - 1));
  changed();
  releaseUrls([project]);
};
$("newProject").onclick = () => {
  if (
    confirm(
      "Starte et nytt prosjekt? Lagre den nåværende presentasjonen som fil hvis du vil beholde den.",
    )
  )
    replaceProject(newProject());
};
$("rename").onclick = () => {
  $("newName").value = project.title;
  $("nameDialog").returnValue = "";
  $("nameDialog").showModal();
  $("newName").select();
};
$("nameDialog").addEventListener("close", () => {
  const name = $("newName").value.trim();
  if ($("nameDialog").returnValue === "save" && name) {
    project.title = name;
    $("projectName").textContent = name;
    changed();
  }
});
for (const [id, key] of [
  ["sceneTitle", "title"],
  ["sceneBody", "body"],
  ["textPosition", "position"],
]) {
  $(id).oninput = () => {
    current()[key] = $(id).value;
    paintText($("stage").querySelector(".scene-text"), current());
    renderList();
    changed();
  };
}
$("stage").ondblclick = (e) => {
  if (!e.target.closest(".camera-box") && recorder.state === "idle") {
    tab = "content";
    renderFields();
    $("sceneTitle").focus();
  }
};
$("silentDuration").onchange = () => {
  const input = $("silentDuration");
  current().silentDuration = Math.round(
    Math.max(1, Math.min(600, Number(input.value) || 5)),
  );
  input.value = current().silentDuration;
  renderControls();
  renderList();
  changed();
};
$("contentTab").onclick = () => {
  tab = "content";
  renderFields();
  drawEditor();
};
$("cameraTab").onclick = () => {
  tab = "camera";
  renderFields();
  drawEditor();
};
$("uploadImage").onclick = () => $("imageInput").click();
$("imageInput").onchange = async (e) => {
  const file = e.target.files[0],
    s = current();
  e.target.value = "";
  if (!file) return;
  if (!/^image\/(jpeg|png|gif|webp|avif)$/i.test(file.type)) {
    notice("Velg et JPG-, PNG-, GIF-, WebP- eller AVIF-bilde.");
    return;
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!project.scenes.includes(s)) return;
    s.image = file;
    s.theme = "image";
    render();
    changed();
    releaseUrls([project]);
  } catch {
    notice("Bildet kunne ikke åpnes. Prøv et annet bilde.");
  } finally {
    URL.revokeObjectURL(url);
  }
};
for (const [id, key] of [
  ["camSize", "size"],
  ["camX", "x"],
  ["camY", "y"],
]) {
  $(id).oninput = () => {
    current().camera[key] = Number($(id).value);
    syncCamera();
    renderList();
    changed();
  };
}
$("resetCamera").onclick = () => {
  current().camera = defaultCamera();
  syncCamera();
  renderList();
  changed();
};
$("stage").onpointerdown = (event) => {
  const box = event.target.closest(".camera-box");
  if (!box) return;
  const stage = $("stage"),
    bounds = stage.getBoundingClientRect(),
    sc = current(),
    c = { ...sc.camera };
  const startX = event.clientX,
    startY = event.clientY,
    id = event.pointerId,
    resizing = !!event.target.closest(".resize");
  const left = (c.x * (100 - c.size)) / 100,
    top = (c.y * (100 - c.size)) / 100;
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  event.preventDefault();
  box.setPointerCapture(id);
  function update(e) {
    if (e.pointerId !== id) return;
    const dx = (100 * (e.clientX - startX)) / bounds.width,
      dy = (100 * (e.clientY - startY)) / bounds.height;
    const size = resizing
      ? clamp(
          c.size + (Math.abs(dx) > Math.abs(dy) ? dx : dy),
          10,
          Math.min(100 - left, 100 - top),
        )
      : c.size;
    const free = 100 - size;
    sc.camera = {
      size,
      x: free
        ? clamp(((left + (resizing ? 0 : dx)) * 100) / free, 0, 100)
        : c.x,
      y: free ? clamp(((top + (resizing ? 0 : dy)) * 100) / free, 0, 100) : c.y,
    };
    syncCamera();
  }
  function finish(e) {
    if (e.pointerId !== id) return;
    box.removeEventListener("pointermove", update);
    box.removeEventListener("lostpointercapture", finish);
    renderList();
    changed();
  }
  box.addEventListener("pointermove", update);
  box.addEventListener("lostpointercapture", finish);
};
$("micMode").onclick = () => {
  mode = "audio";
  tab = "content";
  render();
};
$("camMode").onclick = () => {
  mode = "video";
  tab = "camera";
  render();
};
$("record").onclick = () =>
  recorder.state === "idle"
    ? recorder.start(mode === "video")
    : recorder.stop();
$("keepTake").onclick = () => {
  if (!pendingTake) return;
  current().take = pendingTake;
  pendingTake = null;
  changed();
  $("review").close();
  render();
  releaseUrls([project]);
};
$("discardTake").onclick = () => $("review").close();
$("review").addEventListener("close", () => {
  $("reviewMedia").querySelector("video,audio")?.pause();
  $("reviewMedia").replaceChildren();
  if (reviewURL) URL.revokeObjectURL(reviewURL);
  reviewURL = null;
  pendingTake = null;
});
function updateTrim(which) {
  const t = current().take;
  if (!t) return;
  const input = which === "start" ? $("trimStart") : $("trimEnd");
  const value = input.valueAsNumber;
  if (
    !Number.isFinite(value) ||
    value < 0 ||
    value > t.duration ||
    (which === "start" ? value >= t.end : value <= t.start)
  ) {
    notice("Start må være før slutt, innenfor opptakets varighet.");
    renderFields();
    return;
  }
  t[which] = value;
  render();
  changed();
}
$("trimStart").onchange = () => updateTrim("start");
$("trimEnd").onchange = () => updateTrim("end");
$("resetTrim").onclick = () => {
  const t = current().take;
  t.start = 0;
  t.end = t.duration;
  render();
  changed();
};
$("present").onclick = () => player(project);
$("playScene").onclick = () => player(project, { scene: current() });
$("openFile").onclick = () => $("projectInput").click();
$("projectInput").onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const item = await importFile(file);
    if (recorder.state !== "idle" || $("player").open) return;
    imported = item;
    player(imported, { imported: true });
  } catch (error) {
    notice(error.message || "Filen kunne ikke åpnes.");
  }
};
$("saveFile").onclick = async () => {
  try {
    const snapshot = structuredClone(project),
      blob = await exportFile(snapshot);
    const a = el("a"),
      url = URL.createObjectURL(blob);
    a.href = url;
    a.download =
      (snapshot.title.replace(/[\\/:*?"<>|]/g, "-").trim() || "Presentasjon") +
      ".muntlig";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    notice("Prosjektfilen er klar for nedlasting og innlevering.");
  } catch {
    notice("Kunne ikke lage prosjektfilen. Prøv igjen.");
  }
};
document.querySelector("main").inert = true;
document.querySelector("nav").inert = true;
try {
  const draft = await readDraft();
  if (draft?.scenes?.length) {
    project = draft;
    status("Kladd lagret på enheten", true);
  } else changed();
} catch {
  status("Kladdlagring er utilgjengelig. Bruk «Lagre fil».");
}
ready = true;
select(0);
document.querySelector("main").inert = false;
document.querySelector("nav").inert = false;
