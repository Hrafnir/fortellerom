import { publishableBoard } from "./kafe-gruppepakke.js";
import { readBoard } from "./kafe-bord.js";
import { downloadZip } from "./vendor/client-zip-2.6.0.js";
import { downloadBlob } from "./kafe-film.js";
import { el } from "./view.js";

const $ = (id) => document.getElementById(id);
const safeName = (name) => name.replace(/[\\/:*?"<>|]/g, "-");

export async function publicationFromFiles(files, notify) {
  const boards = [],
    groups = new Set();
  for (const file of files) {
    try {
      const { images, ...plan } = await readBoard(file);
      if (groups.has(plan.group))
        throw Error(
          "Dette bordet er allerede valgt. Velg én kopi av bordfilen.",
        );
      groups.add(plan.group);
      boards.push({ plan, images, label: plan.title });
    } catch (e) {
      throw Error("«" + file.name + "» – " + e.message);
    }
  }
  const titles = boards.map((b) => b.plan.title.match(/^(.+) · (Bord \d+)$/));
  const singleClass = titles.every((m) => m && m[1] === titles[0]?.[1]);
  if (singleClass)
    boards.forEach((b, i) => {
      b.label = titles[i][2];
    });
  const title = singleClass
    ? titles[0][1]
    : boards.length === 1
      ? boards[0].plan.title
      : "Valgte bordfiler";
  return makeGroupPublication(title, boards, notify);
}

export async function makeGroupPublication(title, boards, notify) {
  const groups = [],
    entries = [];
  for (const [index, { plan, images, label }] of boards.entries()) {
    notify(
      "Krypterer oppgave til bord " +
        (index + 1) +
        " av " +
        boards.length +
        " …",
    );
    const { code, files } = await publishableBoard(plan, images);
    groups.push({
      number: index + 1,
      label: label || "Bord " + (index + 1),
      names: plan.names || [],
      code,
      files: files.map(({ name, blob }) => ({ name, size: blob.size })),
    });
    for (const { name, blob } of files) entries.push({ name, input: blob });
  }
  const record = {
    id: crypto.randomUUID(),
    title,
    groups,
    created: Date.now(),
  };
  return { record, archive: await downloadZip(entries).blob() };
}

function openLibrary() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("fortellerom-gruppekoder", 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("sets", { keyPath: "id" });
      req.result.createObjectStore("archives");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function read(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function uploadURL() {
  const domain = location.hostname.match(/^([a-z\d-]+)\.github\.io$/i);
  const repo = location.pathname.split("/")[1];
  const project =
    domain && /^[\w.-]+$/.test(repo) && repo !== "." && repo !== ".."
      ? domain[1] + "/" + repo
      : "Hrafnir/fortellerom";
  return "https://github.com/" + project + "/upload/main/docs/gruppefiler";
}
export function groupCodePanel(pupilURL, onForget) {
  const sets = new Map();
  let current, checking, inMemory;
  const database = openLibrary().catch(() => null);
  const status = (text) => ($("groupCodeState").textContent = text);
  $("githubUpload").href = uploadURL();
  const linkTo = (code) => {
    const url = new URL(pupilURL);
    url.hash = "gruppe=" + code;
    return url.href;
  };
  const tableName = (g) => g.label || "Bord " + g.number;
  async function copy(text, ok) {
    try {
      await navigator.clipboard.writeText(text);
      status(ok);
    } catch {
      status(text);
    }
  }
  function show(record) {
    checking = null;
    current = record;
    $("groupCodePanel").hidden = false;
    $("checkGroupFiles").disabled = false;
    $("groupCodeTitle").textContent = "Gruppekoder · " + record.title;
    const history = $("groupCodeHistory");
    history.replaceChildren(
      ...[...sets.values()]
        .sort((a, b) => b.created - a.created)
        .map((item) => {
          const when = new Date(item.created).toLocaleString("nb-NO");
          return new Option(item.title + " · " + when, item.id);
        }),
    );
    history.value = record.id;
    $("groupCodePicker").hidden = sets.size < 2;
    const rows = record.groups.map((g) => {
      const row = el("div", "publication-row"),
        who = el("div"),
        links = el("div", "actions"),
        code = el("code", "group-share-code", g.code),
        link = el("a", "", "Åpne elevlenke"),
        copyButton = el("button", "subtle", "Kopier elevlenke");
      who.append(el("strong", "", tableName(g)));
      if (g.names.length) who.append(el("small", "", g.names.join(", ")));
      link.href = linkTo(g.code);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.setAttribute("aria-label", "Åpne elevlenke for " + tableName(g));
      copyButton.type = "button";
      copyButton.setAttribute(
        "aria-label",
        "Kopier elevlenke for " + tableName(g),
      );
      copyButton.onclick = () =>
        copy(link.href, "Elevlenken til " + tableName(g) + " er kopiert.");
      links.append(copyButton, link);
      row.append(who, code, links);
      return row;
    });
    $("groupCodeList").replaceChildren(...rows);
    const total = record.groups.reduce((n, g) => n + g.files.length, 0);
    status(
      "Oppgavepakken inneholder " +
        total +
        " krypterte filer. " +
        (total > 100 ? "Last opp i omganger på opptil 100 filer. " : "") +
        "Kodeoversikten er for læreren. Sjekk publiseringen før du deler kodene.",
    );
  }
  $("groupCodeHistory").onchange = (e) => show(sets.get(e.target.value));
  $("forgetGroupCodes").onclick = async () => {
    const record = current;
    if (
      !confirm(
        "Fjerne kodene og ZIP-kopien for «" +
          record.title +
          "» fra denne nettleseren?",
      )
    )
      return;
    try {
      const db = await database;
      if (db) {
        const tx = db.transaction(["sets", "archives"], "readwrite");
        await new Promise((resolve, reject) => {
          tx.oncomplete = resolve;
          tx.onabort = tx.onerror = () => reject(tx.error);
          tx.objectStore("sets").delete(record.id);
          tx.objectStore("archives").delete(record.id);
        });
      }
      sets.delete(record.id);
      if (inMemory?.record.id === record.id) inMemory = null;
      onForget(record.id);
      if (current !== record) return;
      const latest = [...sets.values()].sort(
        (a, b) => b.created - a.created,
      )[0];
      if (latest) show(latest);
      else {
        current = checking = null;
        $("groupCodeList").replaceChildren();
        $("groupCodeHistory").replaceChildren();
        $("groupCodeTitle").textContent = "Gruppekoder";
        $("groupCodePanel").hidden = true;
        $("makeGroupCodes").focus();
        $("message").textContent =
          "Kodesettet er fjernet fra denne nettleseren.";
      }
    } catch {
      status("Kunne ikke fjerne kodesettet. Prøv igjen.");
    }
  };
  const loaded = (async () => {
    const db = await database;
    if (!db) return;
    try {
      const records = await read(
        db.transaction("sets").objectStore("sets").getAll(),
      );
      for (const record of records) sets.set(record.id, record);
      const latest = records.sort((a, b) => b.created - a.created)[0];
      if (latest && !current) show(latest);
    } catch {}
  })();
  $("checkGroupFiles").onclick = async () => {
    const record = current;
    const check = (checking = Symbol());
    $("checkGroupFiles").disabled = true;
    status("Sjekker oppgavefilene på elevsiden …");
    const results = await Promise.all(
      record.groups.map(async (g) => {
        for (const file of g.files) {
          try {
            const r = await fetch(
              "./gruppefiler/" + encodeURIComponent(file.name),
              {
                method: "HEAD",
                cache: "no-store",
                credentials: "omit",
                redirect: "error",
                signal: AbortSignal.timeout(15000),
              },
            );
            const size = r.headers.get("Content-Length");
            if (
              !r.ok ||
              r.headers.get("Content-Type")?.includes("text/html") ||
              (size !== null &&
                !r.headers.has("Content-Encoding") &&
                Number(size) !== file.size)
            )
              return false;
          } catch {
            return false;
          }
        }
        return true;
      }),
    );
    if (checking !== check) return;
    $("checkGroupFiles").disabled = false;
    const waiting = record.groups.filter((_, i) => !results[i]).map(tableName);
    status(
      waiting.length
        ? "Kunne ikke bekrefte alle filene for " +
            waiting.join(", ") +
            ". Sjekk opplastingen på GitHub og prøv igjen når GitHub Pages er ferdig."
        : "Alle oppgavefilene er tilgjengelige på GitHub Pages. Du kan dele kodene med elevene.",
    );
  };
  function download(record, archive) {
    downloadBlob(
      archive,
      safeName(record.title) + " - oppgavefiler til GitHub.zip",
    );
  }
  $("downloadGroupUpload").onclick = async () => {
    const record = current;
    try {
      const archive =
        record.id === inMemory?.record.id
          ? inMemory.archive
          : await read(
              (await database)
                .transaction("archives")
                .objectStore("archives")
                .get(record.id),
            );
      if (!archive) throw Error();
      download(record, archive);
    } catch {
      status(
        "Kunne ikke hente ZIP-filen fra denne nettleseren. Se etter den første nedlastingen.",
      );
    }
  };
  $("downloadGroupCodes").onclick = () => {
    const record = current;
    const lines = [
      record.title,
      pupilURL,
      "",
      ...record.groups.map((g) =>
        [
          tableName(g) + (g.names.length ? " · " + g.names.join(", ") : ""),
          g.code,
          linkTo(g.code),
          "",
        ].join("\n"),
      ),
    ];
    downloadBlob(
      new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }),
      safeName(record.title) + " - privat kodeoversikt.txt",
    );
  };
  return async function saveAndDownload(publication) {
    await loaded;
    inMemory = publication;
    const { record, archive } = publication;
    const known = sets.has(record.id);
    sets.set(record.id, record);
    show(record);
    if (!known) {
      try {
        const db = await database;
        const tx = db.transaction(["sets", "archives"], "readwrite");
        await new Promise((resolve, reject) => {
          tx.oncomplete = resolve;
          tx.onabort = tx.onerror = () => reject(tx.error);
          tx.objectStore("sets").put(record);
          tx.objectStore("archives").put(archive, record.id);
        });
      } catch {
        status(
          "Nettleseren fikk ikke lagret dette kodesettet. Last ned den private kodeoversikten før du lukker fanen.",
        );
      }
    }
    download(record, archive);
    $("groupCodeTitle").focus();
  };
}
