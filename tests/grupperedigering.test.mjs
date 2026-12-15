import test from "node:test";
import assert from "node:assert/strict";
import { groupDraft, groupChanges, moveSeat } from "../docs/klasse-grupper.js";

const tables = [
  { number: 1, code: "first", names: ["Ada", "Bo"], count: 2, taskRevision: "rev" },
  { number: 6, code: "sixth", names: ["Eva", "Kim", "Eva"], count: 3 },
];

test("adding a forgotten pupil keeps the original roster intact and only sends the changed seat count", () => {
  const draft = groupDraft(tables);
  draft[0].names.push("  Ny   elev ");
  draft[1].names[0] = "Eva A.";
  const { groups, changes } = groupChanges(tables, draft);
  assert.deepEqual(groups[0], { count: 3, names: ["Ada", "Bo", "Ny elev"] });
  assert.deepEqual(groups[1].names, ["Eva A.", "Kim", "Eva"]);
  assert.deepEqual(changes, [{ code: "first", previous: 2, count: 3 }]);
  assert.deepEqual(tables[0].names, ["Ada", "Bo"]);
  assert.equal(tables[1].names[0], "Eva");
});

test("swaps are local and moves update both counts in one request", () => {
  const draft = groupDraft(tables);
  moveSeat(draft[0], 1, draft[1], 2);
  assert.deepEqual(groupChanges(tables, draft).changes, []);
  assert.deepEqual(draft[1].names, ["Eva", "Kim", "Bo"]);
  moveSeat(draft[0], 0, draft[1]);
  assert.deepEqual(groupChanges(tables, draft).changes, [
    { code: "first", previous: 2, count: 1 },
    { code: "sixth", previous: 3, count: 4 },
  ]);
  moveSeat(draft[0], 0, draft[1]);
  assert.deepEqual(draft[0].names, ["Eva"]);
  draft[1].names.push("Fifth");
  assert.throws(() => groupChanges(tables, draft));
});

test("unnamed seats, legacy counts and the final seat at a table survive edits", () => {
  const desks = [{ number: 1, count: 0, code: "old" }, { number: 5, count: 1, names: ["Bo"] }];
  const draft = groupDraft(desks);
  assert.deepEqual(draft[0].names, ["", "", ""]);
  assert.deepEqual(groupChanges(desks, draft).changes, []);
  moveSeat(draft[1], 0, draft[0]);
  const { groups, changes } = groupChanges(desks, draft);
  assert.deepEqual(changes, [{ code: "old", previous: 0, count: 4 }]);
  assert.equal(groups[0].names[3], "Bo");
  assert.deepEqual(groups[1], { count: 1, names: undefined });
});
