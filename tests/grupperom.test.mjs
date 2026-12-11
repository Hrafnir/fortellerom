import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { createGroupRoom } from "../docs/kafe-grupperom.js";
import { createManualTransport } from "../docs/kafe-direkte.js";

const flush = () => new Promise((resolve) => setImmediate(resolve));

// Separate transports and copies of every packet exercise the same contract as
// both the automatic PeerJS channel and the manual classroom connection.
function group(t) {
  const base = Date.UTC(2026, 10, 20);
  t.mock.timers.enable({
    apis: ["setTimeout", "setInterval", "Date"],
    now: base,
  });
  t.mock.method(performance, "now", () => Date.now() - base);
  let host;
  const guests = new Map();
  function pupil(name, wire, count) {
    const p = { starts: [], ticks: [], messages: [], peers: [] };
    p.room = createGroupRoom({
      group: "samtale/test",
      id: name,
      name,
      count,
      onState(s) {
        p.state = s;
      },
      onStart(s) {
        p.starts.push(s);
      },
      onCountdown(s) {
        p.ticks.push(s);
      },
      onMessage(key, data) {
        p.messages.push([key, data]);
      },
      onPeer(key, present) {
        p.peers.push([key, present]);
      },
      transport(handlers) {
        p.ops = handlers;
        const owner = wire === "0";
        if (owner) host = handlers;
        else guests.set(wire, handlers);
        queueMicrotask(() => {
          handlers.onOpen(owner);
          if (!owner) {
            host.onLink(wire);
            handlers.onLink("0");
          }
        });
        return {
          send(to, msg) {
            const target = owner ? guests.get(to) : host;
            if (!target) return false;
            const packet = structuredClone(msg);
            queueMicrotask(() => target.onPacket(owner ? "0" : wire, packet));
            return true;
          },
          close() {},
        };
      },
    });
    t.after(() => p.room.close());
    return p;
  }
  return {
    pupil,
    drop(wire) {
      const p = guests.get(wire);
      if (!p) return;
      guests.delete(wire);
      host.onDrop(wire);
      p.onDrop("0");
    },
    async tick(ms) {
      t.mock.timers.tick(ms);
      await flush();
    },
  };
}

test("every pupil votes, sees five seconds, and starts once at one shared timestamp", async (t) => {
  const g = group(t),
    a = g.pupil("Even", "0"),
    b = g.pupil("Eva", "1");
  await flush();
  a.room.setReady(true);
  b.room.setReady(true);
  await flush();
  await g.tick(5500);
  assert.equal(a.state.phase, "waiting");
  assert.equal(a.starts.length, 0);

  const c = g.pupil("Siri", "2");
  await flush();
  c.room.setReady(true);
  await flush();
  for (const p of [a, b, c]) {
    assert.equal(p.state.phase, "countdown");
    assert.equal(p.ticks.at(-1), 5);
  }
  for (let i = 0; i < 4; i++) await g.tick(1000);
  assert.equal(b.starts.length, 0);
  await g.tick(1000);
  for (const p of [a, b, c]) {
    assert.equal(p.starts.length, 1);
    assert.deepEqual(p.starts[0], a.starts[0]);
    assert.equal(p.starts[0].count, 3);
    assert.deepEqual(p.ticks.slice(0, 5), [5, 4, 3, 2, 1]);
    assert.equal(p.room.setReady(true), false);
  }
  await g.tick(6000);
  assert.equal(a.starts.length, 1);
});

test("three is the default, four can vote together, and a fifth is refused", async (t) => {
  const g = group(t);
  const a = g.pupil("A", "0"),
    b = g.pupil("B", "1"),
    c = g.pupil("C", "2");
  await flush();
  assert.equal(a.state.count, 3);
  assert.equal(b.room.setCount(5), false);
  assert.equal(b.room.setCount(4), true);
  await flush();
  for (const p of [a, b, c]) {
    assert.equal(p.state.count, 4);
    p.room.setReady(true);
  }
  await flush();
  await g.tick(5500);
  assert.equal(a.state.phase, "waiting");
  const d = g.pupil("D", "3", 4);
  await flush();
  assert.equal(d.room.setCount(3), false);
  const extra = g.pupil("E", "4");
  await flush();
  assert.equal(extra.state.connected, false);
  assert.match(extra.state.status, /fullt/);
  assert.equal(d.state.members.length, 4);
  d.room.broadcast({ type: "ink" });
  d.room.setReady(true);
  await flush();
  for (const p of [a, b, c]) {
    assert.deepEqual(p.messages, [["D", { type: "ink" }]]);
  }
  for (const p of [a, b, c, d]) assert.equal(p.state.phase, "countdown");
  for (let second = 0; second < 5; second++) await g.tick(1000);
  assert.equal(a.starts[0].count, 4);
  for (const p of [a, b, c, d]) {
    assert.deepEqual(p.starts, [a.starts[0]]);
    assert.deepEqual(p.ticks.slice(0, 5), [5, 4, 3, 2, 1]);
  }
  assert.deepEqual(extra.messages, []);
  assert.deepEqual(extra.starts, []);
});

test("a fourth arrival at a default table resets earlier votes", async (t) => {
  const g = group(t);
  const pupils = [g.pupil("A", "0"), g.pupil("B", "1"), g.pupil("C", "2")];
  await flush();
  pupils[0].room.setReady(true);
  await flush();
  pupils.push(g.pupil("D", "3"));
  await flush();
  for (const p of pupils) {
    assert.equal(p.state.count, 4);
    assert.equal(p.state.members.length, 4);
    assert.ok(p.state.members.every((member) => !member.ready));
  }
});

test("a temporary fourth connection cannot strand a three-person table", async (t) => {
  const g = group(t);
  const pupils = [g.pupil("A", "0"), g.pupil("B", "1"), g.pupil("C", "2")];
  g.pupil("D", "3");
  await flush();
  assert.equal(pupils[0].state.count, 4);
  g.drop("3");
  await flush();
  for (const p of pupils) {
    assert.equal(p.state.count, 3);
    p.room.setReady(true);
  }
  await flush();
  await g.tick(5000);
  for (const p of pupils) assert.equal(p.starts.length, 1);
});

test("an explicitly requested fourth seat still waits for its pupil", async (t) => {
  const g = group(t);
  const a = g.pupil("A", "0"),
    b = g.pupil("B", "1"),
    c = g.pupil("C", "2");
  await flush();
  b.room.setCount(4);
  await flush();
  g.pupil("D", "3");
  await flush();
  g.drop("3");
  await flush();
  for (const p of [a, b, c]) {
    assert.equal(p.state.count, 4);
    p.room.setReady(true);
  }
  await flush();
  await g.tick(5000);
  assert.equal(a.state.phase, "waiting");
});

test("an extra local connection with the same identity does not occupy another seat", async (t) => {
  const g = group(t);
  const a = g.pupil("A", "0"),
    b = g.pupil("B", "1");
  await flush();
  const duplicate = g.pupil("B", "2");
  await flush();
  assert.match(duplicate.state.status, /allerede ved bordet/);
  assert.equal(duplicate.state.connected, false);
  assert.equal(a.state.members.length, 2);
  assert.equal(b.state.connected, true);
});

test("manual invitations allow three guests, refuse a fourth and reuse an empty seat", async (t) => {
  const previous = globalThis.RTCPeerConnection,
    channels = [];
  globalThis.RTCPeerConnection = class {
    iceGatheringState = "complete";
    createDataChannel(label) {
      const channel = { label };
      channels.push(channel);
      return channel;
    }
    createOffer() {
      return {
        sdp: "m=application 9 UDP/DTLS/SCTP webrtc-datachannel\na=candidate:test",
      };
    }
    setLocalDescription(desc) {
      this.localDescription = desc;
    }
    close() {}
  };
  const opened = [];
  const transport = createManualTransport({
    group: "test",
    onOpen: (host) => assert.equal(host, true),
    onLink: (id) => opened.push(id),
    onDrop() {},
    onStatus() {},
  });
  t.after(() => {
    transport.close();
    if (previous === undefined) delete globalThis.RTCPeerConnection;
    else globalThis.RTCPeerConnection = previous;
  });
  for (let i = 0; i < 3; i++) {
    await transport.offer();
    channels[i].onopen();
  }
  assert.deepEqual(opened, ["1", "2", "3"]);
  await assert.rejects(transport.offer(), /fire/);
  channels[1].onclose();
  await transport.offer();
  channels.at(-1).onopen();
  assert.equal(opened.at(-1), "2");
});

test("a guest can change attendance; leaving or withdrawing cancels the countdown", async (t) => {
  const g = group(t),
    a = g.pupil("Even", "0"),
    b = g.pupil("Eva", "1");
  await flush();
  b.room.setCount(2);
  await flush();
  assert.equal(a.state.count, 2);
  assert.equal(b.state.count, 2);
  a.room.setReady(true);
  b.room.setReady(true);
  await flush();
  await g.tick(2000);
  b.room.setReady(false);
  await flush();
  await g.tick(5000);
  assert.equal(a.starts.length, 0);
  assert.equal(b.state.phase, "waiting");
  assert.ok(a.state.members.every((p) => !p.ready));
  a.room.setReady(true);
  b.room.setReady(true);
  await flush();
  await g.tick(4000);
  g.drop("1");
  await g.tick(3000);
  assert.equal(a.state.members.length, 1);
  assert.equal(a.state.count, 2);
  assert.equal(a.starts.length, 0);
  assert.equal(a.state.phase, "waiting");
  a.room.setCount(1);
  a.room.setReady(true);
  await g.tick(5000);
  assert.equal(a.starts.length, 1);
});

test("the coordinator delivers board messages once to the intended pupils with the real sender", async (t) => {
  const g = group(t),
    a = g.pupil("Even", "0"),
    b = g.pupil("Eva", "1"),
    c = g.pupil("Siri", "2");
  await flush();
  const mark = { draw: [0.3, 0.1] };
  b.room.broadcast(mark);
  await flush();
  assert.deepEqual(a.messages, [["Eva", mark]]);
  assert.deepEqual(c.messages, [["Eva", mark]]);
  assert.deepEqual(b.messages, []);
  assert.ok(c.room.send("Eva", { picture: "test" }));
  assert.ok(!b.room.send("Ukjent", mark));
  await flush();
  assert.deepEqual(b.messages, [["Siri", { picture: "test" }]]);
  g.drop("2");
  assert.deepEqual(a.peers.at(-1), ["Siri", false]);
  await flush();
  assert.deepEqual(b.peers.at(-1), ["Siri", false]);
});

test("a connection that silently stalls at zero prevents the whole group from starting", async (t) => {
  const g = group(t),
    a = g.pupil("Even", "0", 2),
    b = g.pupil("Eva", "1");
  await flush();
  a.room.setReady(true);
  b.room.setReady(true);
  await flush();
  const accept = b.ops.onPacket;
  b.ops.onPacket = (wire, msg) => {
    if (msg.kind !== "confirm") accept(wire, msg);
  };
  await g.tick(5000);
  await g.tick(3501);
  for (const p of [a, b]) {
    assert.equal(p.starts.length, 0);
    assert.equal(p.state.phase, "waiting");
    assert.ok(p.state.members.every((m) => !m.ready));
  }
});

test("a started table refuses new pupils and never starts a second recorder on a reconnect", async (t) => {
  const g = group(t),
    a = g.pupil("Even", "0", 2),
    b = g.pupil("Eva", "1");
  await flush();
  a.room.setReady(true);
  b.room.setReady(true);
  await flush();
  await g.tick(5000);
  g.drop("1");
  const newcomer = g.pupil("Ukjent", "2");
  await flush();
  assert.equal(newcomer.state.connected, false);
  assert.match(newcomer.state.status, /allerede startet/);
  assert.deepEqual(
    a.state.members.map((p) => p.id),
    ["Even"],
  );
  assert.equal(a.room.setCount(1), false);
  assert.equal(a.room.setReady(true), false);
  await g.tick(6000);
  assert.equal(a.starts.length, 1);
  assert.equal(newcomer.starts.length, 0);
});

function automaticRoom(t) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const previousPeer = globalThis.Peer,
    previousRtc = globalThis.RTCPeerConnection;
  const nodes = [];
  let first;
  const firstNode = new Promise((resolve) => {
    first = resolve;
  });
  globalThis.RTCPeerConnection = class {};
  globalThis.Peer = class extends EventEmitter {
    constructor(id) {
      super();
      this.id = id;
      nodes.push(this);
      first(this);
    }
    connect(to) {
      this.channel = Object.assign(new EventEmitter(), {
        peer: to,
        open: false,
        send() {},
        close() {
          this.open = false;
        },
      });
      return this.channel;
    }
    destroy() {
      this.destroyed = true;
    }
    reconnect() {
      this.disconnected = false;
      this.reconnecting = true;
    }
  };
  let state;
  const room = createGroupRoom({
    id: "A",
    name: "A",
    group: "samtale/test",
    onState(s) {
      state = s;
    },
  });
  t.after(() => {
    room.close();
    if (previousPeer === undefined) delete globalThis.Peer;
    else globalThis.Peer = previousPeer;
    if (previousRtc === undefined) delete globalThis.RTCPeerConnection;
    else globalThis.RTCPeerConnection = previousRtc;
  });
  return { nodes, firstNode, state: () => state };
}

test("an unresponsive WebRTC guest is removed while other pupils keep their seats", async (t) => {
  const net = automaticRoom(t);
  const node = await net.firstNode;
  node.emit("open");
  const channels = ["B", "C", "D"].map((id) => {
    const channel = node.connect(id);
    channel.open = true;
    node.emit("connection", channel);
    channel.emit("open");
    channel.emit("data", { kind: "hello", id, name: id });
    return channel;
  });
  assert.equal(net.state().count, 4);
  t.mock.timers.tick(15000);
  for (const channel of channels.slice(0, 2))
    channel.emit("data", { kind: "ping", t: 15000 });
  t.mock.timers.tick(5100);
  assert.equal(channels.at(-1).open, false);
  assert.deepEqual(
    net.state().members.map((p) => p.id),
    ["A", "B", "C"],
  );
  assert.equal(net.state().count, 3);
});

test("a temporary signaling outage keeps the live WebRTC group and its votes intact", async (t) => {
  const net = automaticRoom(t);
  const node = await net.firstNode;
  node.emit("open");
  const channel = node.connect("other-laptop");
  channel.open = true;
  node.emit("connection", channel);
  channel.emit("open");
  channel.emit("data", { kind: "hello", id: "B", name: "B" });
  channel.emit("data", { kind: "ready", revision: 1, value: true });
  assert.equal(net.state().members[1].ready, true);
  node.emit("error", { type: "network" });
  node.disconnected = true;
  node.emit("disconnected");
  assert.equal(net.state().connectionIssue, "signaling");
  assert.equal(net.state().connected, true);
  assert.equal(net.state().members.length, 2);
  assert.ok(!node.destroyed);
  t.mock.timers.tick(3100);
  assert.equal(node.reconnecting, true);
  node.emit("open");
  assert.equal(net.state().connectionIssue, null);
  assert.equal(net.state().members[1].ready, true);
  assert.equal(net.nodes.length, 1);
});

test("handles slow signaling separately from a stalled peer connection and an unanswered roster", async (t) => {
  const net = automaticRoom(t);
  const hostAttempt = await net.firstNode;
  hostAttempt.emit("error", { type: "unavailable-id" });
  const guest = net.nodes[1];
  assert.match(guest.id, /^fortellerom-elev-/);
  t.mock.timers.tick(11000);
  guest.emit("open");
  t.mock.timers.tick(20000);
  assert.ok(!guest.destroyed);
  assert.equal(net.state().connectionIssue, null);
  guest.channel.open = true;
  guest.channel.emit("open");
  t.mock.timers.tick(12001);
  assert.equal(net.state().connectionIssue, "peer");
  assert.match(net.state().status, /gruppelisten/);
  assert.ok(guest.destroyed);
});

test("an unreachable signaling service is distinct from an unreachable peer", async (t) => {
  const net = automaticRoom(t);
  const first = await net.firstNode;
  first.emit("error", { type: "socket-error" });
  assert.equal(net.state().connectionIssue, "signaling");
  assert.equal(net.state().connected, false);
  t.mock.timers.tick(3100);
  net.nodes[1].emit("error", { type: "unavailable-id" });
  const guest = net.nodes[2];
  guest.emit("open");
  t.mock.timers.tick(25001);
  assert.equal(net.state().connectionIssue, "peer");
  assert.match(net.state().status, /mellom elevmaskinene/);
  t.mock.timers.tick(17000);
  const returningGuest = net.nodes[3];
  assert.match(returningGuest.id, /^fortellerom-elev-/);
  returningGuest.emit("error", { type: "peer-unavailable" });
  t.mock.timers.tick(18000);
  assert.equal(net.nodes[4].id, first.id);
});
