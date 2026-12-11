import test from "node:test";
import assert from "node:assert/strict";
import {
  distribute,
  emptySeats,
  parseRoster,
  resizeSeats,
  swapSeats,
} from "../docs/klasse-fordeling.js";
import { estimate } from "../docs/klasse-api.js";

const roster = (n) =>
  Array.from({ length: n }, (_, index) => "Elev " + (index + 1));
const namesAt = (seats) => seats.map((s) => s.name).filter(Boolean);
const countsAt = (seats) => {
  const size = seats.length / 10;
  return Array.from(
    { length: 10 },
    (_, i) => namesAt(seats.slice(i * size, (i + 1) * size)).length,
  );
};

test("three seats are standard and four seats allow balanced groups up to forty", () => {
  assert.equal(emptySeats().length, 30);
  assert.equal(emptySeats(4).length, 40);
  assert.deepEqual(parseRoster(roster(40).join("\n"), 4), roster(40));
  assert.throws(() => parseRoster(roster(41).join("\n"), 4), /40/);
  assert.throws(() => emptySeats(5));
  for (let n = 1; n <= 40; n++) {
    const input = roster(n);
    const ordered = distribute(emptySeats(4), input, { randomize: false });
    assert.deepEqual(namesAt(ordered), input);
    const counts = countsAt(ordered).filter(Boolean);
    assert.equal(counts.length, Math.ceil(n / 4));
    assert.ok(Math.max(...counts) <= 4);
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1);
    const shuffled = distribute(emptySeats(4), input);
    assert.deepEqual(namesAt(shuffled).sort(), [...input].sort());
  }
  assert.equal(estimate(30, 480, 40), 5526000000);
  assert.equal(estimate(30, 480), 4144500000);
});

test("changing seats per table preserves names, locks and table numbers", () => {
  const original = distribute(emptySeats(), roster(30), { randomize: false });
  original[29].locked = true;
  const expanded = resizeSeats(original, 4);
  assert.deepEqual(countsAt(expanded), Array(10).fill(3));
  assert.deepEqual(expanded[38], original[29]);
  assert.deepEqual(resizeSeats(expanded, 3), original);
  const moved = swapSeats(expanded, 0, 39);
  moved[39].locked = true;
  const shuffled = distribute(moved, roster(30));
  assert.deepEqual(shuffled[39], moved[39]);
  assert.deepEqual(shuffled[38], moved[38]);
  assert.throws(() => resizeSeats(shuffled, 3), /bord 10.*låst/);
  moved[39].locked = false;
  assert.deepEqual(resizeSeats(moved, 3), original);
  const full = distribute(emptySeats(4), roster(40));
  const before = structuredClone(full);
  assert.throws(() => resizeSeats(full, 3), /30/);
  assert.deepEqual(full, before);
});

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
