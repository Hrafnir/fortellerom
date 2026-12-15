import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { encodeTemplate } from "../docs/klasse-mal.js";

test("Brøk – 8. trinn has six separate editable sheets with instructions for more space", async () => {
  const file = await readFile(new URL("../docs/eksempler/brok-8-trinn.kafemal", import.meta.url));
  const data = JSON.parse(file.subarray(12, 12 + file.readUInt32BE(8)));
  // Re-encoding validates the rubric and every mark without needing a browser canvas.
  const encoded = await encodeTemplate(data);
  assert.deepEqual(Buffer.from(await encoded.arrayBuffer()), file);
  assert.equal(data.rubric.id, "matematikk");
  assert.equal(data.common, true);
  assert.equal(data.tasks.length, 1);
  const { text, boards } = data.tasks[0];
  assert.match(text, /Hånd.*dra regnetavla.*Regn/);
  assert.equal(boards.length, 6);
  assert.deepEqual(boards.map(b => b.marks.filter(m => m.kind === "math").map(m => m.source)), [
    ["18/24 ="], ["3/5 ="], ["1/3 + 1/4 ="], ["2/3 · 3/4 ="], ["2/3 ÷ 3/4 ="], [],
  ]);
  const prompts = boards.map(({ marks, calculator }) => {
    assert.equal(calculator, false);
    const prompt = marks.filter(m => m.kind === "text").map(m => m.text).join(" ");
    assert.match(prompt, /Hånd.*dra tavla.*Regn.*Til start/);
    return prompt;
  });
  assert.match(prompts[0], /Forkort/);
  assert.doesNotMatch(prompts[0], /utvid/i);
  assert.match(prompts[1], /Utvid.*nevner 20/);
  assert.match(prompts[5], /1\/3.*1\/4 av det som er igjen.*6 dl/);
  assert.doesNotMatch([text, ...prompts].join(" "), /12 dl|fasit/i);
});
