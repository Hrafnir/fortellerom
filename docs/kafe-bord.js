import { downloadZip } from "./vendor/client-zip-2.6.0.js";
import { downloadBlob } from "./kafe-film.js?v=kd38";
const signature = "KAFEBORD1";
// Bound the JSON read independently of the number or combined size of the images.
const maxHeaderBytes = 16 * 1024 * 1024;
export function packBoard(plan, images) {
  const header = new TextEncoder().encode(
    JSON.stringify({
      ...plan,
      images: images.map(({ id, title, blob }) => ({
        id,
        title,
        size: blob.size,
      })),
    }),
  );
  const length = new DataView(new ArrayBuffer(4));
  if (header.byteLength > maxHeaderBytes)
    throw Error("Bildelisten er for stor til å lagre i én bordfil.");
  length.setUint32(0, header.length, true);
  return new Blob([
    signature,
    length.buffer,
    header,
    ...images.map((i) => i.blob),
  ]);
}
export async function readBoard(file) {
  const invalid = () => {
    throw Error("Velg bordfilen (.kafebord) som læreren delte med gruppen.");
  };
  if (file.size < 13) invalid();
  const prefix = await file.slice(0, 13).arrayBuffer();
  if (new TextDecoder().decode(prefix.slice(0, 9)) !== signature) invalid();
  const size = new DataView(prefix).getUint32(9, true);
  let pos = 13 + size,
    board;
  if (size > maxHeaderBytes || pos > file.size) invalid();
  try {
    board = JSON.parse(await file.slice(13, pos).text());
  } catch {
    invalid();
  }
  const label = (value, max) =>
    typeof value === "string" && value.trim().length > 0 && value.length <= max;
  if (
    !board ||
    !label(board.group, 100) ||
    !label(board.title, 120) ||
    !label(board.task, 3000) ||
    (board.groupSize !== undefined && ![3, 4].includes(board.groupSize)) ||
    (board.names !== undefined &&
      (!Array.isArray(board.names) ||
        board.names.length > 4 ||
        !board.names.every((n) => label(n, 60)))) ||
    ![360, 480, 720].includes(board.resolution) ||
    !["auto", "mp4", "webm"].includes(board.format) ||
    !Array.isArray(board.images)
  )
    invalid();
  const ids = new Set();
  board.images = board.images.map((i) => {
    if (
      !i ||
      !label(i.id, 80) ||
      ids.has(i.id) ||
      !label(i.title, 160) ||
      !Number.isSafeInteger(i.size) ||
      i.size <= 0 ||
      pos + i.size > file.size
    )
      invalid();
    ids.add(i.id);
    const blob = file.slice(pos, pos + i.size, "image/jpeg");
    pos += i.size;
    return { id: i.id, title: i.title, blob };
  });
  if (pos !== file.size) invalid();
  return board;
}
export function localBoards(
  { title, resolution, format, groups, groupSize },
  blobs,
) {
  return groups.map((g, index) => ({
    plan: {
      group: crypto.randomUUID(),
      title: (title + " · Bord " + (index + 1)).slice(0, 120),
      task: g.task,
      names: g.names.map((n) => n.slice(0, 60)),
      ...(groupSize === 4 && { groupSize }),
      resolution,
      format,
    },
    images: g.images.map((i) => ({ ...i, blob: blobs.get(i.id) })),
  }));
}
export async function createBoardArchive(boards, blobs) {
  if (blobs) boards = localBoards(boards, blobs);
  const files = boards.map(({ plan, images }, index) => ({
    name: "Bord " + (index + 1) + ".kafebord",
    input: packBoard(plan, images),
  }));
  return downloadZip(files).blob();
}
export function downloadBoardArchive(title, archive) {
  downloadBlob(
    archive,
    title.replace(/[\\/:*?"<>|]/g, "-") + " - bordfiler.zip",
  );
}
