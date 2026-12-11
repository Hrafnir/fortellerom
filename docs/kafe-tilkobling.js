import { readConversationCode } from "./kafe-samtalekode.js?v=sky2";

// A saved local conversation must never masquerade as a teacher's private one.
export function matchingSets(sets, cloud) {
  return [...sets.values()]
    .filter((set) => set.cloud === cloud)
    .sort((a, b) => b.created - a.created);
}

export function pupilLink(base, method, code, cloud = false) {
  const pair = readConversationCode(code);
  if (cloud && code && !pair?.cloud)
    throw Error("Privat innlevering krever samtalekoder fra Supabase.");
  const url = new URL("./test-elev.html", base);
  url.search = cloud || pair?.cloud ? "?sky=1" : "?lokal";
  if (method === "direct") url.searchParams.set("modus", "direkte");
  if (method === "local") url.searchParams.set("modus", "separat");
  if (code) url.hash = "gruppe=" + code;
  return url.href;
}

export const wrongCodes =
  "Disse kodene gjelder lokalt opptak. Be læreren om klassekode og bordkode for privat innlevering i Supabase.";

export function checkRoom(pair, room, privateLink) {
  if (privateLink && !pair?.cloud) throw Error(wrongCodes);
  if (!pair?.cloud && !room) return;
  if (
    !pair?.cloud ||
    room?.code !== pair.code ||
    !room.classId ||
    !room.roomSecret ||
    !Number.isFinite(room.expires) ||
    room.resolution !== pair.resolution
  )
    throw Error("Fikk ikke bekreftet bordet i Supabase. Prøv på nytt.");
}
