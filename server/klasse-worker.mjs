/* Fortellerom's Sites worker. The R2 bucket is private to this binding. */
import { maxMarks, validMark } from "../docs/kafe-ink.js";
const FRONT = "https://hrafnir.github.io/fortellerom/";
const ORIGIN = new URL(FRONT).origin;
const enc = new TextEncoder();
const unit = 4 * 1024 * 1024;
const maxParts = 12000;
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const json = (data, status = 200) => Response.json(data, { status });
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function ensure(ok, status, msg) {
  if (!ok) fail(status, msg);
}
function clean(value, max = 120) {
  ensure(
    typeof value === "string" && value.trim() && value.trim().length <= max,
    400,
    "Sjekk navn og oppgavetekst.",
  );
  return value.trim();
}
const hex = (b) =>
  Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join(
    "",
  );
const sha = async (bytes) => hex(await crypto.subtle.digest("SHA-256", bytes));
const code = () =>
  [...crypto.getRandomValues(new Uint8Array(10))]
    .map((n) => alphabet[n % 32])
    .join("");
async function key(env) {
  return crypto.subtle.importKey(
    "raw",
    enc.encode(env.CLASS_SIGNING_KEY),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}
export async function signTeacher(env, expiry = Date.now() + 12 * 3600000) {
  return (
    expiry +
    "." +
    hex(
      await crypto.subtle.sign(
        "HMAC",
        await key(env),
        enc.encode("teacher/" + expiry),
      ),
    )
  );
}
async function teacher(req, env) {
  const t = (req.headers.get("Authorization") || "").replace(/^Bearer /, ""),
    [exp, sig] = t.split(".");
  ensure(
    /^\d{13}$/.test(exp) &&
      Number(exp) > Date.now() &&
      /^[a-f0-9]{64}$/.test(sig || "") &&
      (await crypto.subtle.verify(
        "HMAC",
        await key(env),
        Uint8Array.from(sig.match(/../g), (s) => parseInt(s, 16)),
        enc.encode("teacher/" + exp),
      )),
    401,
    "Logg inn som lærer igjen.",
  );
}
const dataPrefix = (id) => "data/" + id + "/";
const seatPath = (id, g, s) => dataPrefix(id) + "seats/" + g + "/" + s;
const boardPath = (id, g, s) => dataPrefix(id) + "boards/" + g + "/" + s;
const partPrefix = (id, g, s) => dataPrefix(id) + "parts/" + g + "/" + s + "/";
const pkey = (id, g, s, n) => partPrefix(id, g, s) + String(n).padStart(5, "0");
async function read(b, k) {
  const o = await b.get(k);
  return o ? { data: await o.json(), etag: o.etag } : null;
}
async function required(b, k) {
  const o = await read(b, k);
  ensure(o, 404, "Fant ikke økten eller filen.");
  return o;
}
async function put(b, k, value, etag) {
  const saved = await b.put(k, JSON.stringify(value), {
    onlyIf: etag
      ? { etagMatches: etag }
      : new Headers({ "If-None-Match": "*" }),
  });
  ensure(saved, 409, "Status er endret. Oppdater og prøv igjen.");
}

// Status already reads the group index. Keep just the names and mark counts
// there, so an idle table doesn't fetch board files on every student's poll.
async function boardIndex(b, key, group, update) {
  let entry = group;
  for (let attempt = 0; attempt < 5; attempt++) {
    const g = entry.data;
    if (!g.boards) {
      // Also works for rooms opened by an earlier worker.
      g.boards = await Promise.all(
        [0, 1, 2].map(async (seat) => {
          const pupil = (await read(b, seatPath(g.id, g.g, seat)))?.data;
          if (!pupil?.ready) return null;
          const board = await read(b, boardPath(g.id, g.g, seat));
          return { name: pupil.name, count: board?.data.drawings.length || 0 };
        }),
      );
    } else if (
      !update ||
      (g.boards[update.seat]?.count ?? -1) >= update.count
    ) {
      return g.boards;
    }
    if (update && (g.boards[update.seat]?.count ?? -1) < update.count)
      g.boards[update.seat] = { name: update.name, count: update.count };
    const saved = await b.put(key, JSON.stringify(g), {
      onlyIf: { etagMatches: entry.etag },
    });
    if (saved) return g.boards;
    entry = await required(b, key);
    ensure(
      entry.data.id === group.data.id && entry.data.g === group.data.g,
      410,
      "Rommet er lukket.",
    );
  }
  fail(409, "Tavlen oppdateres. Prøv igjen.");
}

// Keep the shared projection limited to the drawing fields used by the board.
function publicMark(mark) {
  const base = { kind: mark.kind, t: mark.t, image: mark.image };
  switch (mark.kind) {
    case "pen":
      return { ...base, color: mark.color, points: mark.points };
    case "text":
      return {
        ...base,
        color: mark.color,
        x: mark.x,
        y: mark.y,
        text: mark.text,
      };
    case "laser":
      return { ...base, x: mark.x, y: mark.y };
    default:
      return base;
  }
}
async function listing(b, prefix, opts = {}) {
  const out = [];
  let cursor;
  do {
    const page = await b.list({ prefix, cursor, ...opts });
    out.push(...page.objects);
    cursor = page.truncated ? page.cursor : null;
  } while (cursor);
  return out;
}
async function roster(b, id) {
  const items = await listing(b, dataPrefix(id) + "seats/");
  return Promise.all(
    items.map(async (i) => {
      const { data } = await required(b, i.key);
      const { secret, ...safe } = data;
      return safe;
    }),
  );
}
async function limited(req, limit) {
  ensure(
    Number(req.headers.get("Content-Length") || 0) <= limit,
    413,
    "For stor opplasting.",
  );
  const reader = req.body?.getReader();
  ensure(reader, 400, "Ingen data.");
  let size = 0;
  const pieces = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        fail(413, "For stor opplasting.");
      }
      pieces.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new Uint8Array(await new Blob(pieces).arrayBuffer());
}
async function body(req, limit = 1024 * 1024) {
  try {
    return JSON.parse(new TextDecoder().decode(await limited(req, limit)));
  } catch (e) {
    if (e.status) throw e;
    fail(400, "Ugyldige data.");
  }
}
function taskData(tasks) {
  ensure(
    Array.isArray(tasks) && tasks.length === 10,
    400,
    "Opprett ti grupper.",
  );
  return tasks.map((t, i) => {
    ensure(
      t &&
        Array.isArray(t.names) &&
        t.names.length <= 3 &&
        Array.isArray(t.images),
      400,
      "Sjekk gruppen.",
    );
    const imageIds = new Set();
    return {
      number: i + 1,
      task: clean(t.task, 3000),
      names: t.names.map((n) => clean(n, 60)),
      code: code(),
      images: t.images.map((img) => {
        ensure(
          img &&
            typeof img.id === "string" &&
            /^[a-zA-Z0-9-]{1,64}$/.test(img.id) &&
            !imageIds.has(img.id),
          400,
          "Ugyldig eller gjentatt bilde-ID i oppgaven.",
        );
        imageIds.add(img.id);
        return { id: img.id, title: clean(img.title, 100) };
      }),
    };
  });
}
async function purge(b, c) {
  let page;
  do {
    page = await b.list({ prefix: dataPrefix(c.id), limit: 1000 });
    if (page.objects.length) await b.delete(page.objects.map((x) => x.key));
  } while (page.truncated);
  for (const g of c.groups) {
    const item = await read(b, "join/" + g.code);
    if (item?.data.id === c.id) await b.delete("join/" + g.code);
  }
  ensure(
    !(await b.list({ prefix: dataPrefix(c.id), limit: 1 })).objects.length,
    503,
    "Slettingen pågår. Prøv igjen.",
  );
  await b.delete("classes/" + c.id);
}
async function handle(req, env) {
  const u = new URL(req.url),
    v = u.pathname.split("/").filter(Boolean),
    m = req.method,
    b = env.BUCKET;
  if (v[0] === "laerer") {
    const who = req.headers.get("oai-authenticated-user-email");
    if (!who || !req.headers.get("oai-authenticated-user-id"))
      return Response.redirect(
        u.origin + "/signin-with-chatgpt?return_to=%2Flaerer",
        302,
      );
    ensure(
      who.toLowerCase() === env.CLASS_TEACHER_EMAIL?.toLowerCase(),
      403,
      "Denne lærerkontoen har ikke tilgang til opptakslageret.",
    );
    return Response.redirect(
      FRONT + "klasse.html#teacher=" + (await signTeacher(env)),
      303,
    );
  }
  if (!v.length) return Response.redirect(FRONT + "klasse.html", 302);
  if (v[0] === "health") return json({ service: "Fortellerom", storage: !!b });
  if (v[0] === "classes") {
    await teacher(req, env);
    if (v.length === 1) {
      if (m === "GET") {
        const items = await listing(b, "classes/");
        const rows = await Promise.all(
          items.map(async (i) => {
            const { data: c } = await required(b, i.key);
            return {
              id: c.id,
              title: c.title,
              phase: c.phase,
              created: c.created,
            };
          }),
        );
        return json(rows.sort((a, b) => b.created - a.created));
      }
      ensure(m === "POST", 405, "Ukjent handling.");
      const input = await body(req, 4 * 1024 * 1024),
        c = {
          id: crypto.randomUUID(),
          title: clean(input.title),
          created: Date.now(),
          groups: taskData(input.groups),
          resolution: [360, 480, 720].includes(input.resolution)
            ? input.resolution
            : 720,
          format: ["auto", "webm", "mp4"].includes(input.format)
            ? input.format
            : "auto",
          messages: [],
          phase: "draft",
          start: 0,
          stop: 0,
        };
      await put(b, "classes/" + c.id, c);
      return json(c, 201);
    }
    ensure(/^[\da-f-]{36}$/.test(v[1]), 404, "Ukjent økt.");
    const ck = "classes/" + v[1],
      entry = await required(b, ck),
      c = entry.data;
    if (v.length === 2 && m === "GET")
      return json({ ...c, seats: await roster(b, c.id), now: Date.now() });
    const action = v[2];
    if (action === "image" && m === "PUT") {
      const id = v[3];
      ensure(
        c.phase === "draft" &&
          c.groups.some((g) => g.images.some((i) => i.id === id)),
        409,
        "Oppgaven er låst.",
      );
      const bytes = await limited(req, 2 * 1024 * 1024);
      ensure(
        bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255,
        400,
        "Bildet må være JPEG.",
      );
      await b.put(dataPrefix(c.id) + "img/" + id, bytes, {
        httpMetadata: { contentType: "image/jpeg" },
      });
      await verifyStillPresent(b, c.id, dataPrefix(c.id) + "img/" + id);
      return json({ ok: true });
    }
    if (action === "open" && m === "POST") {
      ensure(c.phase === "draft", 409, "Økten er allerede åpnet.");
      const missing = new Set(
        c.groups.flatMap((g) => g.images.map((image) => image.id)),
      );
      if (missing.size) {
        const prefix = dataPrefix(c.id) + "img/";
        let cursor;
        do {
          const page = await b.list({ prefix, cursor });
          for (const image of page.objects)
            missing.delete(image.key.slice(prefix.length));
          cursor = page.truncated ? page.cursor : null;
        } while (cursor && missing.size);
        ensure(!missing.size, 409, "Et oppgavebilde mangler.");
      }
      for (const g of c.groups) {
        const existing = await read(b, "join/" + g.code);
        if (existing)
          ensure(existing.data.id === c.id, 409, "Gruppekoden er opptatt.");
        else
          await put(b, "join/" + g.code, {
            id: c.id,
            g: g.number,
            boards: [null, null, null],
          });
        await verifyStillPresent(b, c.id, "join/" + g.code);
      }
      c.phase = "open";
      await put(b, ck, c, entry.etag);
      return json(c);
    }
    if (action === "start" || action === "stop") {
      ensure(
        m === "POST" && c.phase === (action === "start" ? "open" : "recording"),
        409,
        "Økten har en annen status.",
      );
      if (action === "start") {
        ensure(
          (await roster(b, c.id)).some((s) => s.ready),
          409,
          "Ingen elever har klargjort kameraet ennå.",
        );
        c.start = Date.now() + 3500;
        c.phase = "recording";
      } else {
        c.stop = Date.now();
        c.phase = "stopped";
      }
      await put(b, ck, c, entry.etag);
      return json(c);
    }
    if (action === "message" && m === "POST") {
      ensure(c.phase === "recording", 409, "Økten tar ikke opp.");
      const input = await body(req);
      ensure(
        Number.isInteger(input.group) && input.group >= 0 && input.group <= 10,
        400,
        "Ukjent bord.",
      );
      c.messages ||= [];
      ensure(c.messages.length < 250, 409, "Beskjedloggen er full.");
      c.messages.push({
        at: Date.now(),
        group: input.group,
        text: clean(input.text, 400),
      });
      await put(b, ck, c, entry.etag);
      return json({ messages: c.messages });
    }
    if (action === "seal" && m === "POST") {
      if (c.phase === "sealed") return json(c);
      ensure(c.phase === "stopped", 409, "Stopp opptakene først.");
      const seats = await roster(b, c.id);
      ensure(
        seats.some((s) => s.done) && seats.every((s) => !s.ready || s.done),
        409,
        "Venter på at alle klargjorte elever har levert. Hold elevfanene åpne.",
      );
      c.phase = "sealed";
      c.revision = crypto.randomUUID();
      await put(b, ck, c, entry.etag);
      return json(c);
    }
    if (action === "recover" && m === "POST") {
      ensure(
        c.phase === "stopped" && (await body(req)).confirm === true,
        409,
        "Avslutt opptaket og bekreft gjenopprettingen.",
      );
      for (const pending of (await roster(b, c.id)).filter(
        (s) => s.ready && !s.done,
      )) {
        const sk = seatPath(c.id, pending.g, pending.seat),
          first = await required(b, sk);
        if (first.data.done) continue;
        if (!first.data.locked) {
          first.data.locked = true;
          await put(b, sk, first.data, first.etag);
        }
        const item = await required(b, sk),
          s = item.data,
          prefix = partPrefix(c.id, s.g, s.seat);
        const all = await listing(b, prefix, { include: ["customMetadata"] }),
          parts = [];
        for (const p of all) {
          if (p.key !== pkey(c.id, s.g, s.seat, parts.length)) break;
          parts.push(p);
        }
        const last = parts.at(-1)?.customMetadata;
        s.parts = parts.map((p) => ({
          size: p.size,
          digest: p.customMetadata.digest,
        }));
        s.mime = last?.mime || "video/webm";
        s.offset = Number(last?.offset) || 0;
        s.end = Math.max(s.offset, Number(last?.end) || s.offset);
        s.history = [];
        for (const p of parts) {
          const meta = p.customMetadata;
          for (const cue of JSON.parse(meta.cues || "[]"))
            if ((s.history.at(-1)?.t ?? -1) < cue.t) s.history.push(cue);
        }
        s.done = true;
        s.interrupted = true;
        await put(b, sk, s, item.etag);
      }
      return json({ ok: true });
    }
    if (action === "manifest" && m === "GET") {
      ensure(c.phase === "sealed", 409, "Leveransene er ikke ferdige.");
      const seats = await roster(b, c.id);
      const prefix = dataPrefix(c.id) + "boards/";
      const boards = new Set((await listing(b, prefix)).map((o) => o.key));
      for (const s of seats)
        s.hasBoard = boards.has(prefix + s.g + "/" + s.seat);
      return json({ ...c, seats });
    }
    if (action === "file" && m === "GET") {
      ensure(c.phase === "sealed", 409, "Leveransene er ikke ferdige.");
      const path = v.slice(3).join("/");
      ensure(
        /^(img\/[\w-]{1,64}|parts\/(?:10|[1-9])\/[0-2]\/\d{5}|boards\/(?:10|[1-9])\/[0-2])$/.test(
          path,
        ),
        404,
        "Ukjent fil.",
      );
      const obj = await b.get(dataPrefix(c.id) + path);
      ensure(obj, 404, "Fildelen mangler.");
      return new Response(obj.body, {
        headers: { "Content-Length": obj.size },
      });
    }
    if (action === "delete" && m === "POST") {
      const i = await body(req);
      const unused = ["draft", "open"].includes(c.phase);
      ensure(
        (unused && i.cancel === true) ||
          (["sealed", "deleting"].includes(c.phase) &&
            i.confirm === true &&
            i.revision === c.revision),
        409,
        "Kvitter for den nedlastede økten først.",
      );
      if (c.phase !== "deleting") {
        c.phase = "deleting";
        c.revision ||= crypto.randomUUID();
        await put(b, ck, c, entry.etag);
      }
      await purge(b, c);
      return json({ deleted: true });
    }
    fail(404, "Ukjent handling.");
  }
  ensure(
    v[0] === "group" && /^[A-Z2-9]{10}$/.test(v[1]),
    404,
    "Fant ikke gruppekoden.",
  );
  const groupKey = "join/" + v[1],
    group = await required(b, groupKey),
    j = group.data,
    c = (await required(b, "classes/" + j.id)).data,
    g = c.groups[j.g - 1];
  ensure(
    !["draft", "deleting", "sealed"].includes(c.phase),
    410,
    "Rommet er lukket.",
  );
  const brief = {
    title: c.title,
    number: g.number,
    task: g.task,
    resolution: c.resolution || 720,
    format: c.format || "auto",
    message: (c.messages || [])
      .filter((x) => !x.group || x.group === g.number)
      .at(-1),
    images: g.images,
    start: c.start,
    stop: c.stop,
    phase: c.phase,
    now: Date.now(),
  };
  // The student's random claim key never leaves their own browser or this API.
  const auth = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  ensure(/^[a-f\d-]{36}$/.test(auth), 403, "Mangler elevnøkkel.");
  const secret = await sha(enc.encode(auth));
  if (v[2] === "join" && m === "POST") {
    const input = await body(req),
      name = clean(input.name, 60);
    for (let n = 0; n < 3; n++) {
      const sk = seatPath(c.id, g.number, n),
        existing = await read(b, sk);
      if (existing?.data.secret === secret)
        return json({ ...brief, seat: n, done: existing.data.done });
      if (
        existing ||
        c.phase !== "open" ||
        (g.names[n] &&
          g.names[n].toLocaleLowerCase("nb") !==
            name.toLocaleLowerCase("nb")) ||
        (!g.names[n] &&
          g.names.some(
            (x) => x.toLocaleLowerCase("nb") === name.toLocaleLowerCase("nb"),
          ))
      )
        continue;
      try {
        await put(b, sk, {
          g: g.number,
          seat: n,
          name,
          secret,
          ready: false,
          done: false,
        });
        await verifyStillPresent(b, c.id, sk);
        return json({ ...brief, seat: n });
      } catch (e) {
        if (e.status !== 409) throw e;
        const winner = await read(b, sk);
        if (winner?.data.secret === secret) return json({ ...brief, seat: n });
      }
    }
    fail(
      409,
      "Fant ingen ledig plass for dette navnet. Sjekk gruppe og navn med læreren.",
    );
  }
  ensure(/^[0-2]$/.test(v[2]), 404, "Ukjent elevplass.");
  const slot = Number(v[2]),
    sk = seatPath(c.id, g.number, slot),
    seat = await required(b, sk),
    s = seat.data;
  ensure(s.secret === secret, 403, "Dette er en annen elevs plass.");
  if (v[3] === "status" && m === "GET") {
    const status = { ...brief, done: s.done, ready: s.ready };
    if (u.searchParams.get("materials") === "0") delete status.images;
    if (
      u.searchParams.has("boards") &&
      c.phase === "recording" &&
      s.ready &&
      !s.done
    ) {
      const cursors = u.searchParams.get("boards").split(",").map(Number);
      ensure(
        cursors.length === 3 &&
          cursors.every((n) => Number.isInteger(n) && n >= 0 && n <= maxMarks),
        400,
        "Ugyldig posisjon på tavlen.",
      );
      const peers = await boardIndex(b, groupKey, group);
      const others = [0, 1, 2].filter((n) => n !== slot && peers[n]);
      status.boards = await Promise.all(
        others.map(async (n) => {
          const peer = peers[n];
          const from = cursors[n] <= peer.count ? cursors[n] : 0;
          const log =
            from < peer.count
              ? await required(b, boardPath(c.id, g.number, n))
              : null;
          return {
            seat: n,
            name: peer.name,
            from,
            drawings: log
              ? log.data.drawings.slice(from, peer.count).map(publicMark)
              : [],
          };
        }),
      );
    }
    return json(status);
  }
  if (v[3] === "image" && m === "GET") {
    ensure(
      g.images.some((i) => i.id === v[4]),
      404,
      "Ukjent bilde.",
    );
    const o = await b.get(dataPrefix(c.id) + "img/" + v[4]);
    ensure(o, 404, "Bildet mangler.");
    return new Response(o.body, { headers: { "Content-Type": "image/jpeg" } });
  }
  if (v[3] === "ready" && m === "POST") {
    ensure(c.phase === "open", 409, "Opptaket har startet.");
    if (!s.ready) {
      s.ready = true;
      await put(b, sk, s, seat.etag);
    }
    await boardIndex(b, groupKey, group, {
      seat: slot,
      name: s.name,
      count: 0,
    });
    return json(brief);
  }
  ensure(
    ["recording", "stopped"].includes(c.phase) && s.ready,
    409,
    "Opptaket er ikke åpent.",
  );
  if (v[3] === "board" && m === "PUT") {
    ensure(!s.done && !s.locked, 409, "Elevsporet er avsluttet.");
    const { from = 0, drawings } = await body(req);
    ensure(
      Array.isArray(drawings) &&
        Number.isInteger(from) &&
        from >= 0 &&
        from + drawings.length <= maxMarks &&
        drawings.every(
          (d, i) => validMark(d, g.images) && (!i || d.t >= drawings[i - 1].t),
        ),
      400,
      "Ugyldig tavlelogg.",
    );
    const path = boardPath(c.id, g.number, slot);
    const previous = await read(b, path);
    const saved = previous?.data.drawings || [];
    ensure(from <= saved.length, 409, "En tidligere tavlehendelse mangler.");
    const incoming = drawings.map(publicMark);
    const overlap = Math.min(saved.length - from, incoming.length);
    for (let n = 0; n < overlap; n++)
      ensure(
        JSON.stringify(publicMark(saved[from + n])) ===
          JSON.stringify(incoming[n]),
        409,
        "Tavlehistorikken har en annen rekkefølge.",
      );
    const extra = incoming.slice(overlap);
    if (extra.length) {
      ensure(
        !saved.length || extra[0].t >= saved.at(-1).t,
        400,
        "Ugyldig tidspunkt på tavlen.",
      );
      saved.push(...extra);
      await put(b, path, { drawings: saved }, previous?.etag);
      await verifyStillPresent(b, c.id, path);
    }
    await boardIndex(b, groupKey, group, {
      seat: slot,
      name: s.name,
      count: saved.length,
    });
    return json({ ok: true });
  }
  if (v[3] === "part" && m === "PUT") {
    ensure(
      /^\d{1,5}$/.test(v[4]) && Number(v[4]) < maxParts && !s.done && !s.locked,
      409,
      "Elevsporet er lukket eller fullt.",
    );
    const bytes = await limited(req, unit);
    ensure(bytes.length, 400, "Tom fildel.");
    const digest = await sha(bytes),
      path = pkey(c.id, g.number, slot, Number(v[4]));
    const mime = u.searchParams.get("mime") || "video/webm",
      offset = Number(u.searchParams.get("offset")),
      end = Number(u.searchParams.get("end")),
      cues = u.searchParams.get("cues") || "[]";
    ensure(
      /^video\/(webm|mp4)(;[\w=., -]+)?$/i.test(mime) &&
        mime.length < 150 &&
        Number.isFinite(offset) &&
        offset >= 0 &&
        Number.isFinite(end) &&
        end >= offset &&
        cues.length < 1200,
      400,
      "Ugyldige delopplysninger.",
    );
    let events;
    try {
      events = JSON.parse(cues);
    } catch {
      fail(400, "Ugyldig bildelogg.");
    }
    ensure(
      Array.isArray(events) &&
        events.every(
          (e) =>
            Number.isFinite(e?.t) &&
            e.t >= 0 &&
            e.t <= end + 0.01 &&
            (e.image === null || g.images.some((i) => i.id === e.image)),
        ),
      400,
      "Ugyldig bildelogg.",
    );
    const saved = await b.put(path, bytes, {
      onlyIf: new Headers({ "If-None-Match": "*" }),
      customMetadata: {
        digest,
        mime,
        offset: String(offset),
        end: String(end),
        cues,
      },
    });
    if (!saved)
      ensure(
        (await b.head(path))?.customMetadata?.digest === digest,
        409,
        "Fildelen finnes med annet innhold.",
      );
    const current = await read(b, "classes/" + c.id);
    if (!current || current.data.phase === "deleting") {
      await b.delete(path);
      fail(410, "Økten er slettet.");
    }
    const latest = await read(b, sk);
    if (latest?.data.done && Number(v[4]) >= latest.data.parts.length) {
      if (saved) await b.delete(path);
      fail(409, "Sporet er allerede avsluttet.");
    }
    if (
      latest &&
      !latest.data.done &&
      !latest.data.locked &&
      Number(v[4]) === (latest.data.nextPart || 0)
    ) {
      const progress = {
        ...latest.data,
        nextPart: Number(v[4]) + 1,
        received: (latest.data.received || 0) + bytes.length,
      };
      await b.put(sk, JSON.stringify(progress), {
        onlyIf: { etagMatches: latest.etag },
      });
    }
    return json({ size: bytes.length, digest });
  }
  if (v[3] === "finish" && m === "POST") {
    if (s.done) return json({ done: true });
    ensure(!s.locked, 409, "Læreren avslutter dette sporet.");
    const i = await body(req);
    ensure(
      /^video\/(webm|mp4)(;[\w=., -]+)?$/i.test(i.mime) &&
        Number.isFinite(i.offset) &&
        i.offset >= 0 &&
        Number.isFinite(i.duration) &&
        i.duration >= 0,
      400,
      "Ugyldig opptak.",
    );
    ensure(
      Array.isArray(i.history) &&
        i.history.length <= 12000 &&
        i.history.every(
          (h, k) =>
            h &&
            Number.isFinite(h.t) &&
            h.t >= 0 &&
            (k === 0 || h.t >= i.history[k - 1].t) &&
            (h.image === null || g.images.some((img) => img.id === h.image)),
        ),
      400,
      "Ugyldig bildelogg.",
    );
    const parts = await listing(b, partPrefix(c.id, g.number, slot), {
      include: ["customMetadata"],
    });
    ensure(
      parts.length === i.count &&
        i.count > 0 &&
        parts.every((p, n) => p.key === pkey(c.id, g.number, slot, n)),
      409,
      "Opptaket mangler fildeler. Prøv opplastingen igjen.",
    );
    s.parts = parts.map((p) => ({
      size: p.size,
      digest: p.customMetadata.digest,
    }));
    s.mime = i.mime;
    s.offset = i.offset;
    s.end = i.offset + i.duration;
    s.history = i.history;
    s.interrupted = i.interrupted === true;
    s.done = true;
    await put(b, sk, s, seat.etag);
    return json({ done: true });
  }
  fail(404, "Ukjent handling.");
}
async function verifyStillPresent(bucket, id, path) {
  const current = await read(bucket, "classes/" + id);
  if (!current || current.data.phase === "deleting") {
    await bucket.delete(path);
    fail(410, "Økten er slettet.");
  }
}
export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin");
    const cors = {
      "Access-Control-Allow-Origin": ORIGIN,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
      "Access-Control-Max-Age": "600",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    };
    try {
      if (origin && origin !== ORIGIN && origin !== new URL(req.url).origin)
        return json({ error: "Ukjent opprinnelse." }, 403);
      const response =
        req.method === "OPTIONS"
          ? new Response(null, { status: 204 })
          : await handle(req, env);
      const result = new Response(response.body, response);
      for (const [k, v] of Object.entries(cors)) result.headers.set(k, v);
      return result;
    } catch (e) {
      return new Response(
        JSON.stringify({
          error: e.status
            ? e.message
            : "Lagringstjenesten svarte ikke. Prøv igjen.",
        }),
        {
          status: e.status || 503,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }
  },
};
