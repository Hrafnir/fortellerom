import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { restoreTemplate, selectedRubric } from "../docs/kafe-fag.js";
import { readPlacement } from "../docs/kafe-kort.js";
import { readTemplate } from "../docs/klasse-mal.js";
import { entries, combinedText } from "../docs/oppgavebank.js";

const example = name => readFile(new URL(`../docs/eksempler/${name}.kafemal`, import.meta.url));

test("each bank card matches its downloadable template and has the promised preview", async () => {
  assert.equal(new Set(entries.map(e => e.id)).size, entries.length);
  await Promise.all(entries.map(async entry => {
    const file = await example(entry.id);
    const data = JSON.parse(file.subarray(12, 12 + file.readUInt32BE(8)));
    assert.equal(data.title, entry.title);
    assert.equal(data.minutes, entry.minutes);
    assert.equal(data.common, true);
    assert.equal(data.tasks.length, 1);
    if (entry.cover)
      await readFile(new URL(`../docs/eksempler/${entry.cover}.svg`, import.meta.url));
    else assert.ok(data.tasks[0].pictures[0] && entry.alt);
    if (entry.guide)
      await readFile(new URL("../docs/eksempler/" + entry.guide, import.meta.url));
  }));
});

test("inserting a task preserves draft text and rejects overflow without truncation", async () => {
  const file = await example("brok-8-trinn");
  const [task] = JSON.parse(file.subarray(12, 12 + file.readUInt32BE(8))).tasks;
  const text = combinedText("Vår første tavle", task);
  assert.ok(text.startsWith("Vår første tavle\n\n"));
  assert.doesNotMatch(text, /fra 1 til 6/);
  assert.match(task.text, /fra 1 til 6/);
  assert.throws(() => combinedText("a".repeat(2999), task), /for lang/);
  assert.equal(combinedText("", { text: "Bilde", boards: [] }, 5), "Bilde");
});

function sharedTask(data, subject) {
  const { rubric } = data;
  assert.equal(rubric.id, subject);
  const { template, levels } = restoreTemplate(subject, rubric);
  assert.deepEqual(selectedRubric(template, "", levels).criteria, rubric.criteria);
  assert.equal(rubric.criteria.length, 3);
  assert.equal(data.common, true);
  assert.equal(data.tasks.length, 1);
  const [task] = data.tasks;
  assert.ok(task.text.trim() && task.text.length <= 3000);
  assert.deepEqual(task.boards, []);
  return task;
}

test("language tasks use distinct plain JPEGs for pupils to label in their chosen language", async () => {
  const files = await Promise.all(["havnemarkedet", "drivhuset"].map(example));
  const pictures = [];
  for (const file of files) {
    assert.equal(file.toString("ascii", 0, 8), "KAFEMAL1");
    const end = 12 + file.readUInt32BE(8);
    const data = JSON.parse(file.subarray(12, end));
    const task = sharedTask(data, "sprak");
    assert.match(task.text, /språk/i);
    assert.match(task.text, /tekstboks/i);
    const jpeg = file.subarray(end);
    assert.deepEqual(task.pictures, [jpeg.length]);
    assert.equal(jpeg.readUInt16BE(0), 0xffd8);
    assert.equal(jpeg.readUInt16BE(jpeg.length - 2), 0xffd9);
    assert.equal(await readPlacement(new Blob([jpeg])), undefined);
    pictures.push(jpeg);
  }
  assert.ok(!pictures[0].equals(pictures[1]));
});

test("the schoolyard discussion imports as a shared social studies task without attachments", async () => {
  const data = await readTemplate(new Blob([await example("skolegaarden")]));
  const task = sharedTask(data, "samfunnsfag");
  assert.deepEqual(task.pictures, []);
  assert.match(task.text, /skolegård/i);
  assert.match(task.text, /argument|begrunn|synspunkt/i);
});

test("the atom lesson has two drawing pages and a complete set of movable atoms", async () => {
  const file = await example("atomet");
  let offset = 12 + file.readUInt32BE(8);
  const task = sharedTask(JSON.parse(file.subarray(12, offset)), "naturfag");
  assert.equal(task.pictures.length, 3);
  const pages = task.pictures.map(bytes => {
    const page = file.subarray(offset, offset + bytes);
    offset += bytes;
    assert.equal(page.readUInt16BE(0), 0xffd8);
    assert.equal(page.readUInt16BE(page.length - 2), 0xffd9);
    return readPlacement(new Blob([page]));
  });
  assert.equal(offset, file.length);
  const [table, shell, atoms] = await Promise.all(pages);
  assert.equal(table, undefined);
  assert.equal(shell, undefined);
  assert.equal(atoms.count, 11);
  assert.equal(atoms.images, 11);
  assert.match(task.text, /H₂O, CH₄ og CO₂/);
  assert.match(task.text, /Flytt kort/);
});
