import test from "node:test";
import assert from "node:assert/strict";
import { createGroupRoom } from "../docs/kafe-grupperom.js";
import { createCloudTransport } from "../docs/kafe-skyrom.js";

async function table(t, lookup, registered = lookup) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  t.mock.method(performance, "now", () => Date.now());
  const host = { registered, starts: [] };
  const joined = Promise.withResolvers();
  class Socket {
    readyState = 1;
    constructor() { queueMicrotask(() => this.onopen()); }
    send(data) {
      const { event, topic, ref } = JSON.parse(data);
      if (event === "phx_join") this.onmessage({
        data: JSON.stringify({ topic, ref, event: "phx_reply", payload: { status: "ok" } }),
      });
    }
    close() {}
  }
  host.room = createGroupRoom({
    group: "test", id: "A", name: "Ada", count: lookup,
    onState(state) {
      host.state = state;
      if (state.isHost) joined.resolve();
    },
    onStart(start) { host.starts.push(start); },
    transport(handlers) {
      host.handlers = handlers;
      return createCloudTransport(handlers, {
        cloudRoom: { count: lookup, roomSecret: "a".repeat(64) },
        Socket, realtimeUrl: "wss://test.invalid", publicKey: "test",
        claimHost: async () => ({ host: "A", leaseMs: 12000, count: host.registered }),
      });
    },
  });
  t.after(() => host.room.close());
  host.renew = async n => {
    host.registered = n;
    t.mock.timers.tick(5000);
    await new Promise(resolve => setImmediate(resolve));
  };
  await joined.promise;
  return host;
}

test("a new teacher count applies once, including a change between lookup and joining", async t => {
  const host = await table(t, 2, 3);
  assert.equal(host.state.count, 3);
  host.room.setCount(2);
  host.room.setReady(true);
  await host.renew(3);
  assert.equal(host.state.count, 2);
  assert.ok(host.state.members[0].ready);
  await host.renew(4);
  assert.equal(host.state.count, 4);
  assert.equal(host.state.members[0].ready, false);
  host.room.setCount(3);
  for (const n of [undefined, 7, 4]) {
    await host.renew(n);
    assert.equal(host.state.count, 3);
  }
});

test("a smaller table keeps everyone connected until the moved pupil leaves", async t => {
  const host = await table(t, 3);
  host.handlers.onPacket("b", { kind: "hello", id: "B", name: "Bo" });
  await host.renew(1);
  assert.equal(host.state.count, 2);
  assert.deepEqual(host.state.members.map(m => m.id), ["A", "B"]);
  host.handlers.onDrop("b");
  assert.equal(host.state.count, 1);
});

test("an extra seat cancels a countdown but never reopens a started conversation", async t => {
  const host = await table(t, 1);
  host.room.setReady(true);
  assert.equal(host.state.phase, "countdown");
  host.handlers.onRegisteredCount(2, 1);
  assert.equal(host.state.phase, "waiting");
  assert.equal(host.state.count, 2);
  await host.renew(2);
  assert.equal(host.starts.length, 0);
  host.room.setCount(1);
  host.room.setReady(true);
  await host.renew(2);
  assert.equal(host.state.phase, "started");
  await host.renew(3);
  host.handlers.onPacket("b", { kind: "hello", id: "B", name: "Bo" });
  assert.equal(host.state.count, 1);
  assert.equal(host.state.members.length, 1);
  assert.equal(host.starts.length, 1);
});
