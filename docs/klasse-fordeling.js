const tableCount = 10;
const tableSize = 3;
const capacity = tableCount * tableSize;

export function emptySeats() {
  return Array.from({ length: capacity }, () => ({ name: "", locked: false }));
}

function cleanNames(rows) {
  const names = rows
    .map((row) => row.trim().replace(/\s+/gu, " "))
    .filter(Boolean);
  if (names.length > capacity)
    throw Error(
      "Det er plass til 30 elever. Fjern noen navn fra klasselisten.",
    );
  const tooLong = names.find((name) => name.length > 60);
  if (tooLong)
    throw Error(
      "Et elevnavn har mer enn 60 tegn. Sjekk raden som begynner med «" +
        tooLong.slice(0, 24) +
        "».",
    );
  return names;
}

export function parseRoster(text) {
  return cleanNames(text.split(/\r\n|[\r\n]/u));
}

function tableTargets(seats, total) {
  const counts = Array(tableCount).fill(0);
  seats.forEach(({ locked }, i) => {
    if (locked) counts[Math.floor(i / tableSize)]++;
  });
  const used = counts.map((n) => n > 0);
  const missing = Math.ceil(total / tableSize) - used.filter(Boolean).length;
  let added = 0;
  for (let i = 0; i < tableCount && added < missing; i++) {
    if (!used[i]) {
      used[i] = true;
      added++;
    }
  }
  // Give each active table a second pupil before assigning anyone a third.
  let remaining = total - counts.reduce((a, b) => a + b, 0);
  for (let level = 1; level <= tableSize && remaining; level++) {
    for (let i = 0; i < tableCount && remaining; i++) {
      if (used[i] && counts[i] < level) {
        counts[i]++;
        remaining--;
      }
    }
  }
  return counts;
}

export function distribute(
  seats,
  names,
  { randomize = true, random = Math.random } = {},
) {
  const pool = cleanNames(names);
  const total = pool.length;
  const result = emptySeats();
  seats.forEach((seat, i) => {
    if (!seat.locked || !seat.name) return;
    const index = pool.indexOf(seat.name.trim().replace(/\s+/gu, " "));
    if (index === -1)
      throw Error(
        "«" +
          seat.name +
          "» er låst på bord " +
          (Math.floor(i / tableSize) + 1) +
          ". Legg navnet tilbake i klasselisten eller lås opp plassen.",
      );
    pool.splice(index, 1);
    result[i] = { ...seat };
  });
  if (randomize) {
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
  }

  const targets = tableTargets(result, total);
  let next = 0;
  for (let table = 0; table < tableCount; table++) {
    const start = table * tableSize;
    const group = result.slice(start, start + tableSize);
    let needed = targets[table] - group.filter((s) => s.locked).length;
    for (const seat of group) {
      if (!seat.locked && needed > 0) {
        seat.name = pool[next++];
        needed--;
      }
    }
  }
  return result;
}

export function swapSeats(seats, from, to) {
  if (
    ![from, to].every((i) => Number.isInteger(i) && i >= 0 && i < seats.length)
  )
    throw Error("Velg en plass ved et av bordene.");
  if (!seats[from].name) throw Error("Velg en elev å flytte.");
  if (seats[from].locked || seats[to].locked)
    throw Error("Plassen er låst. Lås opp før du flytter en elev.");
  const result = seats.map((s) => ({ ...s }));
  [result[from], result[to]] = [result[to], result[from]];
  return result;
}
