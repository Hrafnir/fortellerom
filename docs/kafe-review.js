import { browserProject } from "./kafe-apningsside.js?v=kd42";
import { copyProjectAddress, projectContents } from "./kafe-prosjekt.js?v=kd40";
import { filmklipp, filmRanges, usableClip } from "./filmklipp.js?v=kd38";
import { activeReview, newAssessment, reviewsOf, rubricLabel, speeds } from "./kafe-vurdering.js?v=kd44";
import { assessmentPanel } from "./kafe-vurderingspanel.js?v=kd44";
import { waveforms } from "./kafe-lydspor.js?v=2";
import { clock } from "./project.js";
import { el, icon } from "./view.js";
import {
  encodeProject,
  saveMeta,
  storeImported,
} from "./kafe-store.js?v=kd44";
import { boardRect, initialLayout } from "./kafe-layout.js?v=tavle1";
import { setupPlayer } from "./kafe-player.js?v=kd44";
import { reviewShot, shotAt } from "./kafe-cut.js?v=bord1";
import { makeStage } from "./kafe-stage.js?v=kd49";
import { reviewNavigation } from "./kafe-utsyn.js?v=kd43";
import { downloadBlob, renderFilm } from "./kafe-film.js?v=kd38";

const $ = (id) => document.getElementById(id);
const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
const stamp = (t) => clock(t) + "," + String(Math.floor((t % 1) * 10));
export function openReview(s, { persist, status, onExit, demo = false }) {
  const canvas = $("filmCanvas"),
    slider = $("timeline"),
    filmLayout = s.edit?.layout || initialLayout(s),
    edit = (s.edit ||= {
      cuts: [reviewShot(s.people)],
      start: 0,
      end: s.duration,
      clips: [],
    });
  edit.layout = filmLayout;
  const assessment = s.assessment ||= newAssessment(s);
  assessment.layout ||= structuredClone(edit.layout);
  // Match settings by recording identity even when a file stores a different order.
  assessment.students = s.people.map(p => {
    const row = assessment.students.find(r => r.id === p.id);
    row.gainDb ??= p.gainDb ?? 0;
    return row;
  });
  const events = new AbortController();
  let layout = assessment.layout,
    position = assessment.position,
    editing = false,
    speed = assessment.speed,
    playing = false,
    opening = false,
    origin = 0,
    frame = 0,
    closed = false,
    saveTimer,
    change = 0,
    durable = 0,
    exporting = null,
    drag = null,
    boardDrag = null,
    lastShot,
    playbackError = "",
    storage = Promise.resolve(persist).catch(() => false);
  const current = () => drag?.shot || (editing ? shotAt(edit.cuts, position) : assessment.shot);
  const person = (id) => s.people.find((p) => p.id === id);
  if (!assessment.shot) {
    assessment.shot = structuredClone(shotAt(edit.cuts, position));
    bringForward(assessment.shot, assessment.focus);
  }
  const resumeFilm = s.project?.editing;
  s.project ||= { editing: false, filmPosition: null };
  const player = setupPlayer(s, { current, selectSpeaker, commit, pause, render, save: () => save(true), switchMode: setMode });
  const navigation = reviewNavigation(canvas, render);
  const stage = makeStage(
    s,
    canvas,
    () => {
      if (!closed && !exporting) render();
    },
    (message) => {
      if (exporting) exporting.abort(Error(message));
      playbackError = message;
      $("trackMessage").textContent = message;
    },
    () => editing ? edit : assessment,
  );
  const waves = waveforms(s, (id, t) => {
    if (exporting) return;
    if (t !== null) seek(t);
    selectSpeaker(id);
  });
  let panel, clips, preview, generation = 0;
  function remember() {
    s.project.editing = editing;
    if (editing) s.project.filmPosition = position;
    else {
      assessment.position = position;
      assessment.focus = current().focus;
    }
    s.lastReview = Date.now();
  }
  function save(altered = false) {
    if (closed || exporting) return;
    if (altered) change++;
    remember();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 220);
    $("localSave").textContent = "Lagrer …";
  }
  function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    remember();
    if (demo) {
      durable=change;
      $("localSave").textContent="Prøveøkt · Lagres bare ved nedlasting";
      return;
    }
    const revision = change;
    storage = storage.then(async (saved) => {
      try {
        if (saved) await saveMeta(s);
        else await storeImported(s);
        durable = Math.max(durable, revision);
        if (!saveTimer && durable === change) $("localSave").textContent = "Lagret i denne nettleseren";
        return true;
      } catch {
        $("localSave").textContent = "Lagring mislyktes. Last ned lærerprosjektet.";
        status(
          "Den lokale kladden kunne ikke lagres. Lagre en prosjektfil for å beholde endringene.",
        );
        return false;
      }
    });
  }
  function display() {
    const shot = current(),
      p = person(shot.focus);
    const availability = !p.blob
      ? "Mangler opptak fra " + p.name + "."
      : position < p.offset
        ? "Sporet til " + p.name + " starter ved " + stamp(p.offset) + "."
        : position >= p.end
          ? "Sporet til " + p.name + " er avsluttet."
          : "";
    const message = playbackError || availability;
    if ($("trackMessage").textContent !== message)
      $("trackMessage").textContent = message;
    if (editing) clips?.update(position);
    slider.value = position;
    $("time").textContent = stamp(position) + " / " + clock(s.duration);
    $("play").textContent = playing ? "Pause" : "Spill av";
    player.display(shot, p, position);
    if (lastShot !== shot) {
      lastShot = shot;
      for (const b of $("trackList").children)
        b.setAttribute(
          "aria-pressed",
          String(b.dataset.id === p.id),
        );
      $("trackCaption").textContent =
        p.name + " · mikrofon" + (p.interrupted ? " · avbrutt spor" : "");
    }
    if (!editing) panel?.showTime();
    waves.update(position, p.id);
  }
  function render(force = false) {
    const shot = current();
    stage.sync(position, playing, force, shot, speed);
    stage.draw(position, shot, !playing && position === 0, navigation.display);
    display();
  }
  function stopPreview() {
    if (!preview) return;
    preview = null;
    clips.setPreview(false);
  }
  function pause() {
    generation++;
    stopPreview();
    playing = false;
    cancelAnimationFrame(frame);
    stage.hold();
    display();
    save();
  }
  function seek(t) {
    if (exporting) return;
    if (preview) pause();
    position = clamp(t, 0, s.duration);
    origin = performance.now() - position * 1000 / speed;
    render(true);
    save();
  }
  function tick() {
    if (!playing || closed) return;
    position = Math.min(s.duration, (performance.now() - origin) * speed / 1000);
    if (preview && position >= preview[0].end) {
      position = preview.shift().end;
      stage.hold();
      playing = false;
      if (preview.length) {
        position = preview[0].start;
        startPlay();
      } else {
        pause();
        render(true);
      }
      return;
    }
    render();
    if (position >= s.duration) pause();
    else frame = requestAnimationFrame(tick);
  }
  $("play").onclick = () => {
    if (playing || preview) {
      pause();
      return;
    }
    if (opening || exporting) return;
    if (position >= s.duration) seek(0);
    startPlay();
  };
  async function startPlay() {
    const request = ++generation;
    opening = true;
    try {
      await stage.prepare(position, current(), navigation.display);
      if (closed || exporting || generation !== request) return;
      playing = true;
      origin = performance.now() - position * 1000 / speed;
      tick();
    } catch (e) {
      stopPreview();
      status(e.message);
    } finally {
      opening = false;
    }
  }
  slider.max = s.duration;
  slider.oninput = () => seek(Number(slider.value));
  $("rewind").onclick = () => seek(position - 5);
  $("forward").onclick = () => seek(position + 5);
  function editList() {
    const rows = edit.cuts.map((shot, i) => {
      const row = el("div", "cut-row"),
        jump = el(
          "button",
          "subtle",
          stamp(shot.t) +
            " · " +
            person(shot.focus).name +
            (shot.boardFront ? " · tavle i fri plassering" : ""),
        );
      jump.onclick = () => seek(shot.t);
      row.append(jump);
      if (i) {
        const del = el("button", "subtle", "Fjern bytte");
        del.onclick = () => {
          edit.cuts.splice(i, 1);
          editList();
          render();
          save(true);
        };
        row.append(del);
      }
      return row;
    });
    $("cuts").replaceChildren(...rows);
  }
  function commit(shot) {
    if (!editing) {
      assessment.shot = shot;
      if (assessment.focus !== shot.focus) panel.show(shot.focus);
      assessment.focus = shot.focus;
      save(true);
      render();
      return;
    }
    const t = Math.min(s.duration, Math.floor(position * 1000) / 1000);
    const last = shotAt(edit.cuts, t);
    shot.t = t - last.t < 0.045 ? last.t : t;
    edit.cuts = edit.cuts.filter((c) => c.t !== shot.t);
    edit.cuts.push(shot);
    edit.cuts.sort((a, b) => a.t - b.t);
    editList();
    render();
    save(true);
  }
  function bringForward(shot, id) {
    shot.focus = id;
    shot.boardFront = false;
    const i = shot.boxes.findIndex((b) => b.id === id);
    shot.boxes.push(...shot.boxes.splice(i, 1));
  }
  function selectSpeaker(id) {
    const shot = structuredClone(current());
    bringForward(shot, id);
    commit(shot);
  }
  $("trackList").replaceChildren(
    ...s.people.map((p) => {
      const b = el("button");
      b.append(icon("mic"), p.name);
      b.title = "Hør " + p.name + " (" + (s.people.indexOf(p) + 1) + ")";
      b.dataset.id = p.id;
      b.onclick = () => selectSpeaker(p.id);
      return b;
    }),
  );
  $("sharedBoard").checked = s.boardMode === "shared";
  $("sharedBoard").onchange = (event) => {
    s.boardMode = event.target.checked ? "shared" : "individual";
    render();
    save(true);
  };
  const boardTools = [
    ["pen", "Penn"],
    ["text", "Tekst"],
    ["shape", "Figurer, piler og kort"],
    ["laser", "Laserpeker"],
    ["math", "Regnestykker"],
  ];
  $("boardFilters").replaceChildren(
    ...s.people.map((p) => {
      const row = el("div", "roster-row"),
        toggles = el("div", "actions"),
        all = el("button", "subtle");
      row.setAttribute("role", "group");
      row.setAttribute("aria-label", "Tavlebidrag fra " + p.name);
      const inputs = boardTools.map(([kind, title]) => {
        const label = el("label", "tool-check"),
          input = el("input");
        input.type = "checkbox";
        input.setAttribute("aria-label", title + " fra " + p.name);
        input.checked = p.tools?.[kind] !== false;
        input.onchange = apply;
        label.append(input, title);
        toggles.append(label);
        return input;
      });
      function updateButton() {
        const action = inputs.some((input) => input.checked)
          ? "Skjul alle"
          : "Vis alle";
        all.textContent = action;
        all.setAttribute("aria-label", action + " tavlebidrag fra " + p.name);
      }
      function apply() {
        p.tools = Object.fromEntries(
          boardTools.map(([kind], i) => [kind, inputs[i].checked]),
        );
        updateButton();
        render();
        save(true);
      }
      all.onclick = () => {
        const enabled = !inputs.some((input) => input.checked);
        for (const input of inputs) input.checked = enabled;
        apply();
      };
      updateButton();
      toggles.append(all);
      row.append(el("strong", "", p.name), toggles);
      return row;
    }),
  );
  $("boardFront").onclick = () => {
    const shot = structuredClone(current());
    shot.boardFront = !shot.boardFront;
    commit(shot);
  };
  function point(e) {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  }
  canvas.onpointerdown = (e) => {
    if (exporting || !e.isPrimary || e.button !== 0) return;
    if (navigation.start(e, point(e)) || layout.mode !== "free") return;
    const shot = structuredClone(current()),
      [x, y] = point(e);
    const b = !shot.boardFront && shot.boxes.findLast((b) => {
      const bounds = stage.boxRect(b);
      return (
        x >= bounds.x &&
        x <= bounds.x + bounds.width &&
        y >= bounds.y &&
        y <= bounds.y + bounds.height &&
        person(b.id).blob &&
        (position >= person(b.id).offset ||
          (!playing && position === 0 && person(b.id).offset <= 1)) &&
        position < person(b.id).end
      );
    });
    if (!b) {
      const r = boardRect(layout);
      if (r.size >= 1 || x < r.x || x > r.x + r.size ||
          y < r.y || y > r.y + r.size) return;
      boardDrag = { dx: x - r.x, dy: y - r.y, before: { ...layout.freeBoard } };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    pause();
    bringForward(shot, b.id);
    drag = { shot, b, dx: x - stage.boxRect(b).x, dy: y - b.y };
    canvas.setPointerCapture(e.pointerId);
    render();
  };
  canvas.onpointermove = (e) => {
    if (exporting) return;
    if (!drag && !boardDrag) return navigation.move(e, point(e));
    if (boardDrag && e.isPrimary) {
      const [x, y] = point(e);
      const box = layout.freeBoard;
      box.x = clamp((x - boardDrag.dx) / (1 - box.size), 0, 1);
      box.y = clamp((y - boardDrag.dy) / (1 - box.size), 0, 1);
      render();
      return;
    }
    if (!drag) return;
    const [x, y] = point(e),
      { b, dx, dy } = drag;
    const travel = 1 - stage.boxRect(b).width;
    b.x = clamp((x - dx) / travel, 0, 1) * (1 - b.size);
    b.y = clamp(y - dy, 0, 1 - b.size);
    stage.draw(position, drag.shot, false, navigation.display);
  };
  canvas.onpointerup = (e) => {
    if (!drag && !boardDrag) return navigation.end(e, point(e));
    if (boardDrag) {
      boardDrag = null;
      save(true);
    }
    if (drag) {
      const { shot } = drag;
      drag = null;
      commit(shot);
    }
  };
  canvas.onpointercancel = canvas.onlostpointercapture = (e) => {
    navigation.end(e);
    if (boardDrag) {
      layout.freeBoard = boardDrag.before;
      boardDrag = null;
      render();
    }
    if (drag) {
      drag = null;
      render();
    }
  };
  canvas.onkeydown = (e) => {
    if (exporting || navigation.arrow(e)) return;
    if (layout.mode !== "free") return;
    const dirs = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    if (!dirs[e.key]) return;
    e.preventDefault();
    if (e.altKey) {
      const box = layout.freeBoard;
      if (!box || box.size >= 1) return;
      const [dx, dy] = dirs[e.key];
      box.x = clamp(box.x + (0.02 * dx) / (1 - box.size), 0, 1);
      box.y = clamp(box.y + (0.02 * dy) / (1 - box.size), 0, 1);
      render();
      save(true);
      return;
    }
    pause();
    const shot = structuredClone(current()),
      b = shot.boxes.find((b) => b.id === shot.focus),
      [dx, dy] = dirs[e.key];
    b.x = clamp(b.x + 0.02 * dx, 0, 1 - b.size);
    b.y = clamp(b.y + 0.02 * dy, 0, 1 - b.size);
    shot.boardFront = false;
    commit(shot);
  };
  clips = filmklipp($("filmklipp"), {
    edit, duration: s.duration, getTime: () => position, seek, pause, status,
    save: () => { $("exportState").textContent = ""; save(true); },
    preview: () => {
      if (preview) return pause();
      if (!editing || opening || exporting) return;
      pause();
      const ranges = filmRanges(edit);
      if (!ranges.length || !ranges.every(usableClip))
        return status("Velg minst et tidels sekund før du forhåndsviser filmen.");
      navigation.reset();
      preview = ranges;
      position = ranges[0].start;
      clips.setPreview(true);
      startPlay();
    },
  });
  $("exportFilm").onclick = async () => {
    if (!editing || exporting || opening) return;
    const selected = filmRanges(edit);
    if (!selected.length || !selected.every(usableClip)) {
      status("Velg et lengre utdrag.");
      return;
    }
    pause();
    const before = position;
    navigation.reset();
    exporting = new AbortController();
    const controls = [
      ...$("review").querySelectorAll("button,input,textarea,select"),
    ].filter((b) => b !== $("cancelFilm") && !b.disabled);
    controls.forEach((b) => (b.disabled = true));
    $("cancelFilm").hidden = false;
    $("exportState").textContent =
      "Klargjør film. Hold fanen åpen mens filmen spilles inn.";
    try {
      const format = await renderFilm({
        canvas,
        stage,
        title: s.title,
        ranges: selected,
        signal: exporting.signal,
        onTime: (t) => {
          position = t;
          display();
        },
        onProgress: (t) => {
          $("exportState").textContent = t;
        },
      });
      $("exportState").textContent = "Filmen er eksportert som " + format + ".";
    } catch (e) {
      $("exportState").textContent =
        e.name === "AbortError" ? "Eksport avbrutt." : e.message;
    } finally {
      exporting = null;
      controls.forEach((b) => (b.disabled = false));
      $("cancelFilm").hidden = true;
      seek(before);
    }
  };
  $("cancelFilm").onclick = () => exporting?.abort();
  panel = assessmentPanel(s, {
    pause,
    signal: events.signal,
    save() {
      save(true);
      // Write submitted observations, bookmarks and rating changes immediately.
      // Text input still coalesces consecutive keystrokes.
      if (!document.activeElement?.matches("textarea")) flush();
    },
    time: () => position,
    nextPupil(id) {
      pause();selectSpeaker(id);
      const row=activeReview(assessment).students.find(r=>r.id===id);
      seek(row.draft ? row.draft.t-5 : person(id).offset);
      $("speakerHeading").scrollIntoView({block:"nearest"});
    },
    jump(n) {
      seek(n.t - 5);
      selectSpeaker(n.person);
    },
  });
  $("speed").replaceChildren(...speeds.map(rate =>
    new Option(rate.toLocaleString("nb-NO") + "×", String(rate))));
  $("speed").onchange = () => {
    speed = assessment.speed = Number($("speed").value);
    seek(position);
  };
  function setMode(next, initial = false) {
    navigation.reset();
    if (editing !== next) {
      if (!initial) pause();
      position = next ? s.project.filmPosition ?? position : assessment.position;
    }
    editing = next;
    layout = editing ? edit.layout : assessment.layout;
    speed = editing ? 1 : assessment.speed;
    $("speed").value = String(speed);
    $("speed").hidden = editing;
    $("assessMode").setAttribute("aria-pressed", String(!editing));
    $("editMode").setAttribute("aria-pressed", String(editing));
    $("assessment").hidden = $("reviewProgress").hidden = editing;
    $("noteMarkers").hidden = editing;
    $("editHint").hidden = !editing;
    $("speakerHeading").textContent = editing ? "Mikrofon i filmen" : "Velg elev";
    for (const details of $("review").querySelectorAll(".review-tools")) details.hidden = !editing;
    if (editing) $("exportFilm").closest("details").open = true;
    player.setMode(editing);
    save();
    lastShot = null;
    render(true);
  }
  function showAssessment() {
    const root = $("reviewPlayer");
    if (root.classList.contains("expanded")) {
      if (!root.classList.contains("notes-open")) $("screenNotes").click();
      $("assessmentPane").scrollTop = 0;
    } else {
      if (editing) setMode(false);
      // On narrow screens the panel is below the whole player.
      const pane = $("assessmentPane");
      const { top } = pane.getBoundingClientRect();
      if (top < 0 || top > window.innerHeight / 2)
        pane.scrollIntoView({ block: "start" });
    }
    $("assessment").querySelector('.switcher [aria-pressed="true"]').focus({ preventScroll: true });
  }
  $("assessMode").onclick = $("assessFromFilm").onclick = showAssessment;
  $("editMode").onclick = () => setMode(true);
  function keydown(e) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.isComposing ||
      document.querySelector("dialog[open]") || exporting || closed || $("review").inert ||
      e.target.isContentEditable || e.target.closest("textarea,[role=textbox]")) return;
    const key = e.key.toLowerCase();
    if (key === "h" && !e.target.closest("input:not([type=range]),select") &&
        !$("boardNavigation").hidden && !drag && !boardDrag) {
      e.preventDefault();
      if (!e.repeat) $("handView").click();
      return;
    }
    // Focus stays on the last rating, microphone or timeline after clicking.
    // Suppress its native Space action as well as page scrolling.
    if (key === " " || e.code === "Space") {
      if (e.target.matches("input:not([type=range]):not([type=button])")) return;
      e.preventDefault();
      if (!e.repeat) $("play").click();
      return;
    }
    if (key === "v" && !e.target.closest("input:not([type=range]),select")) {
      e.preventDefault();
      if (!e.repeat) showAssessment();
      return;
    }
    if (e.target.closest("input,select")) return;
    const actions = { arrowleft: "rewind", arrowright: "forward", f: "fullscreen" };
    if (Object.hasOwn(actions, key)) {
      e.preventDefault();
      if (!e.repeat || key.startsWith("arrow")) $(actions[key]).click();
    } else if (/^[1-4]$/.test(key) && !e.repeat) {
      $("trackList").children[Number(key) - 1]?.click();
    } else if (!editing && !e.repeat) {
      if (key === "n" || key === "b") {
        e.preventDefault();
        if ($("reviewPlayer").classList.contains("expanded") &&
            !$("reviewPlayer").classList.contains("notes-open")) $("screenNotes").click();
        if (key === "b") $("bookmarkNow").click();
        else panel.newNote();
      } else if (["+", "-"].includes(key)) {
        $("speed").selectedIndex = clamp(speeds.indexOf(speed) + (key === "+" ? 1 : -1), 0, speeds.length - 1);
        $("speed").onchange();
      }
    }
  }
  document.addEventListener("keydown", keydown, { signal: events.signal });
  function checkpoint() {
    if (closed || exporting) return;
    flush();
  }
  window.addEventListener("beforeunload", event => {
    if (closed || change <= durable) return;
    checkpoint();
    event.preventDefault();
    event.returnValue = "";
  }, { signal: events.signal });
  window.addEventListener("pagehide", checkpoint, { signal: events.signal });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) checkpoint();
  }, { signal: events.signal });
  const autosave = setInterval(() => { if (playing && !editing) save(); }, 5000);
  $("messageLog").hidden = !s.messages?.length;
  $("messageLog")
    .querySelector("div")
    .replaceChildren(
      ...(s.messages || []).map((m) => {
        const b = el("button", "subtle", clock(m.t) + " · " + m.text);
        b.onclick = () => seek(m.t);
        return b;
      }),
    );
  const dialog = $("projectDialog"), projectName = $("projectName");
  const safeName = text => text.replace(/[\\/:*?"<>|\x00-\x1f]/g, "-").trim().replace(/(?: - Kafédialog)?(?:\.kafeprosjekt|\.html)$/i, "");
  $("copyAddress").onclick = copyProjectAddress;
  $("saveArchive").onclick = () => {
    if (exporting || closed) return;
    pause();
    const { names, count, bytes, warning } = projectContents(s);
    const format = $("projectFormat");
    format.onchange = () => {
      const size = bytes * ($("browserFormat").checked ? 4 / 3 : 1);
      $("projectSummary").textContent = count + " elevopptak · " + clock(s.duration) +
        " · ca. " + Math.max(1, Math.round(size / 1e6)) + " MB";
    };
    format.onchange();
    $("projectNames").textContent = names;
    $("projectReviews").textContent = "Vurderinger · " + reviewsOf(assessment).map(rubricLabel).join(", ");
    $("projectWarning").hidden = !warning;
    $("projectWarning").textContent = warning;
    $("projectAddress").hidden = true;
    $("addressStatus").textContent = "";
    $("projectShare").open = false;
    $("projectStatus").textContent = "";
    const date = new Date(s.created).toLocaleDateString("sv-SE");
    projectName.value = safeName(s.title) + " - " + date;
    dialog.showModal();
  };
  const downloading = $("downloadProject");
  dialog.oncancel = e => { if (downloading.disabled) e.preventDefault(); };
  $("cancelProject").onclick = () => dialog.close();
  $("projectForm").onsubmit = async event => {
    event.preventDefault();
    if (downloading.disabled) return;
    const filename = safeName(projectName.value);
    if (!filename) {
      $("projectStatus").textContent = "Skriv et filnavn.";
      return projectName.focus();
    }
    const portable = $("browserFormat").checked;
    downloading.disabled = $("cancelProject").disabled = projectName.disabled = $("projectFormat").disabled = true;
    $("projectStatus").textContent = "Samler originalopptak og beregner kontrollsum …";
    const revision = change;
    flush();
    try {
      const [file] = await Promise.all([encodeProject(s), storage]);
      if (portable) {
        const html = await browserProject(file, done => {
          $("projectStatus").textContent = "Pakker prosjektet for nettleseren … " + Math.round(done * 100) + " %";
        });
        downloadBlob(html, filename + " - Kafédialog.html");
      } else {
        downloadBlob(file, filename + ".kafeprosjekt");
      }
      durable = Math.max(durable, revision);
      dialog.close();
      status(portable
        ? "Nedlasting startet. Dobbeltklikk på HTML-filen og velg «Åpne i Chrome». Hvis en annen nettleser starter, velg «Åpne med → Google Chrome» på filen."
        : "Nedlasting startet. Åpne .kafeprosjekt-filen med dobbeltklikk i installert app eller «Åpne lærerprosjekt» på nettsiden.");
    } catch (e) {
      $("projectStatus").textContent = "Kunne ikke lagre prosjektet. " + e.message;
    } finally {
      downloading.disabled = $("cancelProject").disabled = projectName.disabled = $("projectFormat").disabled = false;
    }
  };
  async function exit(next) {
    if (closed || exporting || $("review").inert) return;
    pause();
    $("review").inert = true;
    flush();
    const saved = await storage;
    $("review").inert = false;
    if (!saved && !confirm("Det siste arbeidet kunne ikke lagres. Gå ut likevel?")) return;
    closed = true;
    clearInterval(autosave);
    events.abort();
    waves.close();
    player.close();
    stage.close();
    onExit(next);
  }
  $("exitReview").onclick = () => exit(false);
  $("nextDesk").onclick = () => exit(true);
  $("reviewTitle").textContent = s.title;
  $("reviewTask").textContent = s.task || "";
  $("reviewTask").hidden = !s.task;
  const marked = s.people.filter((p) => Number.isFinite(p.syncAt));
  const shared =
    marked.length === s.people.length &&
    marked.length > 1 &&
    marked.every((p) => Math.abs(p.syncAt - marked[0].syncAt) < 0.001);
  $("bookmarks").hidden = !marked.length;
  $("bookmarks").replaceChildren(
    ...(shared ? marked.slice(0, 1) : marked).map((p) => {
      const b = el(
        "button",
        "subtle",
        (shared ? "Felles synkmerke" : "Synkmerke · " + p.name) +
          " · " +
          stamp(p.syncAt),
      );
      b.onclick = () => seek(p.syncAt);
      return b;
    }),
  );
  $("trackMessage").textContent = "";
  editList();
  setMode(!!resumeFilm, true);
}
