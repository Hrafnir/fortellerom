import { reviewShot, initialShot } from "./kafe-cut.js?v=bord1";

// The board, including its ink, is one 16:9 plane. All rectangles use
// fractions of the movie frame, so preview, fullscreen and export agree.
const modes = ["top", "side", "cameras", "board", "free"];

export function initialLayout(session) {
  const withBoard = session.images.length ||
    session.people.some((p) => p.drawings?.length);
  // Older reviews also saved an edit when the teacher only changed the
  // microphone. Preserve custom positions and board-only cuts in those files.
  const presets = [initialShot, reviewShot].map((fn) => fn(session.people).boxes);
  const custom = session.edit?.cuts.some((shot) =>
    shot.boardFront || !presets.some((preset) =>
      shot.boxes.every((b) => preset.some((p) => p.id === b.id &&
        p.x === b.x && p.y === b.y && p.size === b.size))));
  return {
    mode: custom ? "free" : withBoard ? "top" : "cameras",
    split: 0.67,
    sizes: session.people.map(() => 1),
  };
}

export function validLayout(layout, people, images) {
  if (layout === undefined) return true; // Archives made before layout selection.
  const box = layout?.freeBoard;
  if (box !== undefined && (!box || !Number.isFinite(box.size) ||
    box.size < 0.25 || box.size > 1 ||
    ![box.x, box.y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)))
    return false;
  return !!layout && modes.includes(layout.mode) &&
    Number.isFinite(layout.split) && layout.split >= 0.3 && layout.split <= 0.85 &&
    Array.isArray(layout.sizes) && layout.sizes.length === people.length &&
    layout.sizes.every((s) => Number.isFinite(s) && s >= 0.25 && s <= 1) &&
    (layout.board == null || images.some((img) => img.id === layout.board));
}

export function boardRect({ mode, split, freeBoard }) {
  if (mode === "cameras") return null;
  if (mode === "top") return { x: (1 - split) / 2, y: 0, size: split };
  if (mode === "side") return { x: 0, y: (1 - split) / 2, size: split };
  if (mode === "free" && freeBoard) {
    const { x, y, size } = freeBoard;
    return { x: x * (1 - size), y: y * (1 - size), size };
  }
  return { x: 0, y: 0, size: 1 };
}

// Index in the original roster, never the z-order of a microphone cut.
export function cameraCell(layout, index, count, personIndex = index) {
  const { mode, split, sizes } = layout;
  if (mode === "board" || mode === "free") return null;
  const left = mode === "side" ? split : 0;
  const top = mode === "top" ? split : 0;
  const columns = mode === "side" ? 1 :
    mode === "top" ? count : Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  const row = Math.floor(index / columns);
  const countInRow = Math.min(columns, count - row * columns);
  const width = (1 - left) / columns;
  const height = (1 - top) / rows;
  const scale = sizes[personIndex];
  return {
    x: left + (index % columns + (columns - countInRow + 1 - scale) / 2) * width,
    y: top + (row + (1 - scale) / 2) * height,
    width: scale * width,
    height: scale * height,
  };
}
