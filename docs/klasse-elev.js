import { startCopy, copyLibrary } from "./kafe-elevfil.js?v=kd44";
import { normalizeGroupCode } from "./kafe-gruppepakke.js?v=kd38";
import { readConversationCode } from "./kafe-samtalekode.js";
import { request, PART_SIZE, sizeText } from "./klasse-api.js";
import { recordingOptions } from "./kafe-settings.js";
import { makeBoard } from "./kafe-board.js?v=kd43";
import {
  openDesk,
  pictureChoices,
  selectPicture,
  openCamera,
  cameraHelp,
} from "./klasse-elevvisning.js";
import { openFraming } from "./kafe-utsnitt.js?v=kd30";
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
  function localInvite(input) {
    const code = readConversationCode(input)?.code || normalizeGroupCode(input);
    if (!code) return null;
    const url = new URL("./test-elev.html?lokal", location.href);
    url.hash = "gruppe=" + code;
    return url.href;
  }
  const invitation = localInvite(
    new URLSearchParams(location.hash.slice(1)).get("gruppe"),
  );
  if (invitation) {
    location.replace(invitation);
    return;
  }
  const copies = copyLibrary($("student"));
  let copy,
    group,
    localSaving = false;
  let path,
    token,
    info,
    stream,
    framing,
    frame,
    rec,
    meta,
    key,
    selected = null,
    writing = Promise.resolve(),
    pumping = false,
    ended = false,
    submitted = false,
    polling = false,
    boardWrite,
    boardTimer,
    timer,
    startTimer,
    recordStart,
    stoppedSeconds,
    serverDelta = 0;
  const peers = new Map(),
    blobs = new Map(),
    images = new Map();
  const api = (action, o = {}) => request(path + "/" + action, { token, ...o });
  const help = (t) => ($("uploadState").textContent = t);
  const board = makeBoard($("picture"), $("boardTools"), {
    time: () =>
      recordStart === undefined
        ? 0
        : meta.offset +
          (stoppedSeconds ?? (performance.now() - recordStart) / 1000),
    onMark: (mark) => {
      meta.drawings.push(mark);
      if (copy) copy.person.drawings.push(mark);
      remember();
      // A large camera upload must never hold up a pointer or a pencil stroke.
      scheduleBoard();
    },
    status: help,
  });
  function scheduleBoard() {
    if (!boardTimer)
      boardTimer = setTimeout(() => {
        boardTimer = null;
        sendBoard().catch(() => {}); // The status poll and final delivery retry.
      }, 60);
  }
  function receiveBoards(updates) {
    let changed = false;
    for (const { seat, name, from, drawings } of updates) {
      const peer = peers.get(seat);
      if (peer && from === peer.drawings.length && !drawings.length) continue;
      if (from > (peer?.drawings.length || 0)) continue;
      peers.set(seat, {
        id: "elev-" + seat,
        name,
        drawings: [...(peer?.drawings.slice(0, from) || []), ...drawings],
      });
      changed = true;
    }
    if (changed) board.setPeers([...peers.values()]);
  }
  function sendBoard() {
    if (boardWrite) return boardWrite;
    const from = meta?.drawingsSent || 0,
      length = meta?.drawings?.length || 0;
    if (from >= length || submitted) return Promise.resolve();
    // Older workers accept a whole log; opt into deltas when the server
    // returned a group board snapshot. Both forms use the same archive.
    const incremental = Array.isArray(info?.boards);
    boardWrite = api("board", {
      method: "PUT",
      data: incremental
        ? { from, drawings: meta.drawings.slice(from, length) }
        : { drawings: meta.drawings.slice(0, length) },
    })
      .then(async () => {
        meta.drawingsSent = length;
        await remember();
        if (meta.drawings.length > length) scheduleBoard();
      })
      .finally(() => {
        boardWrite = null;
      });
    return boardWrite;
  }
  function stopCamera() {
    framing?.close();
    framing = null;
    frame = null;
    $("confirmFrame").hidden = true;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    $("preview").srcObject = null;
    $("preview").hidden = true;
  }
  function choose(id) {
    selected = id;
    selectPicture(board, images.get(id), id);
    if (rec?.state === "recording") {
      const cue = {
        t: meta.offset + (performance.now() - recordStart) / 1000,
        image: id,
      };
      meta.history.push(cue);
      copy?.person.history.push(cue);
    }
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
        if (ended || rec?.state === "inactive")
          help("Leverer opptaket. Hold fanen åpen · " + sizeText(meta.bytes));
      }
      await sendBoard();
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
        clearTimeout(timer);
        await localDB(key, "delete").catch(() => {});
        help("Alle opptaksdelene er mottatt av læreren.");
        $("pupilState").textContent = "Levert";
        $("retry").hidden = true;
      }
    } catch (e) {
      help(
        e.message +
          (ended
            ? " Du kan gi læreren den lokale elevfilen eller prøve leveringen igjen."
            : " Opptaket fortsetter på maskinen din."),
      );
      $("retry").hidden = false;
    } finally {
      pumping = false;
    }
  }
  function stop() {
    clearTimeout(startTimer);
    if (rec?.state === "recording") {
      board.stop();
      $("boardTools").hidden = true;
      stoppedSeconds = (performance.now() - recordStart) / 1000;
      rec.stop();
      $("pupilState").textContent = "Leverer …";
      help("Hold fanen åpen til du ser Levert.");
    } else stopCamera();
    $("endMine").hidden = true;
  }
  function start() {
    if (!frame || rec || ended || info.phase !== "recording") return;
    try {
      rec = new MediaRecorder(
        frame.stream,
        recordingOptions(info.resolution || 480, info.format || "auto", frame),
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
      copy = startCopy({
        title: info.title + " · Bord " + info.number,
        task: info.task,
        group,
        created: info.start,
        name: $("myName").textContent,
        offset: meta.offset,
        selected,
        images: [...images.values()].map(({ id, title, blob }) => ({
          id,
          title,
          blob,
        })),
        library: copies,
      });
      rec.ondataavailable = (e) => {
        const seconds =
          rec.state === "inactive" && stoppedSeconds !== undefined
            ? stoppedSeconds
            : (performance.now() - recordStart) / 1000;
        if (!meta.mime) meta.mime = e.data.type;
        copy.append(e.data, meta.offset + seconds, rec.mimeType);
        writing = writing
          .then(() => queue(e.data, seconds))
          .catch((err) => help(err.message));
      };
      rec.onstop = async () => {
        localSaving = true;
        stopCamera();
        copy
          .finish(
            meta.offset +
              (stoppedSeconds ?? (performance.now() - recordStart) / 1000),
            !!meta.interrupted,
          )
          .finally(() => {
            localSaving = false;
          });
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
      $("boardTools").hidden = false;
      $("endMine").hidden = false;
      $("pupilState").textContent = "● Tar opp";
      help(
        "Nå kan du snakke. Bruk tavlen hvis du vil. Opptaket leveres automatisk.",
      );
      remember();
    } catch (e) {
      rec = null;
      stopCamera();
      help("Kunne ikke starte videoopptaket. Sjekk kameraet og prøv igjen.");
      $("camera").hidden = false;
    }
  }
  async function poll() {
    if (polling || submitted) return;
    polling = true;
    try {
      const before = Date.now();
      const progress = [0, 1, 2].map((n) => peers.get(n)?.drawings.length || 0);
      info = await api("status?materials=0&boards=" + progress.join(","));
      if (info.boards) receiveBoards(info.boards);
      const last = info.message;
      if (last && $("teacherBanner").dataset.at !== String(last.at)) {
        if (copy && rec?.state === "recording")
          copy.session.messages.push({
            t: Math.max(0, (last.at - info.start) / 1000),
            text: last.text,
          });
        $("teacherBanner").dataset.at = last.at;
        $("teacherBanner").querySelector("p").textContent = last.text;
        $("teacherBanner").hidden = false;
      }
      serverDelta = info.now - (before + Date.now()) / 2;
      if (info.phase === "recording" && frame && !rec && !ended) {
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
      if (!submitted)
        help(
          e.message +
            (rec?.state === "recording"
              ? " Du tar fortsatt opp lokalt. Avslutt ditt opptak når dere er ferdige."
              : " Prøver igjen."),
        );
    } finally {
      polling = false;
      clearTimeout(timer);
      if (!submitted)
        timer = setTimeout(poll, info?.boards?.length && !ended ? 650 : 2500);
    }
  }
  $("join").onsubmit = async (e) => {
    e.preventDefault();
    const code = $("code").value.toUpperCase().replace(/[-\s]/g, ""),
      name = $("name").value.trim();
    const local = localInvite(code);
    if (local) {
      location.assign(local);
      return;
    }
    if (!name) {
      message("Skriv navnet ditt for å bli med.");
      $("name").focus();
      return;
    }
    if (!/^[A-Z2-9]{10}$/.test(code)) {
      $("codeLabel").hidden = false;
      message("Gruppekoden skal ha ti tegn. Sjekk koden fra læreren.");
      $("code").focus();
      return;
    }
    const sessionKey = "klasse-elev/" + code + "/" + name;
    token = sessionStorage.getItem(sessionKey) || crypto.randomUUID();
    sessionStorage.setItem(sessionKey, token);
    const button = $("joinPupil");
    button.disabled = true;
    button.textContent = "Blir med …";
    try {
      info = await request("/group/" + code + "/join", {
        method: "POST",
        token,
        data: { name },
      });
      const materials = info.images;
      path = "/group/" + code + "/" + info.seat;
      const hash = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(code),
      );
      group =
        "klasse-" +
        Array.from(new Uint8Array(hash), (n) =>
          n.toString(16).padStart(2, "0"),
        ).join("");
      key = sessionKey + "/" + token;
      for (const image of images.values()) URL.revokeObjectURL(image.url);
      images.clear();
      for (const [index, item] of materials.entries()) {
        button.textContent =
          "Henter bilde " + (index + 1) + " av " + materials.length + " …";
        const res = await api("image/" + item.id, { raw: true });
        const blob = await res.blob();
        images.set(item.id, {
          ...item,
          blob,
          url: URL.createObjectURL(blob),
        });
      }
      pictureChoices([...images.values()], choose);
      message("");
      choose(materials[0]?.id || null);
      meta = await localDB(key, "get").catch(() => null);
      openDesk("Bord " + info.number + " · " + info.title, name, info.task);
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
        $("pupilState").textContent = "Leverer …";
        help("Gjenopptar levering av det lokale opptaket.");
        pump();
      } else {
        meta = null;
        $("pupilState").textContent = "Ved bordet";
        help(
          "Velg Tillat når nettleseren spør om kamera og mikrofon. Læreren starter opptaket når dere er klare.",
        );
        $("camera").focus();
      }
      poll();
    } catch (err) {
      if (err.status === 404 || err.status === 410) {
        $("codeLabel").hidden = false;
        $("joinHelp").textContent =
          "Be læreren om lenken eller gruppekoden til et åpent bord.";
      }
      message(err.message);
      if (!timer && !submitted) {
        $("join").hidden = false;
        $("desk").hidden = true;
      }
    } finally {
      button.disabled = false;
      button.textContent = "Bli med";
    }
  };
  $("camera").onclick = async () => {
    const b = $("camera");
    b.disabled = true;
    try {
      help("Velg Tillat i nettleseren for å fortsette.");
      stream = await openCamera(info.resolution || 480, info.format || "auto");
      const current = stream;
      const editor = await openFraming($("preview"), current);
      if (current !== stream || info.phase === "stopped") {
        editor.close();
        stopCamera();
        return;
      }
      framing = editor;
      b.hidden = true;
      $("pupilState").textContent = "Velg utsnitt";
      $("confirmFrame").hidden = false;
      for (const t of stream.getTracks())
        t.onended = () => {
          if (rec?.state === "recording") {
            meta.interrupted = true;
            stop();
          } else if (!ended) {
            stopCamera();
            $("camera").hidden = false;
            help(
              "Utstyret ble koblet fra. Klargjør kamera og mikrofon på nytt.",
            );
          }
        };
      help(
        "Juster rammen hvis du vil. Trykk «Jeg er klar» når utsnittet passer.",
      );
    } catch (err) {
      stopCamera();
      help(cameraHelp(err));
    } finally {
      b.disabled = false;
    }
  };
  $("confirmFrame").onclick = async () => {
    const b = $("confirmFrame");
    if (!framing || b.disabled) return;
    b.disabled = true;
    try {
      const current = framing,
        selected = current.commit();
      if (!info.ready) await api("ready", { method: "POST" });
      if (current !== framing) return;
      frame = selected;
      b.hidden = true;
      $("pupilState").textContent = "Klar";
      help("Du er klar. Vent her. Læreren starter opptaket.");
      await poll();
    } catch (e) {
      stopCamera();
      $("pupilState").textContent = "Ved bordet";
      $("camera").hidden = info.phase === "stopped";
      help(cameraHelp(e));
    } finally {
      b.disabled = false;
    }
  };
  $("endMine").onclick = () => {
    if (confirm("Bli i samtalen til alle ved bordet er ferdige. Er du sikker på at du vil forlate samtalen og levere opptaket ditt nå?")) stop();
  };
  $("retry").onclick = pump;
  window.addEventListener("online", () => {
    if (path) {
      poll();
      pump();
    }
  });
  window.addEventListener("pagehide", () => {
    if (rec?.state === "recording") {
      meta.interrupted = true;
      stop();
    } else stopCamera();
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted && path) location.reload();
  });
  window.addEventListener("beforeunload", (e) => {
    if (localSaving || (!submitted && (stream || meta))) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
}
