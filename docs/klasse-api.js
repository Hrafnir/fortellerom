import { profiles, AUDIO_RATE } from "./kafe-settings.js";
export const API = "https://fortellerom.hrafnir.chatgpt.site";
export const PART_SIZE = 4 * 1024 * 1024;
export const sizeText = (n) =>
  n >= 1e9
    ? (n / 1e9).toLocaleString("nb-NO", { maximumFractionDigits: 2 }) + " GB"
    : (n / 1e6).toLocaleString("nb-NO", { maximumFractionDigits: 1 }) + " MB";
export const estimate = (minutes, height = 480, pupils = 30) =>
  ((profiles[height].rate + AUDIO_RATE) * pupils * 60 * minutes) / 8;
export const prettyCode = (code) => code.slice(0, 5) + "-" + code.slice(5);
export async function request(
  path,
  { token, method = "GET", data, raw = false } = {},
) {
  const headers = {};
  if (token) headers.Authorization = "Bearer " + token;
  let body = data;
  if (data !== undefined && !(data instanceof Blob)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(data);
  }
  const r = await fetch(API + path, {
    method,
    headers,
    body,
    cache: "no-store",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(90000),
  });
  if (!r.ok) {
    let msg;
    try {
      msg = (await r.json()).error;
    } catch {}
    throw Object.assign(
      Error(msg || "Tjenesten svarte med " + r.status + "."),
      { status: r.status },
    );
  }
  return raw ? r : r.json();
}
