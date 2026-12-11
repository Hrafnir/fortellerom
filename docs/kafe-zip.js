// Class downloads store the recordings without compression. Read the directory
// first, then let each File refer to its own slice of the original ZIP on disk.
const max32 = 0xffffffff;
const decoder = new TextDecoder();
const u16 = (view, at) => view.getUint16(at, true);
const u32 = (view, at) => view.getUint32(at, true);
const u64 = (view, at) => Number(view.getBigUint64(at, true));
const unpack = "Pakk ut ZIP-filen og velg mappen med opptakene.";

function check(ok) {
  if (!ok) throw Error("ZIP-filen er skadet eller ufullstendig. " + unpack);
}

async function read(file, at, length) {
  check(
    at >= 0 && Number.isSafeInteger(at + length) && at + length <= file.size,
  );
  const data = await file.slice(at, at + length).arrayBuffer();
  check(data.byteLength === length);
  return new DataView(data);
}

async function directory(file) {
  let end = file.size - 22;
  let record = await read(file, end, 22);
  if (u32(record, 0) !== 0x06054b50 || u16(record, 20) !== 0) {
    // Other ZIP writers can add a comment of up to 65535 bytes.
    const start = Math.max(0, end - 65535);
    const tail = await read(file, start, file.size - start);
    while (end >= start) {
      const i = end - start;
      if (
        u32(tail, i) === 0x06054b50 &&
        end + 22 + u16(tail, i + 20) === file.size
      )
        break;
      end--;
    }
    check(end >= start);
    record = new DataView(tail.buffer, end - start);
  }
  check(u32(record, 4) === 0 && u16(record, 8) === u16(record, 10));
  let count = u16(record, 10),
    length = u32(record, 12),
    start = u32(record, 16);
  if (count === 65535 || length === max32 || start === max32) {
    const locator = await read(file, end - 20, 20);
    check(
      u32(locator, 0) === 0x07064b50 &&
        u32(locator, 4) === 0 &&
        u32(locator, 16) === 1,
    );
    const zip64 = u64(locator, 8);
    check(zip64 + 56 <= end - 20);
    record = await read(file, zip64, 56);
    check(
      u32(record, 0) === 0x06064b50 &&
        u64(record, 16) === 0 &&
        u64(record, 24) === u64(record, 32),
    );
    count = u64(record, 32);
    length = u64(record, 40);
    start = u64(record, 48);
    end = zip64;
  }
  if (count > 4096 || length > 8 * 1024 ** 2)
    throw Error("Stort ZIP-register. " + unpack);
  check(length >= count * 46 && start + length <= end);
  return { count, start, data: await read(file, start, length) };
}

// ZIP64 stores only the fields that overflowed, in this order. A class can
// exceed 4 GiB even when every individual recording is much smaller.
function sizes(data, at, extra, end) {
  const values = [u32(data, at + 24), u32(data, at + 20), u32(data, at + 42)];
  if (!values.includes(max32)) return values;
  while (extra + 4 <= end) {
    const type = u16(data, extra),
      next = extra + 4 + u16(data, extra + 2);
    check(next <= end);
    if (type === 1) {
      let pos = extra + 4;
      return values.map((value) => {
        if (value !== max32) return value;
        check(pos + 8 <= next);
        pos += 8;
        return u64(data, pos - 8);
      });
    }
    extra = next;
  }
  check(false);
}

// Only externally recompressed archives require inflation. Enforce both the
// advertised length and a shared memory budget before materialising the file.
async function inflate(blob, expected) {
  let size = 0;
  const stream = blob
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"))
    .pipeThrough(
      new TransformStream({
        transform(block, controller) {
          size += block.byteLength;
          check(size <= expected);
          controller.enqueue(block);
        },
      }),
    );
  const result = await new Response(stream).blob();
  check(result.size === expected);
  return result;
}

export async function openClassZip(file) {
  const { count, start, data } = await directory(file);
  const files = [],
    warnings = [];
  let at = 0,
    budget = 512 * 1024 ** 2;
  for (let i = 0; i < count; i++) {
    check(at + 46 <= data.byteLength && u32(data, at) === 0x02014b50);
    const entry = at;
    const nameSize = u16(data, at + 28),
      extra = at + 46 + nameSize;
    const end = extra + u16(data, at + 30);
    at = end + u16(data, at + 32);
    check(at <= data.byteLength);
    const path = decoder.decode(
      new Uint8Array(data.buffer, entry + 46, nameSize),
    );
    const parts = path.split(/[\\/]/),
      name = parts.at(-1);
    if (
      !/\.kafe$/i.test(name) ||
      name.startsWith("._") ||
      parts.includes("__MACOSX")
    )
      continue;
    try {
      const method = u16(data, entry + 10);
      const [size, packed, offset] = sizes(data, entry, extra, end);
      check(!(u16(data, entry + 8) & 1) && u16(data, entry + 34) === 0);
      check(offset + 30 <= start && size > 0 && packed > 0);
      const local = await read(file, offset, 30);
      check(
        u32(local, 0) === 0x04034b50 &&
          !(u16(local, 6) & 1) &&
          u16(local, 8) === method &&
          u16(local, 26) === nameSize,
      );
      // With streaming downloads the local size is zero. The trailing data
      // descriptor is outside the byte range reported in the central directory.
      const pos = offset + 30 + nameSize + u16(local, 28);
      check(pos + packed <= start);
      let blob = file.slice(pos, pos + packed);
      if (method === 0) check(size === packed);
      else {
        if (method !== 8 || size > budget || !globalThis.DecompressionStream)
          throw Error(unpack);
        budget -= size;
        blob = await inflate(blob, size);
      }
      files.push(new File([blob], name, { type: "application/octet-stream" }));
    } catch {
      warnings.push(name + " kunne ikke åpnes fra arkivet. " + unpack);
    }
  }
  if (!files.length)
    throw Error(
      warnings[0] || "Fant ingen .kafe-filer i ZIP-filen. Velg klassearkivet.",
    );
  return { files, warnings };
}
