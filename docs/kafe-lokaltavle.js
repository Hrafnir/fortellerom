import { maxMarks, validMark } from "./kafe-ink.js?v=kd30";

// Each of the three seats connects to earlier seats. A returned seat can rejoin
// without moving the other two peers or interrupting their recordings.
export function shareLocalBoard({
  group,
  key,
  name,
  images,
  time,
  update,
  status,
}) {
  let peer,
    stopped = false,
    retry;
  const peers = new Map(),
    marks = [],
    prefix = "fortellerom-tavle-" + group + "-";
  function display() {
    const visible = [...peers.values()].filter((p) => p.id);
    update(visible);
    status(
      visible.length
        ? "Tavlen deles med " + visible.map((p) => p.name).join(" og ") + "."
        : "Venter på andre som deler tavlen ved bordet.",
    );
  }
  function listen(conn) {
    if (
      ![0, 1, 2].some((n) => conn.peer === prefix + n) ||
      peers.has(conn.peer)
    ) {
      conn.close();
      return;
    }
    const entry = { conn, drawings: [] };
    peers.set(conn.peer, entry);
    const timeout = setTimeout(() => {
      if (!conn.open) {
        drop();
        conn.close();
      }
    }, 6500);
    function drop() {
      clearTimeout(timeout);
      if (peers.get(conn.peer) !== entry) return;
      peers.delete(conn.peer);
      if (!stopped) display();
    }
    conn.on("close", drop);
    conn.on("error", drop);
    conn.on("open", () => {
      clearTimeout(timeout);
      conn.send({ type: "snapshot", key, name, marks, clock: time() });
    });
    conn.on("data", (msg) => {
      if (
        stopped ||
        peers.get(conn.peer) !== entry ||
        !msg ||
        !Number.isFinite(msg.clock) ||
        msg.clock < 0
      )
        return;
      const received = time();
      if (msg.type === "snapshot" && !entry.id) {
        if (
          typeof msg.key !== "string" ||
          msg.key.length > 80 ||
          typeof msg.name !== "string" ||
          !msg.name.trim() ||
          !Array.isArray(msg.marks) ||
          msg.marks.length > maxMarks ||
          !msg.marks.every(
            (m, i) =>
              validMark(m, images) &&
              m.t <= msg.clock &&
              (!i || m.t >= msg.marks[i - 1].t),
          )
        )
          return;
        Object.assign(entry, {
          id: msg.key,
          name: msg.name.slice(0, 60),
          drawings: msg.marks.map((m) => ({
            ...m,
            t: m.t + received - msg.clock,
          })),
        });
      } else if (
        msg.type === "mark" &&
        entry.id &&
        entry.drawings.length < maxMarks &&
        validMark(msg.mark, images)
      ) {
        const t = Math.max(
          entry.drawings.at(-1)?.t ?? -Infinity,
          received + Math.min(0, msg.mark.t - msg.clock),
        );
        entry.drawings.push({ ...msg.mark, t });
      } else return;
      display();
    });
  }
  function openSeat(n) {
    const node = new window.Peer(prefix + n, { debug: 0 });
    peer = node;
    node.on("connection", (conn) => {
      if (stopped || peer !== node) conn.close();
      else listen(conn);
    });
    node.on("open", () => {
      if (stopped || node !== peer) return;
      const connect = () => {
        if (node.disconnected || node.destroyed) return;
        for (let i = 0; i < n; i++)
          if (!peers.has(prefix + i)) {
            const conn = node.connect(prefix + i, { reliable: true });
            if (conn) listen(conn);
          }
      };
      connect();
      retry = setInterval(connect, 4500);
      display();
    });
    node.on("error", (error) => {
      if (stopped || node !== peer || error.type === "peer-unavailable") return;
      if (error.type === "unavailable-id" && n < 2) {
        node.destroy();
        openSeat(n + 1);
        return;
      }
      status(
        error.type === "unavailable-id"
          ? "Alle tre plassene ved tavlen er opptatt."
          : "Tavledelingen fikk ikke kontakt. Slå delingen av og på for å prøve igjen.",
      );
    });
  }
  if (!window.Peer || !window.RTCPeerConnection)
    throw Error("Nettleseren støtter ikke deling av tavlen.");
  status("Kobler til gruppetavlen …");
  openSeat(0);
  return {
    mark(mark) {
      if (stopped || marks.length >= maxMarks) return;
      marks.push(mark);
      for (const { conn } of peers.values())
        if (conn.open) conn.send({ type: "mark", mark, clock: time() });
    },
    close() {
      stopped = true;
      clearInterval(retry);
      peer?.destroy();
      peers.clear();
      update([]);
    },
  };
}
