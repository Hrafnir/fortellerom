import assert from "node:assert/strict";
import test from "node:test";
import { recordingClock } from "../docs/kafe-opptakstid.js";

test("returning from a hidden tab shows actual recording time and a stopped timer stays frozen", (t) => {
  const page = new EventTarget();
  page.hidden = false;
  globalThis.document = page;
  t.after(() => delete globalThis.document);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const text = { textContent: "00:00" };
  const element = {
    querySelector: () => text,
    classList: { add() {}, remove() {} },
  };
  let elapsed = 0;
  const clock = recordingClock(element, () => elapsed);
  clock.start();
  elapsed = 1.2;
  t.mock.timers.tick(1000);
  assert.equal(text.textContent, "00:01");
  page.hidden = true;
  page.dispatchEvent(new Event("visibilitychange"));
  elapsed = 71.4;
  t.mock.timers.tick(70000);
  page.hidden = false;
  page.dispatchEvent(new Event("visibilitychange"));
  assert.equal(text.textContent, "01:11");
  clock.stop(72.6);
  elapsed = 85;
  t.mock.timers.tick(14000);
  page.dispatchEvent(new Event("visibilitychange"));
  assert.equal(text.textContent, "01:12");
});
