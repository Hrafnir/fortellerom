import { encodeCheckedSession, saveMeta } from "./kafe-store.js?v=kd44";
import { readConversationCode } from "./kafe-samtalekode.js?v=sky2";
import { el } from "./view.js";

const $ = (id) => document.getElementById(id);

// Keep the delivery destination in the local copy only. A later attempt must
// be bound to the original class even if the teacher has generated new codes.
export function deliveryTarget(session) {
  const d = session?.delivery;
  const table = readConversationCode(d?.code);
  if (
    !session?.pupilCopy ||
    !table?.cloud ||
    !d.classId ||
    !Number.isFinite(d.expires) ||
    (session.group !== table.group &&
      !session.group?.startsWith(table.group + "/"))
  )
    return null;
  return { classId: d.classId, code: table.code, id: session.id };
}

export async function deliverCopy(session, upload, onProgress, file) {
  const target = deliveryTarget(session);
  if (!target || session.active || !session.people[0]?.blob?.size)
    throw Error("Kontroller elevfilen og gi den til læreren.");
  if (session.delivery.sent) return;
  if (Date.now() >= session.delivery.expires)
    throw Error("Fristen er ute. Gi elevfilen til læreren.");
  // Reuse the exact checked .kafe blob already sent to Downloads. After a
  // reload, rebuild it from the completed, locally stored media and timing.
  const blob = file || (await encodeCheckedSession(session));
  const result = await upload({ ...target, blob, onProgress });
  if (!result?.ok) throw Error("Vi fikk ingen bekreftelse fra læreren.");
  session.delivery.sent = true;
}

export function pupilDelivery(upload) {
  const rows = new Map(),
    busy = new Set();
  let current;
  const canRetry = (s) => !s.delivery.sent && Date.now() < s.delivery.expires;
  function render(id, text, progress) {
    const pending = busy.has(id);
    const row = rows.get(id);
    if (row) {
      row.note.textContent = text;
      row.retry.hidden =
        pending || id === current?.id || !canRetry(row.session);
      row.remove.disabled = pending;
    }
    $("again").disabled = busy.size > 0;
    if (id !== current?.id) return;
    $("submissionStatus").textContent = text;
    $("submissionProgress").hidden = !pending;
    if (progress === undefined)
      $("submissionProgress").removeAttribute("value");
    else $("submissionProgress").value = progress;
    $("retrySubmission").hidden = pending || !canRetry(current);
  }
  async function send(s, { load, saved }, file) {
    if (busy.has(s.id) || s.delivery.sent) return;
    busy.add(s.id);
    render(s.id, "Gjør klar elevfilen. Hold fanen åpen.");
    let message;
    try {
      const copy = await load();
      await deliverCopy(
        copy,
        upload,
        (sent, total) => {
          const percent = Math.min(100, Math.floor((100 * sent) / total));
          render(
            s.id,
            percent === 100
              ? "Kontrollerer innleveringen. Hold fanen åpen."
              : "Leverer til læreren · " + percent + " %. Hold fanen åpen.",
            percent,
          );
        },
        file,
      );
      s.delivery.sent = true;
      const row = rows.get(s.id);
      if (row) row.session.delivery.sent = true;
      // A failed receipt write must never turn a confirmed upload into failure.
      if (saved) await saveMeta(copy).catch(() => {});
      message = "Levert til læreren. Behold den lokale kopien.";
    } catch (error) {
      message =
        "Ingen bekreftet levering. " +
        (error.status === 404
          ? "Innleveringen er stengt. Gi .kafe-filen til læreren."
          : Date.now() >= s.delivery.expires
            ? "Fristen er ute. Gi .kafe-filen til læreren."
            : file?.size > 1024 ** 3
              ? "Filen er større enn 1 GB. Gi .kafe-filen til læreren."
              : "Prøv igjen eller gi .kafe-filen til læreren.");
    } finally {
      busy.delete(s.id);
      render(s.id, message);
    }
  }
  return {
    get pending() {
      return busy.size > 0;
    },
    clearRows() {
      rows.clear();
    },
    leaveReplay() {
      const previous = current;
      current = undefined;
      if (previous && rows.has(previous.id))
        render(previous.id, rows.get(previous.id).note.textContent);
      $("submissionResult").hidden = true;
    },
    addRow(s, controls) {
      if (!deliveryTarget(s) || (s.active && !controls.interrupted)) return;
      const interrupted = s.active || s.people[0]?.interrupted;
      const note = el("p"),
        retry = el("button", "", interrupted ? "Lever avbrutt del" : "Prøv å levere på nytt");
      note.setAttribute("role", "status");
      retry.type = "button";
      retry.onclick = () => send(s, controls);
      controls.details.append(note);
      controls.buttons.prepend(retry);
      rows.set(s.id, { note, retry, remove: controls.remove, session: s });
      render(
        s.id,
        s.delivery.sent
          ? "Levert til læreren."
          : busy.has(s.id)
            ? "Leverer til læreren …"
            : canRetry(s)
              ? interrupted
                ? "Du kan levere det som ble lagret før avbruddet."
                : "Mangler bekreftelse fra læreren. Prøv å levere på nytt."
              : "Fristen er ute. Gi elevfilen til læreren.",
      );
    },
    start(s, file, saved) {
      current = s;
      $("submissionResult").hidden = false;
      const controls = { load: () => s, saved };
      $("retrySubmission").onclick = () => send(s, controls);
      void send(s, controls, file);
    },
  };
}
