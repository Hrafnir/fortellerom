import test from "node:test";
import assert from "node:assert/strict";
import { cropRect } from "../docs/kafe-utsnitt.js";
import { videoRate, profiles, AUDIO_RATE } from "../docs/kafe-settings.js";

test("crop follows the selected edge and encodes only pixels inside the frame", () => {
  for (const [w, h] of [
    [640, 360],
    [854, 480],
    [1280, 720],
    [480, 640],
  ]) {
    for (const [fw, fh] of [
      [1, 1],
      [16, 9],
      [9, 16],
    ]) {
      for (const scale of [1, 0.75, 0.4]) {
        const r = cropRect(w, h, { w: fw, h: fh }, scale, 1, 0);
        assert.ok(Math.abs(r.x + r.w - w) < 1e-8);
        assert.equal(r.y, 0);
        assert.ok(r.w <= w && r.h <= h + 0.00001);
        assert.ok(r.width <= r.w && r.height <= r.h + 0.00001);
        assert.equal(r.width * fh, r.height * fw);
        assert.equal((r.width % 2) + (r.height % 2), 0);
      }
    }
  }
});
test("smaller frames reduce the video budget for each classroom profile", () => {
  for (const height of [360, 480, 720]) {
    const p = profiles[height];
    const full = videoRate(height, { width: p.width, height });
    const square = videoRate(height, { width: height, height });
    const tighter = cropRect(p.width, height, { w: 1, h: 1 }, 0.6);
    assert.equal(full, p.rate);
    assert.ok(videoRate(height, tighter) < square && square < full);
    assert.equal(videoRate(height), full);
  }
  assert.equal(AUDIO_RATE, 64000);
});
