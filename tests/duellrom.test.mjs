import test from "node:test";
import assert from "node:assert/strict";
import { createDuelPair } from "../docs/kafe-duellrom.js";
import { createLink } from "../docs/kafe-duell-regler.js";
import { readSheets } from "../docs/kafe-regneark.js";
import { readBoard, packBoard } from "../docs/kafe-bord.js";
import { encodeTemplate, readTemplate } from "../docs/klasse-mal.js";
import { makeTemplate, savedTemplate } from "../docs/kafe-fag.js";

function table(t) {
  const players = {},
    outbox = [];
  const roster = ["A", "B", "C", "D"].map((id) => ({ id, name: id }));
  for (const { id } of roster) {
    const player = (players[id] = { moves: [] });
    player.pair = createDuelPair({
      id,
      send: (to, msg) => outbox.push([id, to, structuredClone(msg)]),
      onChange: (state) => {
        player.state = state;
      },
      onMove: (data) => player.moves.push(data),
    });
    player.pair.roster(roster);
    t.after(() => player.pair.allow(false));
  }
  return {
    ...players,
    roster,
    outbox,
    flush() {
      while (outbox.length) {
        const [from, to, msg] = outbox.shift();
        players[to].pair.receive(from, msg);
      }
    },
  };
}

test("school groups require teacher opt-in, mutual consent and the current peer and ticket", (t) => {
  const { A, B, C, D, flush, outbox, roster } = table(t);
  A.pair.challenge("B");
  assert.equal(outbox.length, 0);
  for (const p of [A, B, C, D]) p.pair.allow(true);
  A.pair.challenge("X");
  assert.equal(outbox.length, 0);
  A.pair.challenge("B");
  const inv = outbox[0][2];
  C.pair.receive("A", inv);
  B.pair.receive("X", inv);
  assert.equal(C.state.current, undefined);
  assert.equal(B.state.current, undefined);
  flush();
  assert.equal(B.state.current.phase, "offered");
  B.pair.accept();
  C.pair.challenge("D");
  flush();
  D.pair.accept();
  flush();
  assert.equal(A.state.current.phase, "playing");
  assert.equal(D.state.current.phase, "playing");
  const link = createLink(
    () => {},
    () => {},
  );
  const data = link.snapshot();
  link.close();
  A.pair.move(data);
  assert.equal(outbox.length, 1);
  const packet = outbox[0][2];
  B.pair.receive("C", packet);
  B.pair.receive("A", { ...packet, ticket: "1".repeat(36) });
  B.pair.receive("A", { ...packet, data: { ...data, fleet: [999] } });
  assert.deepEqual(B.moves, []);
  flush();
  assert.deepEqual(B.moves, [data]);
  assert.deepEqual(C.moves, []);
  A.pair.roster([]);
  assert.equal(A.state.online, false);
  A.pair.move(data);
  assert.equal(outbox.length, 0);
  A.pair.roster(roster);
  flush();
  assert.equal(A.state.online, true);
  assert.equal(A.state.current.ticket, inv.ticket);
  B.pair.allow(false);
  flush();
  B.pair.receive("A", packet);
  assert.equal(B.moves.length, 1);
  assert.equal(A.state.current, undefined);
  assert.equal(D.state.current.phase, "playing");
});

test("crossed invites start one match, dropped acknowledgements recover and pending invites expire", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { A, B, outbox, flush } = table(t);
  A.pair.allow(true);
  B.pair.allow(true);
  B.pair.challenge("A");
  A.pair.challenge("B");
  flush();
  assert.equal(A.state.current.ticket, B.state.current.ticket);
  assert.equal(A.state.current.phase, "playing");
  B.pair.leave();
  flush();
  A.pair.challenge("B");
  flush();
  B.pair.accept();
  outbox.length = 0;
  t.mock.timers.tick(4000);
  flush();
  assert.equal(A.state.current.phase, "playing");
  A.pair.leave();
  flush();
  A.pair.challenge("B");
  flush();
  t.mock.timers.tick(45000);
  assert.equal(A.state.current, undefined);
  assert.equal(B.state.current, undefined);
});

test("only the marked teacher JPEG enables the duel, including in a downloaded board", async () => {
  const tag = new TextEncoder().encode("KAFEDUELL1\n");
  const blob = new Blob([new Uint8Array([255, 216, 255, 254, 0, tag.length + 2, ...tag, 255, 217])]);
  const title = "Koordinatduellen";
  const file = packBoard(
    { group: "test", task: "Tegn", title: "Prøve", resolution: 480, format: "auto" },
    [
      { id: "a", title, blob: blob.slice(0, 5) },
      { id: "b", title: "Bilde", blob },
      { id: "c", title, blob },
    ],
  );
  const task = await readSheets(await readBoard(file));
  assert.deepEqual(
    task.images.map((i) => i.duel),
    [undefined, undefined, true],
  );
});

test("only opted-in tables keep duel permission when a teacher reopens a template", async () => {
  const item = { text: "Finn origo", pictures: [], boards: [] };
  const source = {
    title: "Koordinater",
    minutes: 10,
    size: 4,
    count: 2,
    resolution: 480,
    common: false,
    rubric: { ...savedTemplate(makeTemplate("matematikk"), "", 3), id: "matematikk" },
    tasks: [item, { ...item, duel: true }],
  };
  const restored = await readTemplate(await encodeTemplate(source));
  assert.deepEqual(restored.tasks, source.tasks);
});
