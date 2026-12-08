export function createRecorder({ onChange, onTake, onError }) {
  let state = "idle",
    stream = null,
    recorder = null,
    started = 0,
    requestId = 0;
  function release() {
    if (stream) for (const track of stream.getTracks()) track.stop();
    stream = null;
    recorder = null;
    state = "idle";
    onChange();
  }
  async function start(video) {
    if (state !== "idle") return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      onError(
        "Opptak krever en nettleser med mikrofonstøtte og en side åpnet via HTTPS eller localhost.",
      );
      return;
    }
    const id = ++requestId;
    state = "requesting";
    onChange();
    try {
      const incoming = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true },
        video: video
          ? {
              width: { ideal: 960, max: 1280 },
              height: { ideal: 540, max: 720 },
              aspectRatio: { ideal: 16 / 9 },
              frameRate: { ideal: 24, max: 30 },
            }
          : false,
      });
      if (id !== requestId) {
        incoming.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = incoming;
      const types = video
        ? ["video/webm;codecs=vp8,opus", "video/mp4", "video/webm"]
        : ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
      const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t));
      const options = video
        ? { videoBitsPerSecond: 1000000, audioBitsPerSecond: 80000 }
        : { audioBitsPerSecond: 80000 };
      if (mimeType) options.mimeType = mimeType;
      const current = new MediaRecorder(stream, options),
        chunks = [];
      recorder = current;
      let failed = false,
        stoppedAt = 0;
      current.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      current.onerror = () => {
        failed = true;
        onError(
          "Opptaket ble avbrutt. Sjekk tilkoblingen til mikrofon og kamera.",
        );
        if (current.state !== "inactive") current.stop();
      };
      current.onstop = () => {
        const duration = Math.max(
          0.001,
          ((stoppedAt || performance.now()) - started) / 1000,
        );
        const blob = new Blob(chunks, {
          type: current.mimeType || chunks[0]?.type || mimeType,
        });
        release();
        if (failed) return;
        if (!blob.size) {
          onError(
            "Det kom ingen lyd eller video fra enheten. Prøv et nytt opptak.",
          );
          return;
        }
        onTake({
          kind: video ? "video" : "audio",
          duration,
          start: 0,
          end: duration,
          blob,
        });
      };
      const stop = () => {
        if (current.state !== "inactive") {
          stoppedAt = performance.now();
          current.stop();
        }
      };
      for (const track of stream.getTracks())
        track.addEventListener("ended", stop, { once: true });
      current.start(1000);
      started = performance.now();
      state = "recording";
      onChange();
    } catch (error) {
      if (id !== requestId) return;
      release();
      const messages = {
        NotAllowedError:
          "Gi tilgang til mikrofon eller kamera i nettleseren og prøv igjen.",
        NotFoundError:
          "Fant ingen tilgjengelig opptaksenhet. Sjekk tilkoblingen eller velg «Kun lyd».",
        NotReadableError:
          "Opptaksenheten er opptatt. Lukk andre apper som bruker den og prøv igjen.",
      };
      onError(
        messages[error.name] ||
          "Kunne ikke starte opptaket. Sjekk mikrofonen og kameraet.",
      );
    }
  }
  function stop() {
    if (state === "requesting") {
      requestId++;
      release();
      return;
    }
    if (state === "recording" && recorder?.state !== "inactive") {
      state = "stopping";
      recorder.stop();
      onChange();
    }
  }
  return {
    start,
    stop,
    get state() {
      return state;
    },
    get stream() {
      return stream;
    },
    get elapsed() {
      return (performance.now() - started) / 1000;
    },
  };
}
