const slot = "<!--KAFE_DATA-->";
const step = 768 * 1024; // A full block uses exactly 1 MiB of base64.
const headerLimit = 128 * 1024;
const start = '<script>try{window.kafeBlock(document.currentScript, "';
const end = '")}finally{document.currentScript.remove()}</script>\n';
const complete = size => "<script>window.kafeComplete(" + size + ")</script>\n";
const invalid = () => { throw Error("HTML-filen er ikke et fullstendig Kafédialog-prosjekt."); };

function encodeBlock(bytes) {
  if (bytes.toBase64) return bytes.toBase64();
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(binary);
}

// The local HTML file embeds this function verbatim. Keep it self-contained.
export function decodeBlock(text) {
  if (typeof text !== "string" || !text.length || text.length > 1048576 ||
      text.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text))
    throw Error("Ugyldig datablokk i prosjektfilen.");
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text, { lastChunkHandling: "strict" });
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function htmlProject(file, page, progress = () => {}) {
  const parts = page.split(slot);
  if (parts.length !== 2 || !file.size) invalid();
  const [before, after] = parts.map(s => new Blob([s]));
  const header = "<!--KAFE_PROJECT_1:" + file.size + ":" + after.size + "-->\n";
  if (before.size + header.length > headerLimit) invalid();

  const output = [before, header];
  progress(0);
  for (let offset = 0; offset < file.size; offset += step) {
    const bytes = new Uint8Array(await file.slice(offset, offset + step).arrayBuffer());
    output.push(new Blob([start, encodeBlock(bytes), end]));
    progress((offset + bytes.length) / file.size);
  }
  return new Blob([...output, complete(file.size), after], { type: "text/html;charset=utf-8" });
}

// Read a selected file strictly as data. Only the app's own framing is accepted.
// No DOM parsing, scripts or external resources from the HTML file are used.
export async function extractHtmlProject(file) {
  // A one-byte decoder keeps byte offsets correct even for a Unicode template.
  const prefix = new TextDecoder("latin1").decode(await file.slice(0, headerLimit).arrayBuffer());
  const header = /<!--KAFE_PROJECT_1:([1-9]\d{0,15}):(0|[1-9]\d{0,15})-->\n/.exec(prefix);
  if (!header) invalid();
  const size = Number(header[1]), tail = Number(header[2]);
  let pos = header.index + header[0].length;
  const blocks = Math.ceil(size / step);
  const finish = pos + 4 * Math.ceil(size / 3) + blocks * (start.length + end.length);
  if (!Number.isSafeInteger(size) || finish + complete(size).length + tail !== file.size ||
      await file.slice(finish, finish + complete(size).length).text() !== complete(size)) invalid();

  const output = [];
  for (let offset = 0; offset < size; offset += step) {
    const count = Math.min(size - offset, step);
    const next = pos + start.length + 4 * Math.ceil(count / 3) + end.length;
    const block = await file.slice(pos, next).text();
    if (!block.startsWith(start) || !block.endsWith(end)) invalid();
    const bytes = decodeBlock(block.slice(start.length, -end.length));
    if (bytes.length !== count) invalid();
    output.push(new Blob([bytes]));
    pos = next;
  }
  // The normal .kafeprosjekt reader verifies the checksum before opening.
  const name = file.name?.replace(/(?:\.kafeprosjekt)?\.html$/i, "") || "Bord";
  return new File(output, name + ".kafeprosjekt", { type: "application/octet-stream" });
}
