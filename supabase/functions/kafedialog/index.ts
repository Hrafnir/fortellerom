// Public HTTP gateway, capability authentication is checked per action.
// The SQL schema and bucket are inaccessible to browser API keys.
import postgres from "npm:postgres@3.4.7";
import { readConversationCode, isCodePart } from "./code.js";

const db = postgres(Deno.env.get("SUPABASE_DB_URL")!, {
  prepare: false,
  max: 2,
  idle_timeout: 8,
  connect_timeout: 7,
  onnotice: () => {},
});
const bucket = "kafedialog-elevfiler";
const base = Deno.env.get("SUPABASE_URL")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const chunk = 5 * 1024 * 1024;
const keyPattern = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "apikey, content-type, x-kafe-teacher, x-kafe-part",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};
class Failure extends Error {
  constructor(
    public status: number,
    msg: string,
  ) {
    super(msg);
  }
}
function check(
  ok: unknown,
  msg = "Ugyldig forespørsel.",
  status = 400,
): asserts ok {
  if (!ok) throw new Failure(status, msg);
}
const gone = "Fant ingen aktiv økt med disse kodene. Sjekk kodene med læreren.";
const ms = (date: Date) => date.getTime();
async function sha256(data: string | ArrayBuffer) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    typeof data === "string" ? new TextEncoder().encode(data) : data,
  );
  return Array.from(new Uint8Array(hash), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
async function storage(
  path: string,
  method: string,
  body: object | ArrayBuffer,
) {
  const binary = body instanceof ArrayBuffer;
  const response = await fetch(base + "/storage/v1/object/" + path, {
    method,
    headers: {
      apikey: service,
      Authorization: "Bearer " + service,
      "Content-Type": binary ? "application/octet-stream" : "application/json",
      ...(binary ? { "x-upsert": "true" } : {}),
    },
    body: binary ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(35000),
  });
  if (!response.ok) {
    console.error("Kafe storage request failed", method, response.status);
    await response.body?.cancel();
    throw new Failure(
      502,
      "Lagringstjenesten svarte ikke som ventet. Prøv på nytt.",
    );
  }
  return await response.json();
}
async function authorize(req: Request) {
  const key = req.headers.get("x-kafe-teacher") || "";
  const error = "Lærernøkkelen er ikke gyldig.";
  check(keyPattern.test(key), error, 403);
  const hash = await sha256(key);
  const [row] =
    await db`select 1 from kafe_private.teachers where key_hash=${hash} and active`;
  check(row, error, 403);
  return hash;
}
async function limitAttempts(req: Request) {
  // Shared school networks can have 30+ legitimate requests in a minute.
  const source =
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ||
    "unknown";
  const hash = await sha256(source + service);
  const [value] =
    await db`insert into kafe_private.attempts as a(ip_hash) values(${hash})
    on conflict(ip_hash) do update set
      hits=case when a.since<now()-interval '1 minute' then 1 else a.hits+1 end,
      since=case when a.since<now()-interval '1 minute' then now() else a.since end returning hits`;
  check(
    value.hits <= 150,
    "Mange pålogginger nå. Vent ett minutt og prøv igjen.",
    429,
  );
}
async function register(owner: string, p: any) {
  check(
    isCodePart(p.classCode) &&
      [360, 480, 720].includes(p.resolution) &&
      Array.isArray(p.tables) &&
      p.tables.length >= 1 &&
      p.tables.length <= 10,
  );
  const numbers = new Set();
  const rows = p.tables.map((t: any) => {
    const code = readConversationCode(t?.code);
    // Older teachers submitted 0 for a table with no preassigned roster.
    const seats = t?.count ?? 0;
    check(
      code?.cloud &&
        code.code === t.code &&
        code.code.startsWith(p.classCode + "-") &&
        code.resolution === p.resolution &&
        code.number === t.number &&
        ((code.count || 0) === seats || (code.count === 4 && seats === 0)) &&
        !numbers.has(t.number),
      "Kontroller kodene og antallet ved bordene.",
    );
    numbers.add(t.number);
    return { code: t.code, num: t.number, seats };
  });
  await db.begin(async (sql) => {
    const [row] =
      await sql`insert into kafe_private.classes(owner_key,code,resolution) values(${owner},${p.classCode},${p.resolution}) on conflict do nothing returning id`;
    if (!row) {
      const old =
        await sql`select d.code from kafe_private.desks d join kafe_private.classes c on c.id=d.class_id
      where c.owner_key=${owner} and c.code=${p.classCode} and not c.deleting and c.expires>now()`;
      check(
        old.length === rows.length &&
          old.every((a) => rows.some((r: any) => r.code === a.code)),
        "Klassekoden er opptatt. Lag nye koder.",
        409,
      );
      return;
    }
    for (const t of rows)
      await sql`insert into kafe_private.desks(class_id,code,num,seats) values(${row.id},${t.code},${t.num},${t.seats})`;
  });
  return { ok: true };
}
async function list(owner: string) {
  const rows =
    await db`select c.code,c.created,c.expires,c.resolution,c.deleting,
    json_agg(json_build_object('code',d.code,'number',d.num,'count',d.seats,
      'taskRevision',d.task_revision,'imageCount',coalesce(jsonb_array_length(d.assignment->'images'),0),
      'hasTask',coalesce(length(d.assignment->>'task')>0,false)) order by d.num) as desks
    from kafe_private.classes c join kafe_private.desks d on c.id=d.class_id
    where c.owner_key=${owner} and c.expires>now() group by c.id order by c.created desc`;
  // This organization's cycle starts on the 16th. Only aggregated bytes are retained.
  const [usage] =
    await db`with period as (select date_trunc('month',current_date-15)::date+15 as start)
    select start, start+interval '1 month' as ending,
    (select coalesce(sum((metadata->>'size')::bigint),0) from storage.objects) as used,
    (select coalesce(sum(bytes),0) from kafe_private.traffic where day>=start) as traffic from period`;
  return {
    classes: rows.map((c) => ({
      classCode: c.code,
      created: ms(c.created),
      expires: ms(c.expires),
      resolution: c.resolution,
      tables: c.desks,
      deleting: c.deleting,
    })),
    usage: {
      storageBytes: Number(usage.used),
      egressBytes: Number(usage.traffic),
      periodStart: usage.start,
      periodEnd: usage.ending,
      storageLimit: 100000000000,
      egressLimit: 250000000000,
    },
  };
}
async function purge(id: string) {
  // Use Storage's delete endpoint for the bytes, never delete storage.objects via SQL.
  for (let batch = 0; batch < 50; batch++) {
    const names =
      await db`select name from storage.objects where bucket_id=${bucket} and name like ${id + "/%"} limit 500`;
    if (!names.length) {
      await db`delete from kafe_private.classes where id=${id} and deleting`;
      return;
    }
    await storage(bucket, "DELETE", { prefixes: names.map((r) => r.name) });
  }
  throw new Failure(
    503,
    "Slettingen fortsetter automatisk. Oppdater oversikten om litt.",
  );
}
async function sweep(req: Request) {
  const token = req.headers.get("x-kafe-schedule");
  check(token && keyPattern.test(token), "Ingen tilgang.", 403);
  const [valid] =
    await db`select 1 from kafe_private.scheduler where token=${token}`;
  check(valid, "Ingen tilgang.", 403);
  const rows =
    await db`update kafe_private.classes set deleting=true where id in
    (select id from kafe_private.classes where expires<=now() or deleting order by expires limit 15) returning id`;
  let failed = 0;
  for (const row of rows)
    try {
      await purge(row.id);
    } catch {
      failed++;
    }
  check(!failed, "Noen slettinger må forsøkes på nytt.", 503);
  return { ok: true, removed: rows.length };
}
// Store each distinct picture once per class. Only a published desk assignment
// grants pupils temporary read access. Staged objects expire with the class.
async function taskImage(owner: string, req: Request, p: any) {
  const size = Number(req.headers.get("content-length"));
  check(size > 2 && size <= chunk && keyPattern.test(p.sha));
  const data = await req.arrayBuffer();
  const bytes = new Uint8Array(data);
  check(data.byteLength === size && bytes[0] === 255 && bytes[1] === 216 &&
    (await sha256(data)) === p.sha, "Bildet kunne ikke kontrolleres.");
  return db.begin(async (sql) => {
    const [row] =
      await sql`select id from kafe_private.classes where owner_key=${owner}
      and code=${p.classCode} and expires>now() and not deleting for share`;
    check(row, gone, 404);
    await storage(bucket + "/" + row.id + "/oppgaver/" + p.sha, "POST", data);
    return { ok: true };
  });
}

// The printed code keeps its original size for offline use. The online
// lookup and host lease use the current number. Never replace a desk row.
async function setSeats(owner: string, p: any) {
  check(Array.isArray(p.tables) && p.tables.length > 0 && p.tables.length <= 10);
  const seen = new Set<string>();
  for (const t of p.tables) {
    check(typeof t?.code === "string" && t.code.startsWith(p.classCode + "-") &&
      readConversationCode(t.code)?.cloud && !seen.has(t.code) &&
      [0, 1, 2, 3, 4].includes(t.previous) && [1, 2, 3, 4].includes(t.count),
      "Kontroller bordene og antall plasser.");
    seen.add(t.code);
  }
  return db.begin(async (sql) => {
    const [row] =
      await sql`select id from kafe_private.classes where owner_key=${owner}
        and code=${p.classCode} and expires>now() and not deleting for update`;
    check(row, gone, 404);
    for (const t of p.tables) {
      // A repeated request after a lost response is safe. A different
      // concurrent edit rolls back the entire move, including its source.
      const [desk] = await sql`update kafe_private.desks set seats=${t.count}
        where class_id=${row.id} and code=${t.code}
        and seats in (${t.previous}, ${t.count}) returning num`;
      check(desk, "Gruppene er endret i en annen fane. Last siden på nytt før du fortsetter.", 409);
    }
    return { ok: true };
  });
}

async function setTasks(owner: string, p: any) {
  check(uuid.test(p.revision) && Array.isArray(p.tables) &&
    p.tables.length > 0 && p.tables.length <= 10);
  return db.begin(async (sql) => {
    const [row] =
      await sql`select id from kafe_private.classes where owner_key=${owner}
      and code=${p.classCode} and expires>now() and not deleting for update`;
    check(row, gone, 404);
    const desks =
      await sql`select num,code,task_revision from kafe_private.desks where class_id=${row.id}`;
    const prefix = row.id + "/oppgaver/";
    const objects =
      await sql`select name,(metadata->>'size')::int as bytes from storage.objects
        where bucket_id=${bucket} and name like ${prefix + "%"}`;
    const sizes = new Map(objects.map((o) => [o.name.slice(prefix.length), o.bytes]));
    const done = new Set<number>();
    for (const t of p.tables) {
      const desk = desks.find((d) => d.num === t?.number && d.code === t.code);
      check(desk && !done.has(t.number) && typeof t.task === "string" &&
        t.task.length <= 3000 && Array.isArray(t.images) && (t.task.trim() || t.images.length));
      done.add(t.number);
      if (desk.task_revision === p.revision) continue;
      check(desk.task_revision === (t.previous ?? null),
        "Oppgaven er endret i en annen fane. Last siden på nytt før du sender.", 409);
      const seen = new Set<string>();
      const images = t.images.map((img: any) => {
        check(img && keyPattern.test(img.sha) && !seen.has(img.sha) &&
          typeof img.title === "string" && img.title.trim() && img.title.length <= 160);
        seen.add(img.sha);
        const bytes = sizes.get(img.sha);
        check(bytes && bytes <= chunk, "Et bilde mangler. Send oppgaven på nytt.", 409);
        return { sha: img.sha, title: img.title, bytes };
      });
      await sql`update kafe_private.desks set task_revision=${p.revision},
        assignment=${sql.json({ task: t.task, images })}
        where class_id=${row.id} and num=${desk.num}`;
    }
    return { ok: true, revision: p.revision };
  });
}

async function readTask(room: any, p: any) {
  check(p.roomSecret === room.secret, "Ingen tilgang.", 403);
  if (!room.task_revision || p.revision === room.task_revision)
    return { unchanged: true };
  const [desk] =
    await db`select task_revision,assignment from kafe_private.desks
      where class_id=${room.id} and num=${room.num}`;
  check(desk?.assignment, gone, 404);
  const { task, images } = desk.assignment;
  const paths = images.map((i: any) => room.id + "/oppgaver/" + i.sha);
  const expiresIn = Math.max(1, Math.min(600, Math.floor((ms(room.expires) - Date.now()) / 1000)));
  let total = 0;
  const output = [];
  for (let i = 0; i < paths.length; i += 100) {
    const batch = paths.slice(i, i + 100);
    const links = await storage("sign/" + bucket, "POST", { paths: batch, expiresIn });
    for (const [index, path] of batch.entries()) {
      const link = links.find((l: any) => l.path === path)?.signedURL;
      check(link?.startsWith("/object/sign/" + bucket + "/" + path + "?"),
        "Kunne ikke hente oppgavebildet. Prøv igjen.", 502);
      const img = images[i + index];
      output.push({ ...img, url: base + "/storage/v1" + link });
      total += img.bytes;
    }
  }
  if (total) await db`insert into kafe_private.traffic as t(day,bytes) values(current_date,${total})
    on conflict(day) do update set bytes=t.bytes+excluded.bytes`;
  return { revision: desk.task_revision, task, images: output };
}

async function teacher(req: Request, p: any) {
  const owner = await authorize(req);
  if (p.action === "register") return register(owner, p);
  if (p.action === "list") return list(owner);
  check(isCodePart(p.classCode));
  if (p.action === "taskImage") return taskImage(owner, req, p);
  if (p.action === "setSeats") return setSeats(owner, p);
  if (p.action === "setTasks") return setTasks(owner, p);
  if (p.action === "delete") {
    check(
      Array.isArray(p.ids) &&
        p.ids.length > 0 &&
        p.ids.every((s: string) => uuid.test(s)),
    );
    const id = await db.begin(async (sql) => {
      const [row] =
        await sql`select id from kafe_private.classes where owner_key=${owner} and code=${p.classCode} and expires>now() for update`;
      check(row, gone, 404);
      const uploads =
        await sql`select id,complete,offered,touched>now()-interval '15 minutes' as active
          from kafe_private.uploads where class_id=${row.id}`;
      const files = uploads.filter((f) => f.complete);
      const unfinished = uploads.filter((f) => !f.complete);
      const stale = p.stalledIds ?? [];
      check(
        Array.isArray(stale) && unfinished.length === stale.length &&
          unfinished.every((f) => !f.active && stale.includes(f.id)) &&
          files.length === p.ids.length &&
          files.every((f) => f.offered && p.ids.includes(f.id)),
        "Nye eller uferdige innleveringer. Oppdater og last ned hele klassen på nytt.",
        409,
      );
      await sql`update kafe_private.classes set deleting=true where id=${row.id}`;
      return row.id;
    });
    await purge(id);
    return { ok: true };
  }
  const [row] =
    await db`select id,expires from kafe_private.classes where owner_key=${owner} and code=${p.classCode} and expires>now() and not deleting`;
  check(row, gone, 404);
  if (p.action === "manifest") {
    const uploads =
      await db`select u.*,u.touched>now()-interval '15 minutes' as active,
        case when not u.complete then
          (select coalesce(sum(p.bytes),0)::int from kafe_private.parts p where p.upload_id=u.id and p.stored)
        end as stored from kafe_private.uploads u where class_id=${row.id} order by num,created`;
    const unfinished = uploads.filter((f) => !f.complete).map((f) => ({
      id: f.id, number: f.num, bytes: f.bytes, active: f.active, stored: f.stored,
    }));
    return {
      files: uploads
        .filter((f) => f.complete)
        .map((f) => ({
          id: f.id,
          number: f.num,
          bytes: f.bytes,
          parts: Math.ceil(f.bytes / chunk),
          created: ms(f.created),
        })),
      pending: unfinished.filter((f) => f.active).length,
      unfinished,
      expires: ms(row.expires),
    };
  }
  check(p.action === "download" && uuid.test(p.id));
  const [upload] =
    await db`select * from kafe_private.uploads where class_id=${row.id} and id=${p.id} and complete`;
  check(upload, "Finner ikke innleveringen.", 404);
  const parts =
    await db`select seq,sha,bytes from kafe_private.parts where upload_id=${upload.id} and stored order by seq`;
  check(
    parts.length === Math.ceil(upload.bytes / chunk),
    "Filen er ufullstendig.",
    409,
  );
  const paths = parts.map((r) => row.id + "/" + upload.id + "/" + r.seq);
  const expiresIn = Math.max(
    1,
    Math.min(600, Math.floor((ms(row.expires) - Date.now()) / 1000)),
  );
  const links = await storage("sign/" + bucket, "POST", { paths, expiresIn });
  const output = parts.map((r, i) => {
    const link = links.find((l: any) => l.path === paths[i])?.signedURL;
    check(
      link && link.startsWith("/object/sign/" + bucket + "/"),
      "En del av filen kunne ikke hentes.",
      502,
    );
    return { url: base + "/storage/v1" + link, sha: r.sha, bytes: r.bytes };
  });
  await db.begin(async (sql) => {
    await sql`update kafe_private.uploads set offered=true where id=${upload.id}`;
    await sql`insert into kafe_private.traffic as t(day,bytes) values(current_date,${upload.bytes}) on conflict(day) do update set bytes=t.bytes+excluded.bytes`;
  });
  return { parts: output };
}

async function pupil(req: Request, p: any) {
  check(
    typeof p.code === "string" && readConversationCode(p.code)?.cloud,
    gone,
    404,
  );
  if (p.action === "lookup" || p.action === "begin") await limitAttempts(req);
  const [room] = await db`select c.id,c.resolution,c.expires,d.num,d.secret,d.seats,d.task_revision
    from kafe_private.desks d join kafe_private.classes c on c.id=d.class_id
    where d.code=${p.code} and c.expires>now() and not c.deleting`;
  check(room, gone, 404);
  if (p.action === "lookup")
    return {
      classId: room.id,
      resolution: room.resolution,
      count: room.seats || 3,
      expires: ms(room.expires),
      roomSecret: room.secret,
      taskRevision: room.task_revision,
    };
  check(p.classId === room.id, gone, 404);
  if (p.action === "task") return readTask(room, p);
  if (p.action === "host") {
    check(
      uuid.test(p.peerId) && p.roomSecret === room.secret,
      "Ingen tilgang.",
      403,
    );
    const [seat] =
      await db`update kafe_private.desks set host=${p.peerId},lease_until=now()+interval '12 seconds'
      where class_id=${room.id} and num=${room.num}
      and (host is null or lease_until<=now() or host=${p.peerId}) returning host`;
    const host =
      seat?.host ??
      (
        await db`select host from kafe_private.desks where class_id=${room.id} and num=${room.num}`
      )[0]?.host;
    check(host, gone, 404);
    return { host, leaseMs: 12000, count: room.seats || 3 };
  }
  check(
    uuid.test(p.id) &&
      Number.isInteger(p.bytes) &&
      p.bytes >= 12 &&
      p.bytes <= 1024 ** 3,
  );
  const total = Math.ceil(p.bytes / chunk);
  let body: ArrayBuffer | undefined;
  if (p.action === "part") {
    check(
      Number.isInteger(p.seq) &&
        p.seq >= 0 &&
        p.seq < total &&
        keyPattern.test(p.sha),
    );
    const size = Math.min(chunk, p.bytes - p.seq * chunk);
    check(
      Number(req.headers.get("content-length")) === size,
      "Feil delstørrelse.",
    );
    body = await req.arrayBuffer();
    check(
      body.byteLength === size && (await sha256(body)) === p.sha,
      "Kontroll av opptaket feilet.",
    );
    if (!p.seq)
      check(
        new TextDecoder().decode(body.slice(0, 8)) === "KAFEROM1",
        "Ugyldig elevfil.",
      );
  }
  // Locks serialize finalization with confirmation and the expiry job.
  return await db.begin(async (sql) => {
    const [active] =
      await sql`select id from kafe_private.classes where id=${room.id}
      and not deleting and expires>now() for share`;
    check(active, gone, 404);
    if (p.action === "begin") {
      await sql`select num from kafe_private.desks where class_id=${room.id} and num=${room.num} for update`;
      const [qty] =
        await sql`select count(*) as num from kafe_private.uploads where class_id=${room.id} and num=${room.num} and id<>${p.id}`;
      check(
        Number(qty.num) < 9,
        "Bordet har nådd grensen for innleveringer. Gi filen til læreren.",
        409,
      );
      await sql`insert into kafe_private.uploads(id,class_id,num,bytes)
        values(${p.id},${room.id},${room.num},${p.bytes}) on conflict do nothing`;
    }
    const [file] =
      await sql`select * from kafe_private.uploads where id=${p.id} and class_id=${room.id}
      and num=${room.num} and bytes=${p.bytes} for update`;
    check(file, "Innleveringen stemmer ikke med denne økten.", 409);
    if (p.action === "begin") {
      if (!file.complete)
        await sql`update kafe_private.uploads set touched=now() where id=${file.id}`;
      const stored =
        await sql`select seq,sha from kafe_private.parts where upload_id=${file.id} and stored`;
      return { stored };
    }
    if (p.action === "finish") {
      const [parts] =
        await sql`select count(*) as n,sum(bytes) as bytes from kafe_private.parts where upload_id=${file.id} and stored`;
      check(
        Number(parts.n) === total && Number(parts.bytes) === file.bytes,
        "Opptaket er ikke fullstendig. Prøv igjen.",
        409,
      );
      await sql`update kafe_private.uploads set complete=true,touched=now() where id=${file.id}`;
      return { ok: true };
    }
    check(p.action === "part" && body);
    const [prior] =
      await sql`select * from kafe_private.parts where upload_id=${file.id} and seq=${p.seq}`;
    if (prior) {
      check(
        prior.sha === p.sha,
        "Denne delen er allerede lagret med annet innhold.",
        409,
      );
      return { ok: true };
    }
    check(!file.complete, "Filen er allerede levert.", 409);
    await storage(
      bucket + "/" + room.id + "/" + file.id + "/" + p.seq,
      "POST",
      body,
    );
    await sql`insert into kafe_private.parts(upload_id,seq,sha,bytes,stored)
      values(${file.id},${p.seq},${p.sha},${body.byteLength},true)`;
    // Each part has a unique in-range sequence, exact length and verified hash.
    // A lost finish request must not strand a fully stored recording.
    await sql`update kafe_private.uploads set touched=now(),
      complete=(select count(*)=${total} and sum(bytes)=${file.bytes}
        from kafe_private.parts where upload_id=${file.id} and stored)
      where id=${file.id}`;
    return { ok: true };
  });
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS")
    return new Response(null, { status: 204, headers: cors });
  try {
    check(req.method === "POST", "Kun POST er tillatt.", 405);
    const meta = req.headers.get("x-kafe-part");
    check(
      meta
        ? meta.length < 1000
        : Number(req.headers.get("content-length") || 0) <
          (req.headers.has("x-kafe-teacher") ? 2 * 1024 * 1024 : 16000),
    );
    const p = meta ? JSON.parse(meta) : await req.json();
    check(
      p && typeof p.action === "string" && !!meta === ["part", "taskImage"].includes(p.action),
    );
    let result;
    if (p.action === "sweep") result = await sweep(req);
    else if (
      ["list", "register", "manifest", "download", "delete", "taskImage", "setTasks", "setSeats"].includes(p.action)
    )
      result = await teacher(req, p);
    else result = await pupil(req, p);
    return Response.json(result, { headers: cors });
  } catch (e) {
    if (!(e instanceof Failure))
      console.error("Kafe request error", e?.name, e?.code ?? "unknown");
    return Response.json(
      {
        error:
          e instanceof Failure
            ? e.message
            : "Tjenesten kunne ikke fullføre. Prøv igjen.",
      },
      { status: e instanceof Failure ? e.status : 503, headers: cors },
    );
  }
});
