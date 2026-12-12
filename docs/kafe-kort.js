// A placement task is an ordinary 16:9 JPEG. Each card starts at a known
// rectangle in the margin. Its original pixels travel with the assignment,
// so a .kafe recording needs only the small, timed moves for playback.
export const tray = "#e2efe9";
export const cardLimit = 16;
export function slotRect(count, slot) {
  const cols = count <= 6 ? 1 : 2;
  const rows = Math.ceil(count / cols),
    gap = Math.min(150, Math.floor(890 / rows));
  const w = cols === 1 ? 178 : 132,
    h = Math.min(120, gap - 12);
  return {
    x: cols === 1 ? 761 : 712 + 144 * (slot % cols),
    y: Math.round(535 - (gap * rows) / 2 + gap * (Math.floor(slot / cols) + 0.5) - h / 2),
    w,
    h,
  };
}

export function validCard(m) {
  const c = m.card;
  if (
    !c ||
    m.form !== "rect" ||
    m.angle !== 0 ||
    !Number.isInteger(c.count) ||
    c.count < 1 ||
    c.count > cardLimit ||
    !Number.isInteger(c.slot) ||
    c.slot < 0 ||
    c.slot >= c.count ||
    m.object !== "kort_" + c.slot ||
    !Number.isSafeInteger(c.rev) ||
    c.rev < 1 ||
    c.rev > 1e9 ||
    typeof c.key !== "string" ||
    !/^[a-f0-9-]{36}$/.test(c.key)
  )
    return false;
  const rect = slotRect(c.count, c.slot);
  return rect.w === m.w && rect.h === m.h;
}

// The slot identifies one shared card, even when a second pupil moves it.
// A simultaneous move is resolved identically on all machines without
// relying on their local clocks. Undo is still per pupil.
export function latestCards(marks) {
  const cards = new Map();
  for (const m of marks)
    if (m.card) {
      const c = m.card,
        prev = cards.get(c.slot)?.card;
      if (!prev || c.rev > prev.rev || (c.rev === prev.rev && c.key > prev.key)) cards.set(c.slot, m);
    }
  return [...cards.values()].sort(
    (a, b) => a.card.rev - b.card.rev || a.card.key.localeCompare(b.card.key),
  );
}

export function paintCards(ctx, img, moves, preview, view={x:0,y:0}) {
  if (!img?.naturalWidth || (!moves.some((m) => m.card) && !preview.length)) return;
  const { width: w, height: h } = ctx.canvas;
  const current = latestCards([...moves, ...preview]);
  ctx.save();
  ctx.fillStyle = tray;
  for (const { card } of current) {
    const r = slotRect(card.count, card.slot);
    ctx.fillRect(
      ((r.x-view.x) * w) / 1000 - 1,
      ((r.y-view.y) * h) / 1000 - 1,
      (r.w * w) / 1000 + 2,
      (r.h * h) / 1000 + 2,
    );
  }
  const sx = img.naturalWidth / 1000,
    sy = img.naturalHeight / 1000;
  for (const m of current) {
    const r = slotRect(m.card.count, m.card.slot);
    const x = (m.x * w) / 1000,
      y = (m.y * h) / 1000,
      width = (m.w * w) / 1000,
      height = (m.h * h) / 1000;
    if (preview.includes(m)) {
      ctx.shadowColor = "#122d3f44";
      ctx.shadowBlur = w * 0.012;
      ctx.shadowOffsetY = h * 0.006;
    }
    ctx.drawImage(img, r.x * sx, r.y * sy, r.w * sx, r.h * sy, x, y, width, height);
    ctx.shadowColor = "transparent";
  }
  ctx.restore();
}

const signature = "KAFEKORT1\n";
const prepared = new WeakMap();
export const placementOf = (file) => prepared.get(file);
const validLine = (s) =>
  typeof s === "string" && s.length > 0 && s.length <= 36 && !/[\u0000-\u001f]/.test(s);
export function placementFile(photo, data) {
  const meta = new TextEncoder().encode(signature + JSON.stringify(data)),
    n = meta.length + 2;
  if (n > 12284) throw Error("Kortoppgaven er for stor.");
  const blob = new Blob(
    [photo.slice(0, 2), new Uint8Array([255, 254, n >> 8, n & 255]), meta, photo.slice(2)],
    { type: "image/jpeg" },
  );
  return asFile(blob, data);
}
function asFile(blob, data) {
  const file = new File([blob], data.title + ".jpg", { type: "image/jpeg" });
  prepared.set(file, data);
  return file;
}
export async function readPlacement(blob) {
  if (!blob?.size) return;
  return placementHeader(new Uint8Array(await blob.slice(0, 12288).arrayBuffer()));
}
export function placementHeader(head) {
  if (head[0] !== 255 || head[1] !== 216 || head[2] !== 255 || head[3] !== 254) return;
  const end = 4 + head[4] * 256 + head[5];
  if (end > head.length || end < 7) return;
  const value = new TextDecoder().decode(head.subarray(6, end));
  if (!value.startsWith(signature)) return;
  let data;
  try {
    data = JSON.parse(value.slice(signature.length));
  } catch {
    return;
  }
  if (
    !data ||
    !validLine(data.title) ||
    !["cafe", "text", "photo"].includes(data.mode) ||
    !Array.isArray(data.words) ||
    !data.words.every(validLine) ||
    !Number.isInteger(data.images) ||
    data.images < 0 ||
    !data.count ||
    data.count > cardLimit ||
    data.count !== data.images + data.words.length ||
    typeof data.background !== "string" ||
    data.background.length > 800
  )
    return;
  return data;
}
export async function restorePicture(photo, name) {
  const data = await readPlacement(photo);
  return data ? asFile(photo, data) : new File([photo], name, { type: photo.type });
}
