import assert from "node:assert/strict";
import test from "node:test";
import { createGroupRoom } from "../docs/kafe-grupperom.js";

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
  function pupil(name, wire, count = 3) {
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
