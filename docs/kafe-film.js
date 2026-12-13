import { clock } from "./project.js";

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
// Prefer native MP4, including browsers that only advertise the container.
export function filmMime() {
  return [
    "video/mp4;codecs=avc1.42001F,mp4a.40.2",
    "video/mp4",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ].find(t => globalThis.MediaRecorder?.isTypeSupported(t));
}
export async function renderFilm({
  canvas,
  stage,
  ranges,
  title,
  signal,
  onTime,
  onProgress,
}) {
  if (!canvas.captureStream || !window.MediaRecorder)
    throw Error(
      "Denne nettleseren kan ikke eksportere film. Åpne øktfilen i Chrome eller Edge.",
    );
  const mime = filmMime();
  if (!mime) throw Error("Nettleseren mangler et støttet filmformat.");
  const ext = mime.includes("mp4") ? "mp4" : "webm",
    name = title.replace(/[\\/:*?"<>|]/g, "-") + " - klipp." + ext;
  let writer,
    stream,
    rec,
    stopped,
    failure,
    written = Promise.resolve(),
    chunks = [];
  let handle;
  if (window.showSaveFilePicker) {
    try {
      handle = await showSaveFilePicker({
        suggestedName: name,
        types: [
          { description: "Film", accept: { ["video/" + ext]: ["." + ext] } },
        ],
      });
    } catch (e) {
      if (!["SecurityError", "NotSupportedError"].includes(e.name)) throw e;
    }
  }
  const total = ranges.reduce((sum, r) => sum + r.end - r.start, 0);
  function check() {
    signal.throwIfAborted();
    if (failure) throw failure;
    if (document.hidden)
      throw Error(
        "Eksporten ble stoppet da fanen ble skjult. Hold den åpen mens filmen lagres.",
      );
  }
  try {
    if (handle) writer = await handle.createWritable();
    await stage.prepare(ranges[0].start);
    check();
    stream = canvas.captureStream(24);
    stream.addTrack(stage.audioTrack().clone());
    rec = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: 2200000,
      audioBitsPerSecond: 96000,
    });
    stopped = new Promise((resolve) => {
      rec.onstop = resolve;
    });
    rec.onerror = (e) => {
      failure = e.error || Error("Filmeksporten ble avbrutt.");
    };
    rec.ondataavailable = (e) => {
      if (!e.data.size) return;
      if (writer)
        written = written
          .then(() => writer.write(e.data))
          .catch((e) => {
            failure = e;
          });
      else chunks.push(e.data);
    };
    let done = 0;
    for (const [i, r] of ranges.entries()) {
      check();
      if (i) await stage.prepare(r.start);
      check();
      onTime(r.start);
      stage.sync(r.start, true, true);
      stage.draw(r.start);
      if (i) rec.resume();
      else rec.start(1000);
      const begin = performance.now();
      await new Promise((resolve, reject) => {
        let frame;
        const cleanup = () => {
          cancelAnimationFrame(frame);
          signal.removeEventListener("abort", step);
          document.removeEventListener("visibilitychange", step);
        };
        function step() {
          cancelAnimationFrame(frame);
          try {
            check();
            const elapsed = Math.min(
                r.end - r.start,
                (performance.now() - begin) / 1000,
              ),
              t = r.start + elapsed;
            if (t >= r.end) {
              cleanup();
              resolve();
              return;
            }
            stage.sync(t, true);
            stage.draw(t);
            onTime(t);
            onProgress(
              "Lagrer film · " + clock(done + elapsed) + " / " + clock(total),
            );
            frame = requestAnimationFrame(step);
          } catch (e) {
            cleanup();
            reject(e);
          }
        }
        signal.addEventListener("abort", step);
        document.addEventListener("visibilitychange", step);
        step();
      });
      stage.hold();
      rec.pause();
      done += r.end - r.start;
    }
    rec.stop();
    await stopped;
    await written;
    check();
    if (writer) {
      await writer.close();
      writer = null;
    } else downloadBlob(new Blob(chunks, { type: mime }), name);
    return ext.toUpperCase();
  } finally {
    stage.hold();
    if (rec && rec.state !== "inactive") {
      rec.stop();
      await stopped;
    }
    await written;
    if (writer) await writer.abort().catch(() => {});
    stream?.getTracks().forEach((t) => t.stop());
    chunks = [];
  }
}
