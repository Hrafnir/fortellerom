import test from "node:test";
import assert from "node:assert/strict";
import { drawBoardLayers } from "../docs/kafe-board.js";
import { placed } from "../docs/kafe-plan.js";
import { readSheets, taskImage, teacherSheet } from "../docs/kafe-regneark.js";
import { fixedTerms, makeFormula } from "../docs/kafe-regning.js";
import { gridX } from "../docs/kafe-ruter.js";
import { writingEntry } from "../docs/kafe-skriving.js";
import { decodeBoard, encodeBoard } from "../docs/tavle-fil.js";
import { lessonTimeline } from "../docs/tavle-tidslinje.js";
import { decodeTavlefilm, encodeTavlefilm, projectAt } from "../docs/tavlefilm-fil.js";

const image = "regne-1";
const mark = placed({
  kind: "math", color: "#123456", image, x: 100, y: 140, t: 0,
  formula: crypto.randomUUID(), grouped: true, squared: true,
  source: "143", w: 3 * gridX, widths: [3 * gridX],
});
const draft = writingEntry({ ...mark, text: mark.source });
const project = {
  title: "Rutebok", selected: image,
  pages: [{ id: image, title: "Side 1", kind: "math", marks: [mark] }],
};

test("only an explicit grid flag survives the maths preview filter", () => {
  assert.equal(draft.squared, true);
  assert.equal(draft.y + draft.oy, 140);
  assert.deepEqual(writingEntry(draft), draft);
  const { squared, ...legacy } = draft;
  assert.deepEqual(writingEntry(legacy), legacy);
  for (const bad of [false, null, "true", 1])
    assert.equal(writingEntry({ ...draft, squared: bad }), undefined);
  const note = writingEntry({
    ...draft, kind: "text", object: "note", angle: 0, w: 150, h: 100, paper: "clear", size: 30,
  });
  assert.equal(note.kind, "text");
  assert.ok(!("squared" in note));
});

test("a saved board and a recorded lesson retain grid layout, including edits in progress", async () => {
  const board = await decodeBoard(await encodeBoard(project));
  assert.deepEqual(board, project);
  const timeline = lessonTimeline(board);
  timeline.writing({ ...draft, text: "1/" }, 0.5);
  const lesson = timeline.finish({ duration: 1, blob: new Blob(["test"], { type: "audio/webm" }) });
  const copy = await decodeTavlefilm(await encodeTavlefilm(lesson));
  assert.deepEqual(copy.people[0].drafts, [{ t: 0.5, entry: { ...draft, text: "1/" } }]);
  assert.deepEqual(projectAt(copy, 1).pages[0].marks, [mark]);
});

test("the teacher's prepared board retains the grid on both editable marks and fixed hit areas", async () => {
  const marks = [{ ...mark, image: "math-draft" }];
  const terms = fixedTerms({}, marks);
  assert.equal(terms[0].squared, true);
  const jpeg = new Blob([Uint8Array.of(255, 216, 255, 217)], { type: "image/jpeg" });
  const task = await taskImage(teacherSheet(1, jpeg, terms, false, marks));
  const { images } = await readSheets({ images: [task] });
  assert.deepEqual(images[0].sheet.terms, terms);
  assert.deepEqual(images[0].sheet.backdrop, marks);
});

test("live and committed writing have identical cell positions in another pupil's viewport", () => {
  function render(layer) {
    const glyphs = [];
    const ctx = {
      canvas: { width: 1440, height: 810 },
      fillRect() {}, save() {}, restore() {}, scale() {},
      beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
      measureText(text) { return { width: text.length * 16 }; },
      fillText(...args) { glyphs.push(args); },
    };
    drawBoardLayers(ctx, null, [layer], image, 1, () => null, { x: -117, y: 53 });
    return glyphs;
  }
  const committed = render({ drawings: [mark] });
  assert.deepEqual(committed.map(g => g[0]), ["1", "4", "3"]);
  assert.deepEqual(render({ drawings: [], writing: draft }), committed);
  const text = "1/4 + 2/3";
  const formula = makeFormula({}, [], { text, row: 140, left: 100, color: mark.color, squared: true });
  const fraction = placed({ ...formula, image, t: 0 });
  const writing = writingEntry({ ...fraction, text });
  assert.equal(writing.squared, true);
  assert.deepEqual(render({ drawings: [], writing }), render({ drawings: [fraction] }));
});
