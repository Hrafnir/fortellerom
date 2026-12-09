import test from "node:test";
import assert from "node:assert/strict";
import {
  createConversationCode,
  readConversationCode,
} from "../docs/kafe-samtalekode.js";
import { roundLabel } from "../docs/kafe-samle.js";

test("conversation codes carry the table and optional attendance across devices", () => {
  for (let number = 1; number <= 10; number++) {
    for (const count of [0, 1, 2, 3]) {
      const code = createConversationCode(number, count);
      const decoded = readConversationCode(
        code.toLowerCase().replace("-", " "),
      );
      assert.deepEqual(decoded, {
        number,
        count: count || undefined,
        code,
        group: "samtale/" + code.replace("-", ""),
      });
      assert.equal(roundLabel(decoded), "Samtalekode " + code);
    }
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
  for (const old of [null, "", "DEM-234-FJR-567", "ABC-DEFG", "1111-1111"])
    assert.equal(readConversationCode(old), null);
  for (const number of [0, 11, 2.5])
    assert.throws(() => createConversationCode(number));
});
