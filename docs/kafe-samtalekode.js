const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const variants = 10 * 4; // Table and optional headcount.
const choices = Math.floor(32 ** 3 / variants);

function randomIndex(size) {
  const limit = 2 ** 32 - (2 ** 32 % size);
  const word = new Uint32Array(1);
  do crypto.getRandomValues(word);
  while (word[0] >= limit);
  return word[0] % size;
}
function encode(value, length) {
  let digits = "";
  for (let i = 0; i < length; i++) {
    digits = alphabet[value % 32] + digits;
    value = Math.floor(value / 32);
  }
  return digits;
}
function decode(digits) {
  return [...digits].reduce((n, c) => n * 32 + alphabet.indexOf(c), 0);
}
const resolutions = [360, 480, 720];
// The settings travel in the class code. A local session never needs a
// network lookup, and the camera can be prepared even during an outage.
function mode(resolution, cloud) {
  if (!resolutions.includes(resolution) || typeof cloud !== "boolean")
    throw Error("Velg videokvalitet og leveringsmåte.");
  return resolutions.indexOf(resolution) + (cloud ? 3 : 0);
}
export function createClassCode(resolution = 480, cloud = false) {
  return encode(
    6 * randomIndex(Math.floor(32 ** 4 / 6)) + mode(resolution, cloud),
    4,
  );
}
export function isCodePart(value) {
  return (
    typeof value === "string" &&
    value.length === 4 &&
    [...value].every((c) => alphabet.includes(c))
  );
}
// The final group character checks both halves for a typo without a lookup.
function check(digits) {
  let crc = 31;
  for (const char of digits) {
    crc ^= alphabet.indexOf(char);
    for (let bit = 0; bit < 5; bit++)
      crc = ((crc << 1) ^ (crc & 16 ? 5 : 0)) & 31;
  }
  // Version the checksum so a former single code cannot open a different table.
  return alphabet[crc ^ 2];
}
export function createConversationCode(
  number,
  count = 0,
  classCode,
  resolution,
  cloud = false,
) {
  if (
    !Number.isInteger(number) ||
    number < 1 ||
    number > 10 ||
    ![0, 1, 2, 3, 4].includes(count)
  )
    throw Error("Velg et bord fra 1 til 10 med opptil fire elever.");
  if (classCode === undefined) classCode = createClassCode(resolution, cloud);
  if (
    !isCodePart(classCode) ||
    (resolution !== undefined &&
      decode(classCode) % 6 !== mode(resolution, cloud))
  )
    throw Error("Ugyldig klassekode.");
  // Keep the table, checksum and explicit 1–3 seat codes unchanged.
  // Split the former unspecified seat slot between 0 and 4. For older
  // cloud sessions the stored seat count takes precedence at lookup.
  const seat = (number - 1) * 4 + (count % 4);
  const nonce = count % 4
    ? randomIndex(choices)
    : 2 * randomIndex(Math.floor(choices / 2)) + Number(count === 4);
  const group = encode(nonce * variants + seat, 3);
  return classCode + "-" + group + check(classCode + group);
}
export function readConversationCode(input) {
  if (typeof input !== "string") return null;
  const compact = input.toUpperCase().replace(/[-\s]/g, "");
  if (compact.length !== 8 || [...compact].some((c) => !alphabet.includes(c)))
    return null;
  const digits = compact.slice(0, 7);
  if (check(digits) !== compact[7]) return null;
  const value = decode(digits.slice(4));
  if (value >= choices * variants) return null;
  const settings = decode(digits.slice(0, 4)) % 6;
  return {
    code: compact.slice(0, 4) + "-" + compact.slice(4),
    group: "samtale/" + compact,
    number: 1 + (Math.floor(value / 4) % 10),
    count: value % 4 || (Math.floor(value / variants) % 2 ? 4 : undefined),
    resolution: resolutions[settings % 3],
    cloud: settings >= 3,
  };
}

export function conversationLabel(code) {
  const [classCode, groupCode] = code.split("-");
  return "Klasse " + classCode + " · Bord " + groupCode;
}
