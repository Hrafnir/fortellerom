// Match an encrypted live report to the server's file list without
// broadcasting a usable submission ID. No extra database or roster export.
export async function receiptTag(id) {
  const data = new TextEncoder().encode("kd-receipt-v1/" + id);
  const sha = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return [...sha]
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
export function deskSummary(table, live, known, receipt) {
  const waiting = live.filter((p) => p.phase === "waiting");
  const active = live.filter((p) => p.phase === "recording").length;
  const ready = waiting.filter((p) => p.ready).length;
  const reported = new Set(live.map((r) => r.count));
  const count = reported.size === 1 ? live[0].count : table.count || table.names?.length || 3;
  const files = receipt?.tags || [];
  const roster = [...known.values()];
  const matched = new Set(roster.filter((p) => p.tag && files.includes(p.tag)).map((p) => p.tag)).size;
  const unfound = roster.filter((p) => p.tag && !files.includes(p.tag));
  const pending = unfound.filter((p) => p.phase === "stopped" || !live.some((l) => l.id === p.id));
  const missing = receipt ? pending.map((p) => p.name) : [];
  const notReady =
    waiting.length > 0 &&
    reported.size === 1 &&
    waiting.length === live.length &&
    waiting.length < count &&
    ready === waiting.length;
  const taskMiss =
    table.taskRevision && live.some((p) => p.revision !== table.taskRevision && p.phase !== "stopped");
  const failed = receipt?.stalled || pending.some((p) => p.failed);
  const excess = live.length > count || files.length > count || reported.size > 1;
  const base = active
    ? active + " tar opp"
    : waiting.length
      ? ready + " av " + count + " klare"
      : matched
        ? matched + " av " + count + " levert"
        : receipt?.uploading
          ? "Laster opp"
          : files.length
            ? "Se innleveringer"
            : live.length
              ? "Avsluttet"
              : "Venter på elever";
  const issue = failed
    ? "Sjekk opplastingen"
    : excess
      ? "Sjekk antall forsøk"
      : notReady
        ? "Sjekk fravær"
        : taskMiss
          ? "Venter på oppgaven"
          : missing.length && !receipt?.uploading
            ? "Sjekk levering"
            : files.length && files.length < count && !active && !waiting.length && !receipt?.uploading
              ? "Sjekk antallet"
              : "";
  const advice = excess
    ? "Sjekk antallet ved bordet og navnene på opptakene. Flere forsøk kan tilhøre samme elev."
    : failed || issue === "Sjekk levering"
      ? "Be eleven prøve å levere på nytt på samme maskin, eller gi deg den lokale .kafe-filen."
      : notReady
        ? "Er noen borte? Foreslå riktig antall. Én elev bekrefter antallet, så trykker alle «Jeg er klar» på nytt."
        : taskMiss
          ? "Be eleven åpne oppgaven og sjekke tilkoblingen."
          : issue
            ? "Sjekk om alle som deltok har levert. Flere forsøk kan tilhøre samme elev."
            : "";
  return { base, issue, advice, missing };
}
