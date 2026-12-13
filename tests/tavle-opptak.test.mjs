import assert from "node:assert/strict";
import test from "node:test";
import { klargjorOpptak } from "../docs/tavle-opptak.js";

function setup(t, kinds = ["audio"]) {
  function replace(obj, key, value) {
    const original = Object.getOwnPropertyDescriptor(obj, key);
    Object.defineProperty(obj, key, { value, configurable: true });
    t.after(() => original ? Object.defineProperty(obj, key, original) : delete obj[key]);
  }
  const tracks = kinds.map(kind => Object.assign(new EventTarget(), {
    kind, readyState: "live",
    stop() { this.readyState = "ended"; },
    disconnect() { this.stop(); this.dispatchEvent(new Event("ended")); },
  }));
  const stream = {
    getTracks: () => tracks,
    getVideoTracks: () => tracks.filter(t => t.kind === "video"),
    getAudioTracks: () => tracks.filter(t => t.kind === "audio"),
  };
  const env = { tracks, now: 0 };
  replace(navigator, "mediaDevices", { getUserMedia(constraints) {
    env.constraints = constraints;
    return stream;
  } });
  replace(performance, "now", () => env.now);
  replace(globalThis, "MediaRecorder", class {
    static isTypeSupported(type) { return !type.includes("mp4"); }
    state = "inactive";
    constructor(source, options) {
      assert.equal(source, stream);
      env.rec = this;
      this.mimeType = options.mimeType;
    }
    start() { this.state = "recording"; }
    pause() { this.state = "paused"; }
    resume() { this.state = "recording"; }
    chunk(text) { this.ondataavailable({ data: new Blob([text]) }); }
    stop() {
      assert.notEqual(this.state, "inactive");
      this.state = "inactive";
      queueMicrotask(() => {
        this.chunk("slutt");
        this.onstop();
      });
    }
  });
  return env;
}

test("microphone-only preview, several pauses and the final recorder chunk share one timeline", async t => {
  const env = setup(t);
  const r = await klargjorOpptak({ onInterrupt: assert.fail });
  assert.equal(env.constraints.video, false);
  assert.equal(env.rec.state, "inactive");
  env.now = 1234;
  assert.equal(r.time(), 0);
  r.start();
  env.now += 1234.5;
  env.rec.chunk("start");
  r.pause();
  env.now += 30000;
  assert.equal(r.time(), 1.2345);
  r.resume();
  env.now += 765.5;
  r.pause();
  env.now += 45000;
  const saving = r.stop();
  assert.equal(env.tracks[0].readyState, "ended");
  env.now += 900;
  const result = await saving;
  assert.equal(result.duration, 2);
  assert.equal(r.time(), 2);
  assert.equal(result.blob.type, "audio/webm;codecs=opus");
  assert.equal(await result.blob.text(), "startslutt");
  assert.equal(await r.stop(), result);
});

test("loss of the camera saves remaining data, releases the mic and reports only once", async t => {
  const env = setup(t, ["video", "audio"]);
  const messages = [];
  let rescue;
  const r = await klargjorOpptak({ camera: true, onInterrupt(message) {
    messages.push(message);
    rescue = r.stop();
  } });
  assert.deepEqual(env.constraints.video.height, { ideal: 480, max: 720 });
  r.start();
  env.now += 3210;
  env.tracks[0].disconnect();
  env.rec.onerror();
  assert.ok(env.tracks.every(track => track.readyState === "ended"));
  const result = await rescue;
  assert.equal(result.duration, 3.21);
  assert.match(result.blob.type, /^video\/webm/);
  assert.equal(await result.blob.text(), "slutt");
  assert.equal(messages.length, 1);
  assert.match(messages[0], /kamera/);
});

test("reject missing audio and close unused preview without keeping camera access", async t => {
  const env = setup(t, ["video"]);
  await assert.rejects(klargjorOpptak({ camera: true }), /mikrofon/);
  assert.equal(env.tracks[0].readyState, "ended");
  env.tracks[0].kind = "audio";
  env.tracks[0].readyState = "live";
  const r = await klargjorOpptak({ onInterrupt: assert.fail });
  r.close();
  assert.equal(env.tracks[0].readyState, "ended");
  assert.throws(() => r.start(), /koblet fra/);
});
