import { readSessionIndex } from "./kafe-store.js?v=regn4";
import { readConversationCode } from "./kafe-samtalekode.js?v=sky2";
import { readStartCode } from "./kafe-startkode.js?v=sky2";

const compare = (a, b) => a.localeCompare(b, "nb", { numeric: true });

function tableInfo(session, file) {
  const { group, title } = session;
  // The code pair identifies a table. A new countdown adds a separate run ID.
  // Filenames in the class ZIP only indicate the order uploads arrived in.
  const [kind, code] = group.split("/");
  const pair = kind === "samtale" && readConversationCode(code);
  if (pair)
    return {
      key: pair.group,
      number: pair.number,
      classCode: pair.code.slice(0, 4),
      label: "Bord " + pair.number,
    };

  // Older local board files use a board ID and a spoken round code. In some
  // shared local recordings only the title and unique run ID were retained.
  const split = group.lastIndexOf("/");
  const board = group.slice(0, split);
  const local = split > 0 && readStartCode(board, group.slice(split + 1));
  const number =
    Number(
      /\bbord[ -]+0*(10|[1-9])\s*$/i.exec(title)?.[1] ||
        /^Bord-0*(10|[1-9])-opptak-\d+\.kafe$/i.exec(file.name)?.[1],
    ) || null;
  return {
    key: local
      ? board
      : kind === "felles" && number
        ? "lokal/" + number + "/" + title
        : group,
    number,
    classCode: "",
    label: number ? "Bord " + number : title,
  };
}

function prefer(next, old) {
  const a = next.session.people[0],
    b = old.session.people[0];
  return (
    a.blob.size > b.blob.size ||
    (a.blob.size === b.blob.size &&
      (a.end > b.end || (a.end === b.end && b.interrupted && !a.interrupted)))
  );
}

function describeRound([key, byTrack]) {
  const tracks = [...byTrack.values()].sort(
    (a, b) =>
      compare(a.session.people[0].name, b.session.people[0].name) ||
      compare(a.file.name, b.file.name),
  );
  const counts = new Set(
    tracks.map(({ session }) => session.expectedCount).filter(Boolean),
  );
  const { sharedStart } = tracks[0].session;
  return {
    key,
    created:
      sharedStart ?? Math.min(...tracks.map(({ session }) => session.created)),
    tracks,
    expected: counts.size === 1 ? [...counts][0] : null,
    shared: Number.isFinite(sharedStart),
  };
}

// Read each small header independently. The selected files are checked in full
// when opened. A damaged file must not prevent access to the rest of a class.
export async function indexRecordings(files) {
  const byTable = new Map(),
    warnings = [],
    projects = [];
  for (const file of files) {
    if (!/\.(?:kafe|kafeprosjekt)$/i.test(file.name)) continue;
    try {
      const session = await readSessionIndex(file);
      if (/\.kafeprosjekt$/i.test(file.name) && !session.project)
        throw Error("Velg et lagret lærerprosjekt, eller åpne elevopptak med filtypen .kafe.");
      if (!session.people.some((p) => p.blob?.size))
        throw Error("Filen mangler opptak.");
      const item = { file, session };
      if (session.people.length !== 1 || !session.group || session.edit) {
        projects.push(item);
        continue;
      }
      const table = tableInfo(session, file);
      if (!byTable.has(table.key))
        byTable.set(table.key, { ...table, rounds: new Map() });
      const { rounds } = byTable.get(table.key);
      // Keep independent attempts separate even if the names and the visible
      // table number are identical. Never guess a match by arrival time.
      const key = JSON.stringify([session.group, session.sharedStart ?? null]);
      if (!rounds.has(key)) rounds.set(key, new Map());
      const tracks = rounds.get(key);
      const { id } = session.people[0],
        old = tracks.get(id);
      if (old) {
        const keep = prefer(item, old) ? item : old;
        const skip = keep === item ? old : item;
        warnings.push(
          skip.file.name +
            " er en kopi av samme opptak. Bruker " +
            keep.file.name +
            ".",
        );
        tracks.set(id, keep);
      } else tracks.set(id, item);
    } catch (e) {
      warnings.push(file.name + " – " + e.message);
    }
  }
  const tables = [...byTable.values()].sort(
    (a, b) =>
      compare(a.classCode, b.classCode) ||
      compare(a.label, b.label) ||
      compare(a.key, b.key),
  );
  for (const table of tables) {
    table.rounds = [...table.rounds]
      .map(describeRound)
      .sort((a, b) => b.created - a.created || compare(a.key, b.key));
  }
  return { tables, warnings, projects };
}
