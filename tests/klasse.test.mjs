import test from "node:test";
import assert from "node:assert/strict";
import worker, { signTeacher } from "../server/klasse-worker.mjs";
import { estimate } from "../docs/klasse-api.js";
class Bucket {
  items = new Map();
  async put(k, data, opts = {}) {
    const buf = new Uint8Array(await new Blob([data]).arrayBuffer()),
      prev = this.items.get(k),
      cond = opts.onlyIf;
    if (
      (cond?.get?.("If-None-Match") === "*" && prev) ||
      (cond?.etagMatches && prev?.etag !== cond.etagMatches)
    )
      return null;
    const item = {
      key: k,
      etag: crypto.randomUUID(),
      size: buf.length,
      customMetadata: opts.customMetadata,
      buf,
    };
    this.items.set(k, item);
    return item;
  }
  async get(k) {
    const v = this.items.get(k);
    return v
      ? {
          ...v,
          body: new Blob([v.buf]).stream(),
          json: async () => JSON.parse(new TextDecoder().decode(v.buf)),
        }
      : null;
  }
  async head(k) {
    return this.items.get(k);
  }
  async list({ prefix, limit = 1000, cursor }) {
    const all = [...this.items.values()]
      .filter((x) => x.key.startsWith(prefix))
      .sort((a, b) => a.key.localeCompare(b.key));
    const start = Number(cursor || 0),
      end = start + limit;
    return {
      objects: all.slice(start, end),
      truncated: all.length > end,
      cursor: String(end),
    };
  }
  async delete(k) {
    for (const key of [].concat(k)) this.items.delete(key);
  }
}
test("30 student clients share ten tasks, isolate tracks and erase every stored object after receipt", async () => {
  const env = {
      BUCKET: new Bucket(),
      CLASS_SIGNING_KEY: crypto.randomUUID(),
      CLASS_TEACHER_EMAIL: "teacher@example.test",
    },
    teacher = await signTeacher(env);
  async function api(path, auth, method = "GET", data) {
    return worker.fetch(
      new Request("https://example.test" + path, {
        method,
        headers: auth ? { Authorization: "Bearer " + auth } : {},
        body:
          data === undefined
            ? undefined
            : data instanceof Blob
              ? data
              : JSON.stringify(data),
      }),
      env,
    );
  }
  const groups = Array.from({ length: 10 }, (_, i) => ({
    task: "Oppgave " + i,
    names: [],
    images: [],
  }));
  const c = await (
      await api("/classes", teacher, "POST", {
        title: "Test",
        groups,
        resolution: 360,
        format: "webm",
      })
    ).json(),
    path = "/classes/" + c.id;
  assert.equal((await api(path, null)).status, 401);
  await api(path + "/open", teacher, "POST");
  const pupils = await Promise.all(
    c.groups.flatMap((g) =>
      Array.from({ length: 3 }, async (_, n) => {
        const token = crypto.randomUUID(),
          group = "/group/" + g.code;
        const r = await api(group + "/join", token, "POST", {
          name: "Elev " + n,
        });
        assert.equal(r.status, 200);
        const data = await r.json();
        assert.equal(data.task, g.task);
        assert.equal(data.resolution, 360);
        assert.equal(data.format, "webm");
        const route = group + "/" + data.seat;
        assert.equal((await api(route + "/ready", token, "POST")).status, 200);
        return { token, route };
      }),
    ),
  );
  assert.equal(
    (
      await api(
        "/group/" + c.groups[0].code + "/join",
        crypto.randomUUID(),
        "POST",
        { name: "Fjerde" },
      )
    ).status,
    409,
  );
  assert.equal(
    (await api(pupils[0].route + "/status", pupils[1].token)).status,
    403,
  );
  await api(path + "/start", teacher, "POST");
  assert.equal(
    (
      await api(path + "/message", pupils[0].token, "POST", {
        text: "Hei",
        group: 1,
      })
    ).status,
    401,
  );
  await api(path + "/message", teacher, "POST", {
    text: "Bytt rolle",
    group: 0,
  });
  await api(path + "/message", teacher, "POST", {
    text: "Se på bildet",
    group: 1,
  });
  assert.equal(
    (await (await api(pupils[0].route + "/status", pupils[0].token)).json())
      .message.text,
    "Se på bildet",
  );
  assert.equal(
    (await (await api(pupils[3].route + "/status", pupils[3].token)).json())
      .message.text,
    "Bytt rolle",
  );
  const drawings = [
    {
      t: 1,
      image: null,
      kind: "pen",
      color: "#284da2",
      points: [
        [20, 900, 0],
        [30, 850, 80],
      ],
    },
  ];
  assert.equal(
    (
      await api(pupils[0].route + "/board", pupils[1].token, "PUT", {
        drawings,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await api(pupils[0].route + "/board", pupils[0].token, "PUT", {
        drawings: [{ t: 1 }],
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await api(pupils[0].route + "/board", pupils[0].token, "PUT", {
        drawings,
      })
    ).status,
    200,
  );
  const boardStatus = async (pupil, cursors = [0, 0, 0]) => {
    const response = await api(
      pupil.route + "/status?boards=" + cursors.join(","),
      pupil.token,
    );
    assert.equal(response.status, 200);
    return (await response.json()).boards;
  };
  const writerSeat = Number(pupils[0].route.split("/").at(-1));
  const writerBoard = (peers) => peers.find((p) => p.seat === writerSeat);
  const firstBoards = await boardStatus(pupils[1]);
  assert.equal(firstBoards.length, 2);
  assert.deepEqual(writerBoard(firstBoards), {
    seat: writerSeat,
    name: "Elev 0",
    from: 0,
    drawings,
  });
  assert.ok(
    firstBoards.every(
      (b) => Object.keys(b).sort().join(",") === "drawings,from,name,seat",
    ),
  );
  assert.ok(
    (await boardStatus(pupils[3])).every((b) => b.drawings.length === 0),
  );
  assert.equal(
    (await api(pupils[0].route + "/status?boards=0,0,0", pupils[3].token))
      .status,
    403,
  );
  const mark = { t: 1.4, image: null, kind: "laser", x: 900, y: 320 };
  const update = async (from, batch) =>
    api(pupils[0].route + "/board", pupils[0].token, "PUT", {
      from,
      drawings: batch,
    });
  assert.equal((await update(1, [{ ...mark, x: 1200 }])).status, 400);
  assert.equal((await update(5, [mark])).status, 409);
  assert.equal((await update(1, [mark])).status, 200);
  assert.equal((await update(1, [mark])).status, 200);
  assert.equal((await update(1, [{ ...mark, x: 1 }])).status, 409);
  assert.equal((await update(2, [{ ...mark, t: 1 }])).status, 400);
  const cursors = [0, 0, 0];
  cursors[writerSeat] = 1;
  assert.deepEqual(
    writerBoard(await boardStatus(pupils[1], cursors)).drawings,
    [mark],
  );
  cursors[writerSeat] = 2;
  assert.deepEqual(
    writerBoard(await boardStatus(pupils[1], cursors)).drawings,
    [],
  );
  assert.ok(
    (await boardStatus(pupils[3])).every((b) => b.drawings.length === 0),
  );
  // A group opened on an older worker has no board index yet.
  const groupKey = "join/" + c.groups[0].code;
  await env.BUCKET.put(groupKey, JSON.stringify({ id: c.id, g: 1 }));
  assert.deepEqual(writerBoard(await boardStatus(pupils[1])).drawings, [
    ...drawings,
    mark,
  ]);
  // Simultaneous marks from the two other seats must both reach the writer.
  const parallel = await Promise.all(
    pupils
      .slice(1, 3)
      .map((p) =>
        api(p.route + "/board", p.token, "PUT", { from: 0, drawings: [mark] }),
      ),
  );
  assert.ok(parallel.every((r) => r.status === 200));
  const both = await boardStatus(pupils[0]);
  assert.equal(both.length, 2);
  for (const b of both) assert.deepEqual(b.drawings, [mark]);
  await api(path + "/stop", teacher, "POST");
  assert.equal((await api(path + "/seal", teacher, "POST")).status, 409);
  await Promise.all(
    pupils.map(async ({ token, route }) => {
      const bytes = new Blob(["syntetisk test"]);
      assert.equal(
        (await api(route + "/part/0", token, "PUT", bytes)).status,
        200,
      );
      assert.equal(
        (await api(route + "/part/0", token, "PUT", bytes)).status,
        200,
      );
      assert.equal(
        (await api(route + "/part/0", token, "PUT", new Blob(["endret"])))
          .status,
        409,
      );
      assert.equal(
        (
          await api(route + "/finish", token, "POST", {
            offset: 0,
            duration: 2,
            mime: "video/webm",
            count: 1,
            history: [],
          })
        ).status,
        200,
      );
    }),
  );
  const seal = await (await api(path + "/seal", teacher, "POST")).json();
  assert.equal(seal.phase, "sealed");
  const manifest = await (await api(path + "/manifest", teacher)).json();
  assert.equal(manifest.seats.length, 30);
  const drawn = manifest.seats.find(
    (s) => s.g === 1 && s.seat === writerSeat && s.hasBoard,
  );
  const boardPath = path + "/file/boards/1/" + drawn.seat;
  assert.deepEqual((await (await api(boardPath, teacher)).json()).drawings, [
    ...drawings,
    mark,
  ]);
  assert.equal((await api(boardPath, pupils[0].token)).status, 401);
  assert.equal(estimate(30, 360), 2794500000);
  assert.ok(manifest.seats.every((s) => s.done && !s.secret));
  assert.equal(
    await (await api(path + "/file/parts/10/2/00000", teacher)).text(),
    "syntetisk test",
  );
  assert.equal(
    (
      await api(path + "/delete", teacher, "POST", {
        revision: seal.revision,
        confirm: false,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await api(path + "/delete", teacher, "POST", {
        revision: seal.revision,
        confirm: true,
      })
    ).status,
    200,
  );
  assert.equal(env.BUCKET.items.size, 0);
  assert.equal(estimate(30), 4144500000);
  assert.equal(estimate(30), estimate(30, 480));
  assert.equal(estimate(30, 720), 5832000000);
});

test("a class with paginated image uploads opens only when every assigned image exists", async () => {
  const env = { BUCKET: new Bucket(), CLASS_SIGNING_KEY: crypto.randomUUID() };
  const teacher = await signTeacher(env),
    token = crypto.randomUUID();
  const call = (path, auth, method = "GET", data) =>
    worker.fetch(
      new Request("https://example.test" + path, {
        method,
        headers: { Authorization: "Bearer " + auth },
        body: data instanceof Blob ? data : JSON.stringify(data),
      }),
      env,
    );
  const images = Array.from({ length: 1050 }, (_, i) => ({
    id: "p-" + i,
    title: "Bilde " + String(i).padStart(4, "0") + " · " + "x".repeat(82),
  }));
  const groups = Array.from({ length: 10 }, (_, i) => ({
    task: "Oppgave",
    names: [],
    images: i === 9 ? [] : images,
  }));
  assert.ok(
    new TextEncoder().encode(JSON.stringify(groups)).length > 1024 * 1024,
  );
  const created = await call("/classes", teacher, "POST", {
    title: "Bilder",
    groups,
  });
  assert.equal(created.status, 201);
  const c = await created.json(),
    path = "/classes/" + c.id;
  const jpeg = new Blob([Uint8Array.of(255, 216, 255, 0)]);
  for (const image of images.slice(1)) {
    await env.BUCKET.put("data/" + c.id + "/img/" + image.id, jpeg);
  }
  assert.equal((await call(path + "/open", teacher, "POST")).status, 409);
  assert.equal(
    (await call(path + "/image/" + images[0].id, teacher, "PUT", jpeg)).status,
    200,
  );
  assert.equal((await call(path + "/open", teacher, "POST")).status, 200);
  const group = "/group/" + c.groups[0].code;
  const joined = await (
    await call(group + "/join", token, "POST", { name: "Elev" })
  ).json();
  assert.deepEqual(joined.images, images);
  const endpoint = group + "/" + joined.seat;
  assert.equal(
    (await call(endpoint + "/image/" + images.at(-1).id, token)).status,
    200,
  );
  const compact = await (
    await call(endpoint + "/status?materials=0", token)
  ).json();
  assert.ok(!("images" in compact));
  const previous = await (await call(endpoint + "/status", token)).json();
  assert.deepEqual(previous.images, images);
  const other = "/group/" + c.groups[9].code;
  const otherToken = crypto.randomUUID();
  const last = await (
    await call(other + "/join", otherToken, "POST", { name: "Elev" })
  ).json();
  assert.deepEqual(last.images, []);
  assert.equal(
    (await call(other + "/" + last.seat + "/image/" + images[0].id, otherToken))
      .status,
    404,
  );
});

test("teacher recovery keeps a disconnected student's received video and image history", async () => {
  const env = { BUCKET: new Bucket(), CLASS_SIGNING_KEY: crypto.randomUUID() };
  const teacher = await signTeacher(env),
    pupil = crypto.randomUUID();
  const call = async (path, method, auth, data) =>
    worker.fetch(
      new Request("https://example.test" + path, {
        method,
        headers: { Authorization: "Bearer " + auth },
        body:
          data === undefined
            ? undefined
            : data instanceof Blob
              ? data
              : JSON.stringify(data),
      }),
      env,
    );
  const c = await (
    await call("/classes", "POST", teacher, {
      title: "Felles oppgave",
      groups: Array.from({ length: 10 }, () => ({
        task: "Samme spørsmål",
        names: [],
        images: [],
      })),
    })
  ).json();
  const path = "/classes/" + c.id;
  await call(path + "/open", "POST", teacher);
  const group = "/group/" + c.groups[0].code;
  const seat = await (
    await call(group + "/join", "POST", pupil, { name: "Testelev" })
  ).json();
  const endpoint = group + "/" + seat.seat;
  await call(endpoint + "/ready", "POST", pupil);
  await call(path + "/start", "POST", teacher);
  const query = new URLSearchParams({
    end: "3.1",
    offset: ".1",
    mime: "video/webm",
    cues: JSON.stringify([{ t: 0, image: null }]),
  });
  assert.equal(
    (await call(endpoint + "/part/0?" + query, "PUT", pupil, new Blob(["del"])))
      .status,
    200,
  );
  await call(path + "/stop", "POST", teacher);
  assert.equal(
    (await call(path + "/recover", "POST", teacher, { confirm: true })).status,
    200,
  );
  const sealed = await (await call(path + "/seal", "POST", teacher)).json();
  const manifest = await (
      await call(path + "/manifest", "GET", teacher)
    ).json(),
    s = manifest.seats[0];
  assert.ok(s.interrupted);
  assert.equal(s.end, 3.1);
  assert.equal(s.parts[0].size, 3);
  assert.deepEqual(s.history, [{ t: 0, image: null }]);
  await call(path + "/delete", "POST", teacher, {
    confirm: true,
    revision: sealed.revision,
  });
  assert.equal(env.BUCKET.items.size, 0);
});
