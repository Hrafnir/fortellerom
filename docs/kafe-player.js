import { el } from "./view.js";
import { imageAt } from "./kafe-store.js?v=kd39";
import { isPage, orderedPages } from "./kafe-elevtavler.js?v=tavle1";
import { reviewShot } from "./kafe-cut.js?v=bord1";
import { MIN_DB, MAX_DB } from "./kafe-gain.js?v=tavle1";

const $ = (id) => document.getElementById(id);
const dbLabel = (db = 0) => (db > 0 ? "+" : "") + db + " dB";

function gainControls(people, render, save) {
  const rows = new Map();
  const fields = $("gainFields");
  fields.replaceChildren();
  for (const p of people.filter((p) => p.blob)) {
    const row = el("div", "gain-row");
    const label = el("label");
    const input = el("input");
    input.type = "range";
    input.min = MIN_DB;
    input.max = MAX_DB;
    input.step = 1;
    input.value = p.gainDb ?? 0;
    input.setAttribute("aria-label", "Lydstyrke for " + p.name);
    const value = el("span");
    const reset = el("button", "", "Nullstill");
    reset.setAttribute("aria-label", "Nullstill lydstyrken for " + p.name);
    function updateLabel() {
      value.textContent = dbLabel(p.gainDb);
      input.setAttribute("aria-valuetext", value.textContent);
    }
    input.oninput = () => {
      p.gainDb = Number(input.value);
      updateLabel();
      render();
    };
    input.onchange = save;
    reset.onclick = () => {
      input.value = 0;
      input.oninput();
      save();
    };
    updateLabel();
    label.append(el("span", "", p.name), input, value);
    row.append(label, reset);
    rows.set(p.id, row);
    fields.append(row);
  }
  let active;
  return (person) => {
    if (active !== person.id) {
      rows.get(active)?.classList.remove("audible");
      active = person.id;
      rows.get(active)?.classList.add("audible");
    }
    const level = dbLabel(people.find(p => p.id === person.id)?.gainDb);
    if ($("currentGain").textContent !== level) $("currentGain").textContent = level;
  };
}

function setupFullscreen(isEditing, switchMode) {
  const root = $("reviewPlayer");
  const button = $("fullscreen");
  const events = new AbortController();
  const hiddenSiblings = [];
  const pane = $("assessmentPane");
  const parent = pane.parentElement;
  const toggle = $("screenNotes");
  let returnToFilm = false;
  function notes(open) {
    root.classList.toggle("notes-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.textContent = !open ? "Elevvurdering" : returnToFilm ? "Tilbake til film" : "Skjul vurdering";
  }
  toggle.onclick = () => {
    const open = !root.classList.contains("notes-open");
    // The mode switcher is outside the fullscreen element and cannot receive clicks.
    if (open) returnToFilm = isEditing();
    if (returnToFilm) switchMode(!open);
    notes(open);
    if (open) pane.scrollTop = 0;
  };
  let expanded = false;
  function show(value) {
    if (value === expanded) return;
    expanded = value;
    root.classList.toggle("expanded", value);
    button.setAttribute("aria-pressed", String(value));
    button.querySelector("span").textContent = value ? "Avslutt fullskjerm" : "Fullskjerm";
    if (value) {
      root.append(pane);
      notes(false);
      // Keep keyboard focus inside the player in browser-window fallback too.
      for (let node = root; node !== document.body; node = node.parentElement) {
        for (const sibling of node.parentElement.children) {
          if (sibling !== node && !sibling.inert) {
            sibling.inert = true;
            hiddenSiblings.push(sibling);
          }
        }
      }
    } else {
      notes(false);
      parent.append(pane);
      for (const node of hiddenSiblings.splice(0)) node.inert = false;
      button.focus({ preventScroll: true });
    }
  }
  const listener = { signal: events.signal };
  document.addEventListener("fullscreenchange", () => {
    show(document.fullscreenElement === root);
  }, listener);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && expanded && !document.fullscreenElement) show(false);
  }, listener);
  button.onclick = async () => {
    if (document.fullscreenElement === root) {
      await document.exitFullscreen();
    } else if (expanded) show(false);
    else {
      try {
        await root.requestFullscreen();
        if (document.fullscreenElement === root) show(true);
      } catch {
        if (!events.signal.aborted) show(true);
      }
    }
  };
  return () => {
    events.abort();
    show(false);
    if (document.fullscreenElement === root) document.exitFullscreen().catch(() => {});
  };
}

export function setupPlayer(session, { current, selectSpeaker, commit, pause, render, save, switchMode }) {
  let layout, showGain, editing;
  const mode = $("layoutMode");
  const boards = $("boardChoice");
  const speaker = $("screenSpeaker");
  const panel = $("sizePanel");
  const fields = $("sizeFields");
  const adjust = $("adjustSizes");
  const follow = new Option("Følg eleven", "follow");
  const choices = [
    { id: null, title: "Tavle 1" }, ...orderedPages(session.images),
    ...session.images.filter((i) => !isPage(i)),
  ];
  const titles = new Map(choices.map((c) => [c.id, c.title]));
  boards.replaceChildren(follow, ...choices.map((c, i) => new Option(c.title, String(i))));
  speaker.replaceChildren(...session.people.map((p) => new Option(p.name, p.id)));
  speaker.onchange = () => selectSpeaker(speaker.value);
  let lastImage, lastShot;
  function display(shot, person, time) {
    showGain(person);
    const image = imageAt(person, time);
    if (lastImage !== image) {
      lastImage = image;
      follow.text = "Følg eleven · " + titles.get(image);
    }
    if (lastShot === shot) return;
    lastShot = shot;
    speaker.value = person.id;
    $("boardFront").setAttribute("aria-pressed", String(shot.boardFront));
    $("boardFront").textContent = shot.boardFront ? "Vis kameraene" : "Tavle fremst";
    if (layout.mode === "free") {
      for (const field of fields.querySelectorAll("input[data-camera]")) {
        const box = shot.boxes.find((b) => b.id === field.dataset.camera);
        field.value = Math.round(box.size * 100);
        field.nextElementSibling.textContent = field.value + " %";
      }
    }
  }
  function openSizes(show) {
    if (show) openGain(false);
    panel.hidden = !show;
    adjust.setAttribute("aria-expanded", String(show));
  }
  function openGain(show) {
    if (show) openSizes(false);
    $("gainPanel").hidden = !show;
    $("adjustGain").setAttribute("aria-expanded", String(show));
  }
  $("adjustGain").onclick = () => {
    const panel = $("gainPanel");
    openGain(panel.hidden);
    if (!panel.hidden) panel.scrollIntoView({ block: "nearest" });
  };
  openGain(false);
  adjust.onclick = () => openSizes(panel.hidden);
  openSizes(false);

  function range(title, low, high, value, update) {
    const label = el("label");
    const field = el("input");
    field.type = "range";
    field.min = low;
    field.max = high;
    field.value = Math.round(value * 100);
    field.setAttribute("aria-label", title);
    const number = el("span", "", field.value + " %");
    field.oninput = () => {
      number.textContent = field.value + " %";
      update(Number(field.value) / 100);
    };
    field.onchange = () => {
      if (layout.mode !== "free" || field.id === "boardSize") save();
    };
    label.append(el("span", "", title), field, number);
    fields.append(label);
    return field;
  }
  function configure() {
    mode.value = layout.mode;
    const free = layout.mode === "free";
    $("reviewPlayer").dataset.mode = layout.mode;
    $("boardFront").hidden = !free;
    $("sizeHint").textContent = free
      ? "Dra tavla og kameraene i filmen. Piltastene flytter valgt kamera, Alt + piltast flytter tavla."
      : editing ? "Størrelsene gjelder hele filmen." : "Størrelsene gjelder denne visningen.";
    fields.replaceChildren();
    if (["top", "side"].includes(layout.mode)) {
      range("Tavle", 30, 85, layout.split, (value) => {
        layout.split = value;
        render();
      }).id = "boardSize";
    } else if (free) {
      range("Tavle", 25, 100, layout.freeBoard?.size ?? 1, (size) => {
        layout.freeBoard = { x: 0.5, y: 0, ...layout.freeBoard, size };
        render();
      }).id = "boardSize";
    }
    if (layout.mode !== "board") session.people.forEach((p, i) => {
      if (!p.blob) return;
      if (free) {
        const size = current().boxes.find((b) => b.id === p.id).size;
        range(p.name, 14, 55, size, (value) => {
          pause();
          const shot = structuredClone(current());
          const box = shot.boxes.find((b) => b.id === p.id);
          box.size = value;
          box.x = Math.min(box.x, 1 - value);
          box.y = Math.min(box.y, 1 - value);
          shot.boardFront = false;
          commit(shot);
        }).dataset.camera = p.id;
      } else {
        range(p.name, 25, 100, layout.sizes[i], (value) => {
          layout.sizes[i] = value;
          render();
        }).dataset.camera = p.id;
      }
    });
    adjust.disabled = !fields.childElementCount;
    if (adjust.disabled) openSizes(false);
  }
  $("resetSizes").onclick = () => {
    if (layout.mode === "free") {
      pause();
      delete layout.freeBoard;
      const shot = structuredClone(current());
      shot.boxes = reviewShot(session.people).boxes;
      shot.boardFront = false;
      commit(shot);
      configure();
    } else {
      layout.split = 0.67;
      layout.sizes.fill(1);
      configure();
      render();
      save();
    }
  };
  mode.onchange = () => {
    layout.mode = mode.value;
    configure();
    render();
    save();
  };
  boards.onchange = () => {
    if (boards.value === "follow") delete layout.board;
    else layout.board = choices[Number(boards.value)].id;
    if (layout.mode === "cameras") {
      layout.mode = "top";
      configure();
    }
    render();
    save();
  };
  function setMode(isEditing) {
    editing = isEditing;
    const view = editing ? session.edit : session.assessment;
    layout = view.layout;
    const people = editing ? session.people : session.assessment.students;
    showGain = gainControls(people.map((settings, i) => ({
      name: session.people[i].name, blob: session.people[i].blob, id: settings.id,
      get gainDb() { return settings.gainDb; },
      set gainDb(db) { settings.gainDb = db; },
    })), render, save);
    $("gainHint").textContent = editing ? "Justeringene gjelder hele filmen." : "Justeringene gjelder lytting under vurderingen.";
    boards.value = layout.board === undefined ? "follow" :
      String(choices.findIndex(c => c.id === layout.board));
    lastShot = null;
    openGain(false);
    openSizes(false);
    configure();
  }
  return { display, setMode, close: setupFullscreen(() => editing, switchMode) };
}
