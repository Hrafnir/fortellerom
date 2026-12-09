const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const possibleRounds = 2 ** 29;

// Seven base-32 digits carry a fresh round ID, the table number and the
// optional headcount. A CRC-5 detects a mistyped character without a lookup.
function check(digits) {
  let crc = 31;
  for (const char of digits) {
    crc ^= alphabet.indexOf(char);
    for (let bit = 0; bit < 5; bit++)
      crc = ((crc << 1) ^ (crc & 16 ? 5 : 0)) & 31;
  }
  return alphabet[crc];
}
export function createConversationCode(number, count = 0) {
  if (
    !Number.isInteger(number) ||
    number < 1 ||
    number > 10 ||
    ![0, 1, 2, 3].includes(count)
  )
    throw Error("Velg et bord fra 1 til 10 med opptil tre elever.");
  const round = crypto.getRandomValues(new Uint32Array(1))[0] >>> 3;
  let value = (round * 10 + number - 1) * 4 + count;
  let digits = "";
  for (let i = 0; i < 7; i++) {
    digits = alphabet[value % 32] + digits;
    value = Math.floor(value / 32);
  }
  return digits.slice(0, 4) + "-" + digits.slice(4) + check(digits);
}
export function readConversationCode(input) {
  if (typeof input !== "string") return null;
  const compact = input.toUpperCase().replace(/[-\s]/g, "");
  if (compact.length !== 8 || [...compact].some((c) => !alphabet.includes(c)))
    return null;
  const digits = compact.slice(0, 7);
  if (check(digits) !== compact[7]) return null;
  const value = [...digits].reduce((n, c) => n * 32 + alphabet.indexOf(c), 0);
  if (value >= possibleRounds * 40) return null;
  return {
    code: compact.slice(0, 4) + "-" + compact.slice(4),
    group: "samtale/" + compact,
    number: 1 + (Math.floor(value / 4) % 10),
    count: value % 4 || undefined,
  };
}
