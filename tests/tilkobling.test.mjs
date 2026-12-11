import { test } from "node:test";
import assert from "node:assert/strict";
import {
  credential,
  savedLogin,
  forgetLogin,
  saveLogin,
} from "../docs/klasse-nokkel.js";
import { checkRoom, pupilLink, matchingSets } from "../docs/kafe-tilkobling.js";
import { registrationFor } from "../docs/klasse-levering.js";
import {
  createConversationCode,
  readConversationCode,
} from "../docs/kafe-samtalekode.js";

function storage() {
  const items = new Map();
  return {
    getItem: (id) => items.get(id) ?? null,
    setItem: (id, value) => items.set(id, value),
    removeItem: (id) => items.delete(id),
  };
}

test("remembered access works across tabs and explicit tab-only access stays temporary", () => {
  const localStorage = storage();
  const tab = { localStorage, sessionStorage: storage() };
  const next = { localStorage, sessionStorage: storage() };
  assert.equal(saveLogin("teacher", true, tab), "browser");
  assert.equal(savedLogin(next).key, "teacher");
  forgetLogin(next);
  assert.equal(savedLogin(tab), undefined);
  assert.equal(saveLogin("shared", false, tab), "tab");
  assert.deepEqual(savedLogin(tab), { key: "shared", remember: false });
  assert.equal(savedLogin(next), undefined);
  forgetLogin(tab);
  assert.equal(savedLogin(tab), undefined);
});

test("legacy teacher sessions can be restored and blocked persistent storage falls back to the tab", () => {
  const tab = { sessionStorage: storage(), localStorage: storage() };
  tab.sessionStorage.setItem(credential, "old");
  assert.equal(savedLogin(tab).legacy, true);
  saveLogin("old", true, tab);
  assert.equal(tab.sessionStorage.getItem(credential), null);
  assert.deepEqual(savedLogin(tab), { key: "old", remember: true });
  const blocked = {
    get localStorage() {
      throw Error("blocked");
    },
    sessionStorage: storage(),
  };
  assert.equal(saveLogin("temporary", true, blocked), "tab");
  assert.equal(savedLogin(blocked).key, "temporary");
});

test("private history and links cannot fall back to saved local tables", () => {
  const base = "https://example.org/app/klasse.html#teacherLogin";
  const local = createConversationCode(1, 3);
  const cloud = createConversationCode(2, 4, undefined, 480, true);
  const sets = new Map([["local", { created: 3, cloud: false }]]);
  assert.deepEqual(matchingSets(sets, true), []);
  sets.set("private", { created: 2, cloud: true });
  assert.deepEqual(matchingSets(sets, true), [sets.get("private")]);
  assert.deepEqual(matchingSets(sets, false), [sets.get("local")]);
  assert.equal(
    pupilLink(base, "auto", null, true),
    "https://example.org/app/test-elev.html?sky=1",
  );
  assert.equal(
    pupilLink(base, "auto", cloud),
    "https://example.org/app/test-elev.html?sky=1#gruppe=" + cloud,
  );
  assert.throws(() => pupilLink(base, "auto", local, true));
  assert.throws(() => checkRoom(readConversationCode(local), null, true));
  assert.throws(() => checkRoom(readConversationCode(cloud), null, false));
  assert.doesNotThrow(() =>
    checkRoom(readConversationCode(local), null, false),
  );
  assert.doesNotThrow(() =>
    checkRoom(
      readConversationCode(cloud),
      {
        code: cloud,
        classId: "class",
        roomSecret: "secret",
        resolution: 480,
        expires: Date.now() + 60000,
      },
      true,
    ),
  );
  assert.equal(
    registrationFor({ tables: [{ number: 2, code: cloud, count: 4 }] })
      .tables[0].count,
    4,
  );
});
