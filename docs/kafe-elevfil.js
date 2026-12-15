import {
  newSession,
  encodeCheckedSession,
  saveLocalPart,
  saveMeta,
  storeImported,
  restore,
  listSessions,
  deleteSession,
} from "./kafe-store.js?v=kd44";
import { downloadBlob } from "./kafe-film.js?v=kd38";
import { el } from "./view.js";

export function startCopy({
  title,
  group,
  expectedCount,
  name,
  created,
  sharedStart,
  delivery,
  offset = 0,
  images,
  selected,
  task,
  autoDownload = true,
  library,
}) {
  const session = newSession(title.slice(0, 120));
  const person = {
    id: crypto.randomUUID(),
    name,
    offset,
    end: offset,
    history: [{ t: offset, image: selected }],
    drawings: [],
    interrupted: false,
    mime: "",
  };
  Object.assign(session, {
    pupilCopy: true,
    task,
    group,
    ...(expectedCount !== undefined && { expectedCount }),
    created,
    ...(sharedStart !== undefined && { sharedStart }),
    ...(delivery && { delivery }),
    active: true,
    duration: offset,
    images,
    people: [person],
  });
  const chunks = [];
  let writing = Promise.resolve(),
    persisted = 0,
    failed = false;
  function boundary(end) {
    person.end = Math.max(
      person.offset,
      end,
      person.history.at(-1)?.t || 0,
      person.drawings.at(-1)?.t || 0,
      person.syncAt || 0,
    );
    session.duration = person.end;
  }
  return {
    session,
    person,
    append(blob, end, mime) {
      if (!blob.size) return;
      const n = chunks.length;
      chunks.push(blob);
      person.mime ||= blob.type || mime;
      boundary(end);
      const snapshot = {
        ...session,
        messages: [...session.messages],
        people: [
          {
            ...person,
            history: [...person.history],
            drawings: [...person.drawings],
          },
        ],
      };
      writing = writing
        .then(async () => {
          // An aborted transaction can be repaired on the next chunk without
          // leaving a hole in the media kept on disk.
          const part =
            persisted === n
              ? blob
              : new Blob(chunks.slice(persisted, n + 1), { type: person.mime });
          await saveLocalPart(snapshot, persisted, part);
          persisted = n + 1;
          if (failed)
            library.warn(
              "Alle opptaksdelene så langt er nå lagret på maskinen.",
            );
          failed = false;
        })
        .catch(() => {
          if (failed) return;
          failed = true;
          library.warn(
            "Nettleseren fikk ikke lagret hele opptaket. Hold fanen åpen og last ned elevfilen etterpå.",
          );
        });
    },
    async finish(end, interrupted = false) {
      await writing;
      boundary(end);
      session.active = false;
      person.interrupted = interrupted;
      if (!chunks.length) {
        library.warn("Opptaket inneholdt ingen lyd- eller videodeler.");
        return;
      }
      person.blob = new Blob(chunks, { type: person.mime });
      chunks.length = 0;
      let file,
        saved = true,
        downloadStarted = false;
      try {
        if (failed) await storeImported(session);
        else await saveMeta(session);
      } catch {
        saved = false;
      }
      if (autoDownload || !saved) {
        try {
          file = await downloadCopy(session);
          downloadStarted = true;
        } catch {}
      }
      session.localStatus=(saved?"Kopi lagret i denne nettleseren. ":"Nettleseren kunne ikke lagre kopien. ")+
        (downloadStarted?"Kontroller filen i Nedlastinger.":"Last ned en sikkerhetskopi før du lukker siden.");
      await library.show(session, saved, downloadStarted, file);
      return session;
    },
  };
}

export async function downloadCopy(s) {
  const name = [
    s.title,
    s.people[0].name,
    new Date(s.created)
      .toISOString()
      .slice(0, 19)
      .replace("T", " ")
      .replaceAll(":", "-"),
  ]
    .join(" - ")
    .replace(/[\\/:*?"<>|]/g, "-");
  const file = await encodeCheckedSession(s);
  downloadBlob(file, name + ".kafe");
  return file;
}

export function copyLibrary(parent, delivery) {
  const panel = el("section", "panel card library");
  const heading = el("h2", "", "Elevfiler på denne maskinen"),
    notice = el("p"),
    list = el("div");
  notice.setAttribute("role", "status");
  panel.append(heading, notice, list);
  parent.append(panel);
  panel.hidden = true;
  const memory = new Map(), interrupted = new Set();
  async function refresh(resumed) {
    let items = [];
    try {
      items = (await listSessions()).filter((s) => s.pupilCopy);
    } catch {}
    const byId = new Map(items.map((s) => [s.id, s]));
    for (const s of memory.values()) byId.set(s.id, s);
    items = [...byId.values()].sort((a, b) => b.created - a.created);
    list.replaceChildren();
    delivery?.clearRows();
    for (const s of items) {
      // Only take a snapshot on re-entry, with the original table lock
      // held and before a new recorder starts. Never offer the new take.
      if (resumed && s.active && s.group === resumed.group &&
          s.delivery?.classId === resumed.classId)
        interrupted.add(s.id);
      const row = el("div", "library-row"),
        details = el("div"),
        save = el("button", "", "Last ned elevfil"),
        remove = el("button", "subtle", "Slett lokal kopi");
      details.append(
        el("strong", "", s.people[0].name + " · " + s.title),
        el(
          "p",
          "",
          new Date(s.created).toLocaleString("nb-NO") +
            (s.active || s.people[0].interrupted ? " · avbrutt opptak" : ""),
        ),
      );
      const load = () => memory.get(s.id) || restore(s.id);
      save.onclick = async () => {
        save.disabled = true;
        try {
          await downloadCopy(await load());
          notice.textContent = s.delivery
            ? "Nedlastingen av sikkerhetskopien er startet."
            : "Nedlastingen er startet. Gi .kafe-filen til læreren.";
        } catch (e) {
          warn(e.message);
        } finally {
          save.disabled = false;
        }
      };
      remove.onclick = async () => {
        if (!confirm("Slette denne elevkopien fra nettleseren?")) return;
        try {
          await deleteSession(s.id);
          memory.delete(s.id);
          notice.textContent = "";
          await refresh();
        } catch {
          warn("Kunne ikke slette den lokale kopien.");
        }
      };
      const buttons = el("div", "actions");
      buttons.append(save, remove);
      if (s.delivery)
        delivery?.addRow(s, {
          details,
          buttons,
          remove,
          load,
          interrupted: interrupted.has(s.id),
          saved: !memory.has(s.id),
        });
      row.append(details, buttons);
      list.append(row);
    }
    panel.hidden = !items.length && !notice.textContent;
  }
  function warn(text) {
    panel.hidden = false;
    notice.textContent = text;
  }
  refresh();
  return {
    warn,
    offerInterrupted(group, classId) {
      if (group && classId) return refresh({ group, classId });
    },
    async show(s, saved, downloadStarted, file) {
      if (!saved) memory.set(s.id, s);
      warn(
        saved && s.delivery
          ? downloadStarted
            ? "En sikkerhetskopi er lagret i nettleseren og sendt til nedlasting."
            : "En sikkerhetskopi er lagret i nettleseren. Last den ned her."
          : saved
            ? downloadStarted
              ? "Elevfilen er lagret i nettleseren og sendt til nedlasting. Gi .kafe-filen til læreren. Du kan laste den ned på nytt her."
              : "Elevfilen er lagret i denne nettleseren. Last ned en kopi som du kan gi til læreren."
            : "Nettleseren kunne ikke beholde en kopi. Kontroller at elevfilen ligger i Nedlastinger, eller last den ned her før du lukker fanen.",
      );
      await refresh();
      if (s.delivery) delivery?.start(s, file, saved);
    },
  };
}
