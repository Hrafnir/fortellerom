import { newSession } from "./kafe-store.js";

export function collectTracks(sessions) {
  if (
    !sessions.length ||
    sessions.some((s) => s.people.length !== 1 || !s.group || !s.people[0].blob)
  )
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
  const anchors = sessions.map((s) => s.people[0].syncAt);
  const marked = sessions.length > 1 && anchors.every(Number.isFinite);
  const anchor = marked
    ? Math.max(...sessions.map((s, i) => anchors[i] - s.people[0].offset))
    : 0;
  const epoch = Math.min(
    ...sessions.map((s) => s.created + 1000 * s.people[0].offset),
  );
  const project = newSession(first.title),
    images = new Map(),
    messages = new Map();
  project.group = first.group;
  project.task = first.task;
  project.created = epoch;
  for (const s of sessions) {
    const [p] = s.people;
    const offset = marked
      ? anchor - (p.syncAt - p.offset)
      : (s.created - epoch) / 1000 + p.offset;
    const shift = (t) => Math.max(0, t + offset - p.offset);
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
  project.duration = Math.max(...project.people.map((p) => p.end));
  return { project, marked };
}
