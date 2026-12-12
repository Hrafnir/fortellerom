import { el } from "./view.js";
import { clock } from "./project.js";
import {
  roomCode,
  roomId,
  formatCode,
  linkFor,
  connectPeer,
  send,
  prepareImage,
} from "./kafe-room.js";
import {
  newSession,
  saveMeta,
  saveChunk,
  storeImported,
} from "./kafe-store.js?v=kd32";
import { recordingOptions, videoRate } from "./kafe-settings.js";
import { validMark, maxMarks } from "./kafe-ink.js?v=kd32";
const $ = (id) => document.getElementById(id);
export function hostRoom(title, status, onReview) {
  if (!window.MediaRecorder)
    throw Error("Nettleseren til læreren må støtte videoopptak.");
  const resolution = Number($("resolution").value),
    format = $("format").value;
  const options = recordingOptions(resolution, format);
  $("instruction").value = "";
  $("lastInstruction").textContent = "";
  const session = newSession(title),
    code = roomCode(),
    members = new Map(),
    pictureUrls = [],
    imageData = [],
    writes = new Set();
  let phase = "lobby",
    started = 0,
    timer,
    online = false,
    loading = false,
    version = 0,
    storageOK = true;
  const peer = connectPeer(roomId(code), (t) => {
    if (phase !== "closed") status(t);
  });
  const seconds = () => Math.max(0, (performance.now() - started) / 1000);
  function persist(promise) {
    const pending = promise.catch(() => {
      storageOK = false;
      status(
        "Lokal kladdlagring mislyktes. Hold rommet åpent og last ned øktfilen etterpå.",
      );
    });
    writes.add(pending);
    pending.finally(() => writes.delete(pending));
  }
  const approved = () =>
    [...members.values()].filter((m) => m.approved && !m.gone);
  const ready = (m) =>
    m.stream &&
    ["audio", "video"].every((k) =>
      m.stream
        .getTracks()
        .some((t) => t.kind === k && t.readyState === "live" && !t.muted),
    ) &&
    m.version === version;
  function materials(m) {
    send(m.conn, { type: "materials", version, images: imageData });
  }
  function refresh() {
    if (phase === "closed") return;
    const people = [...members.values()].filter(
      (m) => m.name && (!m.gone || m.track),
    );
    $("roster").replaceChildren(
      ...people.map((m) => {
        const row = el("div", "roster-row"),
          person = el("div", "row-person"),
          detail = el("div");
        if (m.preview) person.append(m.preview);
        let state = !m.approved
          ? "Ber om å bli med"
          : ready(m)
            ? "Klar"
            : "Venter på kamera, mikrofon og bilder";
        if (m.track)
          state = m.track.interrupted
            ? "Spor avbrutt"
            : phase === "recording"
              ? "Tar opp"
              : "Avsluttet";
        detail.append(el("strong", "", m.name), el("small", "", state));
        person.append(detail);
        row.append(person);
        if (!m.approved && phase === "lobby") {
          const actions = el("div", "actions"),
            accept = el("button", "primary", "Slipp inn"),
            deny = el("button", "", "Avvis");
          accept.onclick = () => {
            m.approved = true;
            send(m.conn, { type: "welcome", title, resolution });
            materials(m);
            refresh();
          };
          deny.onclick = () => {
            send(m.conn, { type: "denied" });
            m.gone = true;
            refresh();
            setTimeout(() => m.conn.close(), 400);
          };
          actions.append(accept, deny);
          row.append(actions);
        } else if (m.approved && phase === "lobby") {
          const remove = el("button", "subtle", "Fjern");
          remove.onclick = () => {
            send(m.conn, {
              type: "denied",
              reason: "Læreren har fjernet deg fra rommet.",
            });
            lost(m);
            setTimeout(() => m.conn.close(), 400);
          };
          row.append(remove);
        }
        return row;
      }),
    );
    if (!people.length)
      $("roster").textContent =
        "Elevene dukker opp her når de skriver inn romkoden.";
    const group = approved();
    $("startSession").disabled =
      !online ||
      phase !== "lobby" ||
      loading ||
      !group.length ||
      !group.every(ready) ||
      people.some((m) => !m.approved);
    $("startSession").hidden = phase !== "lobby";
    $("instructionForm").hidden = phase !== "recording";
    $("stopSession").hidden = phase !== "recording";
    $("addPictures").disabled = phase !== "lobby" || loading;
  }
  function stopTrack(m, interrupted) {
    if (!m.track || m.stopped) return;
    m.stopped = true;
    m.track.end = Math.max(m.track.offset, seconds());
    m.track.interrupted = interrupted;
    if (m.recorder.state !== "inactive") m.recorder.stop();
  }
  function lost(m) {
    if (m.gone) return;
    m.gone = true;
    stopTrack(m, true);
    m.call?.close();
    if (m.preview) m.preview.srcObject = null;
    if (!m.track) members.delete(m.conn.peer);
    refresh();
    if (phase === "recording") {
      status(m.name + " ble frakoblet. De andre elevsporene fortsetter.");
      persist(saveMeta(session));
    }
  }
  peer.on("open", () => {
    online = true;
    $("roomCode").textContent = formatCode(code);
    $("copyRoom").disabled = false;
    status("Rommet er åpent. Del koden med elevene.");
    refresh();
  });
  peer.on("disconnected", () => {
    if (phase === "lobby") {
      online = false;
      status("Romtjenesten mistet forbindelsen. Prøver å koble til igjen.");
      refresh();
      if (!peer.destroyed) peer.reconnect();
    }
  });
  peer.on("connection", (conn) => {
    if (phase !== "lobby" || members.has(conn.peer)) {
      conn.on("open", () => {
        send(conn, {
          type: "denied",
          reason: "Rommet tar ikke imot nye elever nå.",
        });
        setTimeout(() => conn.close(), 400);
      });
      return;
    }
    const m = {
      conn,
      approved: false,
      name: "",
      selected: null,
      version: -1,
      gone: false,
    };
    members.set(conn.peer, m);
    conn.on("data", (msg) => {
      if (!msg || m.gone) return;
      if (
        msg.type === "join" &&
        !m.name &&
        phase === "lobby" &&
        typeof msg.name === "string"
      ) {
        m.name = msg.name.trim().slice(0, 60) || "Elev";
        refresh();
        return;
      }
      if (!m.approved) return;
      if (
        msg.type === "mark" &&
        phase === "recording" &&
        m.track &&
        !m.stopped
      ) {
        const mark = msg.mark;
        if (
          validMark(mark, session.images) &&
          m.track.drawings.length < maxMarks
        ) {
          const elapsed = seconds();
          mark.t = Math.max(
            m.track.drawings.at(-1)?.t || 0,
            Math.min(elapsed, mark.t + m.track.offset),
          );
          m.track.drawings.push(mark);
          for (const other of approved()) {
            if (other !== m)
              send(other.conn, { type: "board-mark", id: m.track.id, mark });
          }
          persist(saveMeta(session));
        }
      }
      if (msg.type === "materials-ready" && phase === "lobby") {
        m.version = msg.version;
        refresh();
      }
      if (
        msg.type === "picture" &&
        (msg.id === null || session.images.some((i) => i.id === msg.id))
      ) {
        if (m.selected === msg.id) return;
        m.selected = msg.id;
        if (phase === "recording" && m.track && !m.stopped) {
          m.track.history.push({ t: seconds(), image: msg.id });
          persist(saveMeta(session));
        }
      }
    });
    conn.on("close", () => lost(m));
    conn.on("error", () => lost(m));
  });
  peer.on("call", (call) => {
    const m = members.get(call.peer);
    if (phase !== "lobby" || !m?.approved || m.gone || m.call) {
      call.close();
      return;
    }
    m.call = call;
    call.on("stream", (stream) => {
      if (m.gone || phase !== "lobby") return;
      m.stream = stream;
      m.preview = el("video");
      m.preview.muted = true;
      m.preview.autoplay = true;
      m.preview.playsInline = true;
      m.preview.srcObject = stream;
      for (const t of stream.getTracks()) {
        t.addEventListener("unmute", refresh);
        t.addEventListener("mute", refresh);
        t.addEventListener("ended", () => lost(m), { once: true });
      }
      refresh();
    });
    call.on("close", () => lost(m));
    call.on("error", () => lost(m));
    call.answer();
  });
  $("hostTitle").textContent = title;
  $("roomCode").textContent = "Kobler til …";
  $("hostClock").textContent = "";
  $("copyRoom").disabled = true;
  $("hostImages").replaceChildren();
  $("copyRoom").onclick = () =>
    navigator.clipboard
      .writeText(linkFor(code))
      .then(() => status("Elevlenken med romkode er kopiert."))
      .catch(() => status(linkFor(code)));
  $("addPictures").onclick = () => $("pictures").click();
  $("pictures").onchange = async (e) => {
    const files = [...e.target.files];
    e.target.value = "";
    if (phase !== "lobby" || !files.length) return;
    loading = true;
    refresh();
    try {
      for (const file of files) {
        const image = await prepareImage(file),
          data = await image.blob.arrayBuffer();
        if (phase !== "lobby") return;
        session.images.push(image);
        imageData.push({ id: image.id, title: image.title, data });
        version++;
        const img = new Image(),
          url = URL.createObjectURL(image.blob);
        pictureUrls.push(url);
        img.src = url;
        img.alt = image.title;
        img.title = image.title;
        $("hostImages").append(img);
      }
    } catch (e) {
      status(e.message);
    } finally {
      loading = false;
      if (phase === "lobby") approved().forEach(materials);
      refresh();
    }
  };
  function record(m) {
    const frame = m.call?.metadata || {
      width: m.preview?.videoWidth,
      height: m.preview?.videoHeight,
    };
    const recorder = new MediaRecorder(m.stream, {
      ...options,
      videoBitsPerSecond: videoRate(resolution, frame),
    });
    const offset = seconds();
    const track = {
      id: crypto.randomUUID(),
      name: m.name,
      offset: offset < 0.01 ? 0 : offset,
      end: 0,
      interrupted: false,
      mime: recorder.mimeType,
      history: [{ t: 0, image: m.selected }],
      drawings: [],
      blob: null,
    };
    track.end = track.offset;
    const chunks = [];
    m.done = new Promise((resolve) => {
      recorder.onstop = () => {
        if (!m.stopped) {
          m.stopped = true;
          track.end = Math.max(track.offset, seconds());
          track.interrupted = true;
        }
        if (chunks.length) {
          track.mime = recorder.mimeType || chunks[0].type;
          track.blob = new Blob(chunks, { type: track.mime });
        }
        chunks.length = 0;
        refresh();
        resolve();
      };
    });
    recorder.ondataavailable = (e) => {
      if (!e.data.size) return;
      if (!track.mime) track.mime = e.data.type;
      const n = chunks.length;
      chunks.push(e.data);
      persist(
        saveChunk(
          session.id,
          track.id,
          n,
          e.data,
          m.stopped ? track.end : seconds(),
        ),
      );
    };
    recorder.onerror = () => {
      stopTrack(m, true);
      status("Opptaket fra " + m.name + " ble avbrutt.");
      refresh();
    };
    recorder.start(2000);
    m.recorder = recorder;
    m.track = track;
    session.people.push(track);
  }
  $("startSession").onclick = async () => {
    if ($("startSession").disabled) return;
    phase = "recording";
    started = performance.now();
    session.created = Date.now();
    session.active = true;
    refresh();
    for (const m of approved()) {
      try {
        record(m);
        send(m.conn, {
          type: "recording",
          group: session.id,
          epoch: session.created,
          offset: seconds(),
        });
      } catch {
        status("Kunne ikke starte opptaket fra " + m.name + ".");
        await finish();
        return;
      }
    }
    const group = approved();
    for (const m of group)
      send(m.conn, {
        type: "board-members",
        people: group
          .filter((other) => other !== m)
          .map((other) => ({ id: other.track.id, name: other.name })),
      });
    persist(saveMeta(session));
    timer = setInterval(() => {
      $("hostClock").textContent = clock(seconds());
    }, 250);
    status("Opptak pågår. Hold lærerrommet åpent til økten er avsluttet.");
    refresh();
  };
  function close() {
    phase = "closed";
    clearInterval(timer);
    for (const m of members.values()) {
      if (m.preview) m.preview.srcObject = null;
    }
    peer.destroy();
    for (const url of pictureUrls) URL.revokeObjectURL(url);
  }
  async function finish() {
    if (phase !== "recording") return;
    phase = "saving";
    clearInterval(timer);
    refresh();
    const recorded = [...members.values()].filter((m) => m.track);
    for (const m of recorded) stopTrack(m, !!m.track.interrupted);
    session.duration = Math.max(seconds(), ...recorded.map((m) => m.track.end));
    for (const m of approved()) send(m.conn, { type: "end" });
    status("Samler elevsporene …");
    await Promise.all(recorded.map((m) => m.done));
    await Promise.all([...writes]);
    session.active = false;
    if (session.people.length) {
      try {
        if (storageOK) await saveMeta(session);
        else {
          await storeImported(session);
          storageOK = true;
        }
      } catch {
        storageOK = false;
      }
    }
    close();
    if (session.people.length) onReview(session, storageOK);
    else {
      status("Ingen elevspor ble startet. Lukk rommet og prøv igjen.");
    }
  }
  $("instructionForm").onsubmit = (e) => {
    e.preventDefault();
    const text = $("instruction").value.trim();
    if (phase !== "recording" || !text) return;
    if (session.messages.length >= 250) {
      status("Beskjedloggen er full.");
      return;
    }
    const message = { t: seconds(), text };
    session.messages.push(message);
    for (const m of approved())
      send(m.conn, { type: "instruction", ...message });
    $("lastInstruction").textContent = text;
    $("instruction").value = "";
    persist(saveMeta(session));
  };
  $("stopSession").onclick = finish;
  refresh();
  return {
    busy: () => phase === "recording" || phase === "saving",
    close,
    finish,
  };
}
