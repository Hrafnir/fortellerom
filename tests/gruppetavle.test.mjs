import test from "node:test";
import assert from "node:assert/strict";
import { createGroupBoard } from "../docs/kafe-gruppetavle.js";
import { orderedPages } from "../docs/kafe-elevtavler.js";
import { visibleMarks } from "../docs/kafe-ink.js";
import {
  decodeSession,
  encodeCheckedSession,
  imageAt,
  newSession,
} from "../docs/kafe-store.js";

function table() {
  const pupils = new Map(),
    queue = [],
    links = new Set();
  const link = (a, b) => [a, b].sort().join("/");
  function seat(id) {
    const state = {
      images: [],
      selected: null,
      changes: [],
      peers: [],
      time: 0,
    };
    function send(to, msg) {
      if (links.has(link(id, to)))
        queue.push({ from: id, to, msg: JSON.parse(JSON.stringify(msg)) });
    }
    state.board = createGroupBoard({
      id,
      name: "Elev " + id,
      send,
      broadcast(msg) {
        for (const to of pupils.keys()) if (to !== id) send(to, msg);
      },
      time: () => state.time,
      onImages: (items) => {
        state.images = items;
      },
      onSelect: (key) => {
        state.selected = key;
        state.changes.push(key);
      },
      onPeers: (peers) => {
        state.peers = peers;
      },
    });
    pupils.set(id, state);
    return state;
  }
  async function flush() {
    while (queue.length) {
      const { from, to, msg } = queue.shift();
      if (links.has(link(from, to)))
        await pupils.get(to).board.receive(from, msg);
    }
  }
  function join(a, b) {
    links.add(link(a, b));
    pupils.get(a).board.peerJoined(b);
    pupils.get(b).board.peerJoined(a);
  }
  function leave(a, b) {
    links.delete(link(a, b));
    pupils.get(a).board.peerLeft(b);
    pupils.get(b).board.peerLeft(a);
  }
  return { seat, join, leave, flush };
}
function image(id, size = 512) {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 17) % 256;
  bytes.set([255, 216]);
  return {
    id,
    title: "Bilde " + id,
    blob: new Blob([bytes], { type: "image/jpeg" }),
  };
}

const liveFraction = { kind: "math", text: "1/", image: "side", color: "#124578", x: 124, y: 300 };
const liveBox = { kind: "text", object: "b", x: 20, y: 30, w: 120, h: 120, angle: 0, color: "#334455",
  size: 30, text: "En", paper: "yellow", image: null };

test("two pupils write at once, with timely partial fractions, trailing changes and no draft history", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const room = table(), a = room.seat("a"), b = room.seat("b"), c = room.seat("c");
  room.join("a", "b");
  a.board.writing({ ...liveFraction, selection: [1, 1], calculator: "private" });
  b.board.writing(liveBox);
  await room.flush();
  assert.deepEqual(b.peers[0].writing, liveFraction);
  assert.deepEqual(a.peers[0].writing, liveBox);
  for (const text of ["1/2", "1/2+", "1/2+2/"]) a.board.writing({ ...liveFraction, text });
  await room.flush();
  assert.equal(b.peers[0].writing.text, "1/");
  t.mock.timers.tick(160);
  await room.flush();
  assert.equal(b.peers[0].writing.text, "1/2+2/");
  room.join("a", "c");
  await room.flush();
  assert.equal(c.peers[0].writing.text, "1/2+2/");
  a.board.writing({ ...liveFraction, text: "1/2+2/3" });
  a.board.writing(null);
  b.board.writing({ ...liveBox, text: "ny" });
  b.board.mark({ ...liveBox, text: "ferdig", t: 0 });
  await room.flush();
  t.mock.timers.tick(4500);
  await room.flush();
  for (const seat of [a, b, c]) assert.equal(seat.peers[0].writing, null);
  assert.deepEqual(a.peers[0].drawings.map(m => m.text), ["ferdig"]);
  assert.deepEqual(b.peers[0].drawings, []);
});

test("late or invalid previews cannot restore a discarded draft or hide a committed mark", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const room = table(), a = room.seat("a"), b = room.seat("b");
  room.join("a", "b");
  await room.flush();
  const receive = (revision, entry, index = 0) =>
    b.board.receive("a", { type: "writing", revision, entry, index });
  receive(1, liveBox);
  receive(3, null);
  receive(2, liveBox);
  receive(4, { ...liveFraction, y: 5000 });
  receive(4, { ...liveBox, text: "x".repeat(1201) });
  receive(4, { ...liveBox, removed: true, x: -10 });
  assert.equal(b.peers[0].writing, null);
  receive(4, liveFraction);
  a.board.mark({ ...liveBox, t: 0 });
  await room.flush();
  receive(5, liveBox);
  assert.equal(b.peers[0].writing, null);
  receive(6, liveFraction, 1);
  t.mock.timers.tick(12001);
  assert.equal(b.peers[0].writing, null);
  receive(7, liveBox, 1);
  room.leave("a", "b");
  assert.equal(b.peers[0].writing, null);
  assert.deepEqual(b.peers[0].drawings, [{ ...liveBox, t: 0 }]);
});

test("concurrent blank pages keep separate ink and consistent names, including for late arrivals", async () => {
  const t = table(),
    a = t.seat("a"),
    b = t.seat("b");
  t.join("a", "b");
  await t.flush();
  const page = () => ({
    ...image("tavle-" + crypto.randomUUID()),
    title: "Tavle 2",
  });
  const left = page(),
    right = page();
  a.board.setOwnImages([left]);
  b.board.setOwnImages([right]);
  await t.flush();
  const mark = (image, t) => ({
    kind: "text",
    image,
    t,
    x: 40,
    y: 50,
    color: "#112244",
    text: "Test " + t,
  });
  const history = [null, left.id, right.id, null].map((image, t) => ({
    image,
    t,
  }));
  for (const { image, t: time } of history) {
    a.time = b.time = time;
    a.board.select(image);
    if (time < 3) a.board.mark(mark(image, time));
    await t.flush();
    assert.equal(b.selected, image);
  }
  const c = t.seat("c");
  c.time = 3;
  t.join("a", "c");
  t.join("b", "c");
  await t.flush();
  const pages = orderedPages(c.images);
  assert.deepEqual(pages.map((i) => i.title), ["Tavle 2", "Tavle 3"]);
  for (const pupil of [a, b]) {
    const ordered = orderedPages([image("foto"), ...pupil.images]);
    assert.deepEqual(
      ordered.map((i) => i.id),
      pages.map((i) => i.id),
    );
  }
  const session = newSession("Flere tavler");
  session.images = pages;
  session.duration = 4;
  session.people = [
    {
      id: "a",
      name: "Test",
      offset: 0,
      end: 4,
      history,
      drawings: c.peers.find((p) => p.id === "a").drawings,
      blob: new Blob(["test"], { type: "video/webm" }),
    },
  ];
  const saved = await decodeSession(await encodeCheckedSession(session));
  const [person] = saved.people;
  assert.equal(saved.images.length, 2);
  for (const { image, t } of history) {
    assert.equal(imageAt(person, t), image);
    const marks = visibleMarks(person.drawings, image, t);
    assert.deepEqual(
      marks.map((m) => m.text),
      ["Test " + (image === null ? 0 : t)],
    );
  }
});

test("teacher pictures come from the desk, while choices follow the group across revisions", async () => {
  const t = table(), a = t.seat("a"), b = t.seat("b");
  const first = image("oppgave-" + "a".repeat(64)),
    second = image("oppgave-" + "b".repeat(64));
  a.board.setBaseImages([first, second]);
  t.join("a", "b");
  a.board.select(second.id);
  await t.flush();
  assert.equal(b.images.length, 0);
  b.board.setBaseImages([first, second]);
  assert.equal(b.selected, second.id);
  a.board.setBaseImages([first]);
  b.board.setBaseImages([first]);
  await t.flush();
  assert.equal(a.selected, first.id);
  assert.equal(b.selected, first.id);
  assert.equal(b.images.length, 1);
});

test("a large prepared picture is transferred in windows, chosen at every seat and stays hidden locally", async () => {
  const t = table(),
    a = t.seat("a"),
    b = t.seat("b"),
    c = t.seat("c");
  const photo = image("foto", 280000),
    next = image("annet");
  a.board.setOwnImages([photo]);
  t.join("a", "b");
  t.join("a", "c");
  t.join("b", "c");
  await t.flush();
  for (const pupil of [a, b, c]) {
    assert.equal(pupil.selected, photo.id);
    assert.deepEqual(
      await pupil.images[0].blob.arrayBuffer(),
      await photo.blob.arrayBuffer(),
    );
  }
  b.board.setHidden(photo.id, true);
  assert.equal(b.images[0].hidden, true);
  assert.equal(b.selected, null);
  a.board.setOwnImages([photo, next]);
  await t.flush();
  assert.deepEqual(c.changes, [photo.id, next.id]);
  for (const pupil of [a, b, c]) assert.equal(pupil.selected, next.id);
  c.board.select(photo.id);
  await t.flush();
  assert.equal(b.selected, null);
  assert.equal(a.selected, photo.id);
  b.board.setHidden(photo.id, false);
  assert.equal(b.selected, photo.id);
  b.board.select(next.id);
  c.board.select(photo.id);
  await t.flush();
  assert.equal(a.selected, b.selected);
  assert.equal(b.selected, c.selected);
});

test("all four seats exchange images and keep three distinct layers of peer contributions", async () => {
  const t = table();
  const ids = ["a", "b", "c", "d"];
  const pupils = ids.map((id) => t.seat(id));
  for (const [i, id] of ids.entries())
    for (const peer of ids.slice(0, i)) t.join(id, peer);
  await t.flush();
  pupils[3].board.setOwnImages([image("fourth")]);
  await t.flush();
  for (const [i, pupil] of pupils.entries()) {
    assert.equal(pupil.selected, "fourth");
    pupil.time = 1;
    pupil.board.mark({ image: "fourth", kind: "laser", t: 1, x: i, y: 12 });
  }
  await t.flush();
  for (const [i, pupil] of pupils.entries()) {
    assert.equal(pupil.peers.length, 3);
    for (const peer of pupil.peers) {
      assert.notEqual(peer.id, ids[i]);
      assert.equal(peer.drawings.length, 1);
      assert.equal(peer.drawings[0].x, ids.indexOf(peer.id));
    }
  }
});

test("a later seat gets teacher pictures from the first laptop and the shared marks retain authorship", async () => {
  const t = table(),
    a = t.seat("a"),
    b = t.seat("b");
  a.board.setBaseImages([image("laerer")]);
  t.join("a", "b");
  await t.flush();
  const mark = {
    image: "laerer",
    t: 1,
    kind: "text",
    x: 10,
    y: 40,
    text: "Her",
    color: "#112244",
  };
  a.time = 2;
  b.time = 2;
  a.board.mark(mark);
  await t.flush();
  assert.deepEqual(b.peers.find((p) => p.id === "a").drawings, [mark]);
  const c = t.seat("c");
  c.time = 2;
  t.join("b", "c");
  t.join("a", "c");
  await t.flush();
  assert.equal(c.selected, "laerer");
  assert.equal(c.images[0].source, "Læreren");
  assert.deepEqual(c.peers.find((p) => p.id === "a").drawings, [mark]);
  t.leave("a", "c");
  t.join("a", "c");
  await t.flush();
  assert.deepEqual(c.peers.find((p) => p.id === "a").drawings, [mark]);
  b.board.setOwnImages([image("annet")]);
  await t.flush();
  assert.equal(c.selected, "annet");
  b.board.setOwnImages([]);
  await t.flush();
  assert.deepEqual(
    c.images.map((i) => i.id),
    ["laerer"],
  );
  assert.equal(c.selected, null);
});

test("a fresh editor recovers previous work and its own shared page without resetting the group's ink", async () => {
  const room = table(), a = room.seat("a"), b = room.seat("b");
  room.join("a", "b");
  b.board.setOwnImages([image("side")]);
  const ink = { kind: "text", image: "side", t: 0, x: 55, y: 56, color: "#124578", text: "før" };
  b.board.mark(ink);
  await room.flush();
  room.leave("a", "b");
  b.board.close();
  const back = room.seat("b");
  room.join("a", "b");
  await room.flush();
  assert.equal(back.selected, "side");
  assert.equal(back.images[0].id, "side");
  back.board.mark({ ...ink, text: "etter" });
  await room.flush();
  assert.deepEqual(a.peers.flatMap(p => p.drawings.map(m => m.text)).sort(), ["etter", "før"]);
  assert.deepEqual(back.peers.flatMap(p => p.drawings.map(m => m.text)), ["før"]);
  room.leave("a", "b");
  room.join("a", "b");
  await room.flush();
  assert.equal(a.peers.flatMap(p => p.drawings).length, 2);
  assert.equal(back.peers.flatMap(p => p.drawings).length, 1);
});

test("distinct contributors can share identical originals; a surviving pupil can supply the image to a late pupil", async () => {
  const t = table(),
    a = t.seat("a"),
    b = t.seat("b"),
    photo = image("sammen");
  a.board.setOwnImages([photo]);
  b.board.setOwnImages([photo]);
  t.join("a", "b");
  await t.flush();
  a.board.setOwnImages([]);
  await t.flush();
  assert.equal(a.images.length, 1);
  a.board.select("sammen");
  await t.flush();
  t.leave("a", "b");
  const c = t.seat("c");
  t.join("a", "c");
  await t.flush();
  assert.equal(c.selected, "sammen");
  assert.deepEqual(
    await c.images[0].blob.arrayBuffer(),
    await photo.blob.arrayBuffer(),
  );
});

test("media and marking messages from outside the table or with invalid data are ignored", async () => {
  const t = table(),
    a = t.seat("a"),
    b = t.seat("b");
  t.join("a", "b");
  await t.flush();
  const ink = {
    type: "ink",
    index: 0,
    clock: 1,
    m: { t: 1, image: null, kind: "laser", x: 45, y: 45 },
  };
  a.board.receive("other", ink);
  a.board.receive("b", { ...ink, m: { ...ink.m, x: 1200 } });
  assert.deepEqual(a.peers.find((p) => p.id === "b").drawings, []);
  b.board.setOwnImages([
    { id: "fake", title: "Uleselig", blob: new Blob(["not a jpeg"]) },
  ]);
  await t.flush();
  assert.equal(a.images.length, 0);
  assert.equal(a.selected, null);
});

test("an arriving pupil with a prepared photo keeps the established group's current board", async () => {
  const t = table(),
    a = t.seat("a"),
    b = t.seat("b");
  a.board.setOwnImages([image("allerede-vist")]);
  t.join("a", "b");
  await t.flush();
  const newcomer = t.seat("z");
  newcomer.board.setOwnImages([image("ny-fil")]);
  t.join("a", "z");
  t.join("b", "z");
  await t.flush();
  for (const pupil of [a, b, newcomer]) {
    assert.equal(pupil.selected, "allerede-vist");
    assert.deepEqual(
      new Set(pupil.images.map((i) => i.id)),
      new Set(["allerede-vist", "ny-fil"]),
    );
  }
});
