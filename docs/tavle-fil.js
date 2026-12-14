import { maxMarks, validMark } from "./kafe-ink.js?v=kd43";

// Same framing as .kafemal. The header contains the complete ordered history
// (including undo, redo and panning). Image bytes follow in page order.
const magic = "KAFETAV1";
const MiB = 1024 * 1024;
const maxHeader = 32 * MiB,
  maxImage = 32 * MiB,
  maxImages = 512 * MiB;
const imageTypes = ["image/jpeg", "image/png", "image/webp"];
function invalid() {
  throw Error("Ugyldig eller skadet tavle. Velg en .tavle-fil.");
}

function titleOK(s) {
  return typeof s === "string" && s.length <= 200 && !/[\u0000-\u001f\u007f]/.test(s);
}
function pagesOK(pages) {
  if (!Array.isArray(pages) || pages.length === 0) invalid();
  if (pages.length > 200) throw Error("En tavle kan ha opptil 200 sider.");
}
function checkImage({ type, size }) {
  if (!imageTypes.includes(type) || !Number.isSafeInteger(size) || size <= 0) invalid();
  if (size > maxImage) throw Error("Hvert bilde kan være opptil 32 MB.");
}

// Keep editor state, class information and assignment cards out of the file.
const fields = {
  undo: [],
  redo: [],
  view: ["x", "y", "ms", "follow"],
  pen: ["color", "points"],
  text: ["color", "x", "y", "text", "object", "w", "h", "angle", "paper", "size", "fixedSize", "parent", "removed"],
  shape: [
    "color",
    "x",
    "y",
    "object",
    "w",
    "h",
    "angle",
    "form",
    "flip",
    "reverse",
    "notes",
    "labelBox",
    "square",
    "vertices",
    "regularSide",
    "angleLink",
    "radius",
    "sweep",
    "degrees",
    "removed",
  ],
  math: [
    "color",
    "x",
    "y",
    "w",
    "formula",
    "after",
    "source",
    "grouped",
    "squared",
    "widths",
    "sign",
    "upper",
    "lower",
    "strike",
    "target",
    "line",
    "factor",
    "part",
    "value",
    "removed",
  ],
};
function boardMark(m, page) {
  if (
    m?.image !== page.id ||
    m.t !== 0 ||
    m.card !== undefined ||
    !Object.hasOwn(fields, m.kind) ||
    !validMark(m, [page])
  )
    invalid();
  const mark = { kind: m.kind, image: page.id, t: 0 };
  for (const field of ["ox", "oy", ...fields[m.kind]]) {
    if (m[field] !== undefined) mark[field] = m[field];
  }
  return mark;
}

export function validateBoard(project) {
  if (!titleOK(project?.title)) invalid();
  pagesOK(project.pages);
  const ids = new Set(),
    pages = [];
  let bytes = 0;
  for (const page of project.pages) {
    if (
      !page ||
      typeof page.id !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(page.id) ||
      ids.has(page.id) ||
      !titleOK(page.title) ||
      !["blank", "math", "image"].includes(page.kind) ||
      !Array.isArray(page.marks)
    )
      invalid();
    if (page.marks.length > maxMarks) throw Error("En av sidene har for mange tavlehendelser.");
    const { id, title, kind, image } = page;
    // drawBoard infers the grid from the page ID, even on photo pages.
    if (id.startsWith("math-draft") || id.startsWith("regne-") !== (kind === "math")) invalid();
    ids.add(id);
    const marks = Array.from(page.marks, (m) => boardMark(m, page));
    const clean = { id, title, kind, marks };
    if (kind === "image") {
      if (!(image instanceof Blob)) invalid();
      checkImage(image);
      bytes += image.size;
      if (bytes > maxImages) throw Error("Bildene kan være opptil 512 MB til sammen.");
      clean.image = image;
    } else if (image !== undefined) invalid();
    pages.push(clean);
  }
  if (!ids.has(project.selected)) invalid();
  return { title: project.title, selected: project.selected, pages };
}

async function checkSignature(image) {
  const bytes = new Uint8Array(await image.slice(0, 12).arrayBuffer());
  const matches = (pattern, at = 0) => pattern.every((n, i) => bytes[i + at] === n);
  if (image.type === "image/jpeg" && matches([255, 216, 255])) return;
  if (image.type === "image/png" && matches([137, 80, 78, 71, 13, 10, 26, 10])) return;
  if (image.type === "image/webp" && matches([82, 73, 70, 70]) && matches([87, 69, 66, 80], 8)) return;
  invalid();
}

export async function encodeBoard(project) {
  const data = validateBoard(project);
  const images = [];
  for (const page of data.pages) {
    if (!page.image) continue;
    images.push(page.image);
    page.image = { size: page.image.size, type: page.image.type };
  }
  const header = new TextEncoder().encode(JSON.stringify(data));
  if (header.length > maxHeader) throw Error("For mye tavleinnhold. Del opp i flere tavlefiler.");
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, header.length);
  await Promise.all(images.map(checkSignature));
  return new Blob([magic, size, header, ...images], { type: "application/octet-stream" });
}

export async function decodeBoard(file) {
  if (!(file instanceof Blob) || file.size < 12 || file.size > 12 + maxHeader + maxImages) invalid();
  const prefix = await file.slice(0, 12).arrayBuffer();
  if (new TextDecoder().decode(prefix.slice(0, 8)) !== magic) invalid();
  const size = new DataView(prefix).getUint32(8);
  let offset = 12 + size;
  if (size > maxHeader || offset > file.size) invalid();
  let data;
  try {
    const header = await file.slice(12, offset).arrayBuffer();
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(header));
  } catch {
    invalid();
  }
  pagesOK(data?.pages);
  const images = [];
  for (const page of data.pages) {
    if (page?.kind !== "image") continue;
    if (!page.image) invalid();
    checkImage(page.image);
    const { size, type } = page.image;
    if (offset + size > file.size) invalid();
    page.image = file.slice(offset, offset + size, type);
    offset += size;
    images.push(page.image);
  }
  if (offset !== file.size) invalid();
  const result = validateBoard(data);
  await Promise.all(images.map(checkSignature));
  return result;
}
