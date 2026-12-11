export const base = "https://mbdfibkufvpssbemkylq.supabase.co";
const endpoint = base + "/functions/v1/kafedialog";
export const REALTIME_URL =
  base.replace("https:", "wss:") + "/realtime/v1/websocket";
export const PUBLIC_KEY = "sb_publishable_VbA7dE85U5d2R4E_mguKEg_0DTZt22i";

export const partSize = 5 * 1024 * 1024;
export async function checksum(data) {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
export async function request(params, { key, chunk, timeout = 20000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const headers = {
      apikey: PUBLIC_KEY,
      "Content-Type": chunk ? "application/octet-stream" : "application/json",
    };
    if (key) headers["x-kafe-teacher"] = key;
    if (chunk) headers["x-kafe-part"] = JSON.stringify(params);
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: chunk || JSON.stringify(params),
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || data.error) {
      const error = new Error(
        data?.error ||
          "Innleveringstjenesten svarte ikke som forventet. Prøv igjen.",
      );
      error.status = response.status;
      throw error;
    }
    return data;
  } catch (e) {
    if (e.status) throw e;
    throw Error(
      "Fikk ikke kontakt med Supabase. Sjekk nettforbindelsen og prøv igjen.",
    );
  } finally {
    clearTimeout(timer);
  }
}
export function teacherCall(key, action, params = {}) {
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error("Sjekk lærernøkkelen.");
  return request(
    { ...params, action },
    { key, timeout: action === "delete" ? 120000 : 30000 },
  );
}
export function lookupTable(code) {
  return request({ action: "lookup", code }, { timeout: 8000 });
}
export function claimHost({ classId, code, roomSecret }, peerId) {
  return request(
    { action: "host", classId, code, roomSecret, peerId },
    { timeout: 5000 },
  );
}

export async function retry(fn) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (
        i >= 2 ||
        (e.status && e.status < 500 && ![408, 429].includes(e.status))
      )
        throw e;
      await new Promise((resolve) =>
        setTimeout(resolve, 1000 * 2 ** i + Math.random() * 500),
      );
    }
  }
}
export async function uploadSubmission({
  code,
  classId,
  id,
  blob,
  onProgress = () => {},
}) {
  if (!(blob?.size >= 12) || blob.size > 1024 ** 3)
    throw Error(
      "Filen er tom eller større enn 1 GB. Gi den lokale kopien til læreren.",
    );
  const baseParams = { code, classId, id, bytes: blob.size };
  const info = await retry(() => request({ ...baseParams, action: "begin" }));
  let sent = 0;
  const known = new Map(info.stored.map((p) => [p.seq, p.sha]));
  for (let seq = 0; sent < blob.size; seq++) {
    const chunk = blob.slice(sent, sent + partSize);
    const sha = await checksum(await chunk.arrayBuffer());
    if (known.has(seq)) {
      if (known.get(seq) !== sha)
        throw Error("Filen er endret. Gi den lokale kopien til læreren.");
    } else {
      await retry(() =>
        request(
          { ...baseParams, action: "part", seq, sha },
          { chunk, timeout: 120000 },
        ),
      );
    }
    sent += chunk.size;
    onProgress(sent, blob.size);
  }
  return retry(() => request({ ...baseParams, action: "finish" }));
}

export async function downloadSubmission(
  key,
  classCode,
  file,
  onProgress = () => {},
) {
  const { parts } = await teacherCall(key, "download", {
    classCode,
    id: file.id,
  });
  if (
    !Array.isArray(parts) ||
    parts.length !== file.parts ||
    parts.length !== Math.ceil(file.bytes / partSize)
  )
    throw Error("Det mangler en del av elevfilen. Prøv å hente den på nytt.");
  const blocks = [];
  let received = 0;
  for (const part of parts) {
    const url = new URL(part.url);
    if (
      url.origin !== base ||
      !url.pathname.startsWith("/storage/v1/object/sign/kafedialog-elevfiler/")
    )
      throw Error("Ugyldig filadresse.");
    const block = await retry(async () => {
      const controller = new AbortController(),
        timer = setTimeout(() => controller.abort(), 90000);
      try {
        const res = await fetch(url, {
          signal: controller.signal,
          referrerPolicy: "no-referrer",
          credentials: "omit",
          cache: "no-store",
        });
        if (!res.ok)
          throw Error("Kunne ikke laste ned en opptaksdel. Prøv igjen.");
        const data = await res.arrayBuffer();
        if (
          data.byteLength !== part.bytes ||
          (await checksum(data)) !== part.sha
        )
          throw Error("En opptaksdel er skadet. Hent filene på nytt.");
        return new Blob([data]);
      } finally {
        clearTimeout(timer);
      }
    });
    blocks.push(block);
    received += block.size;
    onProgress(received);
  }
  if (received !== file.bytes)
    throw Error("Den nedlastede filen er ufullstendig.");
  return new Blob(blocks, { type: "application/octet-stream" });
}
