import { validMark, maxMarks } from "./kafe-ink.js?v=kd34";
import { validOrigin } from "./kafe-plan.js?v=kd34";
import { validMath } from "./kafe-regning.js?v=kd34";

// Save only the visible teacher drawing. An ordinary JPEG still shows
// the centre, even if the recipient has an older viewer.
const prefix = "KAFEREGNING1\n";
const limit = 1024 * 1024;
const chunk = 64000;
export function sheetPhoto(photo, data) {
  const bytes = new TextEncoder().encode(prefix + JSON.stringify(data));
  if (bytes.length > limit) throw Error("Regnetavlen er full. Legg til en ny tavle.");
  const parts = [photo.slice(0, 2)];
  for (let i = 0; i < bytes.length; i += chunk) {
    const section = bytes.subarray(i, i + chunk),
      n = section.length + 2;
    parts.push(new Uint8Array([255, 254, n >> 8, n & 255]), section);
  }
  parts.push(photo.slice(2));
  return parts;
}
export async function sheetSettings(blob) {
  if (!blob?.size) return;
  let bytes = new Uint8Array(await blob.slice(0, 65006).arrayBuffer());
  if (isSheet(bytes) && bytes[4] * 256 + bytes[5] === chunk + 2 && blob.size > bytes.length)
    bytes = new Uint8Array(await blob.slice(0, limit + 128).arrayBuffer());
  return parseSheet(bytes);
}
function isSheet(bytes) {
  return (
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes[2] === 255 &&
    bytes[3] === 254 &&
    new TextDecoder().decode(bytes.subarray(6, 6 + prefix.length)) === prefix
  );
}
// A pupil's duplicate may be shared one piece at a time. Decode only the
// bounded JPEG header and never take calculator permissions from a peer.
export function sharedSheet(chunks, size) {
  if (!isSheet(chunks[0])) return;
  const bytes = new Uint8Array(Math.min(size, limit + 128));
  let offset = 0;
  for (const part of chunks) {
    bytes.set(part.subarray(0, bytes.length - offset), offset);
    offset += part.length;
    if (offset >= bytes.length) break;
  }
  const data = parseSheet(bytes);
  if (data) return { terms: data.terms, backdrop: data.backdrop };
}
function parseSheet(bytes) {
  if (!isSheet(bytes)) return;
  let start = 2,
    text = "";
  const decoder = new TextDecoder();
  while (bytes[start] === 255 && bytes[start + 1] === 254) {
    const n = bytes[start + 2] * 256 + bytes[start + 3] - 2;
    if (n < 1 || !Number.isFinite(n) || start + 4 + n > bytes.length) return;
    text += decoder.decode(bytes.subarray(start + 4, start + 4 + n), { stream: true });
    start += 4 + n;
    if (n !== chunk) break;
  }
  let data;
  try {
    data = JSON.parse(text.slice(prefix.length) + decoder.decode());
  } catch {
    return;
  }
  if (
    typeof data?.calculator !== "boolean" ||
    !Array.isArray(data.terms) ||
    data.terms.length > maxMarks ||
    !data.terms.every((m) => m?.kind === "math" && !m.strike && validOrigin(m) && validMath(m))
  )
    return;
  const { terms, calculator, backdrop } = data;
  if (
    backdrop !== undefined &&
    (!Array.isArray(backdrop) ||
      backdrop.length > maxMarks ||
      !backdrop.every(
        (m) =>
          m?.image === "math-draft" &&
          !m.card &&
          ["shape", "math", "text", "pen"].includes(m.kind) &&
          validMark(m, [{ id: "math-draft" }]),
      ))
  )
    return;
  return { terms, calculator, ...(backdrop ? { backdrop } : {}) };
}

export async function readBackdrop(img, blob) {
  try {
    const data = await sheetSettings(blob);
    if (data) {
      img.kafeSheet = true;
      img.kafeBackdrop = data.backdrop;
    }
  } catch {
    /* The ordinary JPEG remains usable. */
  }
}
