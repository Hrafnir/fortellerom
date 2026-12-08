import { clock, duration } from "./project.js";
import { drawScene, icon, urlFor } from "./view.js";

export function createPlayer({ onEdit, onClose }) {
  const $ = (id) => document.getElementById(id),
    dialog = $("player");
  let scenes = [],
    index = 0,
    project = null,
    media = null,
    frame = 0,
    active = false,
    position = 0,
    started = 0,
    done = false,
    generation = 0;
  function dispose() {
    cancelAnimationFrame(frame);
    generation++;
    if (media) {
      media.onended = media.onerror = media.onloadedmetadata = null;
      media.pause();
      media.removeAttribute("src");
      media.load();
      media.remove();
      media = null;
    }
  }
  function paint() {
    const total = duration(scenes[index]);
    $("seek").max = String(total);
    $("seek").value = String(position);
    $("playClock").textContent = clock(position) + " / " + clock(total);
    $("togglePlay").replaceChildren(icon(active ? "pause" : "play"));
    $("togglePlay").setAttribute(
      "aria-label",
      active ? "Pause" : done ? "Spill på nytt" : "Spill av",
    );
  }
  function finish() {
    if (!active) return;
    if (index < scenes.length - 1) load(index + 1, true);
    else {
      active = false;
      done = true;
      position = duration(scenes[index]);
      media?.pause();
      cancelAnimationFrame(frame);
      paint();
    }
  }
  function tick() {
    if (!active) return;
    const scene = scenes[index],
      total = duration(scene);
    position = Math.max(
      0,
      Math.min(
        total,
        media
          ? media.currentTime - scene.take.start
          : (performance.now() - started) / 1000,
      ),
    );
    if (position >= total) {
      finish();
      return;
    }
    $("seek").value = String(position);
    $("playClock").textContent = clock(position) + " / " + clock(total);
    frame = requestAnimationFrame(tick);
  }
  function showError(message) {
    active = false;
    media?.pause();
    cancelAnimationFrame(frame);
    paint();
    $("playError").textContent = message;
    $("playError").hidden = false;
  }
  function seek(at) {
    position = Math.min(duration(scenes[index]), Math.max(0, at));
    if (media) {
      if (media.readyState >= 1)
        media.currentTime = scenes[index].take.start + position;
    } else started = performance.now() - position * 1000;
    done = false;
    paint();
  }
  async function start() {
    if (done) {
      load(0, true);
      return;
    }
    if (position >= duration(scenes[index])) seek(0);
    const run = generation;
    active = true;
    $("playError").hidden = true;
    paint();
    try {
      if (media) await media.play();
      else started = performance.now() - position * 1000;
      if (run === generation && active) {
        cancelAnimationFrame(frame);
        tick();
      }
    } catch (error) {
      if (run !== generation || !active) return;
      showError(
        error.name === "NotAllowedError"
          ? "Trykk på spill av for å starte."
          : "Nettleseren klarte ikke å spille av dette opptaket. Prøv nettleseren som ble brukt til innspillingen.",
      );
    }
  }
  function pause() {
    active = false;
    media?.pause();
    cancelAnimationFrame(frame);
    paint();
  }
  function load(i, autoplay) {
    dispose();
    index = i;
    active = false;
    done = false;
    position = 0;
    const scene = scenes[index],
      originalIndex = project.scenes.indexOf(scene);
    $("playCounter").textContent =
      "Scene " + (originalIndex + 1) + " av " + project.scenes.length;
    $("playerTitle").textContent = project.title;
    $("previous").disabled = i === 0;
    $("next").disabled = i === scenes.length - 1;
    $("playError").hidden = true;
    if (scene.take) {
      media = document.createElement(
        scene.take.kind === "video" ? "video" : "audio",
      );
      media.playsInline = true;
      media.preload = "auto";
      media.onloadedmetadata = () => {
        if (media && scene.take.start + position > 0)
          media.currentTime = scene.take.start + position;
      };
      media.onended = finish;
      media.onerror = () =>
        showError("Opptaket kunne ikke leses i denne nettleseren.");
      media.src = urlFor(scene.take.blob);
    }
    drawScene($("playerStage"), scene, {
      media,
      showCamera: scene.take?.kind === "video",
    });
    if (media && scene.take.kind === "audio") $("playerStage").append(media);
    paint();
    if (autoplay) start();
  }
  $("togglePlay").onclick = () => (active ? pause() : start());
  $("previous").onclick = () => load(index - 1, active);
  $("next").onclick = () => load(index + 1, active);
  $("seek").oninput = (event) => seek(Number(event.target.value));
  $("closePlayer").onclick = () => dialog.close();
  $("editImport").onclick = () => {
    const item = project;
    if (onEdit(item)) dialog.close();
  };
  dialog.addEventListener("close", () => {
    active = false;
    dispose();
    $("playerStage").replaceChildren();
    project = null;
    scenes = [];
    onClose();
  });
  return (item, { scene = null, imported = false } = {}) => {
    project = item;
    scenes = scene ? [scene] : item.scenes;
    $("importTools").hidden = !imported;
    dialog.showModal();
    load(0, !imported);
  };
}
