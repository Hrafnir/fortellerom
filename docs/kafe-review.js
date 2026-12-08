import { clock } from "./project.js";
import { el } from "./view.js";
import {
  imageAt,
  encodeSession,
  saveMeta,
  storeImported,
} from "./kafe-store.js";

const $ = (id) => document.getElementById(id);
export function openReview(s, { persist, status, onExit }) {
  const video = $("playVideo"),
    slider = $("timeline"),
    urls = new Map();
  let person = s.people.find((p) => p.blob) || s.people[0],
    position = 0,
    playing = false,
    origin = 0,
    frame = 0,
    shownImage,
    segment = false,
    noteAnchor = null,
    closed = false;
  const url = (blob) => {
    if (!urls.has(blob)) urls.set(blob, URL.createObjectURL(blob));
    return urls.get(blob);
  };
  const failure = () =>
    status(
      "Lokal lagring mislyktes. Last ned øktfilen for å beholde opptakene og notatene.",
    );
  let storageReady = Promise.resolve(persist).catch(() => false);
  function saveNotes() {
    storageReady = storageReady.then(async (complete) => {
      try {
        if (complete) await saveMeta(s);
        else await storeImported(s);
        return true;
      } catch {
        failure();
        return false;
      }
    });
  }
  function picture() {
    const id = imageAt(person, position);
    if (id === shownImage) return;
    shownImage = id;
    const img = s.images.find((i) => i.id === id),
      container = $("reviewPicture");
    container.replaceChildren();
    if (img) {
      const node = new Image();
      node.src = url(img.blob);
      node.alt = img.title;
      container.append(node);
    } else container.textContent = "Uten oppgavebilde";
  }
  function target() {
    const a = noteAnchor || { person: person.id, t: position };
    $("noteTarget").textContent =
      (s.people.find((p) => p.id === a.person)?.name || "Elev") +
      " · " +
      clock(a.t);
  }
  function syncVideo(force = false) {
    const available =
      !!person.blob && position >= person.offset && position < person.end;
    if (!available) {
      video.hidden = true;
      video.pause();
      segment = false;
      $("trackMessage").textContent = !person.blob
        ? "Mangler opptak fra denne eleven."
        : position < person.offset
          ? "Elevsporet starter ved " + clock(person.offset) + "."
          : "Elevsporet er avsluttet.";
      return;
    }
    video.hidden = false;
    if (video.error) {
      $("trackMessage").textContent =
        "Nettleseren kunne ikke spille av dette elevsporet.";
      return;
    }
    $("trackMessage").textContent = "";
    if (video.readyState < 1) {
      segment = false;
      return;
    }
    const local = position - person.offset;
    if (force || !segment) {
      if (Math.abs(video.currentTime - local) > 0.025)
        video.currentTime = local;
    }
    if (playing && (!segment || force)) {
      const source = video.src;
      video.play().catch((e) => {
        if (closed || video.src !== source || e.name === "AbortError") return;
        pause();
        $("trackMessage").textContent =
          "Avspillingen stoppet. Prøv å spille av igjen.";
      });
    }
    if (!playing) video.pause();
    segment = true;
  }
  function paint() {
    slider.value = position;
    $("time").textContent = clock(position) + " / " + clock(s.duration);
    $("play").textContent = playing ? "Pause" : "Spill av";
    target();
    picture();
  }
  function pause() {
    playing = false;
    cancelAnimationFrame(frame);
    video.pause();
    paint();
  }
  function tick() {
    if (!playing) return;
    // Use the playing media as clock inside a track, and the session clock in gaps.
    if (segment && !video.paused && !video.seeking && !video.ended) {
      position = Math.max(
        person.offset,
        Math.min(person.end, video.currentTime + person.offset),
      );
      origin = performance.now() - position * 1000;
    } else position = Math.min(s.duration, (performance.now() - origin) / 1000);
    if (position >= s.duration) {
      position = s.duration;
      pause();
      return;
    }
    syncVideo();
    paint();
    frame = requestAnimationFrame(tick);
  }
  function seek(t) {
    position = Math.min(s.duration, Math.max(0, t));
    origin = performance.now() - position * 1000;
    syncVideo(true);
    paint();
  }
  function select(p, t = position) {
    video.pause();
    segment = false;
    person = p;
    position = t;
    origin = performance.now() - t * 1000;
    video.removeAttribute("src");
    if (p.blob) video.src = url(p.blob);
    video.load();
    $("trackCaption").textContent =
      p.name +
      " · kamera og mikrofon" +
      (p.interrupted ? " · avbrutt spor" : "");
    for (const b of $("trackList").children)
      b.setAttribute("aria-pressed", String(b.dataset.id === p.id));
    shownImage = undefined;
    syncVideo(true);
    paint();
  }
  function notes() {
    $("notes").replaceChildren(
      ...[...s.notes]
        .sort((a, b) => a.t - b.t)
        .map((n) => {
          const p = s.people.find((p) => p.id === n.person),
            row = el("div", "note-row"),
            jump = el("button", "subtle", clock(n.t) + " · " + p.name);
          jump.onclick = () => select(p, n.t);
          row.append(jump, el("p", "", n.text));
          return row;
        }),
    );
  }
  $("reviewTitle").textContent = s.title;
  $("trackList").replaceChildren(
    ...s.people.map((p) => {
      const b = el("button", "", p.name);
      b.dataset.id = p.id;
      b.onclick = () => select(p);
      return b;
    }),
  );
  slider.max = s.duration;
  slider.oninput = () => seek(Number(slider.value));
  $("note").value = "";
  $("note").oninput = () => {
    if (!$("note").value.trim()) noteAnchor = null;
    else noteAnchor ||= { person: person.id, t: position };
    target();
  };
  $("noteForm").onsubmit = (e) => {
    e.preventDefault();
    const text = $("note").value.trim();
    if (!text) return;
    s.notes.push({
      ...(noteAnchor || { person: person.id, t: position }),
      text,
    });
    noteAnchor = null;
    $("note").value = "";
    notes();
    target();
    saveNotes();
  };
  video.onloadedmetadata = () => {
    if (!closed) {
      syncVideo(true);
      paint();
    }
  };
  video.onended = () => {
    if (playing) {
      position = person.end;
      origin = performance.now() - position * 1000;
      segment = false;
    }
  };
  video.onerror = () => {
    if (!closed && person.blob && video.getAttribute("src"))
      $("trackMessage").textContent =
        "Nettleseren støtter ikke dette opptaket.";
  };
  $("play").onclick = () => {
    if (playing) {
      pause();
      return;
    }
    if (position >= s.duration) seek(0);
    playing = true;
    origin = performance.now() - position * 1000;
    syncVideo(true);
    paint();
    frame = requestAnimationFrame(tick);
  };
  $("saveArchive").onclick = () => {
    try {
      const data = encodeSession(s),
        a = el("a"),
        link = URL.createObjectURL(data);
      a.href = link;
      a.download =
        (s.title.replace(/[\\/:*?"<>|]/g, "-") || "Kafédialog") + ".kafe";
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(link), 60000);
      status("Øktfilen inneholder alle elevspor, bildene og lærernotatene.");
    } catch (e) {
      status(e.message);
    }
  };
  $("exitReview").onclick = async () => {
    if (
      $("note").value.trim() &&
      !confirm("Forlate økten uten å legge til notatet du skriver?")
    )
      return;
    closed = true;
    pause();
    video.onloadedmetadata = video.onended = video.onerror = null;
    video.removeAttribute("src");
    video.load();
    for (const value of urls.values()) URL.revokeObjectURL(value);
    await storageReady;
    onExit();
  };
  notes();
  select(person);
}
