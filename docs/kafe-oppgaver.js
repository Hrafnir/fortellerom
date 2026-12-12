import { taskImage } from "./kafe-regneark.js?v=kd32";
import { base, checksum, partSize, request, retry, teacherCall } from "./kafe-sky.js?v=sky3";

// The wire format deliberately excludes pupil names, local paths and File objects.
export async function publishTasks(key, set, tasks, progress = () => {}) {
  const { classCode } = set;
  const prepared = new Map(), sent = new Set(), tables = [];
  for (const { number, task, files } of tasks) {
    if (!task && !files.length) continue;
    const desk = set.tables.find((d) => d.number === number);
    if (!desk) throw Error("Sjekk hvilke bord som er med i økten.");
    const images = new Map();
    for (const file of files) {
      if (!prepared.has(file)) {
        progress("Klargjør bilde " + (prepared.size + 1) + " …");
        const { title, blob } = await taskImage(file);
        if (!blob?.size || blob.size > partSize)
          throw Error("Velg et mindre bilde og prøv igjen.");
        const sha = await checksum(await blob.arrayBuffer());
        if (!sent.has(sha)) {
          progress("Sender bilde " + (sent.size + 1) + " til " + classCode + " …");
          const result = await retry(() => request(
            { action: "taskImage", classCode, sha },
            { key, chunk: blob, timeout: 120000 },
          ));
          if (!result.ok) throw Error("Bildet ble ikke lagret.");
          sent.add(sha);
        }
        prepared.set(file, { sha, title: title.trim() || "Oppgavebilde" });
      }
      const image = prepared.get(file);
      images.set(image.sha, image);
    }
    tables.push({
      number, code: desk.code, previous: desk.taskRevision ?? null,
      task, images: [...images.values()],
    });
  }
  if (!tables.length) return 0;
  progress("Deler oppgaven med bordene …");
  const revision = crypto.randomUUID();
  const result = await retry(() =>
    teacherCall(key, "setTasks", { classCode, revision, tables }),
  );
  if (!result.ok || result.revision !== revision)
    throw Error("Delingen ble ikke bekreftet. Prøv igjen.");
  for (const t of tables) {
    const desk = set.tables.find((d) => d.number === t.number);
    Object.assign(desk, {
      taskRevision: revision, imageCount: t.images.length, hasTask: !!t.task,
    });
  }
  return tables.length;
}

async function downloadImage(classId, { sha, title, bytes, url }) {
  const address = new URL(url);
  if (!/^[a-f0-9]{64}$/.test(sha) || !Number.isInteger(bytes) ||
      bytes < 3 || bytes > partSize || address.origin !== base ||
      address.pathname !== "/storage/v1/object/sign/kafedialog-elevfiler/" +
        classId + "/oppgaver/" + sha || !address.searchParams.get("token"))
    throw Error("Ugyldig bilde fra læreren.");
  const response = await fetch(address, {
    referrerPolicy: "no-referrer", credentials: "omit", cache: "no-store",
    redirect: "error", signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw Error("Kunne ikke hente et bilde fra læreren.");
  const data = await response.arrayBuffer();
  const header = new Uint8Array(data, 0, 2);
  if (data.byteLength !== bytes || header[0] !== 255 || header[1] !== 216 ||
      await checksum(data) !== sha)
    throw Error("Et oppgavebilde var skadet. Prøv igjen.");
  return { id: "oppgave-" + sha, title, blob: new Blob([data], { type: "image/jpeg" }) };
}

export async function fetchTask({ code, roomSecret, classId }, revision) {
  const data = await request({ action: "task", code, roomSecret, classId, revision });
  if (data.unchanged) return null;
  if (!data.revision || typeof data.task !== "string" || !Array.isArray(data.images))
    throw Error("Kunne ikke lese oppgaven.");
  const images = [];
  // Keep an entire revision together even if a single picture fails.
  for (const image of data.images) images.push(await downloadImage(classId, image));
  return { revision: data.revision, task: data.task, images };
}
