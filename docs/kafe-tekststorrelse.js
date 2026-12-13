// Work in the board's 16:9 drawing plane. Keep the opposite corner in place
// even if the box has been rotated or the pointer starts off-center.
const ratio = 9 / 16;
const clamp = (n, min, max) => Math.max(min, Math.min(max, Math.round(n)));

function diagonal(w, h, angle) {
  const a = angle * Math.PI / 180;
  return [w * Math.cos(a) - h * ratio * Math.sin(a), w * Math.sin(a) / ratio + h * Math.cos(a)];
}

export function textCorner(m) {
  const [dx, dy] = diagonal(m.w, m.h, m.angle);
  return [m.x + (m.w + dx) / 2, m.y + (m.h + dy) / 2];
}

export function resizeText(m, dx, dy) {
  const [dw, dh] = diagonal(dx, dy, -m.angle);
  const w = clamp(m.w + dw, 90, 1000 - Math.max(0, m.x));
  const h = clamp(m.h + dh, 48, 1000 - Math.max(0, m.y));
  const [u, v] = diagonal(w - m.w, h - m.h, m.angle);
  return {
    x: clamp(m.x + (u - w + m.w) / 2, Math.min(m.x, 0), 1000 - w),
    y: clamp(m.y + (v - h + m.h) / 2, Math.min(m.y, 0), 1000 - h),
    w, h, fixedSize: true,
  };
}

export function textGrip(canvas, current, save, refresh) {
  const grip = document.createElement("button");
  grip.type = "button";
  grip.className = "text-grip";
  grip.title = "Dra for å endre bredde og høyde, eller bruk piltastene.";
  grip.setAttribute("aria-label", "Endre størrelse på tekstboks med piltastene");
  grip.textContent = "↘";
  grip.hidden = true;
  canvas.parentElement.append(grip);
  let drag;
  grip.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0 || !current()) return;
    event.preventDefault(); // Keep the textarea selection and focus.
    save();
    grip.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, start: { ...current() } };
  };
  grip.onpointermove = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { width, height } = canvas.getBoundingClientRect();
    const dx = (event.clientX - drag.x) * 1000 / width;
    const dy = (event.clientY - drag.y) * 1000 / height;
    if (dx || dy) refresh({ ...drag.start, ...resizeText(drag.start, dx, dy) });
    else refresh(drag.start);
  };
  grip.onpointerup = grip.onpointercancel = grip.onlostpointercapture = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    if (event.type === "pointerup") {
      grip.onpointermove(event);
      save();
    } else refresh(drag.start);
    drag = null;
  };
  grip.onkeydown = (event) => {
    const step = event.shiftKey ? 25 : 5;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (!delta || !current()) return;
    event.preventDefault();
    const m = current();
    refresh({ ...m, ...resizeText(m, ...diagonal(...delta, m.angle)) });
    save();
  };
  return (m) => {
    grip.hidden = m?.kind !== "text";
    if (grip.hidden) {
      drag = null;
      return;
    }
    const [x, y] = textCorner(m);
    grip.style.left = "clamp(14px, " + x / 10 + "%, 100% - 14px)";
    grip.style.top = "clamp(14px, " + y / 10 + "%, 100% - 14px)";
    grip.style.transform = "translate(-50%, -50%) rotate(" + m.angle + "deg)";
  };
}
