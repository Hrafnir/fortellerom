import { colors, cameraRect } from "./project.js";

const paths = {
  mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/>',
  camera:
    '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 6-3v10l-6-3"/>',
  folder:
    '<path d="M3 18V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v1M3 18l3-8h16l-3 9H5z"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  file: '<path d="M14 2H5v20h14V7zM14 2v6h5M8 14h8m-4-4v8"/>',
  pencil: '<path d="m3 21 5-1L20 8l-4-4L4 16zM14 6l4 4"/>',
  play: '<path d="m7 4 13 8-13 8z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  layers: '<path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  sliders:
    '<path d="M3 6h6m4 0h8M3 12h11m4 0h3M3 18h3m4 0h11"/><circle cx="11" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="18" r="2"/>',
  up: '<path d="m6 14 6-6 6 6"/>',
  down: '<path d="m6 10 6 6 6-6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M15 8V4H4v11h4"/>',
  trash: '<path d="M3 6h18M8 6V3h8v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  screen:
    '<rect x="2" y="4" width="20" height="14" rx="2"/><path d="M8 21h8m-4-3v3"/>',
  image:
    '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 6-6 4 4 3-3 5 5"/>',
  reset: '<path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/>',
  x: '<path d="m6 6 12 12M6 18 18 6"/>',
  previous: '<path d="M4 5v14m15-14L7 12l12 7z"/>',
  next: '<path d="M20 5v14M5 5l12 7-12 7z"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  resize: '<path d="m6 18 12-12m-7 12h7v-7"/>',
};
export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "ico");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = paths[name] || "";
  return svg;
}
export function el(tag, cls, content) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (content !== undefined) node.textContent = content;
  return node;
}
const urls = new Map();
export function urlFor(blob) {
  if (!urls.has(blob)) urls.set(blob, URL.createObjectURL(blob));
  return urls.get(blob);
}
export function releaseUrls(projects) {
  const keep = new Set();
  for (const p of projects.filter(Boolean))
    for (const s of p.scenes) {
      keep.add(s.image);
      keep.add(s.take?.blob);
    }
  for (const [blob, url] of urls)
    if (!keep.has(blob)) {
      URL.revokeObjectURL(url);
      urls.delete(blob);
    }
}
export function paintText(node, scene) {
  node.className = "scene-text " + scene.position;
  node.replaceChildren(
    el("strong", "", scene.title),
    el("span", "", scene.body),
  );
  const chars = scene.title.length + scene.body.length;
  node.style.setProperty(
    "--title-scale",
    (scene.title.length > 65 || chars > 280
      ? 4.6
      : scene.title.length > 32
        ? 6
        : 7.7) + "cqw",
  );
  node.style.setProperty("--body-scale", (chars > 300 ? 2.55 : 3.15) + "cqw");
  // Scale explicit line breaks as well as wrapped paragraphs to fit the slide.
  const lines = Math.max(
    scene.title.split("\n").length + scene.body.split("\n").length,
    1,
  );
  if (lines > 7)
    node.style.setProperty("--body-scale", Math.min(2.55, 34 / lines) + "cqw");
}
export function drawScene(
  container,
  scene,
  { media = null, showCamera = false, editable = false, mini = false } = {},
) {
  container.replaceChildren();
  const backdrop = el("div", "backdrop");
  if (scene.theme === "fjord" || scene.theme === "image") {
    backdrop.classList.add("photo");
    const src = scene.image ? urlFor(scene.image) : "./assets/geiranger.jpg";
    backdrop.style.backgroundImage = 'url("' + src + '")';
  } else backdrop.style.backgroundColor = colors[scene.theme];
  const copy = el("div");
  paintText(copy, scene);
  container.append(backdrop, copy);
  if (!showCamera) return null;
  const box = el("div", "camera-box" + (editable ? " editable" : ""));
  Object.assign(box.style, cameraRect(scene.camera));
  if (media) box.append(media);
  else {
    const dummy = el("div", "camera-dummy");
    dummy.append(icon("camera"));
    box.append(dummy);
  }
  if (editable && !mini) {
    const handle = el("div", "resize");
    handle.title = "Dra for å endre størrelse";
    handle.append(icon("resize"));
    box.append(handle);
  }
  container.append(box);
  return box;
}
