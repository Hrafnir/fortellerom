// Supabase Realtime protocol v1. Only opaque topic IDs and authenticated
// ciphertext pass through the broadcast service, including picture chunks.
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const reconnectMessage = "Mistet kontakten med Supabase. Prøver igjen.";
const joinMessage = "Fikk ikke kontakt med Supabase. Prøver igjen.";
const maxFrame = 240 * 1024;

function toBase64(bytes) {
  let s = "";
  for (let start = 0; start < bytes.length; start += 8192)
    s += String.fromCharCode(...bytes.subarray(start, start + 8192));
  return btoa(s);
}

export async function roomKeys(secret) {
  if (!/^[a-f0-9]{64}$/i.test(secret)) throw Error("Ugyldig bordnøkkel.");
  const derive = (purpose) =>
    crypto.subtle.digest(
      "SHA-256",
      encoder.encode("kafe-v1/" + purpose + "/" + secret),
    );
  const [topicBytes, keyBytes] = await Promise.all([
    derive("topic"),
    derive("key"),
  ]);
  const topic =
    "realtime:kafe-" +
    Array.from(new Uint8Array(topicBytes), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
  return { topic, key };
}

export async function seal(key, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data);
  const result = new Uint8Array(iv.length + bytes.byteLength);
  result.set(iv);
  result.set(new Uint8Array(bytes), iv.length);
  return toBase64(result);
}

export async function unseal(key, box) {
  const bytes = Uint8Array.from(atob(box), (c) => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes.subarray(0, 12) },
    key,
    bytes.subarray(12),
  );
  return JSON.parse(decoder.decode(plain));
}

export function createCloudTransport(
  handlers,
  { cloudRoom, claimHost, realtimeUrl, publicKey, getStatus, suggestCount, Socket = WebSocket },
) {
  const { id, onOpen, onLink, onDrop, onPacket, onBoard, onOffline } = handlers;
  const seen = new Map();
  // A connection has its own sequence. A previously unseen, delayed frame
  // from the old tab must not replace a newer connection for the same seat.
  const latest = new Map();
  const url = new URL(realtimeUrl);
  url.searchParams.set("apikey", publicKey);
  url.searchParams.set("vsn", "1.0.0");
  let keys,
    active,
    closed = false,
    retryTimer,
    attempts = 0;
  const now = () => performance.now();

  function disconnect() {
    clearTimeout(retryTimer);
    const s = active;
    active = null;
    if (!s) return;
    clearTimeout(s.joinTimer);
    clearTimeout(s.renewTimer);
    clearTimeout(s.flushTimer);
    clearInterval(s.tick);
    s.ws.onclose = s.ws.onmessage = s.ws.onerror = s.ws.onopen = null;
    s.ws.close();
  }
  function retry(text = reconnectMessage, issue = "signaling") {
    if (closed) return;
    disconnect();
    onOffline(text, issue);
    retryTimer = setTimeout(
      connect,
      // Allow the 12 s lease to expire and a surviving member to claim it.
      issue === "handover" ? 30000 : Math.min(12000, 1200 * 2 ** attempts++) + Math.random() * 500,
    );
  }
  function electionError(s, error) {
    if (s !== active) return;
    if ([401, 403, 404, 410].includes(error?.status)) {
      disconnect();
      onOffline(
        "Bordet er stengt eller ikke lenger tilgjengelig. Sjekk med læreren.",
        "room",
      );
    } else retry(s.host ? reconnectMessage : joinMessage);
  }
  function push(s, event, payload, topic = keys.topic) {
    s.ws.send(
      JSON.stringify({
        topic,
        event,
        payload,
        ref: String(++s.ref),
        join_ref: topic === "phoenix" ? null : "1",
      }),
    );
  }

  // A board read returns eight 12 KiB chunks. Pack them into one frame so
  // simultaneous joins don't consume eight separate broadcasts per image window.
  function flush(s) {
    clearTimeout(s.flushTimer);
    s.flushTimer = null;
    if (s !== active || !s.queue.length) return;
    const plain = encoder.encode(
      JSON.stringify({
        from: id,
        host: s.host,
        connection: s.connection,
        opened: s.opened,
        seq: ++s.seq,
        messages: s.queue,
      }),
    );
    s.queue = [];
    s.size = 0;
    s.writes = s.writes
      .then(async () => {
        if (s !== active) return;
        const box = await seal(keys.key, plain);
        if (s === active)
          push(s, "broadcast", {
            type: "broadcast",
            event: "board",
            payload: { box },
          });
      })
      .catch(() => {
        if (s === active) retry();
      });
  }
  function queue(to, kind, data) {
    const s = active;
    if (!s?.host || s.ws.readyState !== 1) return false;
    // The room mutates the roster in place after sending it.
    const item = JSON.stringify({ to, kind, data });
    const size = encoder.encode(item).length;
    if (size > 148 * 1024) return false;
    if (s.size + size > 148 * 1024 || s.queue.length >= 128) flush(s);
    s.queue.push(JSON.parse(item));
    s.size += size;
    s.flushTimer ??= setTimeout(() => flush(s), 4);
    return true;
  }

  function receive(s, frame) {
    const { from, host, connection, opened, seq, messages } = frame || {};
    if (
      host !== s.host ||
      from === id ||
      typeof from !== "string" ||
      from.length > 80 ||
      typeof connection !== "string" ||
      connection.length !== 36 ||
      !Number.isSafeInteger(seq) ||
      seq <= (seen.get(connection) || 0) ||
      !Array.isArray(messages) ||
      messages.length > 128
    )
      return;
    // Compare only clocks from the same browser. Older clients omit opened.
    const prior = latest.get(from);
    if (Number.isSafeInteger(opened)) {
      if (prior && prior.opened > opened) return;
      if (prior?.connection !== connection) {
        if (prior) seen.set(prior.connection, Number.MAX_SAFE_INTEGER);
        if (latest.size > 256) latest.delete(latest.keys().next().value);
        latest.set(from, { opened, connection });
      }
    }
    if (seen.size > 256) seen.delete(seen.keys().next().value);
    seen.set(connection, seq);
    const peer = s.peers.get(from);
    if (peer?.connection === connection) peer.seen = now();
    for (const msg of messages) {
      if (s !== active || !msg || (msg.to !== id && msg.to !== "*")) continue;
      if (msg.kind === "board") {
        if (id === host && s.peers.get(from)?.connection !== connection)
          continue;
        if (from === host && s.hostConnection !== connection) continue;
        onBoard(from, msg.data);
      } else if (
        msg.kind === "left" &&
        id === host &&
        peer?.connection === connection
      ) {
        s.peers.delete(from);
        onDrop(from);
      } else if (
        msg.kind === "online" &&
        from === host &&
        s.hostConnection !== connection
      ) {
        // The host rejoined while others still hold a live WebSocket.
        s.hostSeen = now();
        if (s.hostConnection) {
          seen.set(s.hostConnection, Number.MAX_SAFE_INTEGER);
          onOpen(false);
        }
        s.hostConnection = connection;
        onLink("0");
      } else if (msg.kind === "room" && msg.to === id && msg.data?.kind) {
        if (id === host) {
          if (msg.data.kind === "hello") {
            if (msg.data.id !== from) continue;
            const previous = s.peers.get(from);
            if (previous && previous.connection !== connection) {
              seen.set(previous.connection, Number.MAX_SAFE_INTEGER);
              onDrop(from);
            }
            s.peers.set(from, { connection, seen: now() });
          }
          if (s.peers.get(from)?.connection === connection)
            onPacket(from, msg.data);
        } else if (from === host) {
          if (s.hostConnection && s.hostConnection !== connection) continue;
          // A roster or pong addressed to us confirms our seat. Broadcasts
          // destined for the other guest shouldn't mask a dropped connection.
          s.hostSeen = now();
          s.hostConnection = connection;
          onPacket("0", msg.data);
        }
      }
    }
  }

  // Only the coordinator renews the lease. A guest requests a new election
  // on reconnect if the coordinator stops responding to the room's pings.
  async function elect(s) {
    const requested = now();
    const { host, leaseMs, count } = await claimHost(cloudRoom, id);
    if (s !== active) return;
    if (!host || !Number.isFinite(leaseMs) || (s.host && host !== id))
      return retry();
    if (!s.host) {
      clearTimeout(s.joinTimer);
      attempts = 0;
      s.host = host;
      s.hostSeen = now();
      onOpen(host === id);
      if (host === id) queue("*", "online");
      else {
        onLink("0");
        // pagehide cannot wait for asynchronous encryption. Prepare a final
        // packet now so a pupil who refreshes can immediately reclaim a seat.
        s.departure = await seal(
          keys.key,
          encoder.encode(
            JSON.stringify({
              from: id,
              host,
              connection: s.connection,
              opened: s.opened,
              seq: Number.MAX_SAFE_INTEGER,
              messages: [{ to: host, kind: "left" }],
            }),
          ),
        );
      }
    }
    if (host === id) {
      // The lease response comes from the server. A broadcast suggestion
      // from a participant still requires a pupil to confirm it.
      handlers.onRegisteredCount?.(count, cloudRoom.count);
      s.renewBy = requested + leaseMs;
      s.renewTimer = setTimeout(
        () => {
          elect(s).catch((error) => electionError(s, error));
        },
        Math.min(5000, leaseMs / 2),
      );
    }
  }
  function tick(s) {
    if (s !== active) return;
    const t = now();
    if (t - s.alive > 33000) return retry();
    if (t - s.beat >= 18000) {
      s.beat = t;
      push(s, "heartbeat", {}, "phoenix");
    }
    if (!s.host) return;
    // Observers never participate in roll call. Only send a small status
    // snapshot, with no recordings, roster, assessment or delivery credentials.
    if (getStatus && !s.reporting && !s.ws.bufferedAmount) {
      s.reporting = true;
      report(s, t).catch(() => {}).finally(() => { s.reporting = false; });
    }
    if (id === s.host) {
      if (t > s.renewBy) return retry();
      for (const [from, peer] of s.peers) {
        if (t - peer.seen > 14000) {
          seen.set(peer.connection, Number.MAX_SAFE_INTEGER);
          s.peers.delete(from);
          onDrop(from);
        }
      }
    } else if (t - s.hostSeen > 14000) retry();
  }

  async function report(s, t) {
    const snapshot = getStatus();
    const state = JSON.stringify(snapshot);
    if (state === s.lastStatus && t - s.reportAt < 5000) return;
    const data = { ...snapshot, id, at: Date.now() };
    const box = await seal(keys.key, encoder.encode(JSON.stringify(data)));
    if (s === active && s.ws.readyState === 1 && !s.ws.bufferedAmount) {
      push(s, "broadcast", { type: "broadcast", event: "desk-status", payload: { box } });
      s.lastStatus = state;
      s.reportAt = t;
    }
  }

  function connect() {
    if (closed) return;
    disconnect();
    let ws;
    try {
      ws = new Socket(url.href);
    } catch {
      retry(joinMessage);
      return;
    }
    const s = (active = {
      ws,
      connection: crypto.randomUUID(),
      opened: Date.now(),
      peers: new Map(),
      ref: 0,
      seq: 0,
      queue: [],
      size: 0,
      beat: now(),
      alive: now(),
      writes: Promise.resolve(),
      reads: Promise.resolve(),
    });
    s.joinTimer = setTimeout(() => retry(joinMessage), 15000);
    s.tick = setInterval(() => tick(s), 1000);
    ws.onopen = () => {
      push(s, "phx_join", {
        config: {
          broadcast: { ack: false, self: false },
          presence: { enabled: false },
          private: false,
        },
      });
    };
    ws.onclose = ws.onerror = () =>
      retry(s.host ? reconnectMessage : joinMessage);
    ws.onmessage = ({ data }) => {
      if (s !== active || typeof data !== "string" || data.length > maxFrame)
        return;
      let reply;
      try {
        reply = JSON.parse(data);
      } catch {
        return;
      }
      if (reply?.topic === "phoenix" && reply.event === "phx_reply") {
        s.alive = now();
        return;
      }
      if (reply?.topic !== keys.topic) return;
      const { event, ref, payload } = reply;
      if (
        event === "phx_error" ||
        event === "phx_close" ||
        payload?.status === "error"
      )
        return retry(joinMessage);
      if (event === "phx_reply" && ref === "1" && payload?.status === "ok") {
        s.reads = elect(s).catch((error) => electionError(s, error));
      } else if (event === "broadcast" && payload?.event === "seat-suggestion" && suggestCount) {
        // Anyone with this table's room key can send a hint. It is never
        // an instruction to change the roster, vote, or start recording.
        const box = payload.payload?.box;
        if (typeof box !== "string" || box.length > 512) return;
        unseal(keys.key, box).then(packet => {
          if (s === active && packet?.type === "suggest" && [1, 2, 3].includes(packet.count) &&
              Number.isFinite(packet.at) && Math.abs(Date.now() - packet.at) < 60000)
            suggestCount(packet.count);
        }).catch(() => {});
      } else if (event === "broadcast" && payload?.event === "board") {
        const box = payload.payload?.box;
        if (typeof box !== "string") return;
        // Preserve frame order across async decryption and the initial election.
        s.reads = s.reads
          .then(async () => {
            if (s !== active) return;
            let frame;
            try {
              frame = await unseal(keys.key, box);
            } catch {
              return;
            }
            if (s === active) receive(s, frame);
          })
          .catch(() => {
            if (s === active) retry();
          });
      }
    };
  }
  roomKeys(cloudRoom.roomSecret)
    .then((result) => {
      keys = result;
      connect();
    })
    .catch(() => {
      if (!closed)
        onOffline("Kunne ikke åpne den krypterte tavlen.", "unsupported");
    });
  return {
    send(wire, packet) {
      return queue(wire === "0" ? active?.host : wire, "room", packet);
    },
    sendBoard(to, data) {
      return queue(to, "board", data);
    },
    retry,
    close() {
      closed = true;
      if (active?.departure && active.ws.readyState === 1) {
        try {
          push(active, "broadcast", {
            type: "broadcast",
            event: "board",
            payload: { box: active.departure },
          });
        } catch {
          // The host also drops silent peers if the connection has already gone.
        }
      }
      disconnect();
    },
  };
}
