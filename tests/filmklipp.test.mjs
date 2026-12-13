import test from "node:test";
import assert from "node:assert/strict";
import {
  filmRanges, usableClip, clipTime, parseClipTime, clipHistory, exciseClip, splitClip,
} from "../docs/filmklipp.js";

const range = (start, end) => ({ start, end });
const edit = (start = 2, end = 8, ...clips) => ({ start, end, clips });

test("a single trim or a list of clips yields detached playback intervals in film order", () => {
  const selection = edit();
  assert.deepEqual(filmRanges(selection), [range(2, 8)]);
  const sequence = edit(0, 10, range(4, 9), range(1, 4), range(4, 9));
  const play = filmRanges(sequence);
  assert.deepEqual(play, sequence.clips);
  play[0].end = 6;
  play.pop();
  assert.deepEqual(sequence.clips, [range(4, 9), range(1, 4), range(4, 9)]);
});

test("split preserves source time and targets just one occurrence of a repeated clip", () => {
  assert.deepEqual(splitClip(edit(), 6), [range(2, 6), range(6, 8)]);
  const sequence = edit(0, 10, range(3, 7), range(3, 7));
  assert.deepEqual(splitClip(sequence, 5, 1), [range(3, 7), range(3, 5), range(5, 7)]);
  assert.deepEqual(splitClip(sequence, 5), [range(3, 5), range(5, 7), range(3, 7)]);
  assert.throws(() => splitClip(sequence, 5, 8));
  for (const t of [1, 2, 2.05, 7.95, 9, NaN]) assert.throws(() => splitClip(edit(), t));
  assert.ok(usableClip(range(0.2, 0.3)));
  assert.ok(!usableClip(range(0.2, 0.2999)));
});

test("remove a pause, beginning or end without rewriting media or the selection", () => {
  const initial = edit();
  assert.deepEqual(exciseClip(initial, 10), [range(0, 2), range(8, 10)]);
  assert.deepEqual(initial, edit());
  assert.deepEqual(exciseClip(edit(0, 5), 10), [range(5, 10)]);
  assert.deepEqual(exciseClip(edit(5, 10), 10), [range(0, 5)]);
  assert.throws(() => exciseClip(edit(0, 10), 10));
  assert.throws(() => exciseClip(edit(0.02, 4), 10));
  assert.throws(() => exciseClip(edit(3, 3), 10));
});

test("removing an interval from an assembled film preserves order and respects a selected copy", () => {
  const source = edit(2, 8, range(7, 10), range(0, 4), range(1, 9), range(4, 6));
  assert.deepEqual(exciseClip(source, 10), [range(8, 10), range(0, 2), range(1, 2), range(8, 9)]);
  assert.deepEqual(exciseClip(source, 10, 2), [range(7, 10), range(0, 4), range(1, 2), range(8, 9), range(4, 6)]);
  assert.throws(() => exciseClip(edit(1, 2, range(2, 6)), 10));
});

test("undo and redo restore film order without changing subsequent camera or sound edits", () => {
  const e = { ...edit(), cuts: [{ t: 0 }], layout: { mode: "free" } };
  const history = clipHistory(e);
  assert.equal(history.canUndo(), false);
  history.change({ clips: splitClip(e, 4) });
  history.change({ clips: filmRanges(e).reverse() });
  e.cuts.push({ t: 4 });
  e.layout.mode = "board";
  history.undo();
  assert.deepEqual(e.clips, [range(2, 4), range(4, 8)]);
  history.undo();
  assert.deepEqual(e.clips, []);
  assert.deepEqual(filmRanges(e), [range(2, 8)]);
  history.redo();
  history.redo();
  assert.deepEqual(e.clips, [range(4, 8), range(2, 4)]);
  assert.deepEqual(e.cuts, [{ t: 0 }, { t: 4 }]);
  assert.equal(e.layout.mode, "board");
  history.undo();
  history.change({ start: 1 });
  assert.equal(history.canRedo(), false);
  history.clear();
  assert.equal(history.canUndo(), false);
});

test("time entry accepts Norwegian decimals, unbounded minutes or plain seconds", () => {
  for (const [text, seconds] of [["0:13,2", 13.2], [" 65.2 ", 65.2], ["123:00", 7380]])
    assert.equal(parseClipTime(text), seconds);
  for (const text of ["-1", "", "01:61", "0:0:0", "3,5s", "0::4", "1e4"])
    assert.ok(Number.isNaN(parseClipTime(text)));
  assert.equal(clipTime(59.97), "1:00,0");
  assert.equal(clipTime(0.2 + 0.1), "0:00,3");
  assert.equal(clipTime(7380), "123:00,0");
});
