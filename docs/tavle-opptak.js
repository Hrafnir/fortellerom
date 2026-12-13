import { AUDIO_RATE, profiles } from "./kafe-settings.js";

function recorderFor(stream, camera) {
  const formats = camera
    ? ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"]
    : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  const options = { audioBitsPerSecond: AUDIO_RATE };
  if (camera) {
    const height = stream.getVideoTracks()[0].getSettings?.().height;
    options.videoBitsPerSecond = profiles[height > 480 ? 720 : 480].rate;
  }
  for (const mimeType of formats) {
    if (MediaRecorder.isTypeSupported && !MediaRecorder.isTypeSupported(mimeType)) continue;
    try {
      return new MediaRecorder(stream, { ...options, mimeType });
    } catch (error) {
      // A device can reject a codec even when the browser supports it.
      if (error.name !== "NotSupportedError") throw error;
    }
  }
  throw Error("Nettleseren mangler et støttet opptaksformat. Prøv Chrome eller Edge.");
}

// Call only from the user's setup action. The live stream is available for
// a muted preview and a microphone meter. Nothing is recorded before start().
export async function klargjorOpptak({ camera = false, onInterrupt = () => {} } = {}) {
  const devices = globalThis.navigator?.mediaDevices;
  if (!devices?.getUserMedia || !globalThis.MediaRecorder)
    throw Error("Åpne tavla via HTTPS eller localhost i en nettleser som støtter opptak.");
  let stream;
  try {
    stream = await devices.getUserMedia({
      audio: { echoCancellation: true, channelCount: { ideal: 1 } },
      video: camera ? {
        width: { ideal: profiles[480].width, max: profiles[720].width },
        height: { ideal: 480, max: 720 },
        frameRate: { ideal: 20, max: 24 },
        facingMode: { ideal: "user" },
      } : false,
    });
  } catch (error) {
    const device = camera ? "mikrofon og kamera" : "mikrofon";
    const messages = {
      NotAllowedError: "Gi tilgang til " + device + " i nettleseren og prøv igjen.",
      NotReadableError: "Lukk andre apper som bruker " + device + " og prøv igjen.",
      NotFoundError: "Sjekk at du har koblet til " + device + ".",
      OverconstrainedError: "Kameraet støtter ikke opptaksstørrelsen. Prøv uten kamera.",
    };
    throw Error(messages[error.name] || "Kunne ikke åpne " + device + ". Sjekk tilkoblingen.");
  }

  const tracks = stream.getTracks();
  function release() {
    for (const track of tracks) {
      track.removeEventListener("ended", disconnected);
      track.stop();
    }
  }
  let recorder;
  try {
    if (!stream.getAudioTracks().some(t => t.readyState === "live"))
      throw Error("Ingen aktiv mikrofon. Sjekk mikrofonen og prøv igjen.");
    if (camera && !stream.getVideoTracks().some(t => t.readyState === "live"))
      throw Error("Fant ikke kameraet. Sjekk tilkoblingen eller prøv uten kamera.");
    recorder = recorderFor(stream, camera);
  } catch (error) {
    release();
    throw error;
  }

  const chunks = [];
  let started = false, closing = false, result;
  let elapsed = 0, segment = null;
  // Keep sub-millisecond precision between pauses. UI refresh intervals and
  // delayed dataavailable events are unsuitable as a clock for board marks.
  function time() {
    return (elapsed + (segment === null ? 0 : performance.now() - segment)) / 1000;
  }
  function freeze() {
    if (segment !== null) elapsed += performance.now() - segment;
    segment = null;
  }
  function close() {
    if (closing) return;
    closing = true;
    freeze();
    if (recorder.state !== "inactive") recorder.stop();
    release();
  }
  function interrupt(message) {
    if (closing) return;
    close();
    onInterrupt(message);
  }
  function disconnected(event) {
    interrupt(event.target.kind === "audio" ? "Mistet kontakten med mikrofonen." : "Mistet kontakten med kameraet.");
  }
  for (const track of tracks) track.addEventListener("ended", disconnected);
  recorder.ondataavailable = ({ data }) => {
    if (data.size) chunks.push(data);
  };
  recorder.onerror = () => interrupt("Nettleseren avbrøt opptaket.");
  // A device may end the recording before the browser reports a track error.
  // Wait for its last chunk even when stop() is called from onInterrupt.
  const finished = new Promise(resolve => {
    recorder.onstop = () => {
      resolve();
      interrupt("Opptaket ble avbrutt.");
    };
  });
  return {
    stream, time, close,
    start() {
      if (closing) throw Error("Opptaksenheten er koblet fra. Start på nytt.");
      if (started) return;
      try {
        recorder.start(1000);
        segment = performance.now();
        started = true;
      } catch {
        close();
        throw Error("Kunne ikke starte opptaket. Sjekk mikrofonen og prøv igjen.");
      }
    },
    pause() {
      if (closing || recorder.state !== "recording") return;
      recorder.pause();
      freeze();
    },
    resume() {
      if (closing || recorder.state !== "paused") return;
      recorder.resume();
      segment = performance.now();
    },
    async stop() {
      close();
      if (!started) throw Error("Opptaket har ikke startet.");
      await finished;
      if (result) return result;
      if (!chunks.length) throw Error("Opptaket er tomt. Sjekk mikrofonen og prøv igjen.");
      const blob = new Blob(chunks, { type: recorder.mimeType || chunks[0].type });
      chunks.length = 0;
      result = { blob, duration: time() };
      return result;
    },
  };
}
