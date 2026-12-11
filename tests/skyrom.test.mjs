import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { createGroupRoom } from "../docs/kafe-grupperom.js";
import { createCloudTransport } from "../docs/kafe-skyrom.js";

async function until(predicate, timeout = 2400) {
  const deadline = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() >= deadline) throw Error("Timed out waiting for the room");
    await wait(10);
  }
}

function broker(t, leaseMs = 12000) {
  const sockets = new Set(),
    sent = [],
    hosts = new Map();
  class Socket {
    constructor() {
      sockets.add(this);
      this.readyState = 1;
      queueMicrotask(() => this.onopen?.());
    }
    send(data) {
      const event = JSON.parse(data);
      sent.push(event);
      if (event.event === "phx_join" || event.event === "heartbeat") {
        if (event.event === "phx_join") this.topic = event.topic;
        queueMicrotask(() =>
          this.onmessage?.({
            data: JSON.stringify({
              topic: event.topic,
              ref: event.ref,
              event: "phx_reply",
              payload: { status: "ok" },
            }),
          }),
        );
      } else {
        assert.equal(event.event, "broadcast");
        for (const peer of sockets)
          if (peer !== this && peer.topic === event.topic)
            queueMicrotask(() => peer.onmessage?.({ data }));
      }
    }
    close() {
      sockets.delete(this);
      this.readyState = 3;
    }
  }
  function join(name, secret = "b".repeat(64), id) {
    const pupil = { board: [], starts: [] };
    pupil.room = createGroupRoom({
      group: "samtale/TEST",
      name,
      id,
      onState: (state) => (pupil.state = state),
      onMessage: (peer, data) => pupil.board.push([peer, data]),
      onStart: (event) => pupil.starts.push(event),
      transport: (h) =>
        createCloudTransport(h, {
          cloudRoom: { roomSecret: secret },
          realtimeUrl: "wss://test.invalid/realtime/v1/websocket",
          publicKey: "public",
          Socket,
          claimHost: async ({ roomSecret }, id) => {
            if (!hosts.has(roomSecret)) hosts.set(roomSecret, id);
            return { host: hosts.get(roomSecret), leaseMs };
          },
        }),
    });
    t.after(() => pupil.room.close());
    return pupil;
  }
  return { join, sent, sockets };
}

test("a new guest connection reclaims one seat, ignoring old votes, marks and late departure", async (t) => {
  const { join } = broker(t);
  const host = join("A");
  await until(() => host.state?.isHost);
  const first = join("Eva"),
    other = join("Eva");
  await until(() =>
    [host, first, other].every((p) => p.state?.members.length === 3),
  );
  first.room.setReady(true);
  await until(() => host.state.members.some((m) => m.ready));
  const back = join("Eva", undefined, first.room.id);
  const group = [host, back, other];
  await until(() =>
    group.every(
      (p) =>
        p.state?.members.length === 3 && p.state.members.every((m) => !m.ready),
    ),
  );
  first.room.broadcast({ type: "old" });
  first.room.setReady(true);
  await wait(30);
  first.room.close();
  back.room.broadcast({ type: "new" });
  await until(() => host.board.some(([, m]) => m.type === "new"));
  for (const p of [host, other]) {
    assert.deepEqual(p.board, [[back.room.id, { type: "new" }]]);
    assert.equal(p.state.members.filter((m) => m.name === "Eva").length, 2);
    assert.equal(p.state.count, 3);
    assert.ok(p.state.members.every((m) => !m.ready));
  }
  for (const p of group) p.room.setReady(true);
  await until(() => group.every((p) => p.state.phase === "countdown"));
});

test("a reloaded coordinator reuses its lease and immediately restores the table", async (t) => {
  const { join } = broker(t);
  const host = join("A");
  await until(() => host.state?.isHost);
  const b = join("B"),
    c = join("C");
  await until(() => [host, b, c].every((p) => p.state?.members.length === 3));
  host.room.close();
  const replacement = join("A", undefined, host.room.id);
  const group = [replacement, b, c];
  await until(() => group.every((p) => p.state?.members.length === 3));
  assert.equal(replacement.state.isHost, true);
  for (const p of group) p.room.setReady(true);
  await until(() => group.every((p) => p.state.phase === "countdown"));
});

test("a crashed browser without a departure message stops occupying a fourth seat", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let elapsed = 0;
  t.mock.method(performance, "now", () => elapsed);
  const { join, sockets } = broker(t, 60000);
  const group = [join("A"), join("B"), join("C")];
  await until(() => group.every((p) => p.state?.members.length === 3));
  const extra = join("D");
  await until(() =>
    [...group, extra].every((p) => p.state?.members.length === 4),
  );
  // The host has no way to receive a close event on a broadcast channel.
  [...sockets].at(-1).close();
  extra.room.close();
  for (const step of [4500, 4500, 4500, 1500]) {
    elapsed += step;
    t.mock.timers.tick(step);
    await wait(30);
  }
  await until(() => group.every((p) => p.state?.members.length === 3));
  for (const p of group) {
    assert.equal(p.state.count, 3);
    p.room.setReady(true);
  }
  await until(() => group.every((p) => p.state.phase === "countdown"));
});

test("encrypted cloud board connects three pupils without WebRTC, isolates tables and rejects replay", async (t) => {
  const { join, sent, sockets } = broker(t);
  const group = [join("Elev 1"), join("Elev 2"), join("Elev 3")],
    other = join("Elev 4", "a".repeat(64));
  await until(
    () =>
      group.every((p) => p.state?.members.length === 3) &&
      other.state?.connected,
  );
  const [a, b, c] = group;
  const mark = { type: "ink", text: "Felles eksempel" };
  a.room.broadcast(mark);
  await until(() => b.board.length === 1 && c.board.length === 1);
  assert.deepEqual(b.board, [[a.room.id, mark]]);
  assert.deepEqual(c.board, b.board);
  const last = sent.findLast((e) => e.event === "broadcast");
  for (const ws of sockets) {
    ws.onmessage({ data: JSON.stringify({ ...last, topic: ws.topic }) });
    ws.onmessage({
      data: JSON.stringify({
        ...last,
        payload: { event: "board", payload: { box: "not-encrypted" } },
      }),
    });
  }
  for (let i = 0; i < 8; i++)
    b.room.send(c.room.id, {
      type: "chunk",
      offset: i * 12288,
      data: "a".repeat(16384),
    });
  await until(() => c.board.length === 9);
  assert.deepEqual(
    c.board.slice(1).map((x) => x[1].offset),
    Array.from({ length: 8 }, (_, i) => i * 12288),
  );
  assert.equal(b.board.length, 1);
  assert.equal(a.board.length, 0);
  assert.equal(other.board.length, 0);
  assert.doesNotMatch(
    JSON.stringify(sent),
    /Elev [1234]|Felles eksempel|aaaaaaaaaaaaaaaaaaa|bbbbbbbbbbbbbbbbbbb/,
  );
  a.room.setReady(true);
  b.room.setReady(true);
  await until(() =>
    group.every((p) => p.state.members.filter((m) => m.ready).length === 2),
  );
  assert.ok(group.every((p) => p.state.phase === "waiting"));
  c.room.setReady(true);
  await until(() => group.every((p) => p.state.phase === "countdown"));
  a.room.setReady(false);
  await until(() =>
    group.every(
      (p) =>
        p.state.phase === "waiting" && !p.state.members.some((m) => m.ready),
    ),
  );
  assert.equal(other.state.members.length, 1);
  const leaving = group.find((p) => !p.state.isHost);
  leaving.room.close();
  const remaining = group.filter((p) => p !== leaving);
  await until(() => remaining.every((p) => p.state.members.length === 2));
  const returning = join("Ny elev");
  await until(() =>
    [...remaining, returning].every((p) => p.state?.members.length === 3),
  );
  for (const p of [...remaining, returning, other]) p.room.close();
  assert.equal(sockets.size, 0);
});

test("four cloud pupils see each other's board and wait for all four votes", async (t) => {
  const { join } = broker(t);
  const pupils = ["A", "B", "C", "D"].map((name) => join(name));
  await until(() => pupils.every((p) => p.state?.members.length === 4));
  for (const p of pupils) {
    assert.equal(p.state.count, 4);
    p.room.broadcast({ image: p.room.id });
  }
  await until(() => pupils.every((p) => p.board.length === 3));
  for (const p of pupils) {
    assert.deepEqual(
      new Set(p.board.map(([id]) => id)),
      new Set(pupils.filter((other) => other !== p).map((q) => q.room.id)),
    );
  }
  for (const p of pupils.slice(0, 3)) p.room.setReady(true);
  await until(() =>
    pupils.every((p) => p.state.members.filter((m) => m.ready).length === 3),
  );
  assert.ok(pupils.every((p) => p.state.phase === "waiting"));
  pupils[3].room.setReady(true);
  await until(() => pupils.every((p) => p.state.phase === "countdown"));
});

test("a coordinator reconnect resets votes and restores the shared board", async (t) => {
  const { join } = broker(t);
  const group = [join("Første"), join("Andre"), join("Tredje")];
  await until(() => group.every((p) => p.state?.members.length === 3));
  for (const p of group) p.room.setReady(true);
  await until(() => group.every((p) => p.state.phase === "countdown"));
  const host = group.find((p) => p.state.isHost);
  host.room.retry();
  assert.equal(host.state.connected, false);
  await until(
    () =>
      group.every(
        (p) =>
          p.state.phase === "waiting" &&
          p.state.members.length === 3 &&
          p.state.members.every((m) => !m.ready),
      ),
    4000,
  );
  assert.ok(group.every((p) => !p.starts.length));
  host.room.broadcast({ type: "choice", image: "test" });
  await until(() =>
    group.filter((p) => p !== host).every((p) => p.board.length === 1),
  );
});

test("a closed cloud room cannot silently become a local room or keep polling", async (t) => {
  let error,
    sockets = 0,
    closed = 0;
  const transport = createCloudTransport(
    {
      id: crypto.randomUUID(),
      onOffline: (msg, issue) => {
        error = { msg, issue };
      },
      onOpen: () => assert.fail("Expired room opened"),
    },
    {
      cloudRoom: { roomSecret: "f".repeat(64) },
      realtimeUrl: "wss://test.invalid/",
      publicKey: "public",
      claimHost: async () => {
        throw Object.assign(new Error("Ended"), { status: 404 });
      },
      Socket: class {
        constructor() {
          sockets++;
          queueMicrotask(() => this.onopen?.());
        }
        send(raw) {
          const { ref, topic } = JSON.parse(raw);
          this.onmessage({
            data: JSON.stringify({
              ref,
              topic,
              event: "phx_reply",
              payload: { status: "ok" },
            }),
          });
        }
        close() {
          closed++;
        }
      },
    },
  );
  t.after(() => transport.close());
  await until(() => error);
  assert.equal(sockets, 1);
  assert.equal(closed, 1);
  assert.equal(error.issue, "room");
  assert.match(error.msg, /stengt/);
  assert.equal(transport.send("0", {}), false);
});
