import { validOrigin } from "./kafe-plan.js?v=kd34";
import { validObject } from "./kafe-objekt.js?v=kd39";
import { rows } from "./kafe-regning.js?v=kd49";
import { validRevision } from "./kafe-fellesregning.js?v=kd49";

// Only the visible board entry travels. In particular, a maths editor's
// suspended draft, selection, calculator input and undo history stay local.
export function writingEntry(value) {
  if (!value || typeof value !== "object") return;
  if (!validOrigin(value)) return;
  const { kind, image, text, color, x, y } = value;
  const origin = {};
  if (value.ox) origin.ox=value.ox;
  if (value.oy) origin.oy=value.oy;
  if (
    !(image === null || (typeof image === "string" && image.trim() && image.length <= 80)) ||
    typeof color !== "string" ||
    !/^#[a-f0-9]{6}$/i.test(color)
  )
    return;
  if (kind === "shape") {
    const shape = { kind, image, x, y, color, ...origin };
    for (const key of [
      "form",
      "angle",
      "object",
      "flip",
      "reverse",
      "w",
      "h",
      "notes",
      "labelBox",
      "square",
      "vertices",
      "regularSide",
      "angleLink",
      "radius",
      "sweep",
      "degrees",
      "card",
    ])
      if (value[key] !== undefined) shape[key] = value[key];
    if (validObject(shape)) return shape;
    return;
  }
  if (typeof text !== "string") return;
  const entry = { kind, image, text, color, x, y, ...origin };
  if (kind === "math") {
    if (
      text.length > 160 ||
      /[\u0000-\u001f\u007f]/.test(text) ||
      !Number.isInteger(x) ||
      x < 0 ||
      x > 1000 ||
      !rows.includes(y)
    )
      return;
    if (value.formula !== undefined) {
      if (typeof value.formula !== "string" || !/^[a-f0-9-]{36}$/.test(value.formula)) return;
      entry.formula = value.formula;
    }
    if (!validRevision(value, true)) return;
    if (value.mathRev !== undefined) {
      entry.mathRev = value.mathRev;
      entry.mathKey = value.mathKey;
      if (value.takenFrom) entry.takenFrom = value.takenFrom;
    }
    if (value.after !== undefined) {
      if (typeof value.after !== "string" || !/^[a-f0-9-]{36}$/.test(value.after) || value.after === value.formula) return;
      entry.after = value.after;
    }
    if (value.squared !== undefined) {
      if (value.squared !== true) return;
      entry.squared = true;
    }
    return entry;
  }
  if (kind !== "text" || text.length > 1200) return;
  const { object, w, h, angle, paper, size, parent } = value;
  Object.assign(entry, { object, w, h, angle, paper, size });
  if (value.fixedSize !== undefined) entry.fixedSize = value.fixedSize;
  if (parent) entry.parent = parent;
  // Deleting the last letter is a valid preview, not a permanent deletion.
  if (validObject({ ...entry, text: text.trim() || "x" })) return entry;
}

// One replaceable preview per seat. Send the first change immediately, then
// the latest value at a bounded rate even during uninterrupted typing.
export function liveWriter(broadcast, index) {
  let entry = null,
    revision = 0,
    last = -Infinity,
    timer;
  function packet() {
    return { type: "writing", index: index(), revision: ++revision, entry };
  }
  function schedule(delay) {
    clearTimeout(timer);
    timer = setTimeout(publish, delay);
    timer.unref?.();
  }
  function publish() {
    last = Date.now();
    broadcast(packet());
    if (entry) schedule(4000);
  }
  function reset() {
    clearTimeout(timer);
    entry = null;
    last = -Infinity;
  }
  return {
    change(next) {
      const value = writingEntry(next) ?? null;
      if (value === entry || JSON.stringify(value) === JSON.stringify(entry)) return;
      if (!value) {
        reset();
        broadcast(packet());
        return;
      }
      entry = value;
      const wait = last + 160 - Date.now();
      if (wait > 0 && wait <= 160) schedule(wait);
      else publish();
    },
    greet(send) {
      if (entry) send(packet());
    },
    reset,
  };
}

export function clearWriting(peer) {
  clearTimeout(peer.expiry);
  peer.writing = null;
}

export function receiveWriting(peer, msg, update) {
  // A delayed preview must never reappear after a commit, a cancellation
  // or a newer preview. The normal ink stream alone advances the index.
  if (
    !peer.name ||
    msg.index !== peer.drawings.length ||
    !Number.isSafeInteger(msg.revision) ||
    msg.revision <= (peer.revision ?? 0)
  )
    return;
  const value = msg.entry === null ? null : writingEntry(msg.entry);
  if (value === undefined) return;
  clearWriting(peer);
  peer.revision = msg.revision;
  peer.writing = value;
  if (value) {
    peer.expiry = setTimeout(() => {
      peer.writing = null;
      update();
    }, 12000);
    peer.expiry.unref?.();
  }
  update();
}
