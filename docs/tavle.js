import { tavlestudio } from "./tavlestudio.js?v=kd38";
import { makeBoard } from "./kafe-board.js?v=kd38";
import { mathEditor } from "./kafe-regneverktoy.js?v=kd38";
import { prepareImage } from "./kafe-room.js";
import { downloadBlob } from "./kafe-film.js?v=kd38";
import { icon, el } from "./view.js";
import { encodeBoard, decodeBoard, validateBoard } from "./tavle-fil.js?v=kd38";
import { openDraft } from "./tavle-kladd.js?v=kd36";

const $ = (id) => document.getElementById(id);
const title = $("title"),
  tabs = $("pages"),
  work = $("work");
const label = { blank: "Blank tavle", math: "Regnetavle", image: "Bilde" };
const pageId = (kind) => (kind === "math" ? "regne-" : "") + crypto.randomUUID();
function page(kind, number = 1) {
  return { kind, title: label[kind] + " " + number, id: pageId(kind), marks: [] };
}
function emptyProject() {
  const first = page("math");
  return { title: "Min tavle", selected: first.id, pages: [first] };
}
const current = () => project.pages.find((p) => p.id === project.selected);
let project,
  board,
  imageUrl,
  draft,
  messageTimer,
  changes = 0,
  saved = 0;
const studio = tavlestudio({ board: () => board, project: () => project, notify });
function notify(text) {
  const message = $("message");
  (document.fullscreenElement || document.body).append(message);
  message.textContent = text;
  message.hidden = false;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => (message.hidden = true), 5000);
}
function status(text, error = false) {
  $("draftStatus").textContent = text;
  $("draftStatus").toggleAttribute("data-error", error);
}
async function changed() {
  const revision = ++changes;
  if (!draft) return;
  status("Lagrer …");
  try {
    await draft.save(project);
    saved = Math.max(saved, revision);
    if (revision === changes) status("Lagret i nettleseren");
  } catch (e) {
    status(e instanceof DOMException ? "Ikke lagret lokalt. Bruk Lagre fil." : e.message, true);
  }
}
function renderTabs() {
  tabs.replaceChildren();
  for (const p of project.pages) {
    const btn = el("button");
    btn.title = p.title;
    btn.append(
      icon({ blank: "screen", math: "layers", image: "image" }[p.kind]),
      el("span", "", p.title || label[p.kind]),
    );
    if (p.id === project.selected) btn.setAttribute("aria-current", "page");
    btn.onclick = () =>
      run(() => {
        if (p.id === project.selected) return;
        board.finishPage();
        selectPage(p.id);
        changed();
      });
    tabs.append(btn);
  }
  $("remove").disabled = project.pages.length < 2;
  tabs.querySelector("[aria-current]").scrollIntoView({ block: "nearest", inline: "nearest" });
}
function selectPage(id) {
  project.selected = id;
  const p = current();
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  imageUrl = p.image ? URL.createObjectURL(p.image) : null;
  studio.page(p);
  board.setImage(p.id, imageUrl, { terms: [], calculator: true, overlay: p.kind !== "math" }, p.marks);
  renderTabs();
}
function loadProject(data) {
  if (work.contains($("message"))) document.body.append($("message"));
  board?.stop();
  project = data;
  title.value = project.title;
  const stage = el("div", "picture-stage"),
    tools = el("div", "board-tools");
  work.replaceChildren(stage, tools);
  board = makeBoard(stage, tools, {
    time: studio.time, mathEditor, status: notify, onWriting: studio.writing, onLaser: studio.mark,
    onMark(mark) { studio.mark(mark); changed(); },
  });
  studio.attach();
  selectPage(project.selected);
  board.start();
}
function replaceProject(next) {
  board.finishPage();
  if (
    (project.pages.length > 1 ||
      current().marks.length ||
      current().image ||
      project.title !== "Min tavle") &&
    !confirm("Den lokale kladden blir erstattet. Har du lagret det du vil beholde som en tavlefil?")
  )
    return;
  loadProject(next);
  changed();
}
function addPages(pages) {
  board.finishPage();
  const next = [...project.pages, ...pages];
  validateBoard({ ...project, pages: next });
  project.pages = next;
  selectPage(pages[0].id);
  changed();
}
function newPage(kind) {
  const names = new Set(project.pages.map((p) => p.title));
  let number = 1;
  while (names.has(label[kind] + " " + number)) number++;
  addPages([page(kind, number)]);
}
function fileName(s) {
  return (
    s
      .replace(/[\\/:*?"<>|]/g, "-")
      .slice(0, 100)
      .trim() || "Tavle"
  );
}
async function saveFile() {
  board.finishPage();
  const name = fileName(project.title),
    at = changes;
  const file = await encodeBoard(project);
  downloadBlob(file, name + ".tavle");
  saved = Math.max(saved, at);
  notify("Lastet ned " + name + ".tavle. Velg «Åpne» for å fortsette senere.");
}
async function exportPicture() {
  board.finishPage();
  const name = fileName(current().title),
    blob = await board.capture();
  if (!blob) throw Error("Kunne ikke lagre utsnittet. Prøv på nytt.");
  downloadBlob(blob, name + ".png");
}
async function importFiles(files) {
  if (!files.length || studio.blocked()) return;
  if (files.some(f => /\.tavle(film)?$/i.test(f.name))) {
    if (studio.active()) throw Error("Stopp opptaket før du åpner en annen fil.");
    if (files.length === 1 && /\.tavlefilm$/i.test(files[0].name)) return studio.open(files[0]);
  }
  const owner = project;
  if (files.length === 1 && /\.tavle$/i.test(files[0].name)) {
    const next = await decodeBoard(files[0]);
    // Decode sequentially to bound memory. A broken image shouldn't replace the draft.
    for (const p of next.pages)
      if (p.image) {
        const img = new Image();
        img.src = URL.createObjectURL(p.image);
        try {
          await img.decode();
        } catch {
          throw Error("Kunne ikke åpne bildet på siden «" + p.title + "».");
        } finally {
          URL.revokeObjectURL(img.src);
        }
      }
    if (owner === project && !studio.active() && !studio.blocked()) replaceProject(next);
    return;
  }
  if (files.some((f) => !f.type.startsWith("image/")))
    throw Error("Velg en tavlefilm, en tavle eller ett eller flere bilder.");
  if (files.length + project.pages.length > 200) throw Error("En tavle kan ha opptil 200 sider.");
  const additions = [];
  for (const file of files) {
    const { title, blob } = await prepareImage(file);
    additions.push({
      ...page("image"),
      title: title.replace(/[\u0000-\u001f\u007f]/g, " "),
      image: blob,
    });
  }
  if (owner === project && !studio.blocked()) addPages(additions);
}
function duplicate() {
  board.finishPage();
  const p = current(),
    id = pageId(p.kind);
  addPages([
    {
      ...p,
      id,
      title: p.title.slice(0, 190) + " (kopi)",
      marks: p.marks.map((m) => ({ ...m, image: id })),
    },
  ]);
}
function remove() {
  if (project.pages.length < 2 || !confirm("Slette siden «" + current().title + "» og alt på den?"))
    return;
  const index = project.pages.indexOf(current());
  project.pages.splice(index, 1);
  selectPage(project.pages[Math.min(index, project.pages.length - 1)].id);
  changed();
}
function rename() {
  const p = current();
  const name = prompt("Navn på siden", p.title)?.trim();
  if (!name) return;
  p.title = name.slice(0, 200);
  renderTabs();
  changed();
}
async function run(fn) {
  $("manage").open = false;
  try {
    await fn();
  } catch (e) {
    notify(e.message);
  }
}
function setup() {
  for (const btn of document.querySelectorAll("[data-icon]")) btn.prepend(icon(btn.dataset.icon));
  const actions = {
    new: () => replaceProject(emptyProject()),
    open: () => $("projectFile").click(),
    openLesson: () => $("projectFile").click(),
    png: exportPicture,
    save: saveFile,
    math: () => newPage("math"),
    blank: () => newPage("blank"),
    image: () => $("imageFiles").click(),
    duplicate,
    rename,
    remove,
  };
  for (const [key, fn] of Object.entries(actions)) $(key).onclick = () => run(fn);
  title.oninput = () => {
    project.title = title.value;
    changed();
  };
  title.onkeydown = (e) => {
    if (e.key === "Enter") title.blur();
  };
  for (const picker of [$("projectFile"), $("imageFiles")])
    picker.onchange = () => {
      const files = [...picker.files];
      picker.value = "";
      run(() => importFiles(files));
    };
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#manage")) $("manage").open = false;
  });
  document.addEventListener("keydown", (e) => {
    if (studio.blocked()) return;
    if (e.key === "Escape") $("manage").open = false;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (!e.repeat) run(saveFile);
    }
  });
  document.addEventListener("dragover", (e) => {
    if (e.dataTransfer.types.includes("Files")) e.preventDefault();
  });
  document.addEventListener("drop", (e) => {
    if (e.dataTransfer.files.length) {
      e.preventDefault();
      run(() => importFiles([...e.dataTransfer.files]));
    }
  });
  document.addEventListener("paste", (e) => {
    const files = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith("image/"));
    if (files.length) {
      e.preventDefault();
      run(() => importFiles(files));
    }
  });
  window.addEventListener("beforeunload", (e) => {
    if (
      studio.needsSave() || saved < changes ||
      work.querySelector(".math-input input")?.value.trim() ||
      work.querySelector(".board-editor:not([hidden])")
    ) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
}
async function start() {
  let data = emptyProject();
  try {
    draft = await openDraft();
    if (draft.project) data = validateBoard(draft.project);
    status(draft.project ? "Lagret i nettleseren" : "Bare på denne enheten");
  } catch {
    draft = null;
    status("Lokal lagring utilgjengelig. Bruk Lagre fil.", true);
  }
  loadProject(data);
  setup();
}
start().catch(() => status("Kunne ikke åpne tavla. Last siden på nytt.", true));
