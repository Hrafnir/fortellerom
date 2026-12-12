import { placementOf, readPlacement } from "./kafe-kort.js";
import { grid, validMath } from "./kafe-regning.js?v=kd33";
import { prepareImage } from "./kafe-room.js";

// Keep a normal JPEG for playback, printing and older clients. A small JPEG
// comment carries the teacher's factor hit areas and calculator choice for
// the interactive board. Only files created here bypass normal image cleanup.
const generated = new WeakMap();
export const sheetCalculator = file => generated.get(file);
const prefix = "KAFEREGNING1\n";
export function taskImage(file) {
  return generated.has(file) || placementOf(file)
    ? { id: crypto.randomUUID(), title: file.name.slice(0, -4), blob: file }
    : prepareImage(file);
}

export function jpeg(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob?.type === "image/jpeg") resolve(blob);
    else reject(Error("Kunne ikke lage regnetavlen. Prøv igjen."));
  }, "image/jpeg", 0.96));
}

export function teacherSheet(number, photo, terms, calculator) {
  const data = new TextEncoder().encode(prefix + JSON.stringify({ number, calculator, terms }));
  if (data.length > 65000) throw Error("Regnetavlen er full. Legg til en ny tavle.");
  const size = data.length + 2;
  const file = new File([
    photo.slice(0, 2), new Uint8Array([255, 254, size >> 8, size & 255]), data, photo.slice(2),
  ], "Regnetavle " + number + ".jpg", { type: "image/jpeg" });
  generated.set(file, calculator);
  return file;
}

async function settings({ blob, title }) {
  if (!/^Regnetavle \d+$/.test(title)) return;
  const bytes = new Uint8Array(await blob.slice(0, 65006).arrayBuffer());
  if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255 || bytes[3] !== 254) return;
  const end = 4 + bytes[4] * 256 + bytes[5];
  if (end > bytes.length || end < 7) return;
  const text = new TextDecoder().decode(bytes.subarray(6, end));
  if (!text.startsWith(prefix)) return;
  let data;
  try { data = JSON.parse(text.slice(prefix.length)); } catch { return; }
  if (typeof data?.calculator !== "boolean" || !Array.isArray(data.terms) || data.terms.length > 400 ||
      !data.terms.every(m => m?.kind === "math" && !m.strike && validMath(m))) return;
  return { calculator: data.calculator, terms: data.terms };
}

// Only the assignment received from the teacher grants calculator access.
// Never infer permissions from a page advertised by another pupil.
export async function readSheets(task) {
  if (task) for (const item of task.images) {
    const sheet = await settings(item);
    if (sheet) item.sheet = sheet;
    else {
      const placement = await readPlacement(item.blob);
      if (placement) item.placement = placement;
    }
  }
  return task;
}

export const pupilSheet = id => /^regne-[a-f0-9-]{36}$/.test(id);

let blank;
export async function newSheet(number) {
  if (!blank) {
    const canvas = document.createElement("canvas");
    canvas.width = 1440;
    canvas.height = 810;
    grid(canvas.getContext("2d"));
    blank = await jpeg(canvas);
  }
  return { id: "regne-" + crypto.randomUUID(), title: "Regnetavle " + number, blob: blank };
}
