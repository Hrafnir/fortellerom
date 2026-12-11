import { packBoard, readBoard } from "./kafe-bord.js?v=sky2";

const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const utf8 = new TextEncoder();
const namespace = "Fortellerom / kafebord via GitHub Pages / v1";
const signature = new Uint8Array([0x46, 0x47, 0x50, 1]); // FGP, version 1
const blockSize = 16 * 1024 * 1024;
const headerSize = 24; // 8 bytes of board size, then 16 bytes of publication ID
const envelopeSize = 4 + 12 + 16; // signature, random GCM IV and GCM tag
const publishedFolder = new URL("./gruppefiler/", import.meta.url);
const invalidCode = () =>
  Error(
    "Oppgavekoden skal ha 12 bokstaver eller tall. Sjekk koden fra læreren.",
  );
const damaged = () =>
  Error(
    "Oppgavefilen kunne ikke kontrolleres. Be læreren sjekke at alle filene er publisert.",
  );
const hex = (bytes) =>
  Array.from(bytes, (n) => n.toString(16).padStart(2, "0")).join("");

export function normalizeGroupCode(input) {
  if (typeof input !== "string") return null;
  const value = input.replace(/[-\s]/g, "").toUpperCase();
  return value.length === 12 && [...value].every((c) => alphabet.includes(c))
    ? value
    : null;
}
const displayCode = (code) => code.match(/.{3}/g).join("-");
export function createGroupCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return displayCode(Array.from(bytes, (n) => alphabet[n % 32]).join(""));
}

async function keysFor(input) {
  const code = normalizeGroupCode(input);
  if (!code) throw invalidCode();
  const subtle = crypto.subtle;
  const password = await subtle.importKey(
    "raw",
    utf8.encode(code),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const master = await subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      iterations: 310000,
      salt: utf8.encode(namespace),
    },
    password,
    256,
  );
  const root = await subtle.importKey("raw", master, "HKDF", false, [
    "deriveBits",
    "deriveKey",
  ]);
  const purpose = (label) => ({
    name: "HKDF",
    hash: "SHA-256",
    salt: utf8.encode(namespace),
    info: utf8.encode(label),
  });
  const [id, key] = await Promise.all([
    subtle.deriveBits(purpose("lookup"), root, 192),
    subtle.deriveKey(
      purpose("encryption"),
      root,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    ),
  ]);
  return { code: displayCode(code), id: hex(new Uint8Array(id)), key };
}
export async function groupIndexName(code) {
  return (await keysFor(code)).id + ".bin";
}
const otherPart = (id, publication, index) =>
  id + "-" + publication + "-" + index + ".bin";
function cipher(iv, filename) {
  return {
    name: "AES-GCM",
    iv,
    additionalData: utf8.encode(namespace + "/" + filename),
  };
}
async function encrypt(key, name, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    cipher(iv, name),
    key,
    await data.arrayBuffer(),
  );
  return {
    name,
    blob: new Blob([signature, iv, ciphertext], {
      type: "application/octet-stream",
    }),
  };
}

// Only assignment fields travel. In particular, the teacher's roster and the
// group code are never part of the published archive or its filenames.
export async function publishableBoard(
  plan,
  images,
  input = createGroupCode(),
) {
  const { code, id, key } = await keysFor(input);
  const { group, title, task, resolution, format, groupSize } = plan;
  const board = packBoard({ group, title, task, resolution, format, groupSize }, images);
  await readBoard(board);
  const header = new Uint8Array(headerSize);
  new DataView(header.buffer).setFloat64(0, board.size);
  const generation = crypto.getRandomValues(header.subarray(8));
  const first = new Blob([header, board.slice(0, blockSize)]);
  const files = [await encrypt(key, id + ".bin", first)];
  const publication = hex(generation);
  for (let start = blockSize; start < board.size; start += blockSize) {
    const name = otherPart(id, publication, files.length);
    files.push(await encrypt(key, name, board.slice(start, start + blockSize)));
  }
  return { code, files };
}

async function readResponse(response, limit) {
  if (Number(response.headers.get("Content-Length")) > limit) throw damaged();
  if (!response.body) throw damaged();
  const reader = response.body.getReader();
  const parts = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw damaged();
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

export async function fetchGroupBoard(
  input,
  {
    baseURL = publishedFolder,
    signal,
    onProgress,
    fetchImpl = globalThis.fetch,
  } = {},
) {
  const { id, key } = await keysFor(input);
  async function part(name, isFirst) {
    const url = new URL(name, baseURL);
    let response;
    try {
      response = await fetchImpl(url, {
        signal,
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer",
      });
    } catch (e) {
      if (signal?.aborted) throw e;
      throw Error(
        "Fikk ikke kontakt med GitHub Pages. Sjekk nettet og prøv igjen.",
      );
    }
    if (!response.ok) {
      if (response.status === 404 && isFirst)
        throw Error(
          "Fant ikke gruppeoppgaven. Sjekk koden, eller spør læreren om publiseringen er ferdig.",
        );
      if (response.status === 404)
        throw Error(
          "En del av oppgaven mangler. Be læreren sjekke publiseringen.",
        );
      throw Error(
        "Kunne ikke hente oppgaven fra GitHub Pages (" +
          response.status +
          "). Prøv igjen.",
      );
    }
    try {
      const bytes = await readResponse(
        response,
        blockSize + envelopeSize + (isFirst ? headerSize : 0),
      );
      if (
        bytes.length <= envelopeSize ||
        !signature.every((n, i) => bytes[i] === n)
      )
        throw damaged();
      return await crypto.subtle.decrypt(
        cipher(bytes.subarray(4, 16), name),
        key,
        bytes.subarray(16),
      );
    } catch (e) {
      if (signal?.aborted) throw e;
      throw damaged();
    }
  }
  const index = await part(id + ".bin", true);
  if (index.byteLength < headerSize) throw damaged();
  const size = new DataView(index).getFloat64(0);
  if (
    !Number.isSafeInteger(size) ||
    size < 13 ||
    index.byteLength !== headerSize + Math.min(size, blockSize)
  )
    throw damaged();
  const generation = hex(new Uint8Array(index, 8, 16));
  const parts = [new Blob([new Uint8Array(index, headerSize)])];
  const count = Math.ceil(size / blockSize);
  onProgress?.(1, count);
  for (let n = 1; n < count; n++) {
    const bytes = await part(otherPart(id, generation, n), false);
    if (bytes.byteLength !== Math.min(size - n * blockSize, blockSize))
      throw damaged();
    parts.push(new Blob([bytes]));
    onProgress?.(n + 1, count);
  }
  try {
    const board = await readBoard(new Blob(parts));
    return { ...board, names: [] };
  } catch {
    throw damaged();
  }
}
