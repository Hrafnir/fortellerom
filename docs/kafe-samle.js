import { newSession } from "./kafe-store.js?v=sky2";
import {
  conversationLabel,
  readConversationCode,
} from "./kafe-samtalekode.js?v=sky2";

const byId = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const pupilFile = (s) =>
  s?.people?.length === 1 && s.group && s.people[0].blob?.size;

export function roundLabel(s) {
  if (s.group?.startsWith("samtale/")) {
    const round = readConversationCode(s.group.split("/")[1]);
    if (round) return conversationLabel(round.code);
  }
  const match = /\/([A-Z2-9]{3})([A-Z2-9]{4})$/.exec(s.group || "");
  return match && s.expectedCount ? "Runde " + match[1] + "-" + match[2] : "";
}

export function collectTracks(sessions) {
  if (!sessions.length || sessions.some((s) => !pupilFile(s)))
    throw Error(
      "Velg elevfiler fra samme bord. En ferdig øktfil åpnes med «Åpne øktfil».",
    );
  const [first] = sessions;
  if (sessions.some((s) => s.group !== first.group))
    throw Error(
      "Filene tilhører forskjellige bord eller økter. Velg bare filene fra ett bord.",
    );
  if (new Set(sessions.map((s) => s.people[0].id)).size !== sessions.length)
    throw Error(
      "Det samme elevsporet er valgt to ganger. Velg én kopi av hver elevfil.",
    );
  const markedFiles = sessions.filter((s) =>
    Number.isFinite(s.people[0].syncAt),
  );
  const marked = sessions.length > 1 && markedFiles.length === sessions.length;
  const commonStart =
    Number.isFinite(first.sharedStart) &&
    sessions.every((s) => s.sharedStart === first.sharedStart);
  // Use a marked laptop as the reference clock. Unmarked tracks keep their
  // capture times, while every marked track aligns on the same event.
  const eventClocks = markedFiles
    .map((s) => s.created + s.people[0].syncAt * 1000)
    .sort((a, b) => a - b);
  const anchor = eventClocks[Math.floor((eventClocks.length - 1) / 2)];
  const captureTimes = sessions.map((s) => {
    const p = s.people[0];
    return Number.isFinite(p.syncAt)
      ? anchor - (p.syncAt - p.offset) * 1000
      : s.created + p.offset * 1000;
  });
  const epoch = Math.min(...captureTimes);
  const project = newSession(first.title),
    images = new Map(),
    messages = new Map();
  project.group = first.group;
  project.task = first.task;
  project.created = Math.max(0, epoch);
  for (const [i, s] of sessions.entries()) {
    const [p] = s.people;
    const offset = (captureTimes[i] - epoch) / 1000;
    const shift = (t) => Math.max(0, t + offset - p.offset);
    project.duration = Math.max(project.duration, shift(s.duration));
    for (const img of s.images)
      if (!images.has(img.id)) images.set(img.id, img);
    project.people.push({
      ...p,
      offset: Math.max(0, offset),
      end: shift(p.end),
      ...(p.syncAt != null && { syncAt: shift(p.syncAt) }),
      history: p.history.map((h) => ({ ...h, t: shift(h.t) })),
      drawings: (p.drawings || []).map((d) => ({ ...d, t: shift(d.t) })),
    });
    project.notes.push(...s.notes.map((n) => ({ ...n, t: shift(n.t) })));
    for (const msg of s.messages) {
      const t = shift(msg.t);
      messages.set(Math.round(t * 1000) + "/" + msg.text, { ...msg, t });
    }
  }
  project.messages = [...messages.values()]
    .sort((a, b) => a.t - b.t)
    .slice(0, 250);
  project.images = [...images.values()];
  const unmarked = sessions
    .filter((s) => !Number.isFinite(s.people[0].syncAt))
    .map((s) => s.people[0].name);
  const warnings = [];
  const names = new Map();
  for (const p of project.people) {
    const name = p.name.trim().toLocaleLowerCase("nb");
    names.set(name, (names.get(name) || 0) + 1);
    if (names.get(name) === 2)
      warnings.push(
        "Flere opptak er levert under navnet " +
          p.name +
          ". Sjekk om dette er to elever eller flere forsøk fra samme elev. Begge spor er med.",
      );
  }
  const counts = [
    ...new Set(sessions.map((s) => s.expectedCount).filter(Number.isInteger)),
  ];
  if (counts.length === 1) {
    project.expectedCount = counts[0];
    if (sessions.length !== project.expectedCount)
      warnings.push(
        "Har " +
          sessions.length +
          " av " +
          project.expectedCount +
          " forventede elevspor. Sjekk filene fra bordet.",
      );
  } else if (counts.length > 1)
    warnings.push("Elevfilene oppgir forskjellig antall deltakere i runden.");
  if (unmarked.length && sessions.length > 1 && !commonStart)
    warnings.push(
      "Starttid fra elevmaskinen er brukt for " +
        unmarked.join(", ") +
        ". Kontroller synken hvis klokkene gikk ulikt.",
    );
  for (const p of project.people)
    if (p.interrupted)
      warnings.push(
        "Opptaket til " + p.name + " ble avbrutt. Den lagrede delen er med.",
      );
  return { project, marked, commonStart, warnings };
}

// Decode each input independently so a damaged download cannot hide the
// other tables. The pupil's recording ID survives both download and recovery.
export async function collectFiles(files, decode) {
  const groups = new Map(),
    warnings = [];
  for (const file of files) {
    let s;
    try {
      s = await decode(file);
      if (!pupilFile(s))
        throw Error(
          "Velg en elevfil med ett opptak og en bord-ID. Ferdige økter kan åpnes med «Åpne øktfil».",
        );
    } catch (e) {
      warnings.push(file.name + " – " + e.message);
      continue;
    }
    const p = s.people[0];
    if (!groups.has(s.group)) groups.set(s.group, new Map());
    const tracks = groups.get(s.group),
      previous = tracks.get(p.id);
    if (previous) {
      warnings.push(
        s.title +
          " · " +
          p.name +
          " er valgt flere ganger. Én kopi av sporet er med.",
      );
      if (!betterTrack(p, previous.people[0])) continue;
    }
    tracks.set(p.id, s);
  }
  const tables = [...groups.values()].map((tracks) =>
    makeTable([...tracks.values()]),
  );
  tables.sort(
    (a, b) =>
      a.project.title.localeCompare(b.project.title, "nb", { numeric: true }) ||
      byId(a.project.group, b.project.group),
  );
  return { tables, warnings };
}

function betterTrack(p, old) {
  if (!old) return true;
  const size = (p.blob?.size ?? p.bytes) - (old.blob?.size ?? old.bytes);
  return size !== 0
    ? size > 0
    : p.end > old.end ||
        (p.end === old.end && old.interrupted && !p.interrupted);
}

function makeTable(sessions) {
  sessions.sort(
    (a, b) =>
      a.people[0].name.localeCompare(b.people[0].name, "nb") ||
      byId(a.people[0].id, b.people[0].id),
  );
  return { sessions, ...collectTracks(sessions) };
}

// Keep original timing and events for later arrivals. Video and images are
// stored once in the project; the snapshot holds only metadata and asset IDs.
export function sourceMetadata(sessions) {
  return sessions.map((s) => {
    const { blob, ...person } = s.people[0];
    return {
      title: s.title,
      task: s.task,
      group: s.group,
      created: s.created,
      sharedStart: s.sharedStart,
      expectedCount: s.expectedCount,
      duration: s.duration,
      boardMode: s.boardMode,
      notes: s.notes,
      messages: s.messages,
      imageIds: s.images.map((i) => i.id),
      person: { ...person, bytes: blob.size },
    };
  });
}

export async function addPreviousTracks(table, saved, load) {
  const tracks = new Map(table.sessions.map((s) => [s.people[0].id, s]));
  const previous = saved
    .filter(
      (s) => s.group === table.project.group && s.sourceTracks && !s.manualSync,
    )
    .sort((a, b) => b.sourceTracks.length - a.sourceTracks.length);
  for (const prior of previous) {
    const missing = prior.sourceTracks.filter(({ person }) =>
      betterTrack(person, tracks.get(person.id)?.people[0]),
    );
    if (!missing.length) continue;
    const project = await load(prior.id);
    for (const { person, imageIds, ...s } of missing) {
      const blob = project.people.find((p) => p.id === person.id)?.blob;
      if (!blob?.size)
        throw Error(
          "En tidligere elevfilm mangler. Velg alle elevfilene fra bordet på nytt.",
        );
      const { bytes, ...metadata } = person;
      const images = new Set(imageIds);
      tracks.set(person.id, {
        ...s,
        images: project.images.filter((i) => images.has(i.id)),
        people: [{ ...metadata, blob }],
      });
    }
  }
  return makeTable([...tracks.values()]);
}

export function collectionKey(sessions) {
  return JSON.stringify([
    sessions[0].group,
    ...sessions
      .map((s) => {
        const p = s.people[0];
        return [
          p.id,
          s.created,
          p.offset,
          p.end,
          p.syncAt ?? null,
          p.blob.size,
          !!p.interrupted,
        ];
      })
      .sort((a, b) => byId(a[0], b[0])),
  ]);
}
