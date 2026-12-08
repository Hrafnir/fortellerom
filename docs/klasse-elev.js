import { request, prettyCode, PART_SIZE, sizeText } from "./klasse-api.js";
import { cameraConstraints, recordingOptions } from "./kafe-settings.js";
import { makeBoard } from "./kafe-board.js";
const $ = (s) => document.getElementById(s);
const db = new Promise((ok, fail) => {
  const r = indexedDB.open("fortellerom-klasse-utboks", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("data");
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fail(r.error);
});
db.catch(() => {});
async function localDB(key, op, value) {
  const tx = (await db).transaction(
      "data",
      op === "get" ? "readonly" : "readwrite",
    ),
    s = tx.objectStore("data");
  const r =
    op === "get"
      ? s.get(key)
      : op === "put"
        ? s.put(value, key)
        : s.delete(key);
  return new Promise((ok, fail) => {
    tx.oncomplete = () => ok(r.result);
    tx.onabort = () => fail(tx.error);
  });
}
export function studentMode(message) {
  let path,
    token,
    info,
    stream,
    rec,
    meta,
    key,
    selected = null,
    writing = Promise.resolve(),
    pumping = false,
    ended = false,
    submitted = false,
    polling = false,
    timer,
    startTimer,
    recordStart,
    stoppedSeconds,
    serverDelta = 0;
  const blobs = new Map(),
    images = new Map();
  const api = (action, o = {}) => request(path + "/" + action, { token, ...o });
  const help = (t) => ($("uploadState").textContent = t);
  const board = makeBoard($("picture"), $("boardTools"), {
    time: () => meta.offset + (performance.now() - recordStart) / 1000,
    onMark: (mark) => {
      meta.drawings.push(mark);
      remember();
    },
    status: help,
  });
  function stopCamera() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    $("preview").srcObject = null;
  }
  function choose(id) {
    selected = id;
    board.setImage(id, images.get(id)?.url);
    for (const b of $("choices").children)
      b.setAttribute("aria-pressed", String((b.dataset.image || null) === id));
    if (rec?.state === "recording")
      meta.history.push({
        t: meta.offset + (performance.now() - recordStart) / 1000,
        image: id,
      });
  }
  const cacheKey = (i) => key + "/" + i;
  async function remember() {
    try {
      await localDB(key, "put", meta);
    } catch {
      help(
        "Midlertidig lagring på elevmaskinen er utilgjengelig. Hold fanen åpen til levering.",
      );
    }
  }
  async function queue(blob, seconds) {
    if (!blob.size) return;
    for (let at = 0; at < blob.size; at += PART_SIZE) {
      const index = meta.count++,
        slice = blob.slice(at, at + PART_SIZE);
      const stamp = {
        mime: meta.mime,
        offset: meta.offset,
        end: meta.offset + seconds,
        cues: JSON.stringify(
          meta.history
            .filter(
              (h) =>
                (!index || h.t >= meta.offset + meta.duration - 0.01) &&
                h.t <= meta.offset + seconds,
            )
            .slice(-12),
        ),
      };
      const part = { blob: slice, stamp };
      blobs.set(index, part);
      try {
        await localDB(cacheKey(index), "put", part);
      } catch {}
    }
    meta.duration = seconds;
    await remember();
    pump();
  }
  async function pump() {
    if (pumping || !meta || submitted) return;
    pumping = true;
    $("retry").hidden = true;
    try {
      while (meta.sent < meta.count) {
        const i = meta.sent,
          part = blobs.get(i) || (await localDB(cacheKey(i), "get"));
        if (!part)
          throw Error("En lokal opptaksdel mangler. Gi beskjed til læreren.");
        const got = await api(
          "part/" + i + "?" + new URLSearchParams(part.stamp),
          { method: "PUT", data: part.blob },
        );
        meta.sent++;
        meta.bytes += got.size;
        await remember();
        blobs.delete(i);
        await localDB(cacheKey(i), "delete").catch(() => {});
        help("Sendt til serveren · " + sizeText(meta.bytes));
      }
      if ((meta.drawings?.length || 0) > (meta.drawingsSent || 0)) {
        const length = meta.drawings.length;
        await api("board", {
          method: "PUT",
          data: { drawings: meta.drawings.slice(0, length) },
        });
        meta.drawingsSent = length;
        await remember();
      }
      if (
        ended &&
        meta.sent === meta.count &&
        meta.count &&
        (meta.drawings?.length || 0) === (meta.drawingsSent || 0)
      ) {
        await api("finish", {
          method: "POST",
          data: {
            count: meta.count,
            mime: meta.mime,
            offset: meta.offset,
            duration: meta.duration,
            history: meta.history,
            interrupted: meta.interrupted,
          },
        });
        submitted = true;
        clearInterval(timer);
        await localDB(key, "delete").catch(() => {});
        help("Alle opptaksdelene er mottatt. Du kan lukke fanen.");
        $("pupilState").textContent = "Levert";
        $("retry").hidden = true;
      }
    } catch (e) {
      help(e.message + " Opptaket venter på levering fra denne fanen.");
      $("retry").hidden = false;
    } finally {
      pumping = false;
    }
  }
  function stop() {
    clearTimeout(startTimer);
    if (rec?.state === "recording") {
      board.stop();
      stoppedSeconds = (performance.now() - recordStart) / 1000;
      rec.stop();
      $("pupilState").textContent = "Leverer …";
    } else stopCamera();
    $("endMine").hidden = true;
  }
  function start() {
    if (!stream || rec || ended || info.phase !== "recording") return;
    try {
      rec = new MediaRecorder(
        stream,
        recordingOptions(info.resolution || 720, info.format || "auto"),
      );
      recordStart = performance.now();
      meta = {
        count: 0,
        sent: 0,
        bytes: 0,
        mime: rec.mimeType,
        offset: Math.max(0, (Date.now() + serverDelta - info.start) / 1000),
        duration: 0,
        history: [{ t: 0, image: selected }],
        drawings: [],
        finished: false,
      };
      rec.ondataavailable = (e) => {
        const seconds =
          rec.state === "inactive" && stoppedSeconds !== undefined
            ? stoppedSeconds
            : (performance.now() - recordStart) / 1000;
        if (!meta.mime) meta.mime = e.data.type;
        writing = writing
          .then(() => queue(e.data, seconds))
          .catch((err) => help(err.message));
      };
      rec.onstop = async () => {
        stopCamera();
        await writing;
        meta.finished = true;
        await remember();
        ended = true;
        pump();
      };
      rec.onerror = () => {
        help("Kameraopptaket ble avbrutt. Leverer mottatte deler.");
        meta.interrupted = true;
        stop();
      };
      rec.start(10000);
      board.start();
      $("endMine").hidden = false;
      $("pupilState").textContent = "● Tar opp";
      help("Opptaket sendes til lærerens server underveis.");
      remember();
    } catch (e) {
      rec = null;
      help("Kunne ikke starte videoopptaket. Sjekk kameraet og prøv igjen.");
      $("camera").hidden = false;
    }
  }
  async function poll() {
    if (polling || submitted) return;
    polling = true;
    try {
      const before = Date.now();
      info = await api("status");
      const last = info.message;
      if (last && $("teacherBanner").dataset.at !== String(last.at)) {
        $("teacherBanner").dataset.at = last.at;
        $("teacherBanner").querySelector("p").textContent = last.text;
        $("teacherBanner").hidden = false;
      }
      serverDelta = info.now - (before + Date.now()) / 2;
      if (info.phase === "recording" && stream && !rec && !ended) {
        clearTimeout(startTimer);
        startTimer = setTimeout(
          start,
          Math.max(0, info.start - Date.now() - serverDelta),
        );
      }
      if (info.phase === "stopped" && !ended) {
        stop();
        if (!meta) {
          $("camera").hidden = true;
          help("Økten er avsluttet. Du har ikke noe lokalt opptak.");
        }
      }
      if (
        meta &&
        !pumping &&
        (ended ||
          meta.sent < meta.count ||
          meta.drawings?.length > (meta.drawingsSent || 0))
      )
        pump();
    } catch (e) {
      if (!submitted) help(e.message + " Prøver igjen.");
    } finally {
      polling = false;
    }
  }
  $("join").onsubmit = async (e) => {
    e.preventDefault();
    const code = $("code").value.toUpperCase().replace(/[-\s]/g, ""),
      name = $("name").value.trim();
    if (!/^[A-Z2-9]{10}$/.test(code) || !name) {
      message("Sjekk gruppekoden og navnet.");
      return;
    }
    const sessionKey = "klasse-elev/" + code + "/" + name;
    token = sessionStorage.getItem(sessionKey) || crypto.randomUUID();
    sessionStorage.setItem(sessionKey, token);
    const button = e.submitter;
    button.disabled = true;
    try {
      info = await request("/group/" + code + "/join", {
        method: "POST",
        token,
        data: { name },
      });
      path = "/group/" + code + "/" + info.seat;
      key = sessionKey + "/" + token;
      $("join").hidden = true;
      $("desk").hidden = false;
      $("groupName").textContent = "Bord " + info.number + " · " + info.title;
      $("prompt").textContent = info.task;
      $("myName").textContent = name;
      message("Gruppe " + prettyCode(code));
      const choices = [{ id: "", title: "Blank tavle" }, ...info.images];
      $("choices").replaceChildren();
      for (const item of choices) {
        const b = document.createElement("button");
        b.dataset.image = item.id;
        b.textContent = item.title;
        if (item.id) {
          const res = await api("image/" + item.id, { raw: true });
          const url = URL.createObjectURL(await res.blob());
          images.set(item.id, { ...item, url });
          const img = new Image();
          img.src = url;
          img.alt = "";
          b.prepend(img);
        }
        b.onclick = () => choose(item.id || null);
        $("choices").append(b);
      }
      choose(info.images[0]?.id || null);
      meta = await localDB(key, "get").catch(() => null);
      if (info.done) {
        submitted = true;
        $("camera").hidden = true;
        $("pupilState").textContent = "Levert";
        help("Elevsporet er mottatt.");
        return;
      }
      if (meta?.count) {
        ended = true;
        meta.interrupted = !meta.finished;
        $("camera").hidden = true;
        help("Gjenopptar levering av det lokale opptaket.");
        pump();
      } else {
        meta = null;
        $("pupilState").textContent = "Ved bordet";
        help("Klargjør kameraet. Læreren starter samtalen for klassen.");
      }
      timer = setInterval(poll, 2500);
      poll();
    } catch (err) {
      message(err.message);
      if (!timer && !submitted) {
        $("join").hidden = false;
        $("desk").hidden = true;
      }
    } finally {
      button.disabled = false;
    }
  };
  $("camera").onclick = async () => {
    const b = $("camera");
    b.disabled = true;
    try {
      if (!window.MediaRecorder)
        throw Error("Nettleseren støtter ikke opptak.");
      recordingOptions(info.resolution || 720, info.format || "auto");
      stream = await navigator.mediaDevices.getUserMedia(
        cameraConstraints(info.resolution || 720),
      );
      if (!info.ready) await api("ready", { method: "POST" });
      $("preview").srcObject = stream;
      b.hidden = true;
      $("pupilState").textContent = "Klar";
      for (const t of stream.getTracks())
        t.onended = () => {
          if (rec?.state === "recording") {
            meta.interrupted = true;
            stop();
          }
        };
      help("Kameraet er klart. Vent på felles start.");
      await poll();
    } catch (err) {
      stopCamera();
      help("Kunne ikke klargjøre opptaket. " + err.message);
    } finally {
      b.disabled = false;
    }
  };
  $("endMine").onclick = () => {
    if (confirm("Avslutte og levere ditt elevspor nå?")) stop();
  };
  $("retry").onclick = pump;
  window.addEventListener("online", () => {
    if (path) {
      poll();
      pump();
    }
  });
  window.addEventListener("beforeunload", (e) => {
    if (!submitted && (stream || meta)) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
}
