import { test } from "node:test";
import assert from "node:assert/strict";
import { boardShortcuts } from "../docs/kafe-tavlesnarvei.js";

function shortcutTest() {
  const actions = [],
    canvases = [];
  const doc = Object.assign(new EventTarget(), {
    querySelectorAll: () => canvases,
    querySelector: () => doc.dialog ?? null,
    activeElement: { closest: () => null },
  });
  function add(name, dialog = null) {
    const node = () =>
      Object.assign(new EventTarget(), {
        ownerDocument: doc,
        closest: () => dialog,
        getClientRects: () => [1],
      });
    const canvas = node(),
      tools = node();
    const button = (action) => ({ setAttribute() {}, click: () => actions.push(name + action) });
    const vertex = button(" point");
    vertex.disabled = true;
    canvases.push(canvas);
    boardShortcuts(canvas, tools, button(" undo"), button(" redo"), vertex);
    return { canvas, tools, vertex };
  }
  function press(options = {}) {
    const e = Object.assign(new Event("keydown", { cancelable: true }), { key: "z" }, options);
    doc.dispatchEvent(e);
    return e.defaultPrevented;
  }
  return { doc, actions, add, press };
}

test("one shortcut affects only the most recently used visible board and stays inside a modal", () => {
  const { doc, actions, add, press } = shortcutTest();
  const a = add("a"),
    b = add("b");
  const dialog = {};
  add("c", dialog);
  b.canvas.dispatchEvent(new Event("pointerdown"));
  assert.ok(press({ metaKey: true }));
  assert.ok(press({ metaKey: true, shiftKey: true, key: "Z" }));
  a.tools.dispatchEvent(new Event("focusin"));
  assert.ok(press({ ctrlKey: true, key: "y" }));
  doc.dialog = dialog;
  assert.ok(press({ ctrlKey: true }));
  doc.dialog = null;
  a.tools.inert = true;
  b.canvas.getClientRects = () => [];
  assert.equal(press({ ctrlKey: true }), false);
  assert.deepEqual(actions, ["b undo", "b redo", "a redo", "c undo"]);
});

test("undo targets unfinished geometry before drawings and leaves typing to the editor", () => {
  const { doc, actions, add, press } = shortcutTest();
  const { vertex } = add("a");
  vertex.disabled = false;
  assert.ok(press({ ctrlKey: true }));
  vertex.hidden = true;
  assert.ok(press({ metaKey: true }));
  assert.equal(press({ ctrlKey: true, isComposing: true }), false);
  assert.equal(press({ ctrlKey: true, altKey: true }), false);
  doc.activeElement.isContentEditable = true;
  assert.equal(press({ metaKey: true }), false);
  assert.deepEqual(actions, ["a point", "a undo"]);
});
