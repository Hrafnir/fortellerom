import { deskSummary, receiptTag } from "./kafe-status.js?v=kd30";
import { lookupTable, PUBLIC_KEY, REALTIME_URL } from "./kafe-sky.js?v=sky3";
import { roomKeys, seal, unseal } from "./kafe-skyrom.js?v=kd50";

// The seating plan is available before anyone joins. Without a plan use only
// current reports, not the history of every recording attempt at this table.
export function deskNames(table, live = []) {
  const clean = names => names.filter(name => typeof name === "string" && name.trim())
    .map(name => name.trim()).join("\n");
  const assigned = Array.isArray(table.names) && clean(table.names);
  return assigned || clean(live.map(p => p.name).filter(name => name?.length <= 60));
}

export function drawDeskNames(table, live) {
  const text = document.getElementById("showDeskNames").checked ? deskNames(table, live) : "";
  const desk = document.getElementById("deskTile" + table.number)?.querySelector(".desk-names");
  const screen = document.getElementById("screenNames" + table.number);
  for (const field of [desk, screen])
    if (field && field.textContent !== text) field.textContent = text;
}

// This status is advisory and short-lived. Only the server manifest can
// confirm an upload or enable a teacher's receipt and deletion controls.
export function deskStatus(table, reports) {
  if (!reports.length) return "Ingen fersk status";
  const active = reports.filter(r => r.phase === "recording").length;
  const finished = reports.filter(r => r.phase === "stopped").length;
  const waiting = reports.filter(r => r.phase === "waiting");
  const sizes = new Set(reports.map(r => r.count));
  const expected = sizes.size === 1 ? reports[0].count : table.count;
  const parts = [reports.length + (expected ? " av " + expected : "") + " tilkoblet"];
  if (waiting.length) {
    const ready = waiting.filter(r => r.ready).length;
    parts.push(ready + (ready === 1 ? " klar" : " klare"));
  }
  if (active) parts.push(active + " tar opp");
  if (finished) parts.push(finished + " avsluttet");
  if (table.taskRevision) parts.push(reports.filter(r => r.revision === table.taskRevision).length +
    " av " + reports.length + " har hentet oppgaven");
  return parts.join(" · ");
}

function valid(r) {
  return r && typeof r.id === "string" && r.id.length <= 100 &&
    typeof r.ready === "boolean" && Number.isFinite(r.at) &&
    ["waiting", "recording", "stopped"].includes(r.phase) &&
    [1, 2, 3, 4].includes(r.count) &&
    (r.revision === null || typeof r.revision === "string");
}

// One connection for all tables. We don't claim a seat or a host lease.
export function monitorClass(set, label) {
  const topics = new Map(), tables = set.tables;
  const url = new URL(REALTIME_URL);
  url.searchParams.set("apikey", PUBLIC_KEY);
  url.searchParams.set("vsn", "1.0.0");
  let closed = false, socket, retry, heartbeat, ref = 0, lastReply;
  const line = t => document.getElementById("liveBoard" + t.number);
  const known = new Map(),
    receipts = new Map(),
    sizes = new Map();
  let version = 0;
  async function delivered(event) {
    const data = event.detail,
      rev = ++version;
    const files = await Promise.all(
      (data.files || []).map(async (f) => ({ number: f.number, tag: await receiptTag(f.id) })),
    );
    if (closed || rev !== version) return;
    receipts.clear();
    if (data.files)
      for (const t of tables) {
        const parts = (data.unfinished || []).filter((f) => f.number === t.number);
        receipts.set(t.number, {
          tags: files.filter((f) => f.number === t.number).map((f) => f.tag),
          stalled: parts.some((f) => !f.active),
          uploading: parts.some((f) => f.active),
        });
      }
    draw();
  }
  const tableRoot = document.getElementById("conversationCodes");
  const names = document.getElementById("showDeskNames");
  names.addEventListener("change", draw);
  tableRoot.addEventListener("classreceipts", delivered);
  if (tableRoot.lastManifest) delivered({ detail: tableRoot.lastManifest });
  // The teacher can suggest the number present. Only the students can
  // accept the number using the normal room controls and confirm readiness.
  function offer(row, room, n) {
    let button = row.querySelector(".suggest-count");
    if (!n || !room?.joined) {
      button?.remove();
      return;
    }
    if (button?.dataset.count === String(n)) return;
    button?.remove();
    button = document.createElement("button");
    button.type = "button";
    button.className = "suggest-count";
    button.dataset.count = String(n);
    const title = "Foreslå " + n + (n === 1 ? " elev" : " elever");
    button.textContent = title;
    button.onclick = async () => {
      button.disabled = true;
      try {
        const data = new TextEncoder().encode(
          JSON.stringify({ type: "suggest", count: n, at: Date.now() }),
        );
        const box = await seal(room.key, data);
        if (closed || !button.isConnected) return;
        if (!room.joined || socket?.readyState !== 1) throw Error();
        socket.send(
          JSON.stringify({
            topic: room.topic,
            event: "broadcast",
            ref: String(++ref),
            payload: { type: "broadcast", event: "seat-suggestion", payload: { box } },
          }),
        );
        button.textContent = "Sendt · Vent på elevene";
        setTimeout(() => {
          button.disabled = false;
          button.textContent = title;
        }, 10000);
      } catch {
        button.textContent = "Prøv igjen";
        button.disabled = false;
      }
    };
    row.querySelector(".desk-advice").after(button);
  }
  function draw() {
    const now = performance.now();
    let subscribed = 0,
      reporting = 0;
    for (const room of topics.values()) {
      for (const [id, report] of room.reports) if (now - report.seen > 18000) room.reports.delete(id);
      if (room.joined) subscribed++;
      reporting += room.reports.size;
      const box = line(room.table);
      if (!box) continue;
      box.textContent = room.joined
        ? deskStatus(room.table, [...room.reports.values()])
        : "Venter på tilkobling";
      box.classList.toggle("reporting", room.joined && room.reports.size > 0);
    }
    let issues = 0;
    const marked = [];
    for (const t of tables) {
      const row = document.getElementById("deskTile" + t.number);
      if (!row) continue;
      const room = [...topics.values()].find((r) => r.table === t);
      const live = [...(room?.reports.values() || [])];
      drawDeskNames(t, live);
      if (!known.has(t.number)) known.set(t.number, new Map());
      const roster = known.get(t.number);
      for (const r of live)
        if (
          typeof r.name === "string" &&
          r.name.length <= 60 &&
          (roster.size < 32 || roster.has(r.id))
        ) {
          const tag = typeof r.tag === "string" && /^[a-f0-9]{32}$/.test(r.tag) ? r.tag : null;
          roster.set(r.id, { id: r.id, name: r.name, tag, phase: r.phase, failed: r.failed === true });
        }
      if (live.length && live.every((r) => r.count === live[0].count))
        sizes.set(t.number, live[0].count);
      const effective = { ...t, count: sizes.get(t.number) ?? t.count };
      const { base, issue, advice, missing } = deskSummary(
        effective,
        live,
        roster,
        receipts.get(t.number),
      );
      offer(row, room, issue === "Sjekk fravær" ? live.length : 0);
      const status = row.querySelector(".desk-status");
      status.textContent = issue || base;
      const slots = row.querySelector(".table-delivery [data-initial]");
      if (slots && effective.count) {
        const planned = t.count || effective.count;
        slots.textContent = " · " + planned + (planned === 1 ? " plass" : " plasser") +
          (live.length && planned !== effective.count ? " · " + effective.count + " valgt ved bordet" : "");
      }
      row.classList.toggle("attention3", !!issue);
      if (issue) {
        issues++;
        marked.push(row);
      }
      const missingText = missing.length && names.checked ? "Uten bekreftet levering · " + missing.join(", ") : "";
      row.querySelector(".desk-advice").textContent = [advice, missingText].filter(Boolean).join(" ");
      row.querySelector(".desk-people").textContent = !names.checked ? "" : [...roster.values()]
        .map((p) => {
          const ok = p.tag && receipts.get(t.number)?.tags.includes(p.tag);
          return (
            p.name +
            (ok
              ? " ✓ levert"
              : live.some((l) => l.id === p.id)
                ? " · ved bordet"
                : " · ingen fersk status")
          );
        })
        .join(" / ");
    }
    const jump = document.getElementById("deskIssues");
    jump.hidden = !issues;
    jump.textContent = issues + " bord trenger deg →";
    jump.onclick = () => {
      const row = marked.find((r) => !r.open) || marked[0];
      row.open = true;
      row.querySelector("summary").focus();
    };
    label.textContent =
      subscribed +
      " av " +
      tables.length +
      " bord overvåkes · " +
      reporting +
      (reporting === 1 ? " elevmaskin" : " elevmaskiner") +
      " med fersk status. Se «Innleveringer» for bekreftede opptak.";
  }
  const tick = setInterval(draw, 2000);
  for (const t of tables) {
    line(t).hidden = false;
    line(t).textContent = "Henter status …";
  }
  function reconnect() {
    if (closed || retry) return;
    clearInterval(heartbeat);
    for (const room of topics.values()) {
      room.joined = false;
      room.reports.clear();
    }
    if (socket) {
      socket.onclose = socket.onerror = socket.onmessage = socket.onopen = null;
      socket.close();
    }
    retry = setTimeout(() => { retry = null; connect(); }, 9000);
    draw();
  }
  async function connect() {
    const known = new Set([...topics.values()].map(r => r.table));
    const missing = tables.filter(t => !known.has(t));
    await Promise.allSettled(missing.map(async table => {
      const room = await lookupTable(table.code);
      const keys = await roomKeys(room.roomSecret);
      if (closed) return;
      topics.set(keys.topic, { ...keys, table, reports: new Map() });
    }));
    if (closed) return;
    if (!topics.size) return reconnect();
    try { socket = new WebSocket(url.href); } catch { return reconnect(); }
    const ws = socket;
    const send = (topic, event, payload) => {
      const id = String(++ref);
      ws.send(JSON.stringify({ topic, event, payload, ref: id, join_ref: event === "phx_join" ? id : null }));
    };
    lastReply = performance.now();
    heartbeat = setInterval(() => {
      if (performance.now() - lastReply > 34000 || topics.size < tables.length ||
          [...topics.values()].some(r => !r.joined)) return reconnect();
      if (ws.readyState === 1) send("phoenix", "heartbeat", {});
    }, 15000);
    ws.onopen = () => {
      for (const topic of topics.keys()) send(topic, "phx_join", { config: {
        broadcast: { ack: false, self: false }, presence: { enabled: false }, private: false,
      } });
    };
    ws.onclose = ws.onerror = reconnect;
    ws.onmessage = async ({ data }) => {
      if (typeof data !== "string" || data.length > 3000) return;
      try {
        const { topic, event, payload } = JSON.parse(data);
        if (event === "phx_reply" && topic === "phoenix") { lastReply = performance.now(); return; }
        const room = topics.get(topic);
        if (!room) return;
        if (event === "phx_error" || event === "phx_close" || payload?.status === "error") return reconnect();
        if (event === "phx_reply" && payload?.status === "ok") {
          room.joined = true;
          draw();
        }
        if (event !== "broadcast" || payload?.event !== "desk-status") return;
        const packet = await unseal(room.key, payload.payload.box);
        if (closed || socket !== ws || !valid(packet) ||
            (room.reports.get(packet.id)?.at ?? -1) >= packet.at ||
            (!room.reports.has(packet.id) && room.reports.size >= 8)) return;
        room.reports.set(packet.id, { ...packet, seen: performance.now() });
        draw();
      } catch { /* Ignore malformed or unrelated frames. */ }
    };
  }
  draw();
  connect();
  return () => {
    closed = true;
    clearTimeout(retry);
    clearInterval(tick);
    clearInterval(heartbeat);
    if (socket) {
      socket.onclose = socket.onerror = socket.onmessage = socket.onopen = null;
      socket.close();
    }
    tableRoot.removeEventListener("classreceipts",delivered);
    names.removeEventListener("change", draw);
    for (const slots of tableRoot.querySelectorAll(".table-delivery [data-initial]")) {
      const n = Number(slots.dataset.initial);
      slots.textContent = n ? " · " + n + (n === 1 ? " plass" : " plasser") : "";
    }
    tableRoot.querySelectorAll(".suggest-count").forEach(button => button.remove());
    topics.clear();
  };
}
