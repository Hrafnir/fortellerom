import { startCopy } from "./kafe-elevfil.js?v=kd33";
import { connectPeer, roomId, formatCode, send } from "./kafe-room.js";
import { el } from "./view.js";
import { cameraConstraints, recordingOptions } from "./kafe-settings.js";
import { validMark, maxMarks } from "./kafe-ink.js?v=kd33";
import { makeBoard } from "./kafe-board.js?v=kd33";
import { openFraming } from "./kafe-utsnitt.js?v=kd30";
const $ = (id) => document.getElementById(id);
export function joinStudent(code, name, status, copies) {
  let frame, copy, recorder, stopAt;
  let detached = false,
    roomOffset = 0;
  const classmates = new Map();
  $("endLocal").hidden = true;
  const time = () => copy.person.offset + (performance.now() - started) / 1000;
  let conn,
    call,
    stream,
    framing,
    accepted = false,
    closed = false,
    finished = false,
    images = [],
    chosen = null,
    opening = false;
  let resolution = 480,
    started = 0;
  $("teacherBanner").hidden = true;
  const hint = (t) => ($("studentHelp").textContent = t);
  const board = makeBoard($("studentPicture"), $("boardTools"), {
    time: () => (performance.now() - started) / 1000,
    onMark: (mark) => {
      send(conn, { type: "mark", mark });
      if (copy)
        copy.person.drawings.push({ ...mark, t: mark.t + copy.person.offset });
    },
    status: hint,
  });
  const peer = connectPeer("fr-elev-" + crypto.randomUUID(), (t) => {
    if (!closed && !finished) status(t);
  });
  $("myName").textContent = name;
  $("studentTitle").textContent = "Rom " + formatCode(code);
  $("ready").hidden = true;
  $("ready").textContent = "Klargjør kamera og mikrofon";
  $("ready").disabled = false;
  $("studentRecording").hidden = true;
  $("self").hidden = true;
  $("choices").replaceChildren();
  hint(
    "Når læreren slipper deg inn, kan du dele kamera og mikrofon med lærerrommet.",
  );
  const timeout = setTimeout(() => {
    if (!conn?.open && !closed)
      status(
        "Rommet svarer ikke. Sjekk koden og om dette nettet tillater WebRTC.",
      );
  }, 18000);
  function release() {
    framing?.close();
    framing = null;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    $("self").srcObject = null;
    $("self").hidden = true;
    $("ready").hidden = true;
    $("studentRecording").hidden = true;
  }
  function disconnected(message) {
    if (finished || closed || detached) return;
    if (recorder?.state !== "recording") {
      finish(message);
      return;
    }
    detached = true;
    status(
      "Kontakten med lærerrommet er brutt. Opptaket fortsetter på maskinen din.",
    );
    hint(
      "Fortsett samtalen. Avslutt her når dere er ferdige, og gi elevfilen til læreren.",
    );
    $("endLocal").hidden = false;
    $("endLocal").onclick = () =>
      finish("Det lokale opptaket er avsluttet.", false);
  }
  function endCopy(interrupted) {
    if (recorder?.state !== "recording") return;
    stopAt = time();
    copy.person.interrupted = interrupted;
    recorder.stop();
  }
  function finish(message, interrupted = true) {
    if (closed || finished) return;
    board.stop();
    finished = true;
    $("endLocal").hidden = true;
    endCopy(interrupted);
    release();
    status(message);
    hint("Du kan forlate rommet.");
    clearTimeout(timeout);
    call?.close();
    peer.destroy();
  }
  function choose(id, notify = true) {
    chosen = id;
    const image = images.find((i) => i.id === id);
    board.setImage(id, image?.url);
    for (const b of $("choices").children)
      b.setAttribute("aria-pressed", String((b.dataset.id || null) === id));
    if (notify) send(conn, { type: "picture", id });
    if (recorder?.state === "recording")
      copy.person.history.push({ t: time(), image: id });
  }
  function materials(msg) {
    if (!Array.isArray(msg.images)) return;
    const old = images;
    images = msg.images.map((i) => {
      const blob = new Blob([i.data], { type: "image/jpeg" });
      return { id: i.id, title: i.title, blob, url: URL.createObjectURL(blob) };
    });
    const options = [{ id: "", title: "Blank tavle" }, ...images];
    $("choices").replaceChildren(
      ...options.map((i) => {
        const b = el("button", "", i.title);
        b.dataset.id = i.id;
        if (i.url) {
          const img = new Image();
          img.src = i.url;
          img.alt = "";
          b.prepend(img);
        }
        b.onclick = () => {
          if (!finished) choose(i.id || null);
        };
        return b;
      }),
    );
    choose(
      images.some((i) => i.id === chosen)
        ? chosen
        : old.length
          ? null
          : images[0]?.id || null,
    );
    for (const i of old) URL.revokeObjectURL(i.url);
    send(conn, { type: "materials-ready", version: msg.version });
  }
  peer.on("open", () => {
    if (closed) return;
    conn = peer.connect(roomId(code), { reliable: true });
    conn.on("open", () => {
      clearTimeout(timeout);
      send(conn, { type: "join", name });
      status("Venter på at læreren slipper deg inn.");
    });
    conn.on("data", (msg) => {
      if (closed || finished || !msg) return;
      if (msg.type === "denied") {
        finish(msg.reason || "Læreren åpnet ikke rommet for deg.");
        return;
      }
      if (msg.type === "welcome") {
        accepted = true;
        resolution = msg.resolution || 480;
        $("studentTitle").textContent = msg.title;
        $("ready").hidden = false;
        status("Du er inne i rommet.");
        hint(
          "Når du deler kamera og mikrofon, får læreren signalet ditt. Læreren starter opptaket for hele gruppen.",
        );
      }
      if (!accepted) return;
      if (msg.type === "materials") materials(msg);
      if (msg.type === "board-members" && Array.isArray(msg.people)) {
        for (const p of msg.people)
          if (
            p &&
            typeof p.id === "string" &&
            typeof p.name === "string" &&
            !classmates.has(p.id)
          )
            classmates.set(p.id, { id: p.id, name: p.name, drawings: [] });
        board.setPeers([...classmates.values()]);
      }
      if (msg.type === "board-mark") {
        const p = classmates.get(msg.id);
        if (p && p.drawings.length < maxMarks && validMark(msg.mark, images)) {
          p.drawings.push({
            ...msg.mark,
            t: Math.max(0, p.drawings.at(-1)?.t || 0, msg.mark.t - roomOffset),
          });
          board.setPeers([...classmates.values()]);
        }
      }
      if (msg.type === "instruction") {
        $("teacherBanner").querySelector("p").textContent = msg.text;
        if (copy && recorder?.state === "recording")
          copy.session.messages.push({
            t: Number.isFinite(msg.t) ? msg.t : time(),
            text: msg.text,
          });
        $("teacherBanner").hidden = false;
      }
      if (msg.type === "recording" && !copy) {
        started = performance.now();
        roomOffset = msg.offset || 0;
        try {
          copy = startCopy({
            title: $("studentTitle").textContent,
            group: msg.group || code,
            created: msg.epoch || Date.now(),
            offset: msg.offset || 0,
            name,
            images: images.map(({ id, title, blob }) => ({ id, title, blob })),
            selected: chosen,
            library: copies,
          });
          recorder.ondataavailable = (e) =>
            copy.append(e.data, stopAt ?? time(), recorder.mimeType);
          recorder.onstop = () =>
            copy.finish(stopAt ?? time(), copy.person.interrupted);
          recorder.onerror = () => endCopy(true);
          recorder.start(2000);
        } catch {
          copies.warn(
            "Den lokale opptakeren kunne ikke starte. Gi beskjed til læreren.",
          );
        }
        board.start();
        $("studentRecording").hidden = false;
        status("Læreren tar opp samtalen.");
        hint(
          "Dere ser hverandres tavlebidrag når dere har samme bilde åpent. Velg hvilke elever du vil se under tavlen.",
        );
      }
      if (msg.type === "end")
        finish(
          "Læreren har avsluttet økten. Kamera og mikrofon er slått av.",
          false,
        );
    });
    conn.on("close", () =>
      disconnected(
        "Forbindelsen til lærerrommet er lukket. Kamera og mikrofon er slått av.",
      ),
    );
    conn.on("error", () =>
      disconnected("Forbindelsen til lærerrommet ble brutt."),
    );
  });
  $("ready").onclick = async () => {
    if (opening || !accepted || finished) return;
    opening = true;
    $("ready").disabled = true;
    try {
      if (!framing) {
        const incoming = await navigator.mediaDevices.getUserMedia(
          cameraConstraints(resolution),
        );
        if (closed || finished) {
          incoming.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = incoming;
        const editor = await openFraming($("self"), stream);
        if (closed || finished) {
          editor.close();
          return;
        }
        framing = editor;
        $("ready").textContent = "Del utsnitt og mikrofon";
        $("ready").disabled = false;
        hint("Velg format og plasser rammen før du deler med læreren.");
        return;
      }
      frame = framing.commit();
      recorder = new MediaRecorder(
        frame.stream,
        recordingOptions(resolution, "auto", frame),
      );
      call = peer.call(roomId(code), frame.stream, {
        metadata: { width: frame.width, height: frame.height },
      });
      if (!call) throw Error("Kameraet kunne ikke kobles til rommet.");
      call.on("error", () => disconnected("Kameraoverføringen ble avbrutt."));
      call.on("close", () =>
        disconnected("Kameraoverføringen til lærerrommet er avsluttet."),
      );
      for (const t of stream.getTracks())
        t.addEventListener(
          "ended",
          () => finish("Kameraet eller mikrofonen ble frakoblet."),
          { once: true },
        );
      $("ready").hidden = true;
      hint(
        "Kamera og mikrofon deles med læreren. Vent på felles opptaksstart.",
      );
    } catch {
      release();
      if (!closed && !finished) {
        $("ready").hidden = false;
        $("ready").disabled = false;
        $("ready").textContent = "Klargjør kamera og mikrofon";
        hint(
          "Kunne ikke åpne kamera og mikrofon. Sjekk tilgangen i nettleseren og prøv igjen.",
        );
      }
    } finally {
      opening = false;
    }
  };
  return {
    busy: () => !!stream,
    close: () => {
      closed = true;
      board.stop();
      endCopy(true);
      clearTimeout(timeout);
      release();
      call?.close();
      peer.destroy();
      for (const i of images) URL.revokeObjectURL(i.url);
    },
  };
}
