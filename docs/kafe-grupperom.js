// All transports use one coordinator for the roster, clock and start vote.
// Camera and microphone tracks never travel over the board connection.
const maxMembers = 4;
const validCount = (n) => Number.isInteger(n) && n >= 1 && n <= maxMembers;
const validId = (id) =>
  typeof id === "string" && id.length > 0 && id.length <= 80;

export function createGroupRoom({
  group,
  name,
  id = crypto.randomUUID(),
  count = 3,
  transport = peerTransport,
  onState = () => {},
  onStatus = () => {},
  onPeer = () => {},
  onMessage = () => {},
  onCountdown = () => {},
  onStart = () => {},
}) {
  const self = { id, name: name.trim().slice(0, 60), ready: false };
  let members = [self],
    role = null,
    connected = false,
    closed = false;
  let phase = "waiting",
    status = "Kobler til bordet …",
    connectionIssue = null,
    revision = 0;
  let ballot = null,
    tick,
    confirmation,
    rosterTimer,
    lastSecond,
    link,
    wanted = false;
  let offset = null,
    bestRtt = Infinity,
    admitted = new Set();
  const wires = new Map(),
    peers = new Set(),
    confirmed = new Set();
  const now = () => performance.now();
  if (!validCount(count)) count = 3;
  // A temporary extra connection may expand the table, but it must not
  // permanently change the number the pupils explicitly agreed to wait for.
  let expectedCount = count;

  function display() {
    if (closed) return;
    onState({
      connected,
      isHost: role === "host",
      count,
      phase,
      status,
      connectionIssue,
      members: members.map((p) => ({ ...p })),
    });
    const next = new Set(members.map((p) => p.id).filter((key) => key !== id));
    for (const key of peers)
      if (!next.has(key)) {
        peers.delete(key);
        onPeer(key, false);
      }
    for (const key of next)
      if (!peers.has(key)) {
        peers.add(key);
        onPeer(key, true);
      }
  }
  function tell(text, issue = null) {
    status = text;
    connectionIssue = issue;
    if (!closed) onStatus(text);
  }
  function pack(wire, packet) {
    return !closed && link?.send(wire, packet) === true;
  }
  function fan(packet) {
    for (const wire of wires.keys()) pack(wire, packet);
  }
  function announce() {
    fan({
      kind: "roster",
      members,
      count,
      expectedCount,
      revision,
      phase,
      ballot,
      clock: now(),
    });
    display();
  }
  function stopClock() {
    clearTimeout(tick);
    clearTimeout(confirmation);
    confirmed.clear();
    if (lastSecond != null) onCountdown(null);
    lastSecond = null;
  }
  function resetVotes() {
    if (phase === "started") return;
    stopClock();
    phase = "waiting";
    ballot = null;
    wanted = false;
    revision++;
    members.forEach((m) => {
      m.ready = false;
    });
  }
  function startLocal() {
    if (phase !== "countdown" || !ballot || !wanted) return;
    const due = role === "host" ? ballot.at : ballot.at - offset;
    phase = "started";
    admitted = new Set(members.map((m) => m.id));
    stopClock();
    display();
    onStart({
      count,
      runId: ballot.id,
      scheduledAt: ballot.scheduledAt,
      due,
      lateMs: Math.max(0, now() - due),
    });
  }
  function finishVote() {
    if (role !== "host" || phase !== "countdown" || confirmed.size !== count)
      return;
    fan({ kind: "go", run: ballot.id });
    startLocal();
    announce();
  }
  function clockTick() {
    clearTimeout(tick);
    if (phase !== "countdown" || !ballot) return;
    const left = ballot.at - (now() + (role === "guest" ? offset : 0));
    const secs = Math.max(0, Math.ceil(left / 1000));
    if (lastSecond !== secs) {
      lastSecond = secs;
      onCountdown(secs);
    }
    if (left > 0) {
      tick = setTimeout(clockTick, Math.max(1, left - (secs - 1) * 1000));
    } else if (role === "host" && !confirmed.size) {
      // Check every open laptop again at zero, not just when it first voted.
      confirmed.add(id);
      fan({ kind: "confirm", run: ballot.id });
      confirmation = setTimeout(() => {
        if (phase !== "countdown") return;
        resetVotes();
        tell(
          "En elev svarte ikke ved start. Sjekk tilkoblingen og trykk start på nytt.",
        );
        announce();
      }, 3500);
      finishVote();
    }
  }
  function vote(key, value) {
    if (phase === "started") return;
    const m = members.find((p) => p.id === key);
    if (!m || m.ready === value) return;
    if (phase === "countdown" && !value) resetVotes();
    m.ready = value;
    if (members.length === count && members.every((p) => p.ready)) {
      phase = "countdown";
      ballot = {
        id: crypto.randomUUID(),
        at: now() + 5000,
        scheduledAt: Date.now() + 5000,
      };
    }
    announce();
    if (phase === "countdown") clockTick();
  }
  function resize(n, explicit = true) {
    if (!validCount(n) || n < members.length || phase === "started")
      return false;
    if (explicit) expectedCount = n;
    if (count !== n) {
      count = n;
      resetVotes();
      announce();
    }
    return true;
  }
  function send(to, data) {
    if (!connected || to === id || !members.some((m) => m.id === to))
      return false;
    if (link?.sendBoard) return link.sendBoard(to, data);
    if (role === "guest") return pack("0", { kind: "data", to, data });
    for (const [wire, key] of wires)
      if (key === to) return pack(wire, { kind: "data", from: id, data });
    return false;
  }
  function hostPacket(wire, msg) {
    if (msg.kind === "hello") {
      if (wires.has(wire)) return;
      if (!validId(msg.id) || typeof msg.name !== "string" || !msg.name.trim())
        return;
      if (
        members.length >= maxMembers ||
        members.some((p) => p.id === msg.id) ||
        phase === "countdown" ||
        (phase === "started" && !admitted.has(msg.id))
      ) {
        pack(wire, {
          kind: "refused",
          text: members.some((p) => p.id === msg.id)
            ? "Du er allerede ved bordet. Lukk den gamle fanen og prøv igjen om noen sekunder."
            : phase === "waiting"
              ? "Dette bordet er fullt. Sjekk bordkoden. Hvis noen nettopp gikk ut, vent litt og prøv igjen."
              : "Bordet har allerede startet. Be læreren om en ny samtalekode for en ny økt.",
        });
        return;
      }
      wires.set(wire, msg.id);
      members.push({
        id: msg.id,
        name: msg.name.trim().slice(0, 60),
        ready: false,
      });
      tell("Tilkoblet gruppen.");
      if (count < members.length) resize(members.length, false);
      else announce();
      return;
    }
    const key = wires.get(wire);
    if (!key) return;
    switch (msg.kind) {
      case "ping":
        if (Number.isFinite(msg.t))
          pack(wire, { kind: "pong", t: msg.t, h: now() });
        break;
      case "ready":
        if (msg.revision === revision && typeof msg.value === "boolean")
          vote(key, msg.value);
        break;
      case "count":
        if (msg.revision === revision) resize(msg.value);
        break;
      case "ok":
        if (phase === "countdown" && confirmed.size && msg.run === ballot.id) {
          confirmed.add(key);
          finishVote();
        }
        break;
      case "data":
        if (msg.to === id) onMessage(key, msg.data);
        else {
          for (const [target, member] of wires)
            if (member === msg.to && member !== key)
              pack(target, { kind: "data", from: key, data: msg.data });
        }
        break;
    }
  }
  function guestPacket(msg) {
    if (msg.kind === "roster") {
      if (
        !Array.isArray(msg.members) ||
        !validCount(msg.count) ||
        msg.members.length > msg.count ||
        !msg.members.every(
          (m) =>
            m &&
            validId(m.id) &&
            typeof m.name === "string" &&
            typeof m.ready === "boolean",
        ) ||
        !msg.members.some((m) => m.id === id) ||
        new Set(msg.members.map((m) => m.id)).size !== msg.members.length ||
        !Number.isFinite(msg.clock)
      )
        return;
      const isCountdown = msg.phase === "countdown";
      if (
        isCountdown &&
        (!msg.ballot ||
          !validId(msg.ballot.id) ||
          !Number.isFinite(msg.ballot.at) ||
          !Number.isFinite(msg.ballot.scheduledAt))
      )
        return;
      if (msg.revision !== revision) wanted = false;
      members = msg.members;
      count = msg.count;
      if (validCount(msg.expectedCount) && msg.expectedCount <= count)
        expectedCount = msg.expectedCount;
      revision = msg.revision;
      clearTimeout(rosterTimer);
      if (!connected) tell("Tilkoblet gruppen.");
      connected = true;
      if (phase !== "started") {
        if (isCountdown) {
          offset ??= msg.clock - now();
          phase = "countdown";
          ballot = msg.ballot;
        } else if (phase === "countdown") {
          stopClock();
          phase = "waiting";
          ballot = null;
        }
      }
      display();
      if (isCountdown) clockTick();
    } else if (
      msg.kind === "pong" &&
      Number.isFinite(msg.h) &&
      Number.isFinite(msg.t)
    ) {
      const rtt = now() - msg.t;
      if (rtt >= 0 && rtt < bestRtt && phase === "waiting") {
        bestRtt = rtt;
        offset = msg.h - (msg.t + rtt / 2);
      }
    } else if (
      msg.kind === "confirm" &&
      phase === "countdown" &&
      wanted &&
      msg.run === ballot.id
    ) {
      pack("0", { kind: "ok", run: ballot.id });
    } else if (
      msg.kind === "go" &&
      phase === "countdown" &&
      msg.run === ballot.id
    ) {
      startLocal();
    } else if (
      msg.kind === "data" &&
      members.some((p) => p.id === msg.from && p.id !== id)
    ) {
      onMessage(msg.from, msg.data);
    } else if (msg.kind === "refused") {
      link?.close();
      isolate();
      role = null;
      tell(
        typeof msg.text === "string"
          ? msg.text.slice(0, 200)
          : "Bordet er fullt.",
        "room",
      );
      display();
    }
  }
  function isolate() {
    clearTimeout(rosterTimer);
    connected = false;
    members = [self];
    if (phase !== "started") count = expectedCount;
    self.ready = false;
    resetVotes();
    wires.clear();
    offset = null;
    bestRtt = Infinity;
  }
  function requestReady(value) {
    if (!connected || phase === "started" || typeof value !== "boolean")
      return false;
    wanted = value;
    if (role === "host") {
      vote(id, value);
      return true;
    }
    return pack("0", { kind: "ready", revision, value });
  }
  function ping() {
    if (role === "guest" && connected) pack("0", { kind: "ping", t: now() });
  }
  const pingTimer = setInterval(ping, 4500);
  const handlers = {
    id,
    group,
    hasStarted: () => phase === "started",
    onOpen(host) {
      if (closed) return;
      isolate();
      role = host ? "host" : "guest";
      connected = host;
      tell(host ? "Bordet er åpent." : "Kobler til gruppen …");
      display();
    },
    onLink(wire) {
      if (!closed && role === "guest" && wire === "0") {
        clearTimeout(rosterTimer);
        rosterTimer = setTimeout(() => {
          if (closed || connected) return;
          const text =
            "Maskinene fikk kontakt, men svaret med gruppelisten kom ikke fram.";
          if (link?.retry) link.retry(text + " Prøver igjen.", "peer");
          else {
            tell(text + " Prøv en ny direktekobling.", "peer");
            display();
          }
        }, 12000);
        pack(wire, { kind: "hello", id, name: self.name });
        pack(wire, { kind: "ping", t: now() });
      }
    },
    onPacket(wire, msg) {
      if (closed || !msg || typeof msg !== "object") return;
      if (role === "host") hostPacket(wire, msg);
      else if (role === "guest" && wire === "0") guestPacket(msg);
    },
    onBoard(from, data) {
      if (!closed && connected && peers.has(from)) onMessage(from, data);
    },
    onDrop(wire) {
      if (closed) return;
      if (role === "host") {
        const key = wires.get(wire);
        if (!key) return;
        wires.delete(wire);
        members = members.filter((m) => m.id !== key);
        if (phase !== "started")
          count = Math.max(expectedCount, members.length);
        resetVotes();
        tell(
          phase === "started"
            ? "En elev mistet forbindelsen. Opptaket ditt fortsetter."
            : members.length === count
              ? "En elev gikk ut. Alle ved bordet må trykke start på nytt."
              : "En elev mistet forbindelsen. Vent på eleven, eller endre antall elever hvis dere er færre.",
        );
        announce();
      } else {
        isolate();
        tell("Forbindelsen til bordet ble brutt.");
        display();
      }
    },
    onOffline(text, issue) {
      if (closed) return;
      isolate();
      role = null;
      tell(text, issue);
      display();
    },
    onStatus(text, issue) {
      if (!closed) {
        tell(text, issue);
        display();
      }
    },
  };
  queueMicrotask(async () => {
    if (closed) return;
    // Only the local WebRTC path needs PeerJS. A school can block the
    // library and its signaling service without affecting Supabase rooms.
    if (
      transport === peerTransport &&
      !globalThis.Peer &&
      globalThis.RTCPeerConnection
    ) {
      try {
        await import("./vendor/peerjs-1.5.5.min.js");
      } catch {
        if (!closed)
          handlers.onOffline(
            "Kunne ikke åpne PeerJS for lokalt opptak. Be læreren om Supabase-koder eller velg en annen tilkobling.",
            "unsupported",
          );
        return;
      }
      if (closed) return;
    }
    if (
      transport === peerTransport &&
      (!globalThis.Peer || !globalThis.RTCPeerConnection)
    ) {
      handlers.onOffline(
        "Nettleseren kan ikke åpne WebRTC for dette bordet.",
        "unsupported",
      );
      return;
    }
    try {
      link = transport(handlers);
      display();
    } catch {
      handlers.onOffline(
        "Tilkoblingen kunne ikke åpnes i nettleseren.",
        "unsupported",
      );
    }
  });
  return {
    id,
    send,
    broadcast(data) {
      // A cloud channel reaches all classmates in one encrypted broadcast.
      if (link?.sendBoard && connected && peers.size)
        return link.sendBoard("*", data);
      for (const key of peers) send(key, data);
    },
    setReady: requestReady,
    setCount(n) {
      if (!validCount(n) || n < members.length || phase === "started")
        return false;
      if (role === "guest" && connected)
        return pack("0", { kind: "count", revision, value: n });
      if (role === "host") return resize(n);
      expectedCount = count = n;
      display();
      return true;
    },
    retry() {
      link?.retry?.();
    },
    close() {
      if (closed) return;
      closed = true;
      stopClock();
      clearInterval(pingTimer);
      clearTimeout(rosterTimer);
      link?.close();
    },
  };
}

function peerTransport({
  group,
  hasStarted,
  onOpen,
  onLink,
  onDrop,
  onPacket,
  onOffline,
  onStatus,
}) {
  const signalError =
    "Disse kodene bruker PeerJS for lokalt opptak. Fikk ikke kontakt. Be læreren om nye Supabase-koder eller velg en annen tilkobling. Prøver igjen.";
  const peerError =
    "Romtjenesten svarte, men forbindelsen mellom elevmaskinene ble ikke klar. Prøver igjen.";
  let target,
    node,
    tryHost = true,
    closed = false,
    timer,
    watchdog,
    failures = 0;
  const channels = new Map();
  const channelTimers = new Map();
  function tearDown() {
    clearTimeout(timer);
    timer = undefined;
    clearTimeout(watchdog);
    const old = node;
    node = null;
    for (const timeout of channelTimers.values()) clearTimeout(timeout);
    channelTimers.clear();
    channels.clear();
    old?.destroy();
  }
  function nextDelay() {
    return (
      Math.min(16000, 1800 * 2 ** Math.min(failures++, 4)) +
      Math.random() * 1200
    );
  }
  function retry(text = signalError, issue = "signaling") {
    if (closed || !target) return;
    tearDown();
    onOffline(text, issue);
    timer = setTimeout(() => open(tryHost), nextDelay());
  }
  function open(host) {
    if (closed) return;
    tearDown();
    tryHost = host;
    // An explicit guest ID also avoids a separate HTTP request to allocate one.
    let peer;
    try {
      peer = new globalThis.Peer(
        host ? target : "fortellerom-elev-" + crypto.randomUUID(),
        { debug: 0 },
      );
    } catch {
      retry();
      return;
    }
    node = peer;
    let wasOpen = false;
    const current = () => !closed && peer === node;
    function signalLost() {
      if (!current()) return;
      clearTimeout(watchdog);
      if (![...channels.values()].some((conn) => conn.open)) {
        retry();
        return;
      }
      // PeerJS keeps existing WebRTC channels alive while its signaling socket
      // is down. Keep the roster, board and any countdown on these channels.
      onStatus(
        "Gruppen er fortsatt tilkoblet. Gjenoppretter kontakten med romtjenesten.",
        "signaling",
      );
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (!current() || !peer.disconnected) return;
        try {
          peer.reconnect();
        } catch {
          if (!peer.disconnected) peer.disconnect();
          signalLost();
          return;
        }
        watchdog = setTimeout(() => {
          if (current() && !peer.open && !peer.disconnected) peer.disconnect();
        }, 12000);
      }, nextDelay());
    }
    watchdog = setTimeout(signalLost, 12000);
    function attach(conn) {
      if (!conn) {
        if (!host) retry(peerError, "peer");
        return;
      }
      const wire = host ? conn.peer : "0";
      // Leave room for one handshake so a full table can explicitly refuse it.
      if (
        !current() ||
        channels.has(wire) ||
        (host && channels.size >= maxMembers)
      ) {
        conn.close();
        return;
      }
      channels.set(wire, conn);
      let opened = false;
      function lost() {
        if (!current() || channels.get(wire) !== conn) return;
        clearTimeout(channelTimers.get(conn));
        channelTimers.delete(conn);
        channels.delete(wire);
        onDrop(wire);
        if (!host) retry(peerError, "peer");
        else if (!opened)
          onStatus(
            "En elev fant bordet, men fikk ikke åpnet forbindelsen til denne maskinen.",
            "peer",
          );
      }
      // ICE negotiation gets its own time budget once signaling is ready.
      // Expire unopened host channels too, so failed attempts do not occupy seats.
      channelTimers.set(
        conn,
        setTimeout(() => {
          if (!current() || conn.open || channels.get(wire) !== conn) return;
          lost();
          conn.close();
        }, 25000),
      );
      conn.on("close", lost);
      conn.on("error", lost);
      // An abrupt shutdown can leave WebRTC apparently open. While waiting
      // for the vote, allow several missed 4.5 s pings before freeing a seat.
      function watchGuest() {
        clearTimeout(channelTimers.get(conn));
        channelTimers.delete(conn);
        if (!host || hasStarted()) return;
        channelTimers.set(
          conn,
          setTimeout(() => {
            if (!current() || channels.get(wire) !== conn || hasStarted())
              return;
            lost();
            conn.close();
          }, 20000),
        );
      }
      conn.on("open", () => {
        if (!current() || channels.get(wire) !== conn) return;
        opened = true;
        watchGuest();
        if (!host) {
          clearTimeout(watchdog);
          failures = 0;
        }
        onLink(wire);
      });
      conn.on("data", (msg) => {
        if (current() && channels.get(wire) === conn) {
          watchGuest();
          onPacket(wire, msg);
        }
      });
    }
    peer.on("connection", (conn) => {
      if (host && current()) attach(conn);
      else conn.close();
    });
    peer.on("open", () => {
      if (!current()) return;
      clearTimeout(timer);
      timer = undefined;
      clearTimeout(watchdog);
      if (wasOpen) {
        failures = 0;
        onStatus("Kontakten med romtjenesten er gjenopprettet.");
        return;
      }
      wasOpen = true;
      if (host) failures = 0;
      onOpen(host);
      if (!host) {
        try {
          attach(peer.connect(target, { reliable: true }));
        } catch {
          retry(peerError, "peer");
        }
      }
    });
    peer.on("error", (err) => {
      if (!current()) return;
      if (host && !wasOpen && err.type === "unavailable-id") open(false);
      else if (err.type === "browser-incompatible") {
        tearDown();
        onOffline("Nettleseren støtter ikke romtilkoblingen.", "unsupported");
      } else if (["peer-unavailable", "webrtc"].includes(err.type)) {
        if (!host) {
          // An existing guest can reconnect straight to its previous table.
          // Re-elect a coordinator only if the server reports that it has left.
          if (err.type === "peer-unavailable") tryHost = true;
          retry(peerError, "peer");
        }
      } else signalLost();
    });
    peer.on("disconnected", () => {
      signalLost();
    });
    peer.on("close", () => {
      if (current())
        retry(
          wasOpen ? peerError : signalError,
          wasOpen ? "peer" : "signaling",
        );
    });
  }
  crypto.subtle
    .digest("SHA-256", new TextEncoder().encode(group))
    .then((bytes) => {
      target =
        "fortellerom-bord-v2-" +
        Array.from(new Uint8Array(bytes), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");
      open(true);
    })
    .catch(() => {
      if (!closed)
        onOffline("Nettleseren kunne ikke klargjøre bordkoden.", "unsupported");
    });
  return {
    send(wire, packet) {
      const conn = channels.get(wire);
      if (!conn?.open) return false;
      try {
        conn.send(packet);
        return true;
      } catch {
        conn.close();
        return false;
      }
    },
    retry,
    close() {
      closed = true;
      tearDown();
    },
  };
}
