import { el } from "./view.js";

// Keep the original stage, canvas and input nodes. Zoom only changes the
// presentation, never the coordinates sent to the other pupils or recorded.
export function boardView(stage, tools) {
  const old = stage.closest(".board-space");
  const root = old ?? el("div", "board-space");
  if (!old) stage.before(root);
  const dock = el("div", "board-dock");
  const top = el("div", "board-views");
  top.innerHTML = `
    <button type="button" class="toggle-tools" aria-expanded="true">Verktøy</button>
    <button type="button" class="toggle-symbols" aria-expanded="true">Symboler</button>
    <div class="board-status"></div>
    <div role="group" aria-label="Tavlestørrelse" class="board-zoom">
      <button type="button" aria-label="Forminsk tavlen" title="Forminsk tavlen">−</button>
      <button type="button" aria-label="Tilpass tavlen" title="Tilpass tavlen">100 %</button>
      <button type="button" aria-label="Forstørr tavlen" title="Forstørr tavlen">+</button>
    </div>
    <button type="button" class="board-expand">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 8V2h6m4 0h6v6m0 4v6h-6m-4 0H2v-6"/></svg>
      <span>Fullskjerm</span>
    </button>`;
  const viewport = el("div", "board-viewport");
  const meta = el("div", "board-meta");
  const more = tools.querySelector(".math-tips");
  meta.append(tools.querySelector(".board-help"), more, tools.querySelector(".board-peers"));
  dock.append(top, tools);
  viewport.append(stage);
  root.replaceChildren(dock, viewport, meta);

  const toolSwitch = top.querySelector(".toggle-tools");
  const symbolSwitch = top.querySelector(".toggle-symbols");
  const expand = top.querySelector(".board-expand");
  const status = top.querySelector(".board-status");
  const [less, fit, moreZoom] = top.querySelectorAll(".board-zoom button");
  const toggle = (button, name, visible) => {
    root.classList.toggle(name, !visible);
    button.setAttribute("aria-expanded", String(visible));
  };
  toggle(toolSwitch, "tools-folded", true);
  toggle(symbolSwitch, "symbols-folded", true);
  toolSwitch.onclick = () => toggle(toolSwitch, "tools-folded", root.classList.contains("tools-folded"));
  const mathPanel = tools.querySelector(".math-panel");
  const symbols = tools.querySelector(".math-start");
  const syncSymbols = () =>
    symbolSwitch.setAttribute(
      "aria-expanded",
      String(!mathPanel.hidden && !root.classList.contains("symbols-folded")),
    );
  new MutationObserver(syncSymbols).observe(mathPanel, {
    attributes: true,
    attributeFilter: ["hidden"],
  });
  symbolSwitch.onclick = () => {
    if (mathPanel.hidden) {
      toggle(symbolSwitch, "symbols-folded", true);
      symbols.click();
    } else toggle(symbolSwitch, "symbols-folded", root.classList.contains("symbols-folded"));
  };
  syncSymbols();

  // Lock the top edge during a drag. Selecting a shape can add a row of
  // controls, which would otherwise shift both ends of a line under the pen.
  const canvas = stage.querySelector("canvas");
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (e.isPrimary && e.button === 0) dock.style.height = dock.offsetHeight + "px";
    },
    true,
  );
  const unlock = () => {
    dock.style.height = "";
  };
  // Release on the bubbling event, after the canvas has measured the end point.
  root.onpointerup = root.onpointercancel = root.onlostpointercapture = unlock;
  root.onpointerdown = (e) => {
    if (e.target === canvas && !canvas.hasPointerCapture(e.pointerId)) unlock();
  };

  // Clicking a view control should not move the caret or commit a text box.
  top.addEventListener("mousedown", (e) => {
    if (e.target.closest("button") && !status.contains(e.target)) e.preventDefault();
  });
  let scale = 100;
  function zoom(value) {
    const x = (viewport.scrollLeft + viewport.clientWidth / 2) / viewport.scrollWidth;
    const y = (viewport.scrollTop + viewport.clientHeight / 2) / viewport.scrollHeight;
    scale = value;
    root.classList.toggle("board-zoomed", scale > 100);
    root.style.setProperty("--tavle-zoom", scale / 100);
    less.disabled = scale <= 75;
    moreZoom.disabled = scale >= 250;
    fit.textContent = scale + " %";
    viewport.scrollLeft = x * viewport.scrollWidth - viewport.clientWidth / 2;
    viewport.scrollTop = y * viewport.scrollHeight - viewport.clientHeight / 2;
    const caret = stage.querySelector(".math-input:focus-within, .board-editor:focus");
    if (caret) caret.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  less.onclick = () => zoom(scale - 25);
  moreZoom.onclick = () => zoom(scale + 25);
  fit.onclick = () => zoom(100);
  root.style.setProperty("--tavle-zoom", "1");
  root.classList.remove("board-zoomed");

  let previousScale = 100;
  const moved = [];
  function bring(id, parent) {
    const node = root.closest("#desk")?.querySelector("#" + id);
    if (!node) return;
    const marker = document.createComment(id);
    node.before(marker);
    parent.append(node);
    moved.push([marker, node]);
  }
  function leave() {
    if (!root.classList.contains("board-expanded")) return;
    document.removeEventListener("keydown", escape, true);
    root.classList.remove("board-expanded");
    if (document.fullscreenElement === root) document.exitFullscreen().catch(() => {});
    for (const [marker, node] of moved) marker.replaceWith(node);
    moved.length = 0;
    expand.querySelector("span").textContent = "Fullskjerm";
    zoom(previousScale);
  }
  function escape(e) {
    if (e.key !== "Escape" || document.fullscreenElement === root || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    leave();
  }
  root.onfullscreenchange = () => {
    if (document.fullscreenElement !== root) leave();
  };
  expand.onclick = async () => {
    if (root.classList.contains("board-expanded")) return leave();
    previousScale = scale;
    root.classList.add("board-expanded");
    bring("teacherBanner", dock);
    bring("recordingClock", status);
    bring("endMine", status);
    expand.querySelector("span").textContent = "Avslutt fullskjerm";
    zoom(100);
    document.addEventListener("keydown", escape, true);
    // A fixed board also works on devices without the browser Fullscreen API.
    try {
      await root.requestFullscreen?.();
    } catch {}
  };
  return { leave, reveal: () => toggle(toolSwitch, "tools-folded", true) };
}
