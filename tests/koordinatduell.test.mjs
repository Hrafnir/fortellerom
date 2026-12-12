import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canPlace,
  createLink,
  encode,
  fleetAtRandom,
  fresh,
  outcome,
  score,
  task,
  validDuelMessage,
  xy,
} from "../docs/kafe-duell-regler.js";

test("Every starting point and transformation is inside the chart and resolves to the selected ship", () => {
  for (let p = 0; p <= 80; p++) {
    const [x, y] = xy(p);
    assert.equal(encode(x, y), p);
    assert.deepEqual(xy(task(0, p).start), [-x || 0, y]);
    const shift = task(1, p);
    const [a, b] = xy(shift.start);
    const [, , dx, dy] = shift.clue.match(/-?\d+/g).map(Number);
    assert.ok(shift.start >= 0 && shift.start <= 80);
    assert.deepEqual([a + dx, b + dy], [x, y]);
    assert.deepEqual(xy(task(2, p).start), [y, -x || 0]);
  }
});
test("A valid fleet always fits the board, with gaps and no stationary mirror or rotation", () => {
  for (let i = 0; i < 100; i++) {
    const f = fleetAtRandom();
    assert.equal(f.length, 3);
    assert.ok(f.every((p, j) => canPlace(f, j, p)));
    assert.ok(xy(f[0])[0] !== 0);
    assert.notEqual(f[2], encode(0, 0));
  }
  assert.equal(canPlace([0, 2, 8], 1, 1), false);
  assert.equal(canPlace([0, 2, 8], 1, 81), false);
});
test("Hints and misses cost one point each, hits give at least one point", () => {
  const them = { ...fresh(), fleet: [0, 2, 8] };
  const me = { ...fresh(), plays: [[0], [3, 2], [10, 11, 8]] };
  assert.equal(score(me, them), 6);
  assert.equal(score({ ...me, hint: 7 }, them), 4);
  const misses = { ...me, plays: [[3, 4, 5], [], []] };
  assert.ok(outcome(misses, them, 0).done);
  assert.equal(score(misses, them), 0);
});

function channel() {
  const sent = [];
  const link = createLink(
    (packet) => sent.push(packet),
    () => {},
  );
  const state = () => JSON.parse(JSON.stringify(link.snapshot()));
  const update = (partial) => {
    const { match, fleet, wave, plays, hint } = state();
    link.update({ match, fleet, wave, plays, hint, ...partial });
  };
  return { ...link, sent, state, update };
}
test("Malformed, duplicate and out-of-order input cannot progress a duel", () => {
  const a = channel(),
    b = channel();
  const initial = a.state();
  assert.equal(validDuelMessage(initial), true);
  for (const bad of [
    null,
    [],
    {},
    { ...initial, n: NaN },
    { ...initial, retry: 1 },
    { ...initial, hint: 1 },
    { ...initial, wave: 1 },
    { ...initial, fleet: [0, 1, 8] },
    { ...initial, fleet: ["0", 2, 8] },
    { ...initial, extra: "x" },
    { ...initial, fleet: [0, 2, 8], plays: [[2, 2], [], []] },
    { ...initial, fleet: [0, 2, 8], plays: [[], [2], []] },
    { ...initial, fleet: [0, 2, 8], plays: [[1, 2, 3, 4], [], []] },
  ]) {
    assert.equal(validDuelMessage(bad), false);
    b.receive(bad);
    assert.equal(b.state().ack, 0);
  }
  a.update({ fleet: [0, 2, 8] });
  b.receive(a.state());
  b.receive(a.state());
  b.receive(initial);
  assert.equal(b.state().ack, 2);
  b.receive({ ...a.state(), n: 3, fleet: [0, 22, 8] });
  b.receive({ ...a.state(), n: 3, plays: [[0], [], []], wave: 1 });
  assert.equal(b.state().ack, 2);
  a.close();
  b.close();
});
test("Both sides can lose a message or just its reply, then finish and play again", async () => {
  const a = channel(),
    b = channel();
  await Promise.resolve();
  a.update({ fleet: [0, 2, 8] });
  b.update({ fleet: [72, 74, 80] });
  a.receive(b.state());
  await Promise.resolve();
  a.retry();
  const retry = a.sent.at(-1);
  assert.equal(retry.retry, true);
  b.receive(retry);
  await Promise.resolve();
  // Drop b's first acknowledgement. The duplicate must still elicit a reply.
  const count = b.sent.length;
  b.receive(retry);
  await Promise.resolve();
  assert.equal(b.sent.length, count + 1);
  a.receive(b.sent.at(-1));
  for (let i = 0; i < 3; i++) {
    for (const [player, other] of [
      [a, b],
      [b, a],
    ]) {
      const plays = player.state().plays;
      plays[i].push(other.state().fleet[i]);
      player.update({ plays });
      other.receive(player.state());
      assert.equal(other.state().ack, player.state().n);
    }
    a.update({ wave: i + 1 });
    b.receive(a.state());
    b.update({ wave: i + 1 });
    a.receive(b.state());
  }
  assert.deepEqual(a.state().fleet, []);
  assert.deepEqual(b.state().fleet, []);
  assert.equal(a.state().match, 1);
  assert.equal(b.state().match, 1);
  a.close();
  b.close();
});
