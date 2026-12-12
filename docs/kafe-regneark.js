import { allowsDuel, isDuelSheet } from "./kafe-duellbrett.js?v=kd34";
import { placementOf, readPlacement } from "./kafe-kort.js?v=kd34";
import { sheetPhoto, sheetSettings } from "./kafe-bakgrunn.js?v=kd34";
import { grid } from "./kafe-regning.js?v=kd34";
import { prepareImage } from "./kafe-room.js";

// Keep a normal JPEG for playback, printing and older clients. A small JPEG
// comment carries the teacher's factor hit areas and calculator choice for
// the interactive board. Only files created here bypass normal image cleanup.
const generated = new WeakMap();
export const sheetCalculator = file => generated.get(file);
export function taskImage(file) {
  return generated.has(file) || isDuelSheet(file) || placementOf(file)
    ? { id: crypto.randomUUID(), title: file.name.slice(0, -4), blob: file }
    : prepareImage(file);
}

export function jpeg(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob?.type === "image/jpeg") resolve(blob);
    else reject(Error("Kunne ikke lage regnetavlen. Prøv igjen."));
  }, "image/jpeg", 0.96));
}

export function teacherSheet(number, photo, terms, calculator, marks = []) {
  const data = { number, calculator, terms };
  if (marks.some(m => m.ox || m.oy)) data.backdrop=marks;
  const file = new File(sheetPhoto(photo,data), "Regnetavle " + number + ".jpg", {type:"image/jpeg"});
  generated.set(file, calculator);
  return file;
}

// Only the assignment received from the teacher grants calculator access.
// Never infer permissions from a page advertised by another pupil.
export async function readSheets(task) {
  if (task) for (const item of task.images) {
    if (await allowsDuel(item)) {
      item.duel = true;
      continue;
    }
    const sheet = /^Regnetavle \d+$/.test(item.title) && await sheetSettings(item.blob);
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
