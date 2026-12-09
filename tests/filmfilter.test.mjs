import assert from "node:assert/strict";
import test from "node:test";
import {
  newSession,
  encodeSession,
  decodeSession,
} from "../docs/kafe-store.js";
import { makeStage } from "../docs/kafe-stage.js";
import { initialShot } from "../docs/kafe-cut.js";

function scene() {
  const s = newSession("Filosofikafé");
  s.duration = 3;
  s.people = ["Even", "Eva"].map((name) => ({
    id: name,
    name,
    offset: 0,
    end: 3,
    blob: null,
    history: [{ t: 0, image: null }],
    drawings: [
      {
        kind: "text",
        text: name,
        color: "#224466",
        x: 20,
        y: 90,
        t: 1,
        image: null,
      },
    ],
  }));
  return s;
}

test("archive preserves per-pupil filters, laser events and the original board mode", async () => {
  const s = scene();
  s.people[1].drawings.push({
    kind: "laser",
    x: 15,
    y: 730,
    t: 1.4,
    image: null,
  });
  s.people[1].tools = { pen: false, laser: false, text: true };
  const copy = await decodeSession(encodeSession(s));
  assert.equal(copy.boardMode, "shared");
  assert.equal(copy.people[0].tools, undefined);
  assert.deepEqual(copy.people[1].tools, s.people[1].tools);
  assert.deepEqual(copy.people[1].drawings, s.people[1].drawings);
  delete s.boardMode;
  assert.equal((await decodeSession(encodeSession(s))).boardMode, "individual");
  s.people[0].tools = { pen: "yes" };
  await assert.rejects(decodeSession(encodeSession(s)));
});

test("film stage applies author-specific filters to the current image on preview and export", () => {
  const s = scene(),
    painted = [];
  const ctx = {
    fillRect() {},
    strokeText() {},
    measureText() {
      return { width: 40 };
    },
    fillText(text) {
      painted.push(text);
    },
  };
  const canvas = { width: 960, height: 540, getContext: () => ctx };
  ctx.canvas = canvas;
  const stage = makeStage(
    s,
    canvas,
    () => {},
    () => {},
  );
  const shot = { ...initialShot(s.people), boardFront: true };
  function frame(t) {
    painted.length = 0;
    stage.draw(t, shot);
    return [...painted];
  }
  assert.deepEqual(frame(0), []);
  assert.deepEqual(frame(2), ["Even", "Eva"]);
  s.people[1].tools = { text: false };
  assert.deepEqual(frame(2), ["Even"]);
  shot.focus = "Eva";
  assert.deepEqual(frame(2), ["Even"]);
  s.boardMode = "individual";
  assert.deepEqual(frame(2), []);
  s.people[1].tools.text = true;
  assert.deepEqual(frame(2), ["Eva"]);
});
