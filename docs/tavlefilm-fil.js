import { decodeBoard, encodeBoard, validateBoard } from "./tavle-fil.js?v=kd38";
import { validMark } from "./kafe-ink.js?v=kd38";
import { writingEntry } from "./kafe-skriving.js?v=kd38";
import { viewAt } from "./kafe-plan.js?v=kd34";
import { validShot } from "./kafe-cut.js?v=bord1";
import { validLayout } from "./kafe-layout.js?v=tavle1";
import { validGain } from "./kafe-gain.js?v=2";

// KAFEFIL1 | uint32 LE | UTF-8 index | editable .tavle | original media | checksum.
// Edits describe playback. The media and the board's full undo history remain intact.
const magic = "KAFEFIL1";
const MiB = 1024 * 1024, maxIndex = 32 * MiB, maxMedia = 8192 * MiB, digestBytes = 32;
const teacher = { id: "teacher", name: "Lærer" };
const timeOK = (t, duration) => Number.isFinite(t) && t >= 0 && t <= duration;
function invalid() {
  throw Error("Ugyldig eller skadet opptak. Velg en .tavlefilm-fil.");
}

// Bound peak memory even for a whole lesson. Include the index and every byte
// of both payloads, so an interrupted transfer or a damaged media block is detected.
async function checksum(file) {
  const blocks = [], step = 4 * MiB;
  for (let offset = 0; offset < file.size; offset += step) {
    const bytes = await file.slice(offset, offset + step).arrayBuffer();
    blocks.push(await crypto.subtle.digest("SHA-256", bytes));
  }
  return new Uint8Array(await crypto.subtle.digest("SHA-256", await new Blob(blocks).arrayBuffer()));
}

function checkMedia({ type, size }) {
  if (typeof type !== "string" || type.length > 200 ||
      !/^(audio|video)\/(webm|mp4|ogg)(; *codecs= *[a-z0-9.,_ "-]+)?$/i.test(type) ||
      !Number.isSafeInteger(size) || size <= 0) invalid();
  if (size > maxMedia) throw Error("Opptaket er for stort. Ett mediespor kan være opptil 8 GB.");
}

function cleanEdit(edit, pages, duration) {
  const range = (r) => {
    if (!timeOK(r?.start, duration) || !timeOK(r.end, duration) || r.end < r.start) invalid();
    return { start: r.start, end: r.end };
  };
  if (!edit?.layout || !validLayout(edit.layout, [teacher], pages) ||
      !Array.isArray(edit.clips) || !Array.isArray(edit.cuts) || edit.cuts[0]?.t !== 0) invalid();
  const cuts = edit.cuts.map((shot, i) => {
    if (!validShot(shot, [teacher]) || shot.t > duration || (i && shot.t <= edit.cuts[i - 1].t)) invalid();
    const { t, focus, boardFront, boxes } = shot;
    return { t, focus, boardFront, boxes: boxes.map(({ id, x, y, size }) => ({ id, x, y, size })) };
  });
  const { mode, sizes, split, board, freeBoard } = edit.layout;
  const layout = { mode, sizes, split };
  if (board !== undefined) layout.board = board;
  if (freeBoard) {
    const { x, y, size } = freeBoard;
    layout.freeBoard = { x, y, size };
  }
  return { ...range(edit), clips: edit.clips.map(range), cuts, layout };
}

// Preserve ties. For example a pre-drawn line and its correction may both
// be at t=0, and reversing them would change redo and the first frame.
function ordered(events, duration) {
  if (!Array.isArray(events) || !events.every((e, i) =>
    timeOK(e?.t, duration) && (!i || e.t >= events[i - 1].t))) invalid();
  return events;
}

function cleanIndex({ duration, gainDb, history, drafts, edit }, pages) {
  if (!Number.isFinite(duration) || duration <= 0 || !validGain(gainDb) || history?.[0]?.t !== 0) invalid();
  const ids = new Set(pages.map(p => p.id));
  const cues = ordered(history, duration).map(({ t, image }) => {
    if (!ids.has(image)) invalid();
    return { t, image };
  });
  if (new Set(cues.map(c => c.image)).size !== pages.length) invalid();
  const writing = ordered(drafts, duration).map(({ t, entry }) => {
    if (entry === null) return { t, entry: null };
    const item = writingEntry(entry);
    if (!item || !ids.has(item.image) || entry.card !== undefined) invalid();
    return { t, entry: item };
  });
  return { duration, gainDb, history: cues, drafts: writing, edit: cleanEdit(edit, pages, duration) };
}

function laser({ t, image, x, y, ox, oy }, page) {
  const mark = { t, image, kind: "laser", x, y };
  if (ox !== undefined) mark.ox = ox;
  if (oy !== undefined) mark.oy = oy;
  if (image !== page.id || !validMark(mark, [page])) invalid();
  return mark;
}

function pagesFor(images, history) {
  const used = new Set(history.map(c => c.image));
  return images.filter(p => used.has(p.id)).map(({ id, title, kind, blob }) =>
    ({ id, title, kind, marks: [], ...(kind === "image" && { image: blob }) }));
}

// Continue on an independent, editable board at the chosen frame. Do not
// leak the rest of a pen stroke, later pages, transient text or the pointer.
export function projectAt(s, time) {
  if (!timeOK(time, s.duration)) invalid();
  const { history, drawings } = s.people[0];
  const cues = history.filter(c => c.t <= time);
  const pages = pagesFor(s.images, cues), byId = new Map(pages.map(p => [p.id, p]));
  for (const m of drawings) {
    if (m.t > time) break;
    if (!byId.has(m.image) || m.kind === "laser") continue;
    const copy = { ...m, t: 0 };
    if (m.kind === "pen") {
      copy.points = m.points.filter(([, , ms]) => m.t + ms / 1000 <= time + 0.0001)
        .map(([x, y]) => [x, y, 0]);
      if (!copy.points.length) continue;
    }
    byId.get(m.image).marks.push(copy);
  }
  for (const { id, marks } of pages) {
    const here = viewAt(marks, id, 0), actual = viewAt(drawings, id, time);
    if (here.x !== actual.x || here.y !== actual.y)
      marks.push({ kind: "view", image: id, t: 0, ...actual });
  }
  return validateBoard({ title: s.title, selected: cues.at(-1)?.image, pages });
}

export async function encodeTavlefilm(s) {
  if (!Array.isArray(s?.people) || s.people.length !== 1 || !Array.isArray(s.images)) invalid();
  const person = s.people[0];
  if (person?.id !== teacher.id || !(person.blob instanceof Blob) ||
      person.offset !== 0 || person.end !== s.duration) invalid();
  const { blob, history, drawings, gainDb = 0, drafts = [] } = person;
  checkMedia(blob);
  const pages = pagesFor(s.images, ordered(history, s.duration));
  const index = cleanIndex({ duration: s.duration, history, drafts, gainDb, edit: s.edit }, pages);
  const byId = new Map(pages.map(p => [p.id, p]));
  // Each index item consumes the next editable mark on that page. A laser
  // belongs only to playback and is stored inline rather than in the board.
  const timeline = ordered(drawings, s.duration).map(m => {
    const page = byId.get(m.image);
    if (!page) invalid();
    if (m.kind === "laser") return laser(m, page);
    page.marks.push({ ...m, t: 0 });
    return { t: m.t, image: m.image };
  });
  const board = await encodeBoard({ title: s.title, selected: history.at(-1).image, pages });
  const header = new TextEncoder().encode(JSON.stringify({
    ...index, timeline, boardSize: board.size, type: blob.type, size: blob.size,
  }));
  if (header.length > maxIndex) throw Error("For mange tavlehendelser. Del opp gjennomgangen.");
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, header.length, true);
  const payload = new Blob([magic, length, header, board, blob]);
  return new Blob([payload, await checksum(payload)], { type: "application/octet-stream" });
}

export async function decodeTavlefilm(file) {
  if (!(file instanceof Blob) || file.size <= 12 + digestBytes) invalid();
  const prefix = await file.slice(0, 12).arrayBuffer();
  if (new TextDecoder().decode(prefix.slice(0, 8)) !== magic) invalid();
  const length = new DataView(prefix).getUint32(8, true);
  const first = 12 + length;
  if (length > maxIndex || first >= file.size - digestBytes) invalid();
  let index;
  try {
    const bytes = await file.slice(12, first).arrayBuffer();
    index = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    invalid();
  }
  if (!index || !Number.isSafeInteger(index.boardSize) || index.boardSize <= 0) invalid();
  checkMedia(index);
  const start = first + index.boardSize, end = file.size - digestBytes;
  if (start + index.size !== end) invalid();
  const { title, pages } = await decodeBoard(file.slice(first, start));
  const { duration, gainDb, history, drafts, edit } = cleanIndex(index, pages);
  const cursor = new Map(pages.map(page => [page.id, { page, next: 0 }]));
  const drawings = ordered(index.timeline, duration).map(item => {
    const row = cursor.get(item.image);
    if (!row) invalid();
    if (item.kind === "laser") return laser(item, row.page);
    const mark = row.page.marks[row.next++];
    if (!mark || item.kind !== undefined) invalid();
    return { ...mark, t: item.t };
  });
  for (const { page, next } of cursor.values()) if (next !== page.marks.length) invalid();
  const expected = new Uint8Array(await file.slice(end).arrayBuffer());
  const actual = await checksum(file.slice(0, end));
  if (actual.some((byte, i) => byte !== expected[i])) invalid();
  const images = pages.map(({ id, title, kind, image }) =>
    ({ id, title, kind, ...(image && { blob: image }) }));
  const blob = file.slice(start, end, index.type);
  const track = { ...teacher, blob, offset: 0, end: duration, gainDb, history, drawings, drafts };
  return { title, lesson: true, duration, images, people: [track], edit, boardMode: "shared" };
}
