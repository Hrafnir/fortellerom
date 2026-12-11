import { clock } from "./project.js";
import { el, icon } from "./view.js";
import {
  encodeCheckedSession,
  saveMeta,
  storeImported,
} from "./kafe-store.js?v=tavle1";
import { boardRect, initialLayout } from "./kafe-layout.js?v=tavle1";
import { setupPlayer } from "./kafe-player.js?v=tavle1";
import { reviewShot, shotAt } from "./kafe-cut.js?v=bord1";
import { makeStage } from "./kafe-stage.js?v=tavle1";
import { downloadBlob, renderFilm } from "./kafe-film.js";

const $ = (id) => document.getElementById(id);
const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
const stamp = (t) => clock(t) + "," + String(Math.floor((t % 1) * 10));
export function openReview(s, { persist, status, onExit }) {
  const canvas = $("filmCanvas"),
    slider = $("timeline"),
    layout = s.edit?.layout || initialLayout(s),
    edit = (s.edit ||= {
      cuts: [reviewShot(s.people)],
      start: 0,
      end: s.duration,
      clips: [],
    });
  edit.layout = layout;
  let position = Math.min(
      s.duration,
      ...s.people.filter((p) => p.blob).map((p) => p.offset),
    ),
    playing = false,
    opening = false,
    origin = 0,
    frame = 0,
    closed = false,
    noteAnchor,
    exporting = null,
    drag = null,
    boardDrag = null,
    peek = null,
    lastShot,
    playbackError = "",
    storage = Promise.resolve(persist).catch(() => false);
  const current = () => drag?.shot || peek || shotAt(edit.cuts, position);
  const person = (id) => s.people.find((p) => p.id === id);
  const player = setupPlayer(s, { current, selectSpeaker, commit, pause, render, save });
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
  );
  function save() {
    storage = storage.then(async (saved) => {
      try {
        if (saved) await saveMeta(s);
        else await storeImported(s);
        return true;
      } catch {
        status(
          "Den lokale kladden kunne ikke lagres. Last ned øktfilen for å beholde endringene.",
        );
        return false;
      }
    });
  }
  function target() {
    const anchor = noteAnchor || { person: current().focus, t: position };
    $("noteTarget").textContent =
      person(anchor.person).name + " · " + clock(anchor.t);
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
    target();
  }
  function render(force = false) {
    const shot = current();
    stage.sync(position, playing, force, shot);
    stage.draw(position, shot, !playing && position === 0);
    display();
  }
  function pause() {
    playing = false;
    cancelAnimationFrame(frame);
    stage.hold();
    display();
  }
  function seek(t) {
    if (exporting) return;
    peek = null;
    position = clamp(t, 0, s.duration);
    origin = performance.now() - position * 1000;
    render(true);
  }
  function tick() {
    if (!playing || closed) return;
    position = Math.min(s.duration, (performance.now() - origin) / 1000);
    if (peek && shotAt(edit.cuts, position).t > peek.t) peek = null;
    render();
    if (position >= s.duration) pause();
    else frame = requestAnimationFrame(tick);
  }
  $("play").onclick = async () => {
    if (playing) {
      pause();
      return;
    }
    if (opening || exporting) return;
    if (position >= s.duration) seek(0);
    opening = true;
    try {
      await stage.prepare(position);
      if (closed || exporting) return;
      playing = true;
      origin = performance.now() - position * 1000;
      tick();
    } catch (e) {
      status(e.message);
    } finally {
      opening = false;
    }
  };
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
          peek = null;
          editList();
          render();
          save();
        };
        row.append(del);
      }
      return row;
    });
    $("cuts").replaceChildren(...rows);
  }
  function commit(shot) {
    const t = Math.min(s.duration, Math.floor(position * 1000) / 1000);
    const last = shotAt(edit.cuts, t);
    shot.t = t - last.t < 0.045 ? last.t : t;
    edit.cuts = edit.cuts.filter((c) => c.t !== shot.t);
    edit.cuts.push(shot);
    edit.cuts.sort((a, b) => a.t - b.t);
    peek = null;
    editList();
    render();
    save();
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
      b.title = "Hør " + p.name;
      b.dataset.id = p.id;
      b.onclick = () => selectSpeaker(p.id);
      return b;
    }),
  );
  $("sharedBoard").checked = s.boardMode === "shared";
  $("sharedBoard").onchange = (event) => {
    s.boardMode = event.target.checked ? "shared" : "individual";
    render();
    save();
  };
  const boardTools = [
    ["pen", "Penn"],
    ["text", "Tekst"],
    ["laser", "Laserpeker"],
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
        save();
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
    if (layout.mode !== "free" || exporting || !e.isPrimary || e.button !== 0)
      return;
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
    stage.draw(position, drag.shot);
  };
  canvas.onpointerup = () => {
    if (boardDrag) {
      boardDrag = null;
      save();
    }
    if (drag) {
      const { shot } = drag;
      drag = null;
      commit(shot);
    }
  };
  canvas.onpointercancel = canvas.onlostpointercapture = () => {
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
    if (exporting) return;
    if (e.key === " ") {
      e.preventDefault();
      if (!e.repeat) $("play").click();
      return;
    }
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
      save();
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
  function ranges() {
    $("rangeLabel").textContent = stamp(edit.start) + " – " + stamp(edit.end);
    $("clipList").replaceChildren(
      ...edit.clips.map((r, i) => {
        const li = el("li"),
          jump = el("button", "subtle", stamp(r.start) + " – " + stamp(r.end)),
          del = el("button", "subtle", "Fjern utdrag");
        jump.onclick = () => seek(r.start);
        del.onclick = () => {
          edit.clips.splice(i, 1);
          ranges();
          save();
        };
        li.append(jump, del);
        return li;
      }),
    );
    $("exportState").textContent = edit.clips.length
      ? "Filmen består av " + edit.clips.length + " utdrag i rekkefølgen over."
      : "Filmen blir utdraget mellom start og slutt.";
  }
  $("markIn").onclick = () => {
    edit.start = position;
    if (edit.end < position) edit.end = s.duration;
    ranges();
    save();
  };
  $("markOut").onclick = () => {
    edit.end = position;
    if (edit.start > position) edit.start = 0;
    ranges();
    save();
  };
  $("resetRange").onclick = () => {
    edit.start = 0;
    edit.end = s.duration;
    ranges();
    save();
  };
  $("addClip").onclick = () => {
    if (edit.end - edit.start < 0.1) {
      status("Velg et utdrag på minst et tidels sekund.");
      return;
    }
    edit.clips.push({ start: edit.start, end: edit.end });
    ranges();
    save();
  };
  $("exportFilm").onclick = async () => {
    if (exporting || opening) return;
    const selected = edit.clips.length
      ? edit.clips
      : [{ start: edit.start, end: edit.end }];
    if (selected.some((r) => r.end - r.start < 0.1)) {
      status("Velg et lengre utdrag.");
      return;
    }
    pause();
    peek = null;
    const before = position;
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
  function notes() {
    $("notes").replaceChildren(
      ...[...s.notes]
        .sort((a, b) => a.t - b.t)
        .map((n) => {
          const row = el("div", "note-row"),
            jump = el(
              "button",
              "subtle",
              clock(n.t) + " · " + person(n.person).name,
            );
          jump.onclick = () => {
            seek(n.t);
            peek = structuredClone(current());
            bringForward(peek, n.person);
            render();
          };
          row.append(jump, el("p", "", n.text));
          return row;
        }),
    );
  }
  $("note").value = "";
  $("note").oninput = () => {
    if (!$("note").value.trim()) noteAnchor = null;
    else noteAnchor ||= { t: position, person: current().focus };
    target();
  };
  $("noteForm").onsubmit = (e) => {
    e.preventDefault();
    const text = $("note").value.trim();
    if (!text) return;
    s.notes.push({
      ...(noteAnchor || { t: position, person: current().focus }),
      text,
    });
    noteAnchor = null;
    $("note").value = "";
    notes();
    target();
    save();
  };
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
  $("saveArchive").onclick = async () => {
    const button = $("saveArchive");
    button.disabled = true;
    try {
      downloadBlob(
        await encodeCheckedSession(s),
        s.title.replace(/[\\/:*?"<>|]/g, "-") + ".kafe",
      );
      status("Øktfilen er klar med kameraer, tavler, filmklipp og notater.");
    } catch (e) {
      status(e.message);
    } finally {
      button.disabled = false;
    }
  };
  $("exitReview").onclick = async () => {
    if (
      $("note").value.trim() &&
      !confirm("Forlate økten uten å legge til notatet du skriver?")
    )
      return;
    closed = true;
    player.close();
    pause();
    stage.close();
    await storage;
    onExit();
  };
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
  ranges();
  notes();
  render();
}
