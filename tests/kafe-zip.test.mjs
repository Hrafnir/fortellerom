import assert from "node:assert/strict";
import test from "node:test";
import { openClassZip } from "../docs/kafe-zip.js";
import { classroomFiles } from "../docs/klasse-levering.js";
import { downloadZip } from "../docs/vendor/client-zip-2.6.0.js";

test("a streamed class download exposes the original recordings without reading their payloads", async () => {
  const source = [
    new Blob(["first"]),
    new Blob([new Uint8Array(1024 ** 2)]),
    new Blob(["last"]),
  ];
  const archive = await downloadZip(
    classroomFiles(
      source.map((blob, i) => ({
        number: i ? 8 : 1,
        bytes: blob.size,
        created: i,
        id: i,
      })),
      ({ id }) => source[id],
      () => {},
    ),
  ).blob();
  let bytesRead = 0;
  const result = await openClassZip({
    size: archive.size,
    slice(start, end) {
      const blob = archive.slice(start, end);
      blob.arrayBuffer = () => {
        bytesRead += blob.size;
        return Blob.prototype.arrayBuffer.call(blob);
      };
      return blob;
    },
  });
  assert.ok(bytesRead < 512);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(
    result.files.map((f) => f.name),
    ["Bord-01-opptak-1.kafe", "Bord-08-opptak-1.kafe", "Bord-08-opptak-2.kafe"],
  );
  for (const [i, file] of result.files.entries()) {
    assert.ok(file instanceof File);
    assert.deepEqual(await file.arrayBuffer(), await source[i].arrayBuffer());
  }
});

test("ZIP64 locates a recording beyond a 4 GiB offset using only slices", async () => {
  // A sparse prefix stands in for several gigabytes of earlier entries.
  const skip = 2 ** 32 + 71;
  const raw = await downloadZip([
    { name: "Bord-10.kafe", input: "opptak" },
  ]).arrayBuffer();
  const eocd = new DataView(raw, raw.byteLength - 22);
  const start = eocd.getUint32(16, true);
  const entry = new DataView(raw.slice(start, -22));
  entry.setUint32(42, 0xffffffff, true);
  entry.setUint16(30, 12, true);
  const extra = new DataView(new ArrayBuffer(12));
  extra.setUint16(0, 1, true);
  extra.setUint16(2, 8, true);
  extra.setBigUint64(4, BigInt(skip), true);
  const ends = new DataView(new ArrayBuffer(76));
  ends.setUint32(0, 0x06064b50, true);
  ends.setBigUint64(4, 44n, true);
  ends.setBigUint64(24, 1n, true);
  ends.setBigUint64(32, 1n, true);
  ends.setBigUint64(40, BigInt(entry.byteLength + 12), true);
  ends.setBigUint64(48, BigInt(skip + start), true);
  ends.setUint32(56, 0x07064b50, true);
  ends.setBigUint64(64, BigInt(skip + start + entry.byteLength + 12), true);
  ends.setUint32(72, 1, true);
  eocd.setUint32(16, 0xffffffff, true);
  eocd.setUint32(12, entry.byteLength + 12, true);
  const archive = new Blob([raw.slice(0, start), entry, extra, ends, eocd]);
  const { files } = await openClassZip({
    size: skip + archive.size,
    slice(start, end) {
      assert.ok(start >= skip);
      return archive.slice(start - skip, end - skip);
    },
  });
  assert.equal(await files[0].text(), "opptak");
});

test("repacked class archives allow comments and deflate and ignore Finder metadata", async () => {
  const zip = await downloadZip(
    [
      { name: "Mappe/ÆØÅ.kafe", input: "innhold" },
      { name: "__MACOSX/Mappe/._ÆØÅ.kafe", input: "metadata" },
      { name: "Mappe/._navn.kafe", input: "metadata" },
      { name: "notater.txt", input: "tekst" },
    ],
    { compress: true },
  ).arrayBuffer();
  new DataView(zip).setUint16(zip.byteLength - 2, 3, true);
  const { files, warnings } = await openClassZip(new Blob([zip, "hei"]));
  assert.deepEqual(warnings, []);
  assert.equal(files.length, 1);
  assert.equal(files[0].name, "ÆØÅ.kafe");
  assert.equal(await files[0].text(), "innhold");
});

test("one damaged entry does not hide the other recordings", async () => {
  const raw = await downloadZip([
    { name: "skadet.kafe", input: "skadet" },
    { name: "hel.kafe", input: "hel" },
  ]).arrayBuffer();
  new DataView(raw).setUint32(0, 0);
  const { files, warnings } = await openClassZip(new Blob([raw]));
  assert.equal(files.length, 1);
  assert.equal(await files[0].text(), "hel");
  assert.match(warnings[0], /skadet\.kafe/);
});

test("empty, truncated and oversized archives provide an actionable error", async () => {
  await assert.rejects(openClassZip(new Blob()), /ZIP/);
  const zip = await downloadZip([{ name: "notat.txt", input: "test" }]).blob();
  await assert.rejects(openClassZip(zip), /ingen \.kafe/);
  await assert.rejects(openClassZip(zip.slice(0, -2)), /ufullstendig/);
  const raw = await downloadZip([{ name: "stor.kafe", input: "test" }], {
    compress: true,
  }).arrayBuffer();
  const data = new DataView(raw);
  const offset = data.getUint32(raw.byteLength - 6, true);
  data.setUint32(offset + 24, 0x70000000, true);
  await assert.rejects(openClassZip(new Blob([raw])), /Pakk ut/);
  data.setUint32(offset + 24, 2, true);
  await assert.rejects(openClassZip(new Blob([raw])), /Pakk ut/);
});
