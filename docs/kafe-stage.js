import { imageAt } from "./kafe-store.js?v=kd44";
import { boardRect, cameraCell } from "./kafe-layout.js?v=tavle1";
import { updateGain } from "./kafe-gain.js?v=2";
import { drawBoardLayers, contain } from "./kafe-board.js?v=kd43";
import { viewAt } from "./kafe-plan.js?v=kd34";
import { readBackdrop } from "./kafe-bakgrunn.js?v=kd43";
import { shotAt } from "./kafe-cut.js";

export function makeStage(s, canvas, repaint, mediaError, view = () => s.edit) {
  const ctx = canvas.getContext("2d"),
    urls = [],
    videos = new Map(),
    images = new Map();
  let audio,
    mix,
    closed = false;
  function url(blob) {
    const value = URL.createObjectURL(blob);
    urls.push(value);
    return value;
  }
  const assets = new Map(s.images.map((i) => [i.id, i]));
  const pendingBackdrops = new Set();
  function loadImage(id) {
    if (!assets.get(id)?.blob || images.has(id)) return images.get(id);
    const img = new Image();
    img.onload = repaint;
    img.onerror = () => mediaError("Et oppgavebilde kunne ikke åpnes.");
    const { blob } = assets.get(id);
    img.src = url(blob);
    images.set(id, img);
    // The visible JPEG and the teacher's off-screen marks load independently.
    // A film must not start before both are ready.
    if (blob.type === "image/jpeg") {
      pendingBackdrops.add(img);
      readBackdrop(img, blob).then(() => {
        pendingBackdrops.delete(img);
        if (!closed) repaint();
      }, () => {
        pendingBackdrops.delete(img);
        if (!closed) mediaError("Kunne ikke åpne hele regnetavla.");
      });
    }
    return img;
  }
  // Preload recorded changes. Other pictures are loaded on first selection.
  for (const p of s.people) for (const cue of p.history) loadImage(cue.image);
  loadImage(view()?.layout?.board);
  for (const p of s.people.filter((p) => p.blob)) {
    const video = document.createElement("video");
    video.preload = "auto";
    video.playsInline = true;
    video.onloadeddata = video.onseeked = repaint;
    video.onerror = () => {
      if (!closed)
        mediaError("Nettleseren kunne ikke lese sporet til " + p.name + ".");
    };
    video.src = url(p.blob);
    videos.set(p.id, { p, index: s.people.indexOf(p), video, active: false, gain: null });
  }
  async function enableAudio() {
    if (!audio) {
      audio = new AudioContext();
      mix = audio.createMediaStreamDestination();
      for (const source of videos.values()) {
        const gain = audio.createGain();
        gain.gain.value = 0;
        audio.createMediaElementSource(source.video).connect(gain);
        gain.connect(mix);
        gain.connect(audio.destination);
        source.gain = gain;
      }
    }
    if (audio.state !== "running") await audio.resume();
  }
  function sync(t, play, force = false, shot = shotAt(s.edit.cuts, t), speed = 1) {
    for (const source of videos.values()) {
      const { video, p, gain } = source,
        visible = t >= p.offset && t < p.end;
      if (video.playbackRate !== speed) video.playbackRate = speed;
      if (gain) updateGain(source, visible && p.id === shot.focus, audio.currentTime,
        view().students?.[source.index]);
      if (!visible) {
        video.pause();
        source.active = false;
        continue;
      }
      const local = t - p.offset;
      if (
        video.readyState >= 1 &&
        !video.seeking &&
        Math.abs(video.currentTime - local) >
          (force || !play || !source.active ? 0.035 : 0.45)
      )
        video.currentTime = local;
      if (play && video.paused && !video.error && video.readyState >= 2) {
        video.play().catch((e) => {
          if (!closed && e.name !== "AbortError")
            mediaError("Kunne ikke spille av " + p.name + ".");
        });
      } else if (!play && !video.paused) video.pause();
      source.active = true;
    }
  }
  // Archives store positions inside a square of normalized stage coordinates.
  // Map that travel range to the width of the actual camera frame.
  function boxRect(b) {
    const v = videos.get(b.id)?.video;
    const aspect =
      v?.videoWidth && v.videoHeight
        ? v.videoWidth / v.videoHeight
        : canvas.width / canvas.height;
    const width = b.size * Math.min(1, (aspect * canvas.height) / canvas.width);
    return {
      x: (b.x / (1 - b.size)) * (1 - width),
      y: b.y,
      width,
      height: b.size,
    };
  }
  const roster = s.people.filter((p) => p.blob);
  function draw(t, override, firstFrame = false, explore) {
    const shot = override || shotAt(s.edit.cuts, t),
      focus = s.people.find((p) => p.id === shot.focus),
      layout = view()?.layout || { mode: "free" },
      id = layout.board === undefined ? imageAt(focus, t) : layout.board,
      board = boardRect(layout),
      w = canvas.width,
      h = canvas.height;
    if (board?.size !== 1) {
      ctx.fillStyle = "#132622";
      ctx.fillRect(0, 0, w, h);
    }
    if (!board) explore?.(null);
    if (board) {
      if (board.size !== 1) {
        ctx.save();
        ctx.translate(board.x * w, board.y * h);
        ctx.scale(board.size, board.size);
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();
      }
      const picture = loadImage(id);
      const layers = s.boardMode === "shared" ? s.people : [focus];
      const recorded = viewAt(focus.drawings, id, t);
      // Only interactive review supplies an override. Export always follows
      // the pupil selected by the current cut, including a pinned board.
      const local = explore?.({ t, id, focus, layers, board, recorded, backdrop: picture?.kafeBackdrop });
      // Standalone lessons include in-progress writing. A classroom
      // recording only contains the pupils' committed marks as before.
      const draft = focus.drafts?.findLast(d => d.t <= t)?.entry;
      const showing = draft ? [{ ...focus, writing: draft }] : layers;
      drawBoardLayers(ctx, picture, showing, id, t, draft ? () => null : undefined, local ?? recorded);
      if (board.size !== 1) ctx.restore();
    }
    const free = layout.mode === "free";
    if (layout.mode === "board" || (free && shot.boardFront)) return;
    for (const b of shot.boxes) {
      const source = videos.get(b.id);
      // At rest show the first frame for cameras that started a fraction
      // later. Playback and exported movies always keep the actual offsets.
      if (!source || source.p.blob.type.startsWith("audio/") || t >= source.p.end ||
          (t < source.p.offset && !(firstFrame && source.p.offset - t <= 1))) continue;
      const bounds = free ? boxRect(b) : cameraCell(
        layout, roster.indexOf(source.p), roster.length, s.people.indexOf(source.p),
      );
      const x = bounds.x * w,
        y = bounds.y * h,
        bw = bounds.width * w,
        bh = bounds.height * h;
      if (!free) {
        // Give the name its own line, outside the uncropped camera image.
        const font = Math.min(22, Math.max(10, bh * 0.085), bh * 0.25);
        const label = font * 1.55;
        const gap = Math.min(4, bw / 10, bh / 10);
        const videoHeight = bh - label - gap * 2;
        const aspect = source.video.videoWidth / source.video.videoHeight || 16 / 9;
        const width = Math.min(bw - gap * 2, videoHeight * aspect);
        const height = width / aspect;
        const left = x + (bw - width) / 2;
        const top = y + (bh - label - height) / 2;
        if (source.video.readyState >= 2)
          contain(ctx, source.video, left, top, width, height);
        ctx.fillStyle = b.id === focus.id ? "#246855" : "#2a403a";
        ctx.fillRect(left, top + height, width, label);
        ctx.font = "600 " + font + "px system-ui, sans-serif";
        ctx.fillStyle = "white";
        ctx.textBaseline = "middle";
        ctx.fillText(source.p.name, left + gap, top + height + label / 2,
          Math.max(1, width - gap * 2));
        continue;
      }
      ctx.fillStyle = "#243831";
      ctx.fillRect(x, y, bw, bh);
      if (source.video.readyState >= 2)
        contain(ctx, source.video, x, y, bw, bh);
      if (s.lesson) continue;
      ctx.fillStyle = "rgba(15,32,27,.86)";
      const font = Math.max(13, Math.round(bh * 0.09));
      ctx.font = "600 " + font + "px system-ui, sans-serif";
      ctx.fillRect(x, y + bh - font * 1.6, bw, font * 1.6);
      ctx.fillStyle = "white";
      ctx.textBaseline = "middle";
      ctx.fillText(source.p.name, x + 7, y + bh - font * 0.78, bw - 14);
    }
  }
  function hold() {
    for (const { video } of videos.values()) video.pause();
  }
  async function prepare(t, shot, explore) {
    await enableAudio();
    const deadline = performance.now() + 12000;
    while (!closed) {
      sync(t, false, true, shot);
      let ready = true;
      for (const { p, video } of videos.values()) {
        if (video.error)
          throw Error("Nettleseren kunne ikke lese sporet til " + p.name + ".");
        if (
          t >= p.offset &&
          t < p.end &&
          (video.readyState < 2 ||
            video.seeking ||
            Math.abs(video.currentTime - (t - p.offset)) > 0.16)
        )
          ready = false;
      }
      loadImage(view()?.layout?.board);
      if (pendingBackdrops.size || [...images.values()].some((img) => !img.complete)) ready = false;
      if (ready) {
        draw(t, shot, false, explore);
        return;
      }
      if (performance.now() > deadline)
        throw Error("Kunne ikke klargjøre opptaket på valgt tidspunkt.");
      await new Promise((r) => setTimeout(r, 35));
    }
  }
  return {
    draw,
    boxRect,
    sync,
    hold,
    prepare,
    enableAudio,
    audioTrack: () => mix.stream.getAudioTracks()[0],
    close() {
      closed = true;
      hold();
      for (const { video } of videos.values()) {
        video.onloadeddata = video.onseeked = video.onerror = null;
        video.removeAttribute("src");
        video.load();
      }
      for (const img of images.values()) img.onload = img.onerror = null;
      mix?.stream.getTracks().forEach((t) => t.stop());
      audio?.close().catch(() => {});
      for (const u of urls) URL.revokeObjectURL(u);
    },
  };
}
