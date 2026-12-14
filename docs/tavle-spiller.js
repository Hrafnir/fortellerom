import { makeStage } from "./kafe-stage.js?v=kd43";
import { shotAt } from "./kafe-cut.js?v=bord1";
import { reviewNavigation } from "./kafe-utsyn.js?v=kd43";
import { renderFilm, downloadBlob, filmMime } from "./kafe-film.js?v=kd38";
import { filmklipp, filmRanges, usableClip, clipTime } from "./filmklipp.js?v=kd38";
import { sequence } from "./tavle-tidslinje.js?v=kd43";
import { encodeTavlefilm, projectAt } from "./tavlefilm-fil.js?v=kd43";
import { encodeBoard } from "./tavle-fil.js?v=kd43";
import { icon, el } from "./view.js";
import { clock } from "./project.js";

const $ = id => document.getElementById(id);
const clamp = (n, hi) => Math.max(0, Math.min(hi, n));

// A student's clock measures the finished film. All board events, cuts,
// camera framing and the clip editor use the original recording clock.
export function openFilm(s, { editing, save, leave, downloaded }) {
  const person = s.people[0], edit = s.edit;
  const hasVideo = person.blob.type.startsWith("video/");
  const canvas = $("lessonCanvas"), shell = $("lessonPlayer"), slider = $("lessonTime");
  const output = $("lessonOutput"), error = $("filmError");
  const name = s.title.replace(/[\\/:*?"<>|]/g, "-").slice(0,100);
  const events = new AbortController(), whole = sequence([{start:0,end:s.duration}]);
  let track = whole, at = 0, t = 0, rate = 1, preview = false, hidden = false;
  let playing = false, opening = false, closed = false, frame, generation = 0, origin;
  let exporting, drag, shown, clips, writingFile = false, revision = 0;
  const status = msg => { output.textContent = msg; };
  const fail = msg => {
    if (closed) return;
    if (exporting) exporting.abort(Error(msg));
    else { error.textContent = msg; halt(); }
  };
  const nav = reviewNavigation(canvas, () => render());
  const stage = makeStage(s, canvas, () => { if (!closed && !exporting) render(); }, fail);
  const current = () => drag?.shot || shotAt(edit.cuts, t);
  const changed = () => { revision++; status(""); save(); };
  const isSource = () => editing && !preview;

  function display() {
    slider.value = at;
    $("elapsed").textContent = clipTime(at) + " / " + clipTime(track.duration);
    const action = playing || opening ? "Pause" : "Spill av";
    if ($("playLesson").textContent !== action) $("playLesson").textContent = action;
    if (editing) clips?.update(t);
    const shot = current();
    if (shown !== shot) {
      shown = shot;
      $("faceSize").value = Math.round(shot.boxes[0].size * 100);
      $("faceVisible").checked = !shot.boardFront;
      $("faceSize").disabled = shot.boardFront || !!exporting;
    }
    if (!editing) {
      const list = $("lessonChapters");
      const active = [...list.children].findLast(btn => Number(btn.dataset.time) <= at);
      if (active && !active.hasAttribute("aria-current")) {
        list.querySelector("[aria-current]")?.removeAttribute("aria-current");
        active.setAttribute("aria-current","step");
      }
    }
  }
  function render(force = false) {
    if (closed || exporting) return;
    const shot = current();
    stage.sync(t, playing, force, shot, rate);
    stage.draw(t, hidden ? { ...shot, boardFront: true } : shot, false, nav.display);
    display();
  }
  function halt() {
    generation++;
    playing = opening = false;
    cancelAnimationFrame(frame);
    stage.hold();
    display();
  }
  function pause() {
    halt();
    if (preview) {
      preview = false;
      clips.setPreview(false);
      useTrack(whole, t);
    }
  }
  function useTrack(next, seconds) {
    track = next;
    slider.max = next.duration;
    at = clamp(seconds, track.duration);
    t = track.locate(at).time;
    render(true);
  }
  function seek(seconds) {
    if (exporting || closed) return;
    const resume = playing || opening;
    halt();
    useTrack(track, seconds);
    if (resume && at < track.duration) play();
  }
  function tick() {
    if (!playing || closed) return;
    const oldBlock = track.locate(at).block;
    at = clamp((performance.now() - origin) * rate / 1000, track.duration);
    const next = track.locate(at);
    t = next.time;
    if (at >= track.duration) {
      pause();
      render(true);
      return;
    }
    if (next.block !== oldBlock && Math.abs(oldBlock.end - next.block.start) > 0.001) {
      // Wait for media seeking at a splice. Do not skip the beginning of
      // the next clip while the decoder catches up.
      halt();
      at = next.block.at;
      t = next.block.start;
      play();
      return;
    }
    render();
    frame = requestAnimationFrame(tick);
  }
  async function play() {
    if (closed || exporting || opening) return;
    if (at >= track.duration) useTrack(track, 0);
    opening = true;
    display();
    const request = ++generation;
    try {
      await stage.prepare(t, current(), nav.display);
      if (closed || request !== generation) return;
      opening = false;
      playing = true;
      origin = performance.now() - at * 1000 / rate;
      tick();
    } catch (e) { if (request === generation) fail(e.message); }
  }
  function chapters() {
    const root = $("lessonChapters");
    root.replaceChildren();
    const pages = new Map(s.images.map(p => [p.id,p.title]));
    let previous;
    function add(id, seconds) {
      if (id === previous) return;
      previous = id;
      const button = el("button");
      button.dataset.time = seconds;
      button.append(el("span","",clock(seconds)), el("strong","",pages.get(id) || "Tavle"));
      button.onclick = () => { nav.reset(); seek(seconds); };
      root.append(button);
    }
    for (const b of track.blocks) {
      add(person.history.findLast(h => h.t <= b.start).image, b.at);
      for (const h of person.history) if (h.t > b.start && h.t < b.end)
        add(h.image, b.at + h.t - b.start);
    }
  }
  function setMode(value, initial = false) {
    pause();
    nav.reset();
    hidden = false;
    $("seeCamera").replaceChildren(icon("camera"), "Skjul kamera");
    editing = value;
    $("watchLesson").setAttribute("aria-pressed", !editing);
    $("editLesson").setAttribute("aria-pressed", editing);
    $("learnLesson").hidden = $("seeCamera").hidden = editing;
    $("seeCamera").hidden ||= !hasVideo;
    $("filmDelivery").hidden = $("lessonEdit").hidden = !editing;
    $("lesson").classList.toggle("is-editing", editing);
    const next = editing ? whole : sequence(filmRanges(edit));
    useTrack(next, initial ? 0 : next.position(t));
    if (!editing) chapters();
    display();
  }
  clips = filmklipp($("lessonClips"), {
    edit, duration: s.duration, getTime: () => t, seek, pause, save: changed, status,
    preview() {
      if (preview) return pause();
      pause();
      nav.reset();
      preview = true;
      clips.setPreview(true);
      useTrack(sequence(filmRanges(edit)), 0);
      play();
    },
  });
  $("lessonTitle").textContent = s.title;
  $("lessonSpeed").value = "1";
  $("lessonSpeed").onchange = () => {
    rate = Number($("lessonSpeed").value);
    origin = performance.now() - at * 1000 / rate;
    render();
  };
  $("playLesson").onclick = () => playing || opening ? pause() : play();
  $("backLesson").onclick = () => seek(at - 5);
  $("skipLesson").onclick = () => seek(at + 5);
  slider.oninput = () => seek(Number(slider.value));
  $("seeCamera").onclick = () => {
    hidden = !hidden;
    $("seeCamera").replaceChildren(icon("camera"), hidden ? "Vis kamera" : "Skjul kamera");
    render();
  };
  $("watchLesson").onclick = () => setMode(false);
  $("editLesson").onclick = () => setMode(true);
  function full(value) {
    shell.classList.toggle("expanded",value);
    $("fullLesson").replaceChildren(icon("resize"), value ? "Avslutt fullskjerm" : "Fullskjerm");
    if (value) shell.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement === shell) document.exitFullscreen().catch(() => {});
  }
  shell.onfullscreenchange = () => { if (document.fullscreenElement !== shell) full(false); };
  $("fullLesson").onclick = () => full(!shell.classList.contains("expanded"));
  document.addEventListener("keydown", e => {
    if (closed || exporting || e.defaultPrevented || e.isComposing || e.altKey) return;
    if (e.metaKey || e.ctrlKey) {
      if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!e.repeat) $(editing ? "saveLesson" : "copyBoard").click();
      }
      return;
    }
    if (e.target.closest("input:not([type=range]),select,textarea,[contenteditable=true]")) return;
    if (e.key === "Escape" && shell.classList.contains("expanded")) { full(false); return; }
    if (e.target === canvas && nav.arrow(e)) return;
    if (e.target.closest("input,[role=slider]") && e.key.startsWith("Arrow")) return;
    const keys = { " ":"playLesson", h:"handView", f:"fullLesson", arrowleft:"backLesson", arrowright:"skipLesson" };
    const action = keys[e.key.toLowerCase()];
    if (typeof action === "string") {
      e.preventDefault();
      if (!e.repeat || e.key.startsWith("Arrow")) $(action).click();
    }
  }, {signal: events.signal});

  // A camera change creates one movable shot at the playhead. The original
  // media, filmed teacher gestures and the student's hand view stay separate.
  function cameraCuts() {
    $("cameraCuts").replaceChildren(...edit.cuts.map((shot, i) => {
      const row = el("div");
      const jump = el("button", "", clipTime(shot.t) + " · " +
        (shot.boardFront ? "Skjult" : Math.round(100 * shot.boxes[0].size) + " %"));
      jump.onclick = () => { pause(); seek(shot.t); };
      row.append(jump);
      if (i) {
        const remove = el("button", "", "Fjern bytte");
        remove.onclick = () => {
          pause(); edit.cuts.splice(i, 1);
          cameraCuts(); render(); changed();
        };
        row.append(remove);
      }
      return row;
    }));
  }
  function placeCamera(shot) {
    const old = shotAt(edit.cuts, t);
    shot.t = t - old.t < .05 ? old.t : t;
    edit.cuts = edit.cuts.filter(c => c.t !== shot.t).concat(shot).sort((a,b) => a.t - b.t);
    cameraCuts();
    render();
    changed();
  }
  $("cameraControls").hidden = !hasVideo;
  $("cameraControls").open = false;
  $("faceVisible").onchange = () => {
    const visible = $("faceVisible").checked;
    pause();
    placeCamera({ ...current(), boardFront: !visible });
  };
  $("faceSize").oninput = () => {
    const size = Number($("faceSize").value) / 100;
    pause();
    const shot = structuredClone(current()), box = shot.boxes[0];
    for (const k of ["x","y"]) box[k] = (box[k] / (1-box.size)) * (1-size);
    box.size = size;
    placeCamera(shot);
  };
  const point = e => {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX-r.left)/r.width, (e.clientY-r.top)/r.height];
  };
  canvas.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0 || exporting) return;
    const [x,y] = point(e);
    if (nav.start(e, [x,y])) return;
    if (!isSource() || !hasVideo || current().boardFront) return;
    const rect = stage.boxRect(current().boxes[0]);
    if (x < rect.x || y < rect.y || x > rect.x + rect.width || y > rect.y + rect.height) return;
    pause();
    drag = { shot: structuredClone(current()), rect, dx:x-rect.x, dy:y-rect.y, id:e.pointerId };
    canvas.setPointerCapture(e.pointerId);
    canvas.focus({preventScroll:true});
  };
  canvas.onpointermove = e => {
    if (drag?.id !== e.pointerId) return nav.move(e,point(e));
    const [x,y] = point(e), {shot, rect, dx, dy} = drag, box = shot.boxes[0];
    box.x = clamp(x-dx,1-rect.width) * (1-box.size)/(1-rect.width);
    box.y = clamp(y-dy,1-box.size);
    render();
  };
  canvas.onpointerup = canvas.onpointercancel = e => {
    if (drag?.id !== e.pointerId) return nav.end(e, e.type === "pointerup" ? point(e) : null);
    const { shot } = drag;
    drag = null;
    if (e.type === "pointerup") placeCamera(shot);
    else render();
  };
  $("voiceGain").value = person.gainDb;
  $("voiceDb").textContent = person.gainDb + " dB";
  $("voiceGain").oninput = () => {
    person.gainDb = Number($("voiceGain").value);
    $("voiceDb").textContent = person.gainDb + " dB";
    render(); changed();
  };

  async function download(button, create, extension) {
    if (writingFile || exporting) return;
    pause();
    const snapshot = revision;
    writingFile = button.disabled = true;
    status("Gjør klar filen …");
    try {
      const file = await create();
      downloadBlob(file, name + extension);
      if (extension === ".tavlefilm" && revision === snapshot) downloaded();
      status(extension === ".tavlefilm"
        ? "Nedlasting startet. Elevene velger «Åpne» i Tavlestudio og finner filen du deler."
        : "Nedlasting startet. Åpne kopien i Tavlestudio for å jobbe videre.");
    } catch (e) { status(e.message); }
    finally { writingFile = button.disabled = false; }
  }
  $("copyBoard").onclick = () => download($("copyBoard"), () => {
    const board = projectAt(s, t);
    const looking = nav.manualView();
    if (looking) {
      const page = board.pages.find(p => p.id === board.selected);
      page.marks.push({kind:"view",image:page.id,t:0,x:looking.x,y:looking.y});
    }
    return encodeBoard(board);
  }, ".tavle");
  $("saveLesson").onclick = () =>
    download($("saveLesson"), () => encodeTavlefilm(structuredClone(s)), ".tavlefilm");
  const mime = filmMime();
  $("makeMovie").textContent = mime?.startsWith("video/mp4") ? "Eksporter MP4" : "Eksporter WebM";
  $("makeMovie").disabled = !mime;
  $("movieInfo").textContent = !mime ? "Åpne i Chrome eller Edge for å eksportere film." :
    (mime.startsWith("video/mp4") ? "" : "Nettleseren støtter WebM. ") +
    "Bare det som vises og høres i ferdig film. Kan spilles av uten Tavlestudio.";
  $("makeMovie").onclick = async () => {
    if (exporting || writingFile) return;
    const ranges = filmRanges(edit);
    if (!ranges.every(usableClip)) return status("Velg et lengre klipp.");
    pause(); nav.reset();
    const before = t;
    exporting = new AbortController();
    const controls = [...$("lesson").querySelectorAll("button,input,select")]
      .filter(b => !b.disabled && b !== $("cancelMovie"));
    for (const b of controls) b.disabled = true;
    $("cancelMovie").hidden = false;
    status("Hold fanen åpen mens filmen lagres.");
    try {
      const format = await renderFilm({
        canvas, stage, title:name, ranges, signal:exporting.signal,
        onTime(seconds) { t = at = seconds; display(); }, onProgress:status,
      });
      status("Filmen er eksportert som " + format + ".");
    } catch (e) { status(e.name === "AbortError" ? "Eksporten ble avbrutt." : e.message); }
    finally {
      exporting = null;
      for (const b of controls) b.disabled = false;
      $("cancelMovie").hidden = true;
      shown = null;
      useTrack(whole, before);
    }
  };
  $("cancelMovie").onclick = () => exporting?.abort();
  function exit() {
    if (closed || exporting || writingFile) return;
    halt();
    if (!leave()) return;
    closed = true;
    events.abort();
    full(false);
    stage.close();
    $("lesson").hidden = true;
    $("notebook").hidden = false;
    document.querySelector("header").hidden = false;
    $("recordLesson").focus({preventScroll:true});
    // Release the original media even when the user keeps working on the board.
    for (const element of $("lesson").querySelectorAll("button, input, canvas, select")) {
      if (element.id === "forgetLesson") continue;
      for (const type of ["onclick","oninput","onchange","onpointerdown","onpointermove","onpointerup","onpointercancel"])
        element[type] = null;
    }
    shell.onfullscreenchange = null;
    $("lessonClips").replaceChildren();
  }
  $("returnToBoard").onclick = exit;
  $("lesson").hidden = false;
  $("notebook").hidden = true;
  document.querySelector("header").hidden = true;
  $("lessonTitle").focus({preventScroll:true});
  window.scrollTo(0,0);
  status("");
  error.textContent = "";
  full(false);
  cameraCuts();
  setMode(editing, true);
  return { leave:exit, exporting:() => !!exporting || writingFile };
}
