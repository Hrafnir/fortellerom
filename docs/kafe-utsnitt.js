const formats = [
  { name: "16:9", label: "Liggende", w: 16, h: 9 },
  { name: "1:1", label: "Kvadratisk", w: 1, h: 1 },
  { name: "9:16", label: "Stående", w: 9, h: 16 },
];
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const minScale = 0.4;

// The selection uses source pixels. The encoder receives even dimensions in the same ratio.
export function cropRect(width, height, format, scale = 1, cx = 0.5, cy = 0.5) {
  const ratio = format.w / format.h;
  const maxW = Math.min(width, height * ratio),
    maxH = maxW / ratio;
  const w = maxW * scale,
    h = maxH * scale;
  const units = Math.floor(Math.min(w / format.w, h / format.h) / 2) * 2;
  return {
    x: clamp(cx * width - w / 2, 0, width - w),
    y: clamp(cy * height - h / 2, 0, height - h),
    w,
    h,
    maxW,
    maxH,
    width: units ? units * format.w : Math.max(2, Math.floor(w / 2) * 2),
    height: units ? units * format.h : Math.max(2, Math.floor(h / 2) * 2),
  };
}

export async function openFraming(video, source) {
  const root = document.createElement("div");
  root.className = "camera-framing";
  root.innerHTML = `
    <div class="frame-view">
      <div class="crop-frame" tabindex="0" role="group" aria-label="Utsnittsramme. Flytt med piltastene.">
        <span class="crop-handle" aria-hidden="true"></span>
      </div>
    </div>
    <details class="crop-options"><summary>Juster kamerabildet</summary><fieldset class="frame-settings"><legend>Kamerautsnitt</legend>
      <div class="frame-formats" aria-label="Bildeformat"></div>
      <label>Størrelse på rammen<input type="range" min="40" max="100" value="100" step="1"></label>
      <p>Dra rammen over det du vil ha med. Bruk hjørnet eller skyveknappen for å endre størrelse.</p>
    </fieldset>
    <output class="frame-dimensions"></output></details>`;
  const view = root.querySelector(".frame-view"),
    frame = root.querySelector(".crop-frame"),
    settings = root.querySelector("fieldset"),
    buttons = root.querySelector(".frame-formats"),
    slider = root.querySelector("input"),
    output = root.querySelector("output");
  const canvas = document.createElement("canvas"),
    supported = typeof canvas.captureStream === "function";
  let format = formats[0],
    scale = 1,
    cx = 0.5,
    cy = 0.5,
    drag = null,
    locked = false,
    closed = false,
    frameCallback,
    interval,
    canvasTrack,
    capture;
  const options=root.querySelector(".crop-options");
  options.hidden=!supported;
  options.ontoggle=()=>{frame.hidden=!options.open||locked};
  video.before(root);
  view.prepend(video);
  video.srcObject = source;
  video.hidden = false;

  function close() {
    if (closed) return;
    closed = true;
    clearInterval(interval);
    if (frameCallback !== undefined)
      video.cancelVideoFrameCallback(frameCallback);
    canvasTrack?.stop();
    video.removeEventListener("resize", update);
    video.pause();
    video.srcObject = null;
    video.hidden = true;
    root.before(video);
    root.remove();
  }
  try {
    await video.play();
    if (!video.videoWidth || !video.videoHeight)
      throw Error("Kameraet ga ikke noe bilde. Prøv igjen.");
  } catch (e) {
    close();
    throw e;
  }

  function rect() {
    return cropRect(video.videoWidth, video.videoHeight, format, scale, cx, cy);
  }
  function update() {
    if (closed || locked || !video.videoWidth || !video.videoHeight) return;
    const w = video.videoWidth,
      h = video.videoHeight,
      r = rect();
    view.style.aspectRatio = w + " / " + h;
    frame.style.left = (r.x / w) * 100 + "%";
    frame.style.top = (r.y / h) * 100 + "%";
    frame.style.width = (r.w / w) * 100 + "%";
    frame.style.height = (r.h / h) * 100 + "%";
    cx = (r.x + r.w / 2) / w;
    cy = (r.y + r.h / 2) / h;
    slider.value = Math.round(scale * 100);
    for (const b of buttons.children)
      b.setAttribute("aria-pressed", String(b.value === format.name));
    output.textContent = supported
      ? "Opptak · " + r.width + " × " + r.height + " px"
      : "Hele kamerabildet brukes i denne nettleseren.";
  }
  for (const f of formats) {
    const b = document.createElement("button");
    b.type = "button";
    b.value = f.name;
    b.textContent = f.name;
    b.setAttribute("aria-label", f.label + " " + f.name);
    b.title = f.label;
    b.onclick = () => {
      format = f;
      update();
    };
    buttons.append(b);
  }
  slider.oninput = () => {
    scale = Number(slider.value) / 100;
    update();
  };
  frame.onkeydown = (e) => {
    const delta = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[e.key];
    if (!delta) return;
    e.preventDefault();
    cx += delta[0] * 0.025;
    cy += delta[1] * 0.025;
    update();
  };
  view.onpointerdown = (e) => {
    if (locked || !supported || !e.isPrimary || e.button !== 0) return;
    const bounds = view.getBoundingClientRect(),
      w = video.videoWidth,
      h = video.videoHeight;
    if (!frame.contains(e.target)) {
      cx = (e.clientX - bounds.left) / bounds.width;
      cy = (e.clientY - bounds.top) / bounds.height;
      update();
    }
    const r = rect();
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      cx,
      cy,
      r,
      bounds,
      w,
      h,
      resize: e.target.classList.contains("crop-handle"),
    };
    view.setPointerCapture(e.pointerId);
    e.preventDefault();
    frame.focus({ preventScroll: true });
  };
  view.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const { w, h, r, bounds } = drag,
      dx = ((e.clientX - drag.x) / bounds.width) * w,
      dy = ((e.clientY - drag.y) / bounds.height) * h;
    if (drag.resize) {
      const delta =
        (dx * r.maxW + dy * r.maxH) / (r.maxW * r.maxW + r.maxH * r.maxH);
      scale = clamp(
        r.w / r.maxW + delta,
        minScale,
        Math.min((w - r.x) / r.maxW, (h - r.y) / r.maxH, 1),
      );
      cx = (r.x + (scale * r.maxW) / 2) / w;
      cy = (r.y + (scale * r.maxH) / 2) / h;
    } else {
      cx = drag.cx + dx / w;
      cy = drag.cy + dy / h;
    }
    update();
  };
  view.onlostpointercapture =
    view.onpointercancel =
    view.onpointerup =
      () => {
        drag = null;
      };
  settings.hidden = !supported;
  frame.hidden=true;
  video.addEventListener("resize", update);
  update();

  function commit() {
    if (capture) return capture;
    if (
      closed ||
      source.getTracks().some((t) => t.readyState !== "live") ||
      !video.videoWidth
    )
      throw Error(
        "Kameraet eller mikrofonen ble koblet fra. Klargjør utstyret på nytt.",
      );
    const r = rect(),
      native =
        !supported ||
        (r.width === video.videoWidth &&
          r.height === video.videoHeight &&
          r.w === video.videoWidth &&
          r.h === video.videoHeight);
    if (native) {
      capture = {
        stream: source,
        width: video.videoWidth,
        height: video.videoHeight,
      };
    } else {
      canvas.width = r.width;
      canvas.height = r.height;
      const ctx = canvas.getContext("2d", { alpha: false });
      function draw() {
        if (closed || video.readyState < 2 || !video.videoWidth) return;
        const area = rect();
        ctx.drawImage(
          video,
          area.x,
          area.y,
          area.w,
          area.h,
          0,
          0,
          canvas.width,
          canvas.height,
        );
      }
      draw();
      const painted = canvas.captureStream(24);
      canvasTrack = painted.getVideoTracks()[0];
      if (!canvasTrack)
        throw Error("Nettleseren kunne ikke ta opp det valgte utsnittet.");
      capture = {
        stream: new MediaStream([canvasTrack, ...source.getAudioTracks()]),
        width: r.width,
        height: r.height,
      };
      view.append(canvas);
      root.classList.add("cropped");
      if (typeof video.requestVideoFrameCallback === "function") {
        const next = () => {
          if (closed) return;
          draw();
          frameCallback = video.requestVideoFrameCallback(next);
        };
        frameCallback = video.requestVideoFrameCallback(next);
        interval = setInterval(() => {
          if (document.hidden) draw();
        }, 100);
      } else interval = setInterval(draw, 50);
    }
    locked = true;
    drag = null;
    options.hidden=true;
    frame.hidden = settings.hidden = true;
    view.style.aspectRatio = capture.width + " / " + capture.height;
    view.style.maxWidth =
      Math.round((240 * capture.width) / capture.height) + "px";
    output.textContent =
      "Ditt utsnitt · " + capture.width + " × " + capture.height + " px";
    return capture;
  }
  return { commit, close };
}
