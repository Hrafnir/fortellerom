import assert from "node:assert/strict";
import test from "node:test";
import {
  registrationFor,
  manifestVersion,
  classroomFiles,
} from "../docs/klasse-levering.js";
import {
  createClassCode,
  createConversationCode,
  readConversationCode,
} from "../docs/kafe-samtalekode.js";
import { downloadZip } from "../docs/vendor/client-zip-2.6.0.js";

test("registration transmits cloud codes, sizes and counts without a roster or local details", () => {
  for (const resolution of [360, 480, 720]) {
    const classCode = createClassCode(resolution, true);
    const code = createConversationCode(4, 2, classCode, resolution, true);
    const other = createConversationCode(5, 0, classCode, resolution, true);
    const body = registrationFor({
      classCode,
      resolution,
      id: "local",
      cloud: true,
      tables: [
        { number: 4, code, names: ["Elev1", "Elev2"] },
        { number: 5, code: other },
      ],
    });
    assert.deepEqual(body, {
      classCode,
      resolution,
      tables: [
        { number: 4, code, count: 2 },
        { number: 5, code: other, count: 0 },
      ],
    });
    assert.equal(
      readConversationCode(body.tables[0].code).resolution,
      resolution,
    );
    assert.equal(readConversationCode(body.tables[0].code).cloud, true);
  }
});
const files = [
  { number: 2, id: "b", created: 5, bytes: 6, parts: 1 },
  { number: 1, id: "a", created: 3, bytes: 2, parts: 1 },
  { number: 2, id: "c", created: 1, bytes: 3, parts: 1 },
];
test("receipts only cover the full set of completed files in a download", () => {
  const version = manifestVersion({ files, pending: 0 });
  assert.ok(version);
  assert.equal(
    version,
    manifestVersion({ files: [...files].reverse(), pending: 0 }),
  );
  assert.equal(manifestVersion({ files, pending: 1 }), null);
  assert.equal(manifestVersion({ files: [], pending: 0 }), null);
  assert.equal(
    manifestVersion({ files: [...files, files[0]], pending: 0 }),
    null,
  );
  assert.notEqual(
    version,
    manifestVersion({ files: files.slice(1), pending: 0 }),
  );
  assert.notEqual(
    version,
    manifestVersion({
      files: files.map((f) => ({ ...f, bytes: 1 })),
      pending: 0,
    }),
  );
});
test("classroom ZIP orders the recordings by table, streams one pupil at a time and rejects incomplete files", async () => {
  const seen = [],
    progress = [];
  const entries = classroomFiles(
    files,
    async (f, update) => {
      seen.push(f.id);
      update(1);
      return new Blob([f.id.repeat(f.bytes)]);
    },
    (n) => progress.push(n),
  );
  assert.deepEqual(seen, []);
  const zip = await downloadZip(entries).arrayBuffer();
  const bytes = new DataView(zip);
  assert.equal(bytes.getUint32(0, true), 0x04034b50);
  assert.equal(bytes.getUint32(zip.byteLength - 22, true), 0x06054b50);
  assert.equal(bytes.getUint16(zip.byteLength - 12, true), 3);
  assert.deepEqual(seen, ["a", "c", "b"]);
  assert.equal(progress.at(-1), 11);
  const content = new TextDecoder().decode(zip);
  for (const name of [
    "Bord-01-opptak-1.kafe",
    "Bord-02-opptak-1.kafe",
    "Bord-02-opptak-2.kafe",
  ])
    assert.ok(content.includes(name));
  const bad = classroomFiles(
    files,
    async () => new Blob(["x"]),
    () => {},
  );
  await assert.rejects(downloadZip(bad).arrayBuffer(), /ufullstendig/);
});
