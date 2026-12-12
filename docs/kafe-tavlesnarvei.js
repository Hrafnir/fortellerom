// A drag can leave focus on the toolbar or on the page. Remember the most
// recently used board without holding on to closed dialogs or old sessions.
const boards = new WeakMap();
let order = 0;
function remember(event) {
  boards.get(event.currentTarget).order = ++order;
}

function historyShortcut(event) {
  if (event.defaultPrevented || event.isComposing || event.altKey || !(event.metaKey || event.ctrlKey))
    return;
  const key = event.key.toLowerCase();
  if (key !== "z" && !(key === "y" && event.ctrlKey && !event.shiftKey)) return;

  // The formula input handles an empty line itself. Leave ordinary typing,
  // including geometry labels and the calculator, to the browser.
  const doc = event.currentTarget;
  const target = event.target.closest ? event.target : doc.activeElement;
  if (
    target.isContentEditable ||
    target.closest(
      "textarea,[role=textbox],input:not([type=color],[type=checkbox],[type=radio],[type=range])",
    )
  )
    return;

  const dialog = target.closest("dialog") ?? doc.querySelector("dialog[open]");
  let current;
  for (const canvas of doc.querySelectorAll("canvas")) {
    const board = boards.get(canvas);
    if (!board || board.tools.inert || canvas.closest("dialog") !== dialog) continue;
    if (!canvas.getClientRects().length || !board.tools.getClientRects().length) continue;
    if (!current || board.order > current.order) current = board;
  }
  if (!current) return;

  const { undo, redo, vertex } = current;
  // An unfinished line, angle or polygon has local points but no saved mark yet.
  const back = !vertex.hidden && !vertex.disabled ? vertex : undo;
  const action = event.shiftKey || key === "y" ? redo : back;
  if (action.disabled || action.hidden) return;
  event.preventDefault();
  action.click();
}

export function boardShortcuts(canvas, tools, undo, redo, vertex) {
  undo.title = "Angre (⌘Z / Ctrl+Z)";
  undo.setAttribute("aria-keyshortcuts", "Meta+Z Control+Z");
  redo.title = "Gjør om (⇧⌘Z / Ctrl+Shift+Z)";
  redo.setAttribute("aria-keyshortcuts", "Meta+Shift+Z Control+Shift+Z Control+Y");
  const board = { tools, undo, redo, vertex, order: 0 };
  for (const node of [canvas, tools]) {
    boards.set(node, board);
    node.addEventListener("pointerdown", remember, true);
    node.addEventListener("focusin", remember);
  }
  // Reusing the same function registers just one listener per document.
  canvas.ownerDocument.addEventListener("keydown", historyShortcut);
}
