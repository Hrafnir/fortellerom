import { downloadZip } from "./vendor/client-zip-2.6.0.js";
import { request } from "./klasse-api.js";
const enc = new TextEncoder();
async function digest(bytes) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
}
function headerFor(c, g, seats) {
  const people = seats.map((s) => ({
    id: "elev-" + s.seat,
    name: s.name,
    offset: s.offset,
    end: s.end,
    interrupted: !!s.interrupted,
    history: s.history,
    drawings: [],
    asset: { type: s.mime, size: s.parts.reduce((a, p) => a + p.size, 0) },
  }));
  return {
    version: 1,
    boardMode: "shared",
    title: (c.title + " · Bord " + g.number).slice(0, 120),
    created: c.start || c.created,
    duration: Math.max(
      ...people.map((p) => Math.max(p.end, p.history.at(-1)?.t || 0)),
    ),
    images: [],
    people,
    notes: [],
    messages: (c.messages || [])
      .filter((m) => !m.group || m.group === g.number)
      .map((m) => ({ t: Math.max(0, (m.at - c.start) / 1000), text: m.text })),
  };
}
export async function exportClass(c, token, handle, onProgress) {
  const root = "/classes/" + c.id + "/file/",
    total = c.seats.reduce(
      (a, s) => a + (s.parts || []).reduce((b, p) => b + p.size, 0),
      0,
    );
  let verified = 0;
  async function* entries() {
    yield {
      name: "Oppgaver.txt",
      input: [
        c.title,
        ...c.groups.map(
          (g) =>
            "Bord " +
            g.number +
            "\n" +
            g.task +
            "\n" +
            c.seats
              .filter((s) => s.g === g.number)
              .map(
                (s) =>
                  s.name +
                  (s.interrupted
                    ? s.parts?.length
                      ? " · avbrutt spor"
                      : " · ingen opptaksdeler mottatt"
                    : s.done
                      ? " · levert"
                      : " · uten opptak"),
              )
              .join(", "),
        ),
      ].join("\n\n"),
    };
    for (const g of c.groups) {
      const seats = c.seats
        .filter((s) => s.g === g.number && s.done && s.parts?.length)
        .sort((a, b) => a.seat - b.seat);
      if (!seats.length) continue;
      const header = headerFor(c, g, seats),
        images = [];
      for (const [index, seat] of seats.entries()) {
        if (!seat.hasBoard) continue;
        const { drawings } = await request(
          root + "boards/" + g.number + "/" + seat.seat,
          { token },
        );
        header.people[index].drawings = drawings.filter(
          (mark) => mark.t <= seat.end,
        );
      }
      for (const i of g.images) {
        const img = await (
          await request(root + "img/" + i.id, { token, raw: true })
        ).blob();
        images.push(img);
        header.images.push({
          ...i,
          asset: { type: "image/jpeg", size: img.size },
        });
      }
      const meta = enc.encode(JSON.stringify(header)),
        length = new DataView(new ArrayBuffer(4));
      length.setUint32(0, meta.length, true);
      async function* groupFile() {
        yield enc.encode("KAFEROM1");
        yield new Uint8Array(length.buffer);
        yield meta;
        for (const img of images) yield new Uint8Array(await img.arrayBuffer());
        for (const seat of seats)
          for (const [n, p] of seat.parts.entries()) {
            const part = await (
              await request(
                root +
                  "parts/" +
                  g.number +
                  "/" +
                  seat.seat +
                  "/" +
                  String(n).padStart(5, "0"),
                { token, raw: true },
              )
            ).arrayBuffer();
            if (part.byteLength !== p.size || (await digest(part)) !== p.digest)
              throw Error(
                "Kontrollsummen stemmer ikke. Serverkopien er beholdt.",
              );
            yield new Uint8Array(part);
            verified += p.size;
            onProgress(verified, total);
          }
      }
      yield {
        name: "Bord-" + String(g.number).padStart(2, "0") + ".kafe",
        input: groupFile(),
      };
    }
  }
  const response = downloadZip(entries());
  if (handle) {
    await response.body.pipeTo(await handle.createWritable());
    return;
  }
  // The temporary ZIP is disk-backed where the browser supports OPFS.
  const name = zipName(c.title);
  let file, tmp, dir;
  try {
    dir = await navigator.storage?.getDirectory?.();
    if (dir) {
      tmp = "klasse-eksport-" + crypto.randomUUID() + ".tmp";
      const h = await dir.getFileHandle(tmp, { create: true });
      await response.body.pipeTo(await h.createWritable());
      file = await h.getFile();
    } else {
      if (total > 500e6)
        throw Error(
          "Velg en nettleser med lagring til disk for denne store ZIP-filen.",
        );
      file = await response.blob();
    }
    const url = URL.createObjectURL(file),
      a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(async () => {
      URL.revokeObjectURL(url);
      if (tmp) await dir.removeEntry(tmp).catch(() => {});
    }, 120000);
  } catch (e) {
    if (tmp) await dir.removeEntry(tmp).catch(() => {});
    throw e;
  }
}
export const zipName = (title) =>
  (title.replace(/[\\/:*?"<>|]/g, "-") || "Kafédialog") + ".zip";
