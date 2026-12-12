import { validAssessment } from "./kafe-vurdering.js?v=fag1";
import { maxMarks, validMark } from "./kafe-ink.js?v=kd32";
import { validShot } from "./kafe-cut.js?v=sky2";
import { validLayout } from "./kafe-layout.js?v=tavle1";
import { validGain } from "./kafe-gain.js?v=tavle1";
const signature = "KAFEROM1";
const bad = () => {
  throw Error("Øktfilen er skadet eller har et ukjent format.");
};
const finite = (n) => Number.isFinite(n) && n >= 0;
const label = (s, max) =>
  typeof s === "string" && s.length > 0 && s.length <= max;
export function imageAt(person, time) {
  let id = null;
  for (const cue of person.history) {
    if (cue.t > time) break;
    id = cue.image;
  }
  return id;
}
export function newSession(title) {
  return {
    id: crypto.randomUUID(),
    title,
    created: Date.now(),
    duration: 0,
    boardMode: "shared",
    images: [],
    people: [],
    notes: [],
    messages: [],
    active: false,
  };
}
function metadata(session) {
  return { ...session, people: session.people.map(({ blob, ...p }) => p) };
}
function sessionParts(session) {
  const blobs = [];
  function asset(blob) {
    if (!blob?.size) throw Error("Et opptak eller bilde mangler.");
    blobs.push(blob);
    return { size: blob.size, type: blob.type };
  }
  const header = {
    version: 1,
    group: session.group,
    expectedCount: session.expectedCount,
    task: session.task,
    title: session.title,
    created: session.created,
    sharedStart: session.sharedStart,
    duration: session.duration,
    boardMode: session.boardMode,
    images: session.images.map(({ id, title, blob }) => ({
      id,
      title,
      asset: asset(blob),
    })),
    people: session.people.map(({ blob, ...p }) => ({
      ...p,
      asset: blob ? asset(blob) : null,
    })),
    notes: session.notes,
    messages: session.messages || [],
    edit: session.edit,
    assessment: session.assessment,
    project: session.portableProject,
  };
  return { header, blobs };
}
function packSession(header, blobs) {
  const bytes = new TextEncoder().encode(JSON.stringify(header)),
    size = new DataView(new ArrayBuffer(4));
  if (bytes.length > 16 * 1024 * 1024)
    throw Error("Øktindeksen er for stor til å lagre.");
  size.setUint32(0, bytes.length, true);
  return new Blob([signature, size.buffer, bytes, ...blobs], {
    type: "application/octet-stream",
  });
}
export function encodeSession(session) {
  const { header, blobs } = sessionParts(session);
  return packSession(header, blobs);
}
// Hash in fixed-size blocks so a whole class recording never needs to fit in RAM.
// The header (without the checksum) covers the board, track IDs and sync points.
async function fileDigest(header, assets) {
  const payload = new Blob([JSON.stringify(header), assets]);
  const hashes = [];
  const step = 4 * 1024 * 1024;
  for (let start = 0; start < payload.size; start += step) {
    const block = await payload.slice(start, start + step).arrayBuffer();
    hashes.push(await crypto.subtle.digest("SHA-256", block));
  }
  const root = await crypto.subtle.digest(
    "SHA-256",
    await new Blob(hashes).arrayBuffer(),
  );
  return Array.from(new Uint8Array(root), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
export async function encodeCheckedSession(session) {
  const { header, blobs } = sessionParts(session);
  header.sha256Blocks = await fileDigest(header, new Blob(blobs));
  return packSession(header, blobs);
}
// A portable copy has its own identity on import. Keep all original media and
// both workspaces, but never copy a browser session ID, upload token or class key.
export async function encodeProject(session) {
  const copy = structuredClone(session);
  if (!copy.edit || !copy.assessment || !copy.people.some(p => p.blob?.size))
    throw Error("Åpne et bord med opptak før du lagrer prosjektet.");
  copy.portableProject = {
    version: 1,
    exportedAt: Date.now(),
    manualSync: !!copy.manualSync,
    editing: !!copy.project?.editing,
    filmPosition: copy.project?.filmPosition ?? copy.assessment.position,
  };
  const file = await encodeCheckedSession(copy);
  // Ensure the snapshot also passes the importer's layout and timeline checks.
  await readSessionIndex(file);
  return file;
}

// Browsing a folder should read only headers. Before playback or storage,
// decodeSession always verifies the complete file, including the media.
export function readSessionIndex(file) {
  return readSession(file, false);
}
export function decodeSession(file) {
  return readSession(file, true);
}
async function readSession(file, verify) {
  if (file.size < 12) bad();
  const prefix = await file.slice(0, 12).arrayBuffer();
  if (new TextDecoder().decode(prefix.slice(0, 8)) !== signature) bad();
  const length = new DataView(prefix).getUint32(8, true);
  let pos = 12 + length;
  if (length > 16 * 1024 * 1024 || pos > file.size) bad();
  let h;
  try {
    h = JSON.parse(await file.slice(12, pos).text());
  } catch {
    bad();
  }
  if (
    !h ||
    h.version !== 1 ||
    (h.group !== undefined && !label(h.group, 100)) ||
    (h.expectedCount !== undefined && ![1, 2, 3, 4].includes(h.expectedCount)) ||
    (h.task !== undefined && !label(h.task, 3000)) ||
    (h.boardMode !== undefined &&
      !["shared", "individual"].includes(h.boardMode)) ||
    !label(h.title, 120) ||
    !finite(h.created) ||
    (h.sharedStart !== undefined &&
      (!finite(h.sharedStart) || h.sharedStart > h.created)) ||
    !finite(h.duration) ||
    !Array.isArray(h.images) ||
    !Array.isArray(h.people) ||
    !h.people.length ||
    !Array.isArray(h.notes)
  )
    bad();
  if (Object.hasOwn(h, "sha256Blocks")) {
    const { sha256Blocks, ...header } = h;
    if (
      typeof sha256Blocks !== "string" ||
      !/^[a-f0-9]{64}$/.test(sha256Blocks)
    )
      bad();
    if (verify && sha256Blocks !== (await fileDigest(header, file.slice(pos))))
      throw Error(
        "Filens kontrollsum stemmer ikke. Hent en ny kopi fra maskinen der opptaket ble lagret.",
      );
  }
  function slice(a, re) {
    if (
      !a ||
      !Number.isSafeInteger(a.size) ||
      a.size <= 0 ||
      pos + a.size > file.size ||
      !label(a.type, 200) ||
      !re.test(a.type)
    )
      bad();
    const blob = file.slice(pos, pos + a.size, a.type);
    pos += a.size;
    return blob;
  }
  const imageIds = new Set(),
    peopleIds = new Set();
  const images = h.images.map((i) => {
    if (!i || !label(i.id, 80) || imageIds.has(i.id) || !label(i.title, 160))
      bad();
    imageIds.add(i.id);
    return {
      id: i.id,
      title: i.title,
      blob: slice(i.asset, /^image\/(jpeg|png|webp)$/i),
    };
  });
  const people = h.people.map((p) => {
    if (
      !p ||
      !label(p.id, 80) ||
      peopleIds.has(p.id) ||
      !label(p.name, 60) ||
      !finite(p.offset) ||
      !finite(p.end) ||
      (p.gainDb !== undefined && !validGain(p.gainDb)) ||
      p.offset > p.end ||
      (p.syncAt != null &&
        (!finite(p.syncAt) ||
          p.syncAt < p.offset ||
          p.syncAt > p.end + 0.01)) ||
      p.end > h.duration + 0.01 ||
      !Array.isArray(p.history)
    )
      bad();
    peopleIds.add(p.id);
    let previous = 0;
    const history = p.history.map((c) => {
      if (
        !c ||
        !finite(c.t) ||
        c.t < previous ||
        c.t > h.duration + 0.01 ||
        (c.image !== null && !imageIds.has(c.image))
      )
        bad();
      previous = c.t;
      return { t: c.t, image: c.image };
    });
    const drawings = p.drawings || [];
    const tools = p.tools;
    if (
      tools !== undefined &&
      (!tools ||
        typeof tools !== "object" ||
        Array.isArray(tools) ||
        !Object.entries(tools).every(
          ([kind, visible]) =>
            ["pen", "text", "laser", "math", "shape"].includes(kind) &&
            typeof visible === "boolean",
        ))
    )
      bad();
    if (
      !Array.isArray(drawings) ||
      drawings.length > maxMarks ||
      !drawings.every(
        (d, k) => validMark(d, images) && (!k || d.t >= drawings[k - 1].t),
      )
    )
      bad();
    if (p.peaks !== undefined &&
      (!Array.isArray(p.peaks) || p.peaks.length > 36000 ||
        !p.peaks.every(v => Number.isInteger(v) && v >= 0 && v <= 255))) bad();
    const blob =
      p.asset === null ? null : slice(p.asset, /^video\/(mp4|webm|ogg)(;|$)/i);
    return {
      id: p.id,
      name: p.name,
      ...(p.peaks && { peaks: p.peaks }),
      offset: p.offset,
      ...(p.syncAt != null && { syncAt: p.syncAt }),
      end: p.end,
      ...(p.gainDb !== undefined && { gainDb: p.gainDb }),
      interrupted: !!p.interrupted,
      history,
      drawings,
      ...(tools !== undefined && { tools }),
      blob,
      mime: blob?.type || "",
    };
  });
  const notes = h.notes.map((n) => {
    if (
      !n ||
      !peopleIds.has(n.person) ||
      !finite(n.t) ||
      n.t > h.duration + 0.01 ||
      !label(n.text, 4000)
    )
      bad();
    if (n.category !== undefined && !label(n.category, 160)) bad();
    return {
      person: n.person, t: n.t, text: n.text,
      ...(n.category && { category: n.category }),
      ...(n.bookmark === true && { bookmark: true }),
    };
  });
  const messages = h.messages || [];
  if (
    !Array.isArray(messages) ||
    messages.length > 250 ||
    !messages.every((m) => m && finite(m.t) && label(m.text, 400))
  )
    bad();
  const edit = h.edit;
  const range = (r) =>
    r &&
    finite(r.start) &&
    finite(r.end) &&
    r.start <= r.end &&
    r.end <= h.duration + 0.001;
  if (
    edit &&
    (!range(edit) ||
      !validLayout(edit.layout, people, images) ||
      !Array.isArray(edit.clips) ||
      !edit.clips.every(range) ||
      !Array.isArray(edit.cuts) ||
      !edit.cuts.length ||
      edit.cuts[0].t !== 0 ||
      !edit.cuts.every(
        (c, k) =>
          validShot(c, people) &&
          c.t <= h.duration &&
          (!k || c.t > edit.cuts[k - 1].t),
      ))
  )
    bad();
  if (h.assessment !== undefined && !validAssessment(h.assessment, people, images, h.duration))
    bad();
  const project = h.project;
  if (project !== undefined && (!project || project.version !== 1 || !edit || !h.assessment ||
    typeof project.manualSync !== "boolean" || typeof project.editing !== "boolean" ||
    !finite(project.exportedAt) || !finite(project.filmPosition) || project.filmPosition > h.duration ||
    !Object.hasOwn(h, "sha256Blocks"))) bad();
  if (pos !== file.size) bad();
  return {
    ...newSession(h.title),
    group: h.group,
    expectedCount: h.expectedCount,
    task: h.task,
    created: h.created,
    ...(h.sharedStart !== undefined && { sharedStart: h.sharedStart }),
    duration: h.duration,
    boardMode: h.boardMode || "individual",
    images,
    people,
    notes,
    messages,
    edit,
    ...(h.assessment && { assessment: h.assessment }),
    ...(project && { project, manualSync: project.manualSync }),
  };
}

let database;
function db() {
  if (!database)
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open("fortellerom-kafedialog", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("sessions", { keyPath: "id" });
        request.result.createObjectStore("chunks", {
          keyPath: ["session", "person", "n"],
        });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  return database;
}
function result(request) {
  return new Promise((ok, fail) => {
    request.onsuccess = () => ok(request.result);
    request.onerror = () => fail(request.error);
  });
}
async function write(stores, action) {
  const tx = (await db()).transaction(stores, "readwrite");
  const done = new Promise((ok, fail) => {
    tx.oncomplete = ok;
    tx.onabort = () => fail(tx.error || Error("Lagringen ble avbrutt."));
  });
  action(tx);
  return done;
}
export function saveLocalPart(session, n, blob) {
  const snap = metadata(session),
    [p] = snap.people;
  return write(["chunks", "sessions"], (tx) => {
    tx.objectStore("sessions").put(snap);
    tx.objectStore("chunks").put({
      session: session.id,
      person: p.id,
      n,
      blob,
      until: p.end,
    });
  });
}
const chunkRange = (id) => IDBKeyRange.bound([id], [id, []]);
export function saveMeta(s) {
  const snap = metadata(s);
  return write(["sessions"], (tx) => tx.objectStore("sessions").put(snap));
}
export function saveChunk(session, person, n, blob, until) {
  return write(["chunks"], (tx) =>
    tx.objectStore("chunks").put({ session, person, n, blob, until }),
  );
}
export async function listSessions() {
  const items = await result(
    (await db()).transaction("sessions").objectStore("sessions").getAll(),
  );
  return items.sort((a, b) => b.created - a.created);
}
export async function restore(id) {
  const tx = (await db()).transaction(["sessions", "chunks"]);
  const [s, chunks] = await Promise.all([
    result(tx.objectStore("sessions").get(id)),
    result(tx.objectStore("chunks").getAll(chunkRange(id))),
  ]);
  if (!s) throw Error("Økten finnes ikke på denne enheten.");
  for (const p of s.people) {
    const items = chunks.filter((c) => c.person === p.id);
    p.blob = items.length
      ? new Blob(
          items.map((c) => c.blob),
          { type: p.mime || items[0].blob.type },
        )
      : null;
    if (s.active) {
      p.end = Math.max(p.offset, items.at(-1)?.until || 0);
      p.interrupted = true;
    }
  }
  s.duration = Math.max(
    s.duration,
    ...s.people.map((p) => p.end),
    ...s.people.map((p) => p.history.at(-1)?.t || 0),
  );
  s.active = false;
  return s;
}
export function storeImported(s) {
  return write(["chunks", "sessions"], (tx) => {
    tx.objectStore("chunks").delete(chunkRange(s.id));
    for (const p of s.people)
      if (p.blob)
        tx.objectStore("chunks").put({
          session: s.id,
          person: p.id,
          n: 0,
          blob: p.blob,
          until: p.end,
        });
    tx.objectStore("sessions").put(metadata(s));
  });
}
export function deleteSession(id) {
  return write(["chunks", "sessions"], (tx) => {
    tx.objectStore("chunks").delete(chunkRange(id));
    tx.objectStore("sessions").delete(id);
  });
}
