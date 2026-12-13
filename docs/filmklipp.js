import { clock } from "./project.js";
import { el, icon } from "./view.js";

const range = ({ start, end }) => ({ start, end });
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const minClip = 0.1;
export const usableClip = r => r.end - r.start >= minClip - 1e-8;

// Clips are in playback order. Never splice or sort the source recording.
// A single trim also works in legacy projects without an explicit clip list.
export function filmRanges(edit) {
  return edit.clips.length ? edit.clips.map(range) : [range(edit)];
}

export function clipTime(t) {
  const tenths = Math.round(t * 10);
  return clock(tenths / 10) + "," + (tenths % 10);
}
export function parseClipTime(value) {
  const parts = value.trim().replace(",", ".").match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  if (!parts || (parts[1] && +parts[2] >= 60)) return NaN;
  return Number(parts[1] || 0) * 60 + Number(parts[2]);
}

export function splitClip(edit, t, selected = -1) {
  const clips = filmRanges(edit);
  const i = selected < 0 ? clips.findIndex(c => t > c.start && t < c.end) : selected;
  const c = clips[i];
  if (!c || !usableClip({ start: c.start, end: t }) || !usableClip({ start: t, end: c.end }))
    throw Error("Flytt avspilleren inn i klippet før du deler det.");
  clips.splice(i, 1, { start: c.start, end: t }, { start: t, end: c.end });
  return clips;
}

// The selection marks what to remove. Without a list, subtract it from
// the entire recording. A selected clip limits the operation to that copy.
export function exciseClip(edit, duration, selected = -1) {
  const clips = edit.clips.length ? filmRanges(edit) : [{ start: 0, end: duration }];
  let changed = false;
  const kept = clips.flatMap((c, i) => {
    if ((selected >= 0 && i !== selected) || c.start >= edit.end || c.end <= edit.start) return [c];
    changed = true;
    const parts = [];
    if (c.start < edit.start) parts.push({ start: c.start, end: edit.start });
    if (c.end > edit.end) parts.push({ start: edit.end, end: c.end });
    return parts;
  });
  if (!changed || !usableClip(edit)) throw Error("Marker et område i filmen som du vil klippe bort.");
  if (!kept.length) throw Error("Velg et kortere område. Noe av filmen må stå igjen.");
  if (!kept.every(usableClip)) throw Error("Flytt grensen slik at hvert klipp blir minst 0,1 sekund.");
  return kept;
}

// Snapshot only the clip fields: camera edits, sound levels and notes must
// survive an undo. Each drag, regardless of its length, adds one entry.
export function clipHistory(edit) {
  const undo = [], redo = [];
  const snapshot = () => ({ ...range(edit), clips: edit.clips.map(range) });
  function change(next) {
    const before = snapshot();
    undo.push(before);
    if (undo.length > 60) undo.shift();
    redo.length = 0;
    Object.assign(edit, next);
  }
  function restore(from, to) {
    if (!from.length) return;
    to.push(snapshot());
    Object.assign(edit, from.pop());
  }
  return {
    change, undo: () => restore(undo, redo), redo: () => restore(redo, undo),
    canUndo: () => !!undo.length, canRedo: () => !!redo.length,
    clear() { undo.length = redo.length = 0; },
  };
}

export function filmklipp(root, { edit, duration, getTime, seek, pause, save, preview, status }) {
  root.classList.add("filmklipp");
  root.innerHTML = `
    <div class="fk-head">
      <strong>Opptak</strong>
      <span class="fk-time"></span>
      <button type="button" class="fk-undo" title="Angre klipping" aria-label="Angre klipping"></button>
      <button type="button" class="fk-redo" title="Gjør om klipping" aria-label="Gjør om klipping"></button>
      <button type="button" class="fk-reset" title="Fjern alle klippvalg og bruk hele opptaket">Nullstill</button>
    </div>
    <div class="fk-rail">
      <div class="fk-band"></div>
      <input type="range" class="fk-seek" min="0" step="any" aria-label="Spol i opptaket">
      <button type="button" role="slider" class="fk-handle fk-start" aria-label="Start på markering"></button>
      <button type="button" role="slider" class="fk-handle fk-end" aria-label="Slutt på markering"></button>
      <div class="fk-playhead"></div>
    </div>
    <div class="fk-tools">
      <div class="fk-fields">
        <button type="button" class="fk-mark-start" title="Sett start ved avspilleren">Start her</button>
        <input type="text" class="fk-start-time" aria-label="Starttid i minutter og sekunder" spellcheck="false" title="Skriv sekunder eller minutter og sekunder">
        <span aria-hidden="true">–</span>
        <input type="text" class="fk-end-time" aria-label="Sluttid i minutter og sekunder" spellcheck="false" title="Skriv sekunder eller minutter og sekunder">
        <button type="button" class="fk-mark-end" title="Sett slutt ved avspilleren">Slutt her</button>
      </div>
      <div class="fk-actions">
        <button type="button" class="fk-split" title="Del klippet der avspilleren står">
          <svg class="ico" aria-hidden="true" viewBox="0 0 24 24"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="m8 8 12 12M8 16 20 4"/></svg>Del her
        </button>
        <button type="button" class="fk-cut">Klipp bort</button>
        <button type="button" class="fk-add"></button>
        <button type="button" class="fk-cancel" hidden>Avbryt</button>
      </div>
    </div>
    <p class="fk-hint" role="status"></p>
    <div class="fk-film">
      <strong>Film</strong>
      <span class="fk-total"></span>
      <button type="button" class="fk-preview"></button>
    </div>
    <ol class="fk-list" aria-label="Klipp i avspillingsrekkefølge"></ol>`;
  const find = name => root.querySelector(".fk-" + name);
  const list = find("list"), rail = find("rail"), slider = find("seek"), time = find("time");
  const history = clipHistory(edit);
  const whole = { start: 0, end: duration };
  const pct = t => (duration ? 100 * t / duration : 0) + "%";
  const sides = ["start", "end"];
  const here = () => clamp(getTime(), 0, duration);
  let selected = -1, drag = null;
  const hint = find("hint");
  function error(message) {
    hint.textContent = message;
    hint.classList.add("fk-error");
    status?.(message);
  }
  function update(t) {
    const playhead = clamp(t, 0, duration);
    const value = clipTime(playhead) + " / " + clipTime(duration);
    if (time.textContent !== value) {
      time.textContent = value;
      slider.setAttribute("aria-valuetext", value);
    }
    slider.value = playhead;
    rail.style.setProperty("--fk-playhead", pct(playhead));
  }
  function setPreview(active) {
    const button = find("preview");
    button.replaceChildren(icon(active ? "pause" : "play"), active ? "Stopp visning" : "Forhåndsvis film");
    button.setAttribute("aria-pressed", String(active));
  }
  function showRange(r) {
    rail.style.setProperty("--fk-start", pct(r.start));
    rail.style.setProperty("--fk-end", pct(r.end));
    for (const side of sides) {
      const field = find(side + "-time"), handle = find(side);
      field.value = clipTime(r[side]);
      handle.setAttribute("aria-valuemin", side === "start" ? 0 : Math.min(duration, r.start + minClip));
      handle.setAttribute("aria-valuemax", side === "end" ? duration : Math.max(0, r.end - minClip));
      handle.setAttribute("aria-valuenow", r[side]);
      handle.setAttribute("aria-valuetext", field.value);
    }
    const length = edit.clips.length ? edit.clips.reduce((sum, c) => sum + c.end - c.start, 0) : r.end - r.start;
    find("total").textContent = clipTime(length) + (edit.clips.length ? " · " + edit.clips.length + " klipp" : "");
  }
  function render() {
    showRange(edit);
    find("undo").disabled = !history.canUndo();
    find("redo").disabled = !history.canRedo();
    find("reset").disabled = !edit.clips.length && edit.start === 0 && edit.end === duration;
    find("cancel").hidden = selected < 0;
    find("add").replaceChildren(icon(selected < 0 ? "plus" : "check"), selected < 0 ? "Legg til klipp" : "Bruk endring");
    find("cut").title = selected >= 0 ? "Fjern markeringen fra klipp " + (selected + 1)
      : edit.clips.length ? "Fjern markeringen fra alle klipp" : "Behold alt utenfor markeringen";
    hint.classList.remove("fk-error");
    hint.textContent = selected >= 0 ? "Endrer klipp " + (selected + 1) + ". Velg «Bruk endring» for å oppdatere filmen."
      : edit.clips.length ? "Bare klippene i listen blir med. Velg et klipp for å endre det."
      : "Dra i håndtakene for å velge utdrag. Legg til klipp for å kombinere flere.";
    list.replaceChildren(...edit.clips.map((c, i) => {
      const li = el("li");
      const jump = el("button", "fk-jump");
      jump.type = "button";
      jump.setAttribute("aria-pressed", String(i === selected));
      jump.title = "Gå til og endre klipp " + (i + 1);
      const strip = el("span", "fk-strip");
      strip.style.setProperty("--from", pct(c.start));
      strip.style.setProperty("--to", pct(c.end));
      jump.append(el("span", "fk-number", String(i + 1)), clipTime(c.start) + " – " + clipTime(c.end),
        strip, el("span", "fk-length", clipTime(c.end - c.start)));
      jump.onclick = () => {
        change(range(c), i);
        seek(c.start);
        focusRow(i);
      };
      li.append(jump);
      function button(symbol, text, action, disabled) {
        const b = el("button");
        b.type = "button";
        b.title = text;
        b.setAttribute("aria-label", text);
        b.append(icon(symbol));
        b.disabled = !!disabled;
        b.onclick = action;
        li.append(b);
      }
      button("up", "Flytt klipp " + (i + 1) + " opp", () => move(i, -1), !i);
      button("down", "Flytt klipp " + (i + 1) + " ned", () => move(i, 1), i === edit.clips.length - 1);
      button("trash", "Fjern klipp " + (i + 1), () => {
        const clips = edit.clips.filter((_, k) => k !== i);
        change({ ...whole, clips });
        focusRow(Math.min(i, clips.length - 1));
      });
      return li;
    }));
  }
  function focusRow(i) {
    list.children[i]?.querySelector("button").focus({ preventScroll: true });
  }
  function move(i, step) {
    const clips = filmRanges(edit);
    const target = i + step;
    [clips[i], clips[target]] = [clips[target], clips[i]];
    change({ clips });
    focusRow(target);
  }
  function change(next, selection = -1) {
    pause();
    selected = selection;
    history.change(next);
    render();
    save();
  }
  function travel(direction) {
    pause();
    selected = -1;
    history[direction]();
    render();
    save();
  }
  find("undo").append(icon("reset"));
  find("redo").append(icon("reset"));
  find("undo").onclick = () => travel("undo");
  find("redo").onclick = () => travel("redo");
  find("reset").onclick = () => change({ ...whole, clips: [] });
  find("cancel").onclick = () => change(whole);
  find("add").onclick = () => {
    if (!usableClip(edit)) return error("Velg et utdrag på minst 0,1 sekund.");
    const clips = edit.clips.map(range);
    if (selected === -1) clips.push(range(edit));
    else clips[selected] = range(edit);
    change({ ...whole, clips });
  };
  find("split").onclick = () => {
    try {
      change({ ...whole, clips: splitClip(edit, here(), selected) });
    } catch (e) { error(e.message); }
  };
  find("cut").onclick = () => {
    try {
      change({ ...whole, clips: exciseClip(edit, duration, selected) });
    } catch (e) { error(e.message); }
  };
  find("preview").onclick = () => {
    if (!filmRanges(edit).every(usableClip)) return error("Velg et lengre utdrag for å se filmen.");
    preview();
  };

  slider.max = duration;
  slider.oninput = () => { const t = Number(slider.value); pause(); seek(t); };
  for (const side of sides) {
    const field = find(side + "-time"), handle = find(side), start = side === "start";
    const restrict = t => start ? clamp(t, 0, Math.max(0, edit.end - minClip))
      : clamp(t, Math.min(edit.start + minClip, duration), duration);
    const set = t => {
      if (!Number.isFinite(t) || t < 0 || t > duration + 0.05) {
        field.value = clipTime(edit[side]);
        return error("Bruk minutter og sekunder, for eksempel 1:05,2, innenfor opptaket.");
      }
      const value = restrict(t);
      if (value !== edit[side]) change({ [side]: value }, selected);
      field.value = clipTime(value);
      seek(value);
    };
    field.onchange = () => set(parseClipTime(field.value));
    field.onkeydown = e => {
      if (e.key === "Enter") { e.preventDefault(); field.blur(); }
      if (e.key === "Escape") { field.value = clipTime(edit[side]); field.blur(); }
    };
    find("mark-" + side).onclick = () => {
      const t = here();
      if (start && t > edit.end - minClip) {
        change({ start: Math.min(t, Math.max(0, duration - minClip)), end: duration }, selected);
      } else if (!start && t < edit.start + minClip) {
        change({ start: 0, end: Math.min(duration, Math.max(minClip, t)) }, selected);
      } else change({ [side]: t }, selected);
    };
    handle.onkeydown = e => {
      const step = e.shiftKey ? 1 : 0.1;
      const values = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step,
        Home: -duration, End: duration };
      if (!Object.hasOwn(values, e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      set(restrict(edit[side] + values[e.key]));
    };
    handle.onpointerdown = e => {
      if (e.button !== 0 || drag) return;
      pause();
      handle.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, x: e.clientX, value: edit[side], width: rail.getBoundingClientRect().width };
    };
    handle.onpointermove = e => {
      if (drag?.id !== e.pointerId) return;
      const t = edit[side] + (e.clientX - drag.x) * duration / drag.width;
      drag.value = restrict(t <= 0 || t >= duration ? t : Math.round(t * 10) / 10);
      showRange({ ...range(edit), [side]: drag.value });
      seek(drag.value);
    };
    handle.onpointerup = e => {
      if (drag?.id !== e.pointerId) return;
      const { value } = drag;
      drag = null;
      set(value);
    };
    handle.onlostpointercapture = e => {
      if (drag?.id !== e.pointerId) return;
      drag = null;
      showRange(edit);
    };
  }
  render();
  update(here());
  setPreview(false);
  return {
    update, setPreview,
    resetHistory() { selected = -1; history.clear(); render(); },
  };
}
