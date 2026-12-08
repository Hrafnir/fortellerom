import { connectPeer, roomId, formatCode, send } from "./kafe-room.js";
import { el } from "./view.js";
import { cameraConstraints } from "./kafe-settings.js";
import { makeBoard } from "./kafe-board.js";
const $ = (id) => document.getElementById(id);
export function joinStudent(code, name, status) {
  let conn,
    call,
    stream,
    accepted = false,
    closed = false,
    finished = false,
    images = [],
    chosen = null,
    opening = false;
  let resolution = 360,
    started = 0;
  $("teacherBanner").hidden = true;
  const hint = (t) => ($("studentHelp").textContent = t);
  const board = makeBoard($("studentPicture"), $("boardTools"), {
    time: () => (performance.now() - started) / 1000,
    onMark: (mark) => send(conn, { type: "mark", mark }),
    status: hint,
  });
  const peer = connectPeer("fr-elev-" + crypto.randomUUID(), (t) => {
    if (!closed && !finished) status(t);
  });
  $("myName").textContent = name;
  $("studentTitle").textContent = "Rom " + formatCode(code);
  $("ready").hidden = true;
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
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    $("self").srcObject = null;
    $("self").hidden = true;
    $("ready").hidden = true;
    $("studentRecording").hidden = true;
  }
  function finish(message) {
    if (closed || finished) return;
    board.stop();
    finished = true;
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
  }
  function materials(msg) {
    if (!Array.isArray(msg.images)) return;
    const old = images;
    images = msg.images.map((i) => ({
      id: i.id,
      title: i.title,
      url: URL.createObjectURL(new Blob([i.data], { type: "image/jpeg" })),
    }));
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
        resolution = msg.resolution || 360;
        $("studentTitle").textContent = msg.title;
        $("ready").hidden = false;
        status("Du er inne i rommet.");
        hint(
          "Når du deler kamera og mikrofon, får læreren signalet ditt. Læreren starter opptaket for hele gruppen.",
        );
      }
      if (!accepted) return;
      if (msg.type === "materials") materials(msg);
      if (msg.type === "instruction") {
        $("teacherBanner").querySelector("p").textContent = msg.text;
        $("teacherBanner").hidden = false;
      }
      if (msg.type === "recording") {
        started = performance.now();
        board.start();
        $("studentRecording").hidden = false;
        status("Læreren tar opp samtalen.");
        hint(
          "Velg et oppgavebilde når du vil. Bildevalget følger elevsporet ditt.",
        );
      }
      if (msg.type === "end")
        finish("Læreren har avsluttet økten. Kamera og mikrofon er slått av.");
    });
    conn.on("close", () =>
      finish(
        "Forbindelsen til lærerrommet er lukket. Kamera og mikrofon er slått av.",
      ),
    );
    conn.on("error", () => finish("Forbindelsen til lærerrommet ble brutt."));
  });
  $("ready").onclick = async () => {
    if (opening || !accepted || finished) return;
    opening = true;
    $("ready").disabled = true;
    try {
      const incoming = await navigator.mediaDevices.getUserMedia(
        cameraConstraints(resolution),
      );
      if (closed || finished) {
        incoming.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = incoming;
      $("self").srcObject = stream;
      $("self").hidden = false;
      call = peer.call(roomId(code), stream);
      if (!call) throw Error("Kameraet kunne ikke kobles til rommet.");
      call.on("error", () => finish("Kameraoverføringen ble avbrutt."));
      call.on("close", () =>
        finish("Kameraoverføringen til lærerrommet er avsluttet."),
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
      clearTimeout(timeout);
      release();
      call?.close();
      peer.destroy();
      for (const i of images) URL.revokeObjectURL(i.url);
    },
  };
}
