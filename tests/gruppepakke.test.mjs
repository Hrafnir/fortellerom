import test from "node:test";
import assert from "node:assert/strict";
import {
  createGroupCode,
  normalizeGroupCode,
  groupIndexName,
  publishableBoard,
  fetchGroupBoard,
} from "../docs/kafe-gruppepakke.js";

const code = "ABC-DEF-GHJ-KLM";
const plan = {
  title: "Historietimen · Bord 2",
  group: "bord-2",
  task: "Forklar utsnittet.",
  resolution: 480,
  format: "auto",
  names: ["Elevs navn"],
  privateNote: "Lærernotat",
};
const baseURL = "https://school.example/fortellerom/gruppefiler/";
const photo = (blob) => ({ id: "kart", title: "Kartet", blob });
function delivery(files) {
  const source = new Map(files.map(({ name, blob }) => [baseURL + name, blob]));
  return {
    baseURL,
    fetchImpl: async (url, options) => {
      assert.equal(options.credentials, "omit");
      assert.equal(options.referrerPolicy, "no-referrer");
      assert.ok(url.href.startsWith(baseURL));
      assert.equal(url.search + url.hash, "");
      return source.has(url.href)
        ? new Response(source.get(url.href))
        : new Response(null, { status: 404 });
    },
  };
}
test("group codes and stable static lookup across publisher and student", async () => {
  const random = createGroupCode();
  assert.match(random, /^([2-9A-HJ-NP-Z]{3}-){3}[2-9A-HJ-NP-Z]{3}$/);
  assert.equal(normalizeGroupCode(" abc dEF-ghJ kLm "), "ABCDEFGHJKLM");
  for (const bad of ["000-000-000-000", "ABCDEFGHIJKL", "ABC", null])
    assert.equal(normalizeGroupCode(bad), null);
  assert.equal(
    await groupIndexName(code),
    "92f2f1d64d8d7e3057d198e1e94818063a924ec61d914272.bin",
  );
  const data = new Blob(["test image bytes"], { type: "image/jpeg" });
  const published = await publishableBoard(plan, [photo(data)], code);
  assert.equal(published.files.length, 1);
  assert.equal(published.code, code);
  assert.equal(published.files[0].name, await groupIndexName(code));
  const binary = await published.files[0].blob.text();
  for (const value of [
    plan.task,
    plan.names[0],
    plan.privateNote,
    code,
    await data.text(),
  ])
    assert.ok(!binary.includes(value));
  const board = await fetchGroupBoard(
    code.toLowerCase(),
    delivery(published.files),
  );
  assert.equal(board.group, plan.group);
  assert.equal(board.resolution, 480);
  assert.equal(board.title, plan.title);
  assert.equal(board.task, plan.task);
  assert.equal(board.privateNote, undefined);
  assert.deepEqual(board.names, []);
  assert.equal(await board.images[0].blob.text(), await data.text());
  const checkFile = published.files[0];
  const tampered = [
    { name: checkFile.name, blob: new Blob([checkFile.blob.slice(0, -1)]) },
  ];
  await assert.rejects(
    fetchGroupBoard(code, delivery(tampered)),
    /kontrolleres/,
  );
  await assert.rejects(
    fetchGroupBoard("234-567-89A-BCD", delivery(published.files)),
    /Fant ikke/,
  );
  await assert.rejects(
    fetchGroupBoard("x", { fetchImpl: () => assert.fail() }),
    /12/,
  );
});
test("large boards fit web upload, reassemble, reject missing or substituted pieces", async () => {
  const content = new Uint8Array(16 * 1024 * 1024 + 1000);
  content[content.length - 1] = 74;
  const images = [photo(new Blob([content], { type: "image/jpeg" }))];
  const { files } = await publishableBoard(plan, images, code);
  assert.equal(files.length, 2);
  assert.ok(
    files.every(
      (f) => f.blob.size < 20 * 1024 * 1024 && f.name.endsWith(".bin"),
    ),
  );
  const progress = [];
  const found = await fetchGroupBoard(code, {
    ...delivery(files),
    onProgress: (i, n) => progress.push([i, n]),
  });
  assert.deepEqual(progress, [
    [1, 2],
    [2, 2],
  ]);
  const back = found.images[0].blob;
  assert.equal(back.size, content.length);
  assert.deepEqual(
    new Uint8Array(await back.slice(-2).arrayBuffer()),
    new Uint8Array([0, 74]),
  );
  await assert.rejects(
    fetchGroupBoard(code, delivery(files.slice(0, 1))),
    /del av oppgaven mangler/,
  );
  const again = await publishableBoard(plan, images, code);
  assert.equal(again.files[0].name, files[0].name);
  assert.notEqual(again.files[1].name, files[1].name);
  const mixed = [files[0], { name: files[1].name, blob: again.files[1].blob }];
  await assert.rejects(fetchGroupBoard(code, delivery(mixed)), /kontrolleres/);
});
