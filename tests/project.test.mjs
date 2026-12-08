import test from "node:test";
import assert from "node:assert/strict";
import { newScene, exportFile, importFile } from "../docs/project.js";

function fixture() {
  const scene = newScene();
  scene.title = "Muntlig prøve – øy";
  scene.theme = "image";
  scene.image = new Blob([Uint8Array.of(1, 2, 3, 4)], { type: "image/png" });
  scene.take = {
    kind: "video",
    duration: 7.5,
    start: 1.25,
    end: 6.75,
    blob: new Blob([Uint8Array.of(9, 8, 7)], {
      type: "video/webm;codecs=vp8,opus",
    }),
  };
  scene.camera = { size: 52, x: 1, y: 100 };
  return {
    title: "Prosjekt ÆØÅ",
    scenes: [scene, { ...scene, id: crypto.randomUUID() }],
  };
}

test("a copied scene shares media bytes and retains independent trim and placement", async () => {
  const project = fixture(),
    second = project.scenes[1];
  second.take = { ...second.take, start: 4 };
  second.camera = { size: 22, x: 100, y: 0 };
  const file = await exportFile(project),
    imported = await importFile(file);
  const length = new DataView(await file.slice(9, 13).arrayBuffer()).getUint32(
    0,
    true,
  );
  assert.equal(file.size - (13 + length), 7);
  assert.equal(imported.title, project.title);
  assert.deepEqual(
    imported.scenes.map((s) => s.camera),
    project.scenes.map((s) => s.camera),
  );
  assert.deepEqual(
    imported.scenes.map((s) => s.take.start),
    [1.25, 4],
  );
  assert.equal(imported.scenes[0].take.blob, imported.scenes[1].take.blob);
  assert.deepEqual(
    [...new Uint8Array(await imported.scenes[0].image.arrayBuffer())],
    [1, 2, 3, 4],
  );
  assert.deepEqual(
    [...new Uint8Array(await imported.scenes[0].take.blob.arrayBuffer())],
    [9, 8, 7],
  );
});

test("incomplete files, trailing bytes and invalid trim ranges fail before opening", async () => {
  const item = fixture(),
    file = await exportFile(item);
  await assert.rejects(importFile(file.slice(0, -1)));
  await assert.rejects(importFile(new Blob([file, "x"])));
  item.scenes[0].take.end = 11;
  await assert.rejects(importFile(await exportFile(item)));
});

test("silent scenes without a media payload reopen with their original duration", async () => {
  const scene = newScene();
  scene.silentDuration = 12;
  const imported = await importFile(
    await exportFile({ title: "Stille", scenes: [scene] }),
  );
  assert.equal(imported.scenes[0].silentDuration, 12);
  assert.equal(imported.scenes[0].take, null);
});
