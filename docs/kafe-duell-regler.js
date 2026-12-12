// One coordinate per ship. The three transformations are reversible, which
// means both clients can compute the score and check each other's moves.
export const shipNames = ["Luna", "Vega", "Polaris"];
export const encode = (x, y) => (y + 4) * 9 + x + 4;
export const xy = (p) => [(p % 9) - 4, Math.floor(p / 9) - 4];
export const point = (p) => "(" + xy(p).join(", ") + ")";
const integer = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max;
const cell = (p) => integer(p, 80);
export function task(i, target) {
  const [x, y] = xy(target);
  if (i === 0) {
    const start = encode(-x, y);
    return {
      start,
      title: "Speiling",
      clue: "Speil A = " + point(start) + " om y-aksen. Hvor havner skipet?",
      hint: "Behold y. Flytt like langt over på motsatt side av den loddrette aksen.",
      answer: "x skifter fortegn, og y er lik. " + point(start) + " blir " + point(target) + ".",
      talk: "Hvor ville skipet havnet ved speiling om x-aksen?",
    };
  }
  if (i === 1) {
    const dx = (x < 0 ? -1 : 1) * (2 + (Math.abs(y) % 3));
    const dy = (y <= 0 ? -1 : 1) * (1 + (Math.abs(x) % 3));
    const start = encode(x - dx, y - dy);
    const plus = (n) => (n < 0 ? " − " + -n : " + " + n);
    return {
      start,
      title: "Forskyvning",
      clue:
        "Skipet flytter seg fra A = " +
        point(start) +
        " med vektoren (" +
        dx +
        ", " +
        dy +
        "). Hvor er det nå?",
      hint:
        "Fra A går du " +
        Math.abs(dx) +
        " mot " +
        (dx > 0 ? "høyre" : "venstre") +
        " og " +
        Math.abs(dy) +
        (dy > 0 ? " opp." : " ned."),
      answer: "(" + (x - dx) + plus(dx) + ", " + (y - dy) + plus(dy) + ") = " + point(target) + ".",
      talk: "Hvilken vektor fører skipet tilbake til A?",
    };
  }
  const start = encode(y, -x);
  return {
    start,
    title: "Rotasjon",
    clue: "Drei A = " + point(start) + " 90° mot klokka om origo (0, 0). Finn skipet.",
    hint: "Bytt plass på tallene og skift fortegn på det nye første tallet. (x, y) blir (−y, x).",
    answer: "(x, y) blir (−y, x). " + point(start) + " blir " + point(target) + ".",
    talk: "Hva hadde skjedd om du dreide med klokka?",
  };
}
export function canPlace(fleet, index, p) {
  const [x, y] = xy(p);
  if (!cell(p) || (index === 0 && x === 0) || (index === 2 && !x && !y)) return false;
  return fleet.every((placed, j) => {
    if (index === j) return true;
    const [a, b] = xy(placed);
    return Math.max(Math.abs(a - x), Math.abs(b - y)) >= 2;
  });
}
export function fleetAtRandom() {
  const fleet = [];
  for (let i = 0; i < 3; i++) {
    const possible = Array.from({ length: 81 }, (_, p) => p).filter((p) => canPlace(fleet, i, p));
    fleet.push(possible[Math.floor(Math.random() * possible.length)]);
  }
  return fleet;
}
export function fresh(match = 0) {
  return { match, fleet: [], wave: 0, plays: [[], [], []], hint: 0 };
}
export function outcome(me, them, i) {
  const shots = me.plays[i];
  const hit = shots.length > 0 && shots.at(-1) === them.fleet[i];
  const helped = !!(me.hint & (1 << i));
  return {
    hit,
    done: hit || shots.length === 3,
    helped,
    points: hit ? Math.max(1, 4 - shots.length - Number(helped)) : 0,
  };
}
export function score(me, them) {
  return [0, 1, 2].reduce((sum, i) => sum + outcome(me, them, i).points, 0);
}
const list = (a, n, fn) => Array.isArray(a) && a.length === n && a.every(fn);
export function validDuelMessage(m) {
  if (!m || typeof m !== "object" || Array.isArray(m)) return false;
  const retry = Object.hasOwn(m, "retry");
  if (
    Object.keys(m).length !== (retry ? 11 : 10) ||
    (retry && typeof m.retry !== "boolean") ||
    m.v !== 1 ||
    !integer(m.born, Number.MAX_SAFE_INTEGER) ||
    !m.born ||
    !integer(m.n, 1e7) ||
    !m.n ||
    !integer(m.seen, Number.MAX_SAFE_INTEGER) ||
    !integer(m.ack, 1e7) ||
    !integer(m.match, 1e5) ||
    !integer(m.wave, 3) ||
    !integer(m.hint, 7)
  )
    return false;
  if (!Array.isArray(m.fleet) || (m.fleet.length !== 0 && !list(m.fleet, 3, cell))) return false;
  if (!m.fleet.every((p, i) => canPlace(m.fleet, i, p))) return false;
  if (
    !list(
      m.plays,
      3,
      (shots) =>
        Array.isArray(shots) &&
        shots.length <= 3 &&
        shots.every(cell) &&
        new Set(shots).size === shots.length,
    )
  )
    return false;
  if (!m.fleet.length && (m.wave || m.hint || m.plays.some((shots) => shots.length))) return false;
  return m.plays.every(
    (shots, i) =>
      (i >= m.wave || shots.length) && (i <= m.wave || (!shots.length && !(m.hint & (1 << i)))),
  );
}

// Snapshots carry both the local revision and the last acknowledged revision.
// Lost, reordered and duplicated messages never replay a turn or a score.
export function createLink(send, changed) {
  const born = Date.now();
  let mine = fresh(),
    other = fresh(),
    remote = 0,
    n = 1,
    ack = 0,
    received = 0;
  let ended = false,
    pending = false;
  const snapshot = () => ({ v: 1, born, n, seen: remote, ack, retry: false, ...mine });
  function notify() {
    if (pending || ended) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      if (!ended) send(snapshot());
    });
  }
  function restart(match) {
    mine = fresh(match);
    other = fresh(match);
    n++;
  }
  function update(value) {
    mine = value;
    n++;
    if (mine.wave === 3 && other.wave === 3) restart(mine.match + 1);
    notify();
    changed(mine, other);
  }
  function receive(m) {
    if (ended || !validDuelMessage(m) || m.born < remote) return;
    if (remote && m.born !== remote) {
      restart(0);
      ack = received = 0;
    }
    if (m.seen === born) received = Math.max(received, m.ack);
    if (remote === m.born && ack >= m.n) {
      if (m.retry || received < n) notify();
      return;
    }
    if (m.seen && m.seen !== born) {
      notify();
      return;
    }
    if (m.match !== mine.match) {
      if (mine.wave !== 3 || m.match !== mine.match + 1) return;
      restart(m.match);
    }
    if (m.wave > mine.wave + 1) return;
    for (let i = 0; i < 3; i++) {
      if (
        m.plays[i].length &&
        (!mine.fleet.length || i > mine.wave || m.plays[i].slice(0, -1).includes(mine.fleet[i]))
      )
        return;
      if (i < m.wave && !outcome(m, mine, i).done) return;
    }
    if (
      other.fleet.length &&
      (m.fleet.join() !== other.fleet.join() ||
        m.wave < other.wave ||
        (other.hint & m.hint) !== other.hint ||
        other.plays.some((shots, i) => shots.some((p, j) => m.plays[i][j] !== p)))
    )
      return;
    remote = m.born;
    ack = m.n;
    other = { fleet: m.fleet, wave: m.wave, plays: m.plays, hint: m.hint, match: m.match };
    if (mine.wave === 3 && other.wave === 3) restart(mine.match + 1);
    notify();
    changed(mine, other);
  }
  notify();
  return {
    update,
    receive,
    snapshot,
    retry: () => {
      // Explicitly request a second acknowledgement if only the reply was lost.
      if (!ended && received < n) send({ ...snapshot(), retry: true });
    },
    close: () => {
      ended = true;
    },
  };
}
