import { restorePicture } from "./kafe-kort.js?v=kd34";
import { restoreTemplate, savedTemplate } from "./kafe-fag.js?v=kd44";
import { maxReviews, rubricLabel, validRubric } from "./kafe-vurdering.js?v=kd44";
import { taskImage, jpeg, teacherSheet } from "./kafe-regneark.js?v=kd43";
import { fixedTerms } from "./kafe-regning.js?v=kd43";
import { drawBoard } from "./kafe-board.js?v=kd43";
import { maxMarks, validMark } from "./kafe-ink.js?v=kd43";
import { downloadBlob } from "./kafe-film.js?v=kd38";

// Separate from recording and project archives. No session, seats, private
// teacher state, codes, file paths or original picture metadata are copied.
const magic = "KAFEMAL1",
  invalid = () => {
    throw Error("Ugyldig eller skadet oppgavemal. Velg en .kafemal-fil.");
  };
function settings(source) {
  const { title, minutes, size, count, resolution, common, rubric, tasks } = source;
  if (
    typeof title !== "string" ||
    title.length > 100 ||
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    minutes > 480 ||
    ![3, 4].includes(size) ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 10 ||
    ![360, 480, 720].includes(resolution) ||
    typeof common !== "boolean" ||
    !Array.isArray(tasks) ||
    tasks.length !== (common ? 1 : count)
  )
    invalid();
  const restored = restoreTemplate(rubric.id, rubric);
  if (!restored) invalid();
  const safe = savedTemplate(restored.template, "", restored.levels);
  // Keep only explicitly selected criteria, including custom criteria.
  for (const [id, rows] of Object.entries(safe.sections)) {
    safe.sections[id] =
      id === rubric.id || id === "mine" || safe.included.includes(id)
        ? rows.filter((r) => r.selected)
        : [];
  }
  if (rubric.reviews !== undefined) {
    if (!Array.isArray(rubric.reviews) || rubric.reviews.length >= maxReviews ||
        !rubric.reviews.every(r => validRubric(r)))
      invalid();
    if (rubric.reviews.length)
      safe.reviews = rubric.reviews.map(({ subject, criteria, levels }) => ({ subject, criteria, levels }));
  }
  return {
    title,
    minutes,
    size,
    count,
    resolution,
    common,
    rubric: { ...safe, id: rubric.id },
    tasks: [],
  };
}
function content(task) {
  if (
    typeof task.text !== "string" ||
    task.text.length > 3000 ||
    !Array.isArray(task.pictures) ||
    !Array.isArray(task.boards)
  )
    invalid();
  return {
    text: task.text,
    pictures: [],
    boards: task.boards.map(({ marks, calculator }) => {
      if (
        typeof calculator !== "boolean" ||
        !Array.isArray(marks) ||
        marks.length > maxMarks ||
        !marks.every((m) => m?.image === "math-draft" && validMark(m, [{ id: "math-draft" }]))
      )
        invalid();
      return { marks, calculator };
    }),
  };
}
export async function encodeTemplate(source) {
  const data = settings(source),
    blobs = [];
  for (const item of source.tasks) {
    const task = content(item);
    for (const file of item.pictures) {
      const { blob } = await taskImage(file);
      task.pictures.push(blob.size);
      blobs.push(blob);
    }
    data.tasks.push(task);
  }
  const header = new TextEncoder().encode(JSON.stringify(data));
  if (header.length > 32 * 1024 * 1024) throw Error("Malen har for mye tavleinnhold. Del opp oppgaven.");
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, header.length);
  return new Blob([magic, size, header, ...blobs], { type: "application/octet-stream" });
}
export async function saveTemplate(data) {
  const file = await encodeTemplate(data);
  downloadBlob(
    file,
    (data.title.trim() || "Oppgave").replace(/[^a-zA-Z0-9æøåÆØÅ _-]/g, "-") + ".kafemal",
  );
}
export async function readTemplate(file) {
  try {
    if ((await file.slice(0, 8).text()) !== magic) invalid();
    const size = new DataView(await file.slice(8, 12).arrayBuffer()).getUint32(0);
    let offset = 12 + size;
    if (size > 32 * 1024 * 1024 || offset > file.size) invalid();
    const raw = JSON.parse(await file.slice(12, offset).text());
    const data = settings(raw);
    // Teacher names never travel with a template. Distinguish repeated subjects locally.
    const label = review => rubricLabel(review).toLocaleLowerCase("nb");
    const used = new Set([label(data.rubric)]);
    for (const review of data.rubric.reviews || []) {
      let number = 2;
      while (used.has(label(review))) review.teacher = "Lærer " + number++;
      used.add(label(review));
    }
    for (const item of raw.tasks) {
      const task = content(item);
      for (const bytes of item.pictures) {
        if (
          !Number.isSafeInteger(bytes) ||
          bytes < 2 ||
          bytes > 8 * 1024 * 1024 ||
          offset + bytes > file.size
        )
          invalid();
        const pic = file.slice(offset, offset + bytes, "image/jpeg");
        const sig = new Uint8Array(await pic.slice(0, 2).arrayBuffer());
        if (sig[0] !== 255 || sig[1] !== 216) invalid();
        const name = "Bilde " + (task.pictures.length + 1) + ".jpg";
        const img = new Image(),
          url = URL.createObjectURL(pic);
        try {
          img.src = url;
          await img.decode();
          if (Math.max(img.naturalWidth, img.naturalHeight) > 1500) invalid();
        } finally {
          URL.revokeObjectURL(url);
        }
        task.pictures.push(await restorePicture(pic, name));
        offset += bytes;
      }
      for (const [n, b] of task.boards.entries()) {
        const canvas = document.createElement("canvas");
        canvas.width = 1440;
        canvas.height = 810;
        const ctx = canvas.getContext("2d");
        drawBoard(ctx, null, b.marks, "math-draft", Infinity, {x:0,y:0});
        b.photo = await jpeg(canvas);
        b.terms = fixedTerms(ctx, b.marks);
        teacherSheet(n + 1, b.photo, b.terms, b.calculator, b.marks);
      }
      data.tasks.push(task);
    }
    if (offset !== file.size) invalid();
    return data;
  } catch {
    invalid();
  }
}
