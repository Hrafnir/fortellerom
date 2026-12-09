// A round code is read aloud at one table. The check characters catch typing
// errors and codes from other board files; the board ID is kept in every track.
const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
function encode(value, width) {
  let text = "";
  for (let i = 0; i < width; i++) {
    text = alphabet[value % 32] + text;
    value = Math.floor(value / 32);
  }
  return text;
}
function fingerprint(text) {
  let hash = 2166136261;
  for (const char of text)
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}
function round(board, value) {
  const digits = encode(value, 5);
  const compact = digits + encode(fingerprint(board + "/" + digits) % 1024, 2);
  const boardKey =
    board.length <= 90
      ? board
      : board.slice(0, 80) + "-" + encode(fingerprint(board), 7);
  return {
    code: compact.slice(0, 3) + "-" + compact.slice(3),
    count: 1 + (value % 3),
    group: boardKey + "/" + compact,
  };
}
export function createStartCode(board, count) {
  if (!board || ![1, 2, 3].includes(count))
    throw Error("Velg én til tre elever.");
  const random = crypto.getRandomValues(new Uint32Array(1))[0];
  return round(board, (random % Math.floor(32 ** 5 / 3)) * 3 + count - 1);
}
export function readStartCode(board, input) {
  const chars = input.trim().toUpperCase().replace(/[-\s]/g, "");
  if (
    !board ||
    chars.length !== 7 ||
    [...chars].some((c) => !alphabet.includes(c))
  )
    return null;
  const value = [...chars.slice(0, 5)].reduce(
    (n, c) => n * 32 + alphabet.indexOf(c),
    0,
  );
  const result = round(board, value);
  return result.code.replace("-", "") === chars ? result : null;
}
