import test from "node:test";
import assert from "node:assert/strict";
import {
  createClassCode,
  createConversationCode,
  readConversationCode,
} from "../docs/kafe-samtalekode.js";
import { roundLabel } from "../docs/kafe-samle.js";

test("a class shares one prefix and every table has a distinct four-character group code", () => {
  for (const classCode of ["2222", "ZZZZ", createClassCode()]) {
    assert.match(classCode, /^[2-9A-HJ-NP-Z]{4}$/);
    const groups = new Set();
    for (let number = 1; number <= 10; number++) {
      for (const count of [0, 1, 2, 3, 4]) {
        const pair = createConversationCode(number, count, classCode);
        const [prefix, group] = pair.split("-");
        assert.equal(prefix, classCode);
        assert.match(group, /^[2-9A-HJ-NP-Z]{4}$/);
        groups.add(group);
        const decoded = readConversationCode(prefix + group);
        assert.equal(decoded.number, number);
        assert.equal(decoded.count, count || undefined);
        assert.equal(decoded.group, "samtale/" + prefix + group);
        assert.equal(
          roundLabel({ group: decoded.group + "/session" }),
          "Klasse " + prefix + " · Bord " + group,
        );
      }
    }
    assert.equal(groups.size, 50);
  }
  for (const bad of ["", "ABC", "ABCDE", "0O1I", "AB C", null])
    assert.throws(() => createConversationCode(1, 2, bad));
});

test("conversation codes carry the table and optional attendance across devices", () => {
  for (let number = 1; number <= 10; number++) {
    for (const count of [0, 1, 2, 3, 4]) {
      const code = createConversationCode(number, count);
      const decoded = readConversationCode(
        code.toLowerCase().replace("-", " "),
      );
      assert.deepEqual(decoded, {
        number,
        count: count || undefined,
        resolution: 480,
        cloud: false,
        code,
        group: "samtale/" + code.replace("-", ""),
      });
      assert.equal(
        roundLabel(decoded),
        "Klasse " + code.replace("-", " · Bord "),
      );
    }
  }
});
test("class settings survive manual entry at all ten tables, with no cloud lookup needed for local codes", () => {
  for (const resolution of [360, 480, 720])
    for (const cloud of [true, false]) {
      const prefix = createClassCode(resolution, cloud);
      for (let n = 1; n <= 10; n++) {
        const code = createConversationCode(n, 3, prefix, resolution, cloud);
        const parsed = readConversationCode(code.toLowerCase());
        assert.equal(parsed.resolution, resolution);
        assert.equal(parsed.cloud, cloud);
        assert.equal(parsed.number, n);
      }
      assert.throws(() =>
        createConversationCode(1, 3, prefix, resolution, !cloud),
      );
    }
});
test("conversation codes catch a single character error and keep legacy formats separate", () => {
  const code = createConversationCode(10, 3).replace("-", "");
  for (let pos = 0; pos < code.length; pos++) {
    for (const letter of "23456789ABCDEFGHJKLMNPQRSTUVWXYZ") {
      if (letter !== code[pos])
        assert.equal(
          readConversationCode(
            code.slice(0, pos) + letter + code.slice(pos + 1),
          ),
          null,
        );
    }
  }
  for (const old of [
    null,
    "",
    "DEM-234-FJR-567",
    "ABC-DEFG",
    "1111-1111",
    "8MRR-L5UR",
  ])
    assert.equal(readConversationCode(old), null);
  assert.throws(() => createConversationCode(1, 5));
  for (const number of [0, 11, 2.5])
    assert.throws(() => createConversationCode(number));
});
