import test from "node:test";
import assert from "node:assert/strict";
import {
  distribute,
  emptySeats,
  parseRoster,
  swapSeats,
} from "../docs/klasse-fordeling.js";

const roster = (n) =>
  Array.from({ length: n }, (_, index) => "Elev " + (index + 1));
const namesAt = (seats) => seats.map((s) => s.name).filter(Boolean);
const countsAt = (seats) =>
  Array.from(
    { length: 10 },
    (_, i) => namesAt(seats.slice(i * 3, i * 3 + 3)).length,
  );

test("an Excel row becomes one name, including duplicate pupils, blank lines and compound names", () => {
  assert.deepEqual(
    parseRoster(
      "  Anne-Mari\tHansen\r\n\t \r\nOle Martin\tØdegård\rAnne-Mari Hansen",
    ),
    ["Anne-Mari Hansen", "Ole Martin Ødegård", "Anne-Mari Hansen"],
  );
  assert.equal(parseRoster(roster(30).join("\n")).length, 30);
  assert.throws(() => parseRoster(roster(31).join("\n")), /30/);
  assert.throws(() => parseRoster("x".repeat(61)), /60/);
});

test("ordered and random assignment balance small classes and conserve every entry", () => {
  for (let n = 0; n <= 30; n++) {
    const input = roster(n);
    const ordered = distribute(emptySeats(), input, { randomize: false });
    assert.deepEqual(namesAt(ordered), input);
    const counts = countsAt(ordered).filter(Boolean);
    assert.equal(counts.length, Math.ceil(n / 3));
    assert.ok(counts.every((count) => count <= 3 && (n === 1 || count >= 2)));
    const shuffled = distribute(emptySeats(), input, { random: () => 0 });
    assert.deepEqual(namesAt(shuffled).sort(), [...input].sort());
    if (n > 1) assert.notDeepEqual(namesAt(shuffled), input);
  }
  assert.deepEqual(
    countsAt(distribute(emptySeats(), roster(7))).filter(Boolean),
    [3, 2, 2],
  );
});

test("shuffle keeps duplicate locked names in their exact seats through repeated draws", () => {
  const input = emptySeats();
  input[17] = { name: "Alex", locked: true };
  input[29] = { name: "Alex", locked: true };
  const roster = ["Alex", "Mia", "Alex", "Iben", "Alex", "Nora", "Even"];
  const before = structuredClone(input);
  const first = distribute(input, roster, { random: () => 0 });
  const next = distribute(first, roster, { random: () => 0.99 });
  assert.deepEqual(input, before);
  for (const plan of [first, next]) {
    assert.deepEqual(plan[17], input[17]);
    assert.deepEqual(plan[29], input[29]);
    assert.notEqual(plan[29], input[29]);
    assert.deepEqual(namesAt(plan).sort(), [...roster].sort());
    assert.deepEqual(countsAt(plan).filter(Boolean).sort(), [2, 2, 3]);
  }
  assert.notDeepEqual(namesAt(next), namesAt(first));
  const firstBefore = structuredClone(first);
  assert.throws(() => distribute(first, ["Alex", "Mia"]), /Alex.*låst/);
  assert.deepEqual(first, firstBefore);
});

test("far-apart locks can require more active tables; avoid extra singletons where possible", () => {
  const seats = emptySeats();
  for (const [i, name] of [
    [0, "A"],
    [14, "B"],
    [29, "C"],
  ])
    seats[i] = { name, locked: true };
  const plan = distribute(seats, ["A", "B", "C", "D", "E", "F"]);
  assert.deepEqual(countsAt(plan), [2, 0, 0, 0, 2, 0, 0, 0, 0, 2]);
});

test("manual moves and full-table swaps leave all other seat locks and the input intact", () => {
  const original = distribute(emptySeats(), roster(30), { randomize: false });
  original[6].locked = true;
  const before = structuredClone(original);
  const swapped = swapSeats(original, 1, 29);
  assert.deepEqual(swapped[1], original[29]);
  assert.deepEqual(swapped[29], original[1]);
  assert.throws(() => swapSeats(original, 6, 28), /låst/);
  assert.throws(() => swapSeats(original, 28, 6), /låst/);
  assert.deepEqual(original, before);
  const seats = emptySeats();
  seats[1].name = "Anne";
  const moved = swapSeats(seats, 1, 29);
  assert.equal(moved[29].name, "Anne");
  assert.equal(moved[1].name, "");
  assert.deepEqual(namesAt(moved), namesAt(seats));
  assert.throws(() => swapSeats(seats, 0, 1), /elev/);
  assert.throws(() => swapSeats(seats, 1, 30), /plass/);
});
