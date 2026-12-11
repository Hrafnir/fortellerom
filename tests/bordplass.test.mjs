import assert from "node:assert/strict";
import test from "node:test";
import { takeSeat } from "../docs/kafe-bordplass.js";

test("two tabs cannot both enter the same table and a reload keeps its anonymous seat", async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      getItem: (key) => values.get(key),
      setItem: (key, value) => values.set(key, value),
    },
    configurable: true,
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  });
  const group = "samtale/klasse1234";
  const secret = "c".repeat(64);
  const [a, b] = await Promise.all([
    takeSeat(group, secret),
    takeSeat(group, secret),
  ]);
  assert.equal([a, b].filter(Boolean).length, 1);
  const first = a || b;
  t.after(first.release);
  assert.match(first.id, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
  const other = await takeSeat(group, "e".repeat(64));
  t.after(other.release);
  assert.notEqual(first.id, other.id);
  first.release();
  await new Promise((resolve) => setImmediate(resolve));
  const again = await takeSeat(group, secret);
  t.after(again.release);
  assert.equal(again.id, first.id);
  const stored = JSON.stringify([...values]);
  for (const value of [group, secret, first.id])
    assert.ok(!stored.includes(value));
});

test("a blocked storage area does not block a pupil from joining", async (t) => {
  const first = await takeSeat("test-open");
  t.after(first.release);
  assert.ok(first.id);
  assert.equal(await takeSeat("test-open"), null);
});
