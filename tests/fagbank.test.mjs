import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { moreEntries } from "../docs/fagbank.js";
import { restoreTemplate, selectedRubric } from "../docs/kafe-fag.js";
import { readPlacement } from "../docs/kafe-kort.js";

const wordCards = {
  gruppechatten: ["Lojalitet", "Ærlighet", "Omsorg", "Tillit", "Rettferdighet", "Fellesskap"],
  matredderne: ["Grovbrød", "Eple", "Gulrot", "Hvite bønner", "Yoghurt", "Sitron"],
};

test("illustrated subject tasks keep their editable criteria and movable cards", async () => {
  await Promise.all(moreEntries.map(async entry => {
    const file = await readFile(new URL(`../docs/eksempler/${entry.id}.kafemal`, import.meta.url));
    const end = 12 + file.readUInt32BE(8);
    const { tasks: [task], rubric } = JSON.parse(file.subarray(12, end));
    const { template, levels } = restoreTemplate(rubric.id, rubric);
    assert.deepEqual(selectedRubric(template, "", levels).criteria, rubric.criteria);
    assert.equal(new Set(rubric.criteria).size, 3);
    assert.ok(task.text.trim() && task.text.length <= 3000);
    for (const note of [entry.tip, entry.support, entry.challenge])
      assert.ok(note.trim() && !task.text.includes(note));

    const jpeg = file.subarray(end);
    assert.deepEqual(task.pictures, [jpeg.length]);
    assert.equal(jpeg.readUInt16BE(0), 0xffd8);
    assert.equal(jpeg.readUInt16BE(jpeg.length - 2), 0xffd9);
    const cards = await readPlacement(new Blob([jpeg]));
    assert.deepEqual(cards?.words, wordCards[entry.id], entry.id);
    if (cards) {
      assert.equal(cards.title, entry.title);
      assert.equal(cards.mode, "photo");
      assert.equal(cards.count, cards.words.length);
    }
  }));
});
