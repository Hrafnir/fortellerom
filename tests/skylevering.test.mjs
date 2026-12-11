import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { downloadSubmission, uploadSubmission } from "../docs/kafe-sky.js";
import { createConversationCode } from "../docs/kafe-samtalekode.js";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const block = 5 * 1024 * 1024;
const key = "e".repeat(64);
const destination = () => ({
  id: crypto.randomUUID(),
  classId: crypto.randomUUID(),
  code: createConversationCode(2, 3, undefined, 480, true),
});

test("resume verifies previous parts and sends just the remaining bytes, without teacher credentials", async (t) => {
  const first = new Uint8Array(block);
  const tail = new Uint8Array([12, 15, 28]);
  const events = [],
    calls = [];
  const target = destination();
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const { headers, body } = options;
    assert.equal(headers["x-kafe-teacher"], undefined);
    const params = JSON.parse(headers["x-kafe-part"] || body);
    assert.equal(params.classId, target.classId);
    assert.equal(params.id, target.id);
    calls.push(params.action);
    if (params.action === "begin")
      return Response.json({ stored: [{ seq: 0, sha: sha(first) }] });
    if (params.action === "part") {
      assert.equal(params.seq, 1);
      assert.equal(params.sha, sha(tail));
      assert.deepEqual(new Uint8Array(await body.arrayBuffer()), tail);
    }
    return Response.json({ ok: true });
  });
  const result = await uploadSubmission({
    ...target,
    blob: new Blob([first, tail]),
    onProgress: (n) => events.push(n),
  });
  assert.ok(result.ok);
  assert.deepEqual(calls, ["begin", "part", "finish"]);
  assert.deepEqual(events, [block, block + 3]);
  const altered = first.slice();
  altered[0] = 1;
  await assert.rejects(
    uploadSubmission({ ...target, blob: new Blob([altered, tail]) }),
    /endret/,
  );
  assert.deepEqual(calls, ["begin", "part", "finish", "begin"]);
});

test("teacher verifies signed downloads and never forwards credentials to Storage", async (t) => {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const file = { id: crypto.randomUUID(), parts: 1, bytes: bytes.length };
  let external = false;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (options.method === "POST") {
      assert.equal(options.headers["x-kafe-teacher"], key);
      const origin = external ? "https://invalid.example" : new URL(url).origin;
      return Response.json({
        parts: [
          {
            bytes: 4,
            sha: sha(bytes),
            url: origin + "/storage/v1/object/sign/kafedialog-elevfiler/a",
          },
        ],
      });
    }
    assert.equal(options.headers, undefined);
    assert.equal(options.credentials, "omit");
    return new Response(bytes);
  });
  const blob = await downloadSubmission(key, "ABCD", file);
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), bytes);
  external = true;
  await assert.rejects(downloadSubmission(key, "ABCD", file), /filadresse/);
  await assert.rejects(
    downloadSubmission(key, "ABCD", { ...file, parts: 2 }),
    /mangler/,
  );
});
