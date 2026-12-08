const magic = new TextEncoder().encode("MUNTLIG01");
const maxManifest = 8 * 1024 * 1024;
export const maxScenes = 500;
export const colors = {
  skog: "#315849",
  hav: "#36596a",
  plomme: "#69465a",
  natt: "#283140",
};
export const defaultCamera = () => ({ size: 27, x: 94, y: 8 });
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

export function newScene(first = false) {
  return {
    id: crypto.randomUUID(),
    title: first ? "Min fortelling" : "",
    body: "",
    position: "bottom",
    theme: first ? "fjord" : "skog",
    image: null,
    camera: defaultCamera(),
    take: null,
    silentDuration: 5,
  };
}
export const newProject = () => ({
  title: "Min presentasjon",
  scenes: [newScene(true)],
});
export const duration = (scene) =>
  scene.take ? scene.take.end - scene.take.start : scene.silentDuration;
export function clock(seconds) {
  const n = Math.max(0, Math.floor(seconds || 0));
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}
let fjordPromise;
function getFjord() {
  if (!fjordPromise)
    fjordPromise = fetch("./assets/geiranger.jpg")
      .then((response) => {
        if (!response.ok) throw Error("Fjordbildet kunne ikke leses.");
        return response.blob();
      })
      .catch((error) => {
        fjordPromise = null;
        throw error;
      });
  return fjordPromise;
}

// Small JSON header followed by the original binary files. Blob slices avoid
// decoding or base64-encoding an entire class presentation in memory.
export async function exportFile(project) {
  const media = [],
    index = new Map();
  function ref(blob) {
    if (!blob) return null;
    if (!index.has(blob)) {
      index.set(blob, media.length);
      media.push(blob);
    }
    return index.get(blob);
  }
  const scenes = [];
  for (const scene of project.scenes) {
    const image =
      scene.image || (scene.theme === "fjord" ? await getFjord() : null);
    scenes.push({
      ...scene,
      image: ref(image),
      take: scene.take && { ...scene.take, blob: ref(scene.take.blob) },
    });
  }
  const header = new TextEncoder().encode(
    JSON.stringify({
      version: 1,
      title: project.title,
      scenes,
      media: media.map((b) => ({ size: b.size, type: b.type })),
    }),
  );
  if (header.length > maxManifest)
    throw Error("Presentasjonen inneholder for mange opplysninger.");
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, header.length, true);
  return new Blob([magic, length.buffer, header, ...media], {
    type: "application/octet-stream",
  });
}
const invalid = () => {
  throw Error("Filen er skadet eller har et format Fortellerom ikke kjenner.");
};
const inRange = (n, min, max) =>
  typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;
function str(value, max) {
  if (typeof value !== "string" || value.length > max) invalid();
  return value;
}
export async function importFile(file) {
  const prefix = new Uint8Array(await file.slice(0, 13).arrayBuffer());
  if (prefix.length !== 13 || !magic.every((v, i) => prefix[i] === v))
    invalid();
  const length = new DataView(prefix.buffer).getUint32(9, true);
  if (length > maxManifest || 13 + length > file.size) invalid();
  let header;
  try {
    header = JSON.parse(await file.slice(13, 13 + length).text());
  } catch {
    invalid();
  }
  if (
    header?.version !== 1 ||
    !Array.isArray(header.media) ||
    !Array.isArray(header.scenes) ||
    !header.scenes.length ||
    header.scenes.length > maxScenes ||
    header.media.length > 2 * maxScenes
  )
    invalid();
  let offset = 13 + length;
  const media = header.media.map((m) => {
    if (
      !m ||
      !Number.isSafeInteger(m.size) ||
      m.size <= 0 ||
      offset + m.size > file.size ||
      typeof m.type !== "string" ||
      m.type.length > 200
    )
      invalid();
    const blob = file.slice(offset, offset + m.size, m.type);
    offset += m.size;
    return blob;
  });
  if (offset !== file.size) invalid();
  function asset(i, types) {
    if (!Number.isInteger(i) || !media[i] || !types.test(media[i].type))
      invalid();
    return media[i];
  }
  const scenes = header.scenes.map((s) => {
    if (
      !s ||
      !["fjord", "image", ...Object.keys(colors)].includes(s.theme) ||
      !["bottom", "center", "top"].includes(s.position) ||
      !inRange(s.silentDuration, 1, 600) ||
      !s.camera ||
      !inRange(s.camera.size, 10, 100) ||
      !inRange(s.camera.x, 0, 100) ||
      !inRange(s.camera.y, 0, 100)
    )
      invalid();
    const image =
      s.image === null
        ? null
        : asset(s.image, /^image\/(jpeg|png|webp|gif|avif)$/i);
    if (["image", "fjord"].includes(s.theme) && !image) invalid();
    let take = null;
    if (s.take !== null) {
      const t = s.take;
      if (
        !t ||
        !["audio", "video"].includes(t.kind) ||
        !inRange(t.duration, 0.001, Number.MAX_SAFE_INTEGER) ||
        !inRange(t.start, 0, t.duration) ||
        !inRange(t.end, t.start, t.duration) ||
        t.end <= t.start
      )
        invalid();
      take = {
        kind: t.kind,
        duration: t.duration,
        start: t.start,
        end: t.end,
        blob: asset(
          t.blob,
          t.kind === "video"
            ? /^video\/(webm|mp4|ogg)(;|$)/i
            : /^(audio\/(webm|mp4|ogg)|video\/(mp4|webm))(;|$)/i,
        ),
      };
    }
    return {
      id: crypto.randomUUID(),
      title: str(s.title, 140),
      body: str(s.body, 600),
      position: s.position,
      theme: s.theme,
      image,
      camera: { size: s.camera.size, x: s.camera.x, y: s.camera.y },
      silentDuration: s.silentDuration,
      take,
    };
  });
  return { title: str(header.title, 120), scenes };
}

let database;
function openDatabase() {
  if (!database)
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open("fortellerom", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("drafts");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
  return database;
}
export async function readDraft() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db
      .transaction("drafts")
      .objectStore("drafts")
      .get("current");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function writeDraft(project) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("drafts", "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || Error("Lagring avbrutt"));
    tx.objectStore("drafts").put(project, "current");
  });
}
export function cameraRect(camera) {
  const size = clamp(camera.size, 10, 100);
  return {
    width: size + "%",
    left: ((100 - size) * camera.x) / 100 + "%",
    top: ((100 - size) * camera.y) / 100 + "%",
  };
}
