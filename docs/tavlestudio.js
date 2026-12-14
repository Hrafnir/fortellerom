import { klargjorOpptak } from "./tavle-opptak.js?v=kd38";
import { lessonTimeline } from "./tavle-tidslinje.js?v=kd43";
import { lessonCache } from "./tavle-opptakslager.js?v=kd38";
import { openFilm } from "./tavle-spiller.js?v=kd43";
import { decodeTavlefilm } from "./tavlefilm-fil.js?v=kd43";
import { clock } from "./project.js";
import { icon } from "./view.js";

const $ = id => document.getElementById(id);
const setup = $("recordSetup"), video = $("studioPreview");
const camera = $("useCamera"), start = $("beginLesson"), test = $("deviceStatus");

function microphone(stream) {
  if (!window.AudioContext) return () => {};
  const ctx = new AudioContext(), analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  const data = new Uint8Array(analyser.fftSize);
  ctx.createMediaStreamSource(stream).connect(analyser);
  ctx.resume().catch(() => {});
  const meter = $("level");
  const timer = setInterval(() => {
    analyser.getByteTimeDomainData(data);
    const rms = Math.sqrt(data.reduce((n,v) => n + (v-128)**2, 0) / data.length);
    meter.value = Math.min(1, rms / 16);
  }, 80);
  return () => {
    clearInterval(timer);
    meter.value = 0;
    ctx.close().catch(() => {});
  };
}

export function tavlestudio({ board, project, notify }) {
  const controls = document.createElement("div");
  controls.className = "lesson-controls";
  controls.innerHTML = `
    <button id="lastLesson" hidden>Siste opptak</button>
    <button id="recordLesson"><span class="lesson-dot"></span>Ta opp forklaring</button>
    <div id="liveLesson" hidden>
      <video muted autoplay playsinline title="Forhåndsvisning" hidden></video>
      <span class="lesson-dot"></span><span id="lessonClock"></span>
      <button id="pauseLesson">Pause</button><button id="stopLesson">Stopp</button>
    </div>`;
  const [last, record, pause, stop] = controls.querySelectorAll("button");
  last.prepend(icon("play"));
  const live = controls.querySelector("#liveLesson");
  const preview = live.querySelector("video");
  let cache, recent, model, recorder, ticker, stopMeter, request = 0,
    closing = false, paused = false, player, dirty = false, writing = 0;
  const active = () => !!model || closing;
  const time = () => (model ? recorder.time() : 0);
  function cacheFailure() {
    $("lessonStore").textContent = "Ikke lagret i nettleseren. Last ned tavlefilmen før du går ut.";
    dirty = true;
  }
  async function persist(s, replace) {
    writing++;
    try {
      if (!cache) throw Error();
      if (replace) await cache.replace(s);
      else await cache.save(s);
      if (s === recent) $("lessonStore").textContent = "Siste opptak er lagret i denne nettleseren.";
    } catch {
      if (s === recent) cacheFailure();
    } finally { writing--; }
  }
  function show(s, editing) {
    board().leaveFullscreen();
    const local = s === recent;
    $("lessonStore").textContent = local
      ? "Siste opptak i denne nettleseren."
      : "Åpnet fra fil. Last ned en ny tavlefilm for å beholde endringer.";
    if (local && dirty) cacheFailure();
    $("forgetLesson").hidden = !local;
    player = openFilm(s, {
      editing,
      save: () => {
        if (local) persist(s, false);
        else dirty = true;
      },
      downloaded: () => { dirty = false; },
      leave: () => {
        if (dirty && !local && !confirm("Endringene er ikke lagret i filen. Vil du lukke likevel?")) return false;
        if (!local) dirty = false;
        player = null;
        return true;
      },
    });
  }
  $("forgetLesson").onclick = async () => {
    if (!recent || !player || player.exporting() || !confirm("Slette siste opptak fra denne nettleseren? Tavla og filer du har lastet ned, beholdes.")) return;
    try {
      if (cache) await cache.replace(null);
      dirty = false;
      player.leave();
      recent = null;
      last.hidden = true;
      notify("Siste opptak er fjernet fra nettleseren.");
    } catch { notify("Kunne ikke fjerne opptaket. Prøv igjen etter at du har lastet siden på nytt."); }
  };
  last.onclick = () => show(recent, true);
  const loaded = lessonCache().then(data => {
    cache = data;
    recent = cache.lesson;
    if (recent) last.hidden = false;
  }).catch(() => {});
  function release() {
    request++;
    recorder?.close();
    recorder = null;
    stopMeter?.();
    stopMeter = null;
    video.srcObject = preview.srcObject = null;
  }
  function setPaused(value) {
    paused = value;
    live.classList.toggle("paused", value);
    pause.textContent = value ? "Fortsett" : "Pause";
    for (const element of document.querySelectorAll("#work .board-tools, #work .board-viewport, #work .plane-nav, .sheets"))
      element.inert = value;
  }
  function ui(running) {
    document.body.classList.toggle("studio-recording", running);
    record.hidden = running;
    live.hidden = !running;
    last.hidden = running || !recent;
    $("manage").hidden = running;
    $("new").disabled = $("open").disabled = $("openLesson").disabled = running;
    setPaused(false);
    stop.disabled = pause.disabled = false;
  }
  async function finish(interrupted = "") {
    if (!model || closing) return;
    // Stopping a microphone must never depend on a valid expression.
    let unfinished = "";
    try { board().finishPage(); }
    catch { unfinished = "Den siste kladden står fortsatt på tavla."; }
    closing = true;
    clearInterval(ticker);
    const take = model;
    model = null;
    setPaused(true);
    stop.disabled = pause.disabled = true;
    try {
      const media = await recorder.stop();
      if (media.duration < 0.1) throw Error("Opptaket var for kort. Prøv igjen.");
      recent = take.finish(media);
      dirty = false;
      show(recent, true);
      persist(recent, true);
      if (interrupted) notify(interrupted + " Kontroller det som ble lagret.");
      else if (unfinished) notify(unfinished);
    } catch (e) { notify(e.message); }
    finally {
      closing = false;
      release();
      ui(false);
    }
  }
  async function prepare() {
    release();
    const id = request;
    start.disabled = true;
    video.hidden = true;
    test.textContent = "Gi tilgang i nettleseren …";
    try {
      const device = await klargjorOpptak({
        camera: camera.checked,
        onInterrupt: message => {
          if (request !== id) return;
          if (model) finish(message);
          else {
            release();
            test.textContent = message + " Åpne opptak på nytt.";
            start.disabled = true;
          }
        },
      });
      if (id !== request || !setup.open) return device.close();
      recorder = device;
      if (camera.checked) {
        video.hidden = false;
        video.srcObject = device.stream;
      }
      try { stopMeter = microphone(device.stream); } catch {}
      test.textContent = stopMeter ? "Si noen ord og sjekk at måleren beveger seg." : "Mikrofonen er klar.";
      start.disabled = false;
    } catch (e) { if (request === id) test.textContent = e.message; }
  }
  camera.onchange = prepare;
  record.onclick = async () => {
    try { board().finishPage(); } catch (e) { return notify(e.message); }
    await loaded;
    if (recent && !confirm("Det neste opptaket erstatter «" + recent.title + "» i nettleseren. Har du lagret det du vil beholde?")) return;
    camera.checked = false;
    setup.showModal();
    prepare();
  };
  $("dismissSetup").onclick = () => setup.close();
  setup.onclose = () => { if (!model && !closing) release(); };
  start.onclick = () => {
    if (!recorder || model) return;
    const take = lessonTimeline(project());
    try { recorder.start(); }
    catch (e) { release(); test.textContent = e.message; start.disabled = true; return; }
    model = take;
    stopMeter?.();
    stopMeter = null;
    video.srcObject = null;
    setup.close();
    preview.hidden = !camera.checked;
    if (camera.checked) preview.srcObject = recorder.stream;
    ui(true);
    const tick = () => { $("lessonClock").textContent = (paused ? "Pause " : "") + clock(time()); };
    tick();
    ticker = setInterval(tick, 250);
  };
  pause.onclick = () => {
    try {
      if (paused) recorder.resume();
      else { recorder.pause(); board().flush(); }
      setPaused(!paused);
    } catch (e) { notify(e.message); }
  };
  stop.onclick = () => finish();
  window.addEventListener("pagehide", () => { if (!active()) release(); });
  return {
    attach() { document.querySelector("#work .board-status").append(controls); },
    active, time,
    blocked: () => !!player || setup.open || closing || paused,
    needsSave: () => active() || dirty || writing > 0 || player?.exporting(),
    mark: m => model?.mark(m),
    writing: value => model?.writing(value, time()),
    page: page => model?.visit(page, time()),
    async open(file) {
      const s = await decodeTavlefilm(file);
      if (active() || player || setup.open) return;
      if (dirty && !confirm("Siste opptak er ikke lagret. Vil du åpne en annen film likevel?")) return;
      dirty = false;
      show(s, false);
    },
  };
}
