// Each pupil keeps a separate timeline. A revision contains the whole line
// so it can also be replayed when its original author is hidden or absent.
const uuid = value => typeof value === "string" && /^[a-f0-9-]{36}$/.test(value);
export function validRevision(mark, live = false) {
  const { mathRev, mathKey, takenFrom } = mark;
  if (mathRev === undefined && mathKey === undefined && takenFrom === undefined) return true;
  return uuid(mark.formula) && !mark.strike && uuid(mathKey) &&
    Number.isSafeInteger(mathRev) && mathRev >= (live ? 0 : 1) && mathRev <= 1e9 &&
    (takenFrom === undefined || (live ? mathRev === 0 && takenFrom === mathKey : mathRev === 1 && uuid(takenFrom)));
}

export function sameRevision(a, b) {
  return !!a && !!b && a.formula === b.formula && a.mathRev === b.mathRev &&
    a.mathKey === b.mathKey && (a.mathKey !== undefined || a.source === b.source);
}

// Run only after resolving undo, redo and visibility separately for each
// participant. Reconnected layers can have all their timestamps reset to 0.
// A random edit ID breaks ties independently of clock drift and arrival order.
export function sharedMath(marks, previews) {
  const latest = new Map();
  for (const m of marks) {
    if (m.kind !== "math" || !m.formula) continue;
    const old = latest.get(m.formula);
    if (!old || (m.mathRev ?? 1) > (old.mathRev ?? 1) ||
        ((m.mathRev ?? 1) === (old.mathRev ?? 1) && (m.mathKey ?? "") > (old.mathKey ?? "")))
      latest.set(m.formula, m);
  }
  const visible = marks.filter(m => m.kind !== "math" || !m.formula || latest.get(m.formula) === m);
  const live = previews.filter(entry => {
    if (entry.kind !== "math" || !entry.formula) return true;
    const saved = latest.get(entry.formula);
    if (entry.mathRev === 0) return !saved;
    if (entry.mathRev === undefined) return !saved?.mathRev;
    return sameRevision(saved, entry);
  });
  return { visible, live, latest };
}
