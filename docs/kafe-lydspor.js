import { el } from "./view.js";

// Store only a small amplitude envelope, four samples per second per microphone.
export function microphoneMeter(stream, meter, label) {
  let context, timer, source;
  let capture;
  try {
    context = new AudioContext();
    source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let lastSound = performance.now();
    timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      let peak = 0;
      for (const value of samples) peak = Math.max(peak, Math.abs(value));
      const level = Math.min(1, Math.sqrt(peak));
      meter.value = Math.max(level, meter.value * 0.7);
      const now = performance.now();
      if (peak > 0.008) lastSound = now;
      const text = now - lastSound > 3500 ? "Lavt signal – si noe og sjekk mikrofonen" : "Mikrofon";
      if (label.textContent !== text) label.textContent = text;
      if (capture) {
        const index = Math.floor((now - capture.start) / 250);
        if (index < 0 || index >= 36000) return;
        const peaks = capture.peaks;
        while (peaks.length <= index) peaks.push(0);
        peaks[index] = Math.max(peaks[index], Math.round(level * 255));
      }
    }, 50);
    meter.parentElement.hidden = false;
    context.resume().catch(() => {});
  } catch {
    context?.close().catch(() => {});
    meter.parentElement.hidden = true;
    return;
  }
  return {
    record(person, start) {
      person.peaks = [];
      capture = { peaks: person.peaks, start };
    },
    close() {
      clearInterval(timer);
      source.disconnect();
      context.close().catch(() => {});
      meter.parentElement.hidden = true;
    },
  };
}

// Older files have no envelope. Decode one short track at a time on request.
async function readPeaks(p) {
  if (p.peaks?.length) return p.peaks;
  if (p.end - p.offset > 900 || p.blob.size > 80 * 1024 ** 2) return;
  const ctx = new OfflineAudioContext(1, 1, 8000);
  const buffer = await ctx.decodeAudioData(await p.blob.arrayBuffer());
  const samples = buffer.getChannelData(0);
  const stride = buffer.sampleRate / 4;
  const peaks = [];
  for (let i = 0; i < samples.length; i += stride) {
    let peak = 0;
    for (let j = i; j < Math.min(samples.length, i + stride); j++)
      peak = Math.max(peak, Math.abs(samples[j]));
    peaks.push(Math.round(Math.sqrt(peak) * 255));
  }
  return peaks;
}

export function waveforms(session, jump) {
  const box = document.getElementById("waves");
  const button = document.getElementById("waveToggle");
  box.replaceChildren();
  box.hidden = true;
  button.setAttribute("aria-expanded", "false");
  let closed = false;
  async function draw() {
    const colors = ["#28735e", "#5168ad", "#b56032", "#855891"];
    for (const [i, p] of session.people.entries()) {
      if (!p.blob || closed) continue;
      const row = el("button", "wave");
      row.dataset.id = p.id;
      row.title = "Velg mikrofon og gå til tidspunkt · " + p.name;
      const wave = el("canvas");
      wave.width = 1200;
      wave.height = 56;
      row.append(el("span", "", p.name), wave);
      row.onclick = e => {
        const r = wave.getBoundingClientRect();
        const t = e.target === wave ? (e.clientX - r.left) / r.width * session.duration : null;
        jump(p.id, t);
      };
      box.append(row);
      const peaks = await readPeaks(p).catch(() => null);
      if (closed) return;
      if (!peaks?.length) {
        wave.replaceWith(el("small", "", "Lydkurve utilgjengelig for dette sporet"));
        continue;
      }
      const ctx = wave.getContext("2d");
      ctx.fillStyle = colors[i % colors.length];
      const unit = wave.width / Math.max(0.01, session.duration);
      for (let k = 0; k < peaks.length; k++) {
        const h = Math.max(2, peaks[k] / 255 * wave.height);
        ctx.fillRect((p.offset + k / 4) * unit, (wave.height - h) / 2, Math.max(1, unit / 4), h);
      }
    }
  }
  button.onclick = () => {
    box.hidden = !box.hidden;
    button.setAttribute("aria-expanded", String(!box.hidden));
    if (!box.childElementCount) void draw();
  };
  return {
    update(t, id) {
      if (box.hidden) return;
      box.style.setProperty("--playhead", t / Math.max(0.01, session.duration) * 100 + "%");
      for (const row of box.children) row.classList.toggle("audible", id === row.dataset.id);
    },
    close() { closed = true; },
  };
}
