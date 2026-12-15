import { sharedSheet } from "./kafe-bakgrunn.js?v=kd43";
import { placementHeader } from "./kafe-kort.js?v=kd34";
import { liveWriter, clearWriting, receiveWriting } from "./kafe-skriving.js?v=kd49";
import { maxMarks, validMark } from "./kafe-ink.js?v=kd49";

// Pull one small window at a time. This also works with the JSON-only manual
// connection and keeps a large picture from filling up the classroom link.
const chunkSize = 12 * 1024,
  windowSize = 8,
  maxImageSize = 8 * 1024 * 1024;
const label = (s, max) =>
  typeof s === "string" && !!s.trim() && s.length <= max;
const position = (n) => Number.isSafeInteger(n) && n >= 0 && n < 2 ** 48;
const validId = (s) => label(s, 80);
// Supabase delivers and verifies these pictures directly for every seat.
// Only slide choices and marks should cross the group's realtime channel.
const teacherImage = (key) => /^oppgave-[a-f0-9]{64}$/.test(key);

export function createGroupBoard({
  id,
  name,
  send,
  broadcast,
  time,
  onImages,
  onSelect,
  onPeers,
}) {
  const assets = new Map(),
    members = new Map(),
    previousLayers = new Map(),
    layer = crypto.randomUUID(),
    hidden = new Set(),
    marks = [];
  const writer = liveWriter(broadcast, () => marks.length);
  let base = [],
    own = [],
    localFiles = new Map(),
    localRevision = 0;
  let closed = false,
    displayed = null,
    following = true,
    localChoice = null;
  // Proposals (seq 0) prefer a pupil's chosen picture over a task default.
  // An explicit choice always takes precedence over a newcomer's proposal.
  let choice = { image: null, seq: 0, rank: 0, author: "" };
  const clock = () => Math.max(0, time() || 0);
  function record(key) {
    if (!assets.has(key))
      assets.set(key, { key, shares: new Map(), providers: new Map() });
    return assets.get(key);
  }
  function visible(a) {
    return a?.item && [...a.shares.values()].some((s) => s.active);
  }
  function displayChoice() {
    const key = following ? choice.image : localChoice;
    let next = null;
    if (key && !hidden.has(key)) {
      const asset = assets.get(key);
      if (visible(asset)) next = key;
      else if (
        !asset?.item &&
        visible(assets.get(displayed)) &&
        !hidden.has(displayed)
      ) {
        // Keep the previous slide while the new picture crosses the network.
        // A temporary blank here would otherwise be saved in the pupil's film.
        next = displayed;
      }
    }
    if (next !== displayed) {
      displayed = next;
      onSelect(next);
    }
  }
  function libraryChanged() {
    onImages([...assets.values()].filter(visible).map((a) => a.item));
    displayChoice();
  }
  function setChoice(next) {
    choice = next;
    displayChoice();
  }
  function select(image) {
    if (
      closed ||
      (image !== null && (!visible(assets.get(image)) || hidden.has(image)))
    )
      return;
    if (!following) {
      localChoice = image;
      displayChoice();
      return;
    }
    setChoice({ image, seq: choice.seq + 1, rank: 1, author: id });
    broadcast({ type: "choice", choice });
  }
  function acceptChoice(c) {
    if (
      !c ||
      !position(c.seq) ||
      ![0, 1].includes(c.rank) ||
      !validId(c.author) ||
      (c.image !== null && !validId(c.image))
    )
      return;
    if (
      c.seq > choice.seq ||
      (c.seq === choice.seq &&
        (c.rank > choice.rank ||
          (c.rank === choice.rank && c.author > choice.author)))
    ) {
      setChoice({ image: c.image, seq: c.seq, rank: c.rank, author: c.author });
    }
  }
  function offer(a, author, share) {
    return {
      type: "file",
      key: a.key,
      author,
      ...share,
      size: a.item?.blob.size || 0,
    };
  }
  function refreshLocal(added) {
    const next = new Map(
      base.map((item) => [item.id, { item, source: "Læreren" }]),
    );
    for (const item of own) next.set(item.id, { item, source: name });
    for (const [key, previous] of localFiles) {
      if (next.has(key)) continue;
      const a = record(key),
        share = {
          title: previous.item.title,
          source: previous.source,
          rev: ++localRevision,
          active: false,
        };
      a.shares.set(id, share);
      if (!teacherImage(key)) broadcast(offer(a, id, share));
    }
    for (const [key, { item, source }] of next) {
      const a = record(key);
      if (
        localFiles.get(key)?.item === item &&
        localFiles.get(key)?.source === source
      )
        continue;
      a.item = {
        id: key,
        blob: item.blob,
        ...(item.placement && {placement:item.placement}),
        ...(item.sheet && {sheet:item.sheet}),
        title: item.title,
        source,
        hidden: hidden.has(key),
      };
      const share = {
        title: item.title,
        source,
        rev: ++localRevision,
        active: true,
      };
      a.shares.set(id, share);
      if (!teacherImage(key)) broadcast(offer(a, id, share));
    }
    localFiles = next;
    libraryChanged();
    if (added && [...members.values()].some((p) => p.live)) select(added.id);
    else if (choice.seq === 0) {
      // Do not broadcast a default blank board to an already active group.
      const first = own[0] || base[0];
      if (first && (choice.author === id || !choice.author)) {
        setChoice({
          image: first.id,
          seq: 0,
          rank: own.length ? 1 : 0,
          author: id,
        });
      }
    }
    if (
      choice.image &&
      !visible(assets.get(choice.image)) &&
      choice.author === id
    )
      select(null);
  }
  function startTransfers(peerId) {
    const member = members.get(peerId);
    if (!member?.live || member.downloading) return;
    for (const a of assets.values()) {
      const size = a.providers.get(peerId);
      if (
        !size ||
        a.item ||
        a.download ||
        ![...a.shares.values()].some((s) => s.active)
      )
        continue;
      member.downloading = a;
      a.download = { peerId, size, offset: 0, chunks: [] };
      send(peerId, { type: "read", key: a.key, offset: 0 });
      return;
    }
  }
  function finishTransfer(a, success) {
    const { peerId, chunks } = a.download,
      member = members.get(peerId);
    a.download = null;
    member.downloading = null;
    if (success && !a.item) {
      const share = [...a.shares.values()].find((s) => s.active);
      if (share) {
        a.item = {
          id: a.key,
          title: share.title,
          source: share.source,
          blob: new Blob(chunks, { type: "image/jpeg" }),
          hidden: hidden.has(a.key),
        };
        // A duplicated placement board still has its original JPEG comment.
        const placement = placementHeader(chunks[0]);
        if (placement) a.item.placement = placement;
        if (/^regne-/.test(a.key)) a.item.sheet = sharedSheet(chunks,a.item.blob.size);
        libraryChanged();
      }
    } else if (!success) a.providers.delete(peerId);
    for (const [key] of members) startTransfers(key);
  }
  async function sendChunks(peerId, a, offset) {
    const member = members.get(peerId),
      blob = a?.item?.blob;
    if (
      !visible(a) ||
      !position(offset) ||
      offset % (chunkSize * windowSize) ||
      offset >= blob.size ||
      blob.size > maxImageSize
    ) {
      if (a) send(peerId, { type: "unavailable", key: a.key });
      return;
    }
    if (member.sending) {
      member.pendingRead = { a, offset };
      return;
    }
    member.sending = true;
    try {
      const bytes = new Uint8Array(
        await blob.slice(offset, offset + chunkSize * windowSize).arrayBuffer(),
      );
      if (closed || !member.live || members.get(peerId) !== member) return;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        const data = btoa(
          String.fromCharCode(...bytes.subarray(i, i + chunkSize)),
        );
        send(peerId, { type: "chunk", key: a.key, offset: offset + i, data });
      }
    } catch {
      if (member.live && !closed)
        send(peerId, { type: "unavailable", key: a.key });
    } finally {
      member.sending = false;
      if (member.pendingRead && !closed && member.live) {
        const pending = member.pendingRead;
        member.pendingRead = null;
        void sendChunks(peerId, pending.a, pending.offset);
      }
    }
  }
  function receiveChunk(peerId, msg, a) {
    const d = a?.download;
    if (!d || d.peerId !== peerId || msg.offset !== d.offset) return;
    const length = Math.min(chunkSize, d.size - d.offset);
    if (
      typeof msg.data !== "string" ||
      msg.data.length !== Math.ceil(length / 3) * 4
    )
      return finishTransfer(a, false);
    let bytes;
    try {
      bytes = Uint8Array.from(atob(msg.data), (c) => c.charCodeAt(0));
    } catch {
      return finishTransfer(a, false);
    }
    if (
      bytes.length !== length ||
      (!d.offset && (bytes[0] !== 255 || bytes[1] !== 216))
    )
      return finishTransfer(a, false);
    d.chunks.push(bytes);
    d.offset += bytes.length;
    if (d.offset === d.size) finishTransfer(a, true);
    else if (d.offset % (chunkSize * windowSize) === 0)
      send(peerId, { type: "read", key: a.key, offset: d.offset });
  }
  function peerLayers() {
    onPeers(
      [...members]
        .filter(([, p]) => p.name)
        .map(([key, p]) => ({ id: key, name: p.name, drawings: p.drawings, writing: p.writing }))
        .concat([...previousLayers.values()]),
    );
  }
  // A page reload keeps the seat, but its editor starts a new undo history.
  // Keep earlier work read-only, out of the returning pupil's new recording.
  function remember(key, author, drawings) {
    if (!validId(key) || key === layer || !label(author, 60) ||
        previousLayers.has(key) || previousLayers.size >= 16) return;
    previousLayers.set(key, { id: "previous/" + key, author, name: author + " (tidligere)", drawings });
  }
  function shareEarlierWork(peerId) {
    function share(key, author, drawings) {
      if (!key) return;
      for (const [index, m] of drawings.entries())
        send(peerId, { type: "earlier", key, author, index, m: { ...m, t: 0 } });
    }
    for (const [key, p] of previousLayers)
      share(key, p.author, p.drawings);
    for (const p of members.values())
      if (!p.live) share(p.layer, p.name, p.drawings);
  }
  function receiveFile(peerId, msg) {
    const { key, author, title, source, rev, active, size } = msg;
    if (
      !validId(key) ||
      teacherImage(key) ||
      !validId(author) ||
      !label(title, 160) ||
      !label(source, 60) ||
      !position(rev) ||
      typeof active !== "boolean" ||
      !position(size) ||
      size > maxImageSize
    )
      return;
    const a = record(key);
    if (active && size) a.providers.set(peerId, size);
    // A returning author is authoritative about their own files. Other
    // classmates can supply a cached copy after that author has left.
    const known = a.shares.get(author);
    if (
      (author !== id || !known) &&
      (author === peerId || !members.get(author)?.live) &&
      (!known || rev > known.rev)
    ) {
      a.shares.set(author, { title, source, rev, active });
      if (a.item) libraryChanged();
    }
    if (
      !active &&
      a.download?.peerId === peerId &&
      ![...a.shares.values()].some((s) => s.active)
    ) {
      finishTransfer(a, false);
    } else startTransfers(peerId);
  }
  function validDrawing(mark) {
    return (
      mark &&
      (mark.image === null || validId(mark.image)) &&
      validMark(mark, [{ id: mark.image }])
    );
  }
  function peerJoined(peerId) {
    if (closed || members.get(peerId)?.live) return;
    const established = [...members.values()].some((p) => p.live && p.name);
    const previous = members.get(peerId);
    members.set(peerId, {
      live: true,
      name: previous?.name,
      layer: previous?.layer,
      drawings: previous?.drawings || [],
    });
    if (choice.seq === 0 && choice.author && established) {
      setChoice({ ...choice, seq: 1 });
      broadcast({ type: "choice", choice });
    }
    send(peerId, { type: "hello", name, layer });
    for (const a of assets.values()) {
      if (teacherImage(a.key)) continue;
      for (const [author, share] of a.shares) {
        if (a.item || !share.active)
          send(peerId, offer(a, author, share));
      }
    }
    if (choice.author) send(peerId, { type: "choice", choice });
    for (const [index, m] of marks.entries())
      send(peerId, { type: "ink", index, m, clock: clock() });
    writer.greet(msg => send(peerId, msg));
  }
  function peerLeft(peerId) {
    const p = members.get(peerId);
    if (!p?.live) return;
    p.live = false;
    if (p.writing) {
      clearWriting(p);
      peerLayers();
    }
    for (const a of assets.values()) a.providers.delete(peerId);
    if (p.downloading) finishTransfer(p.downloading, false);
  }
  return {
    setBaseImages(items) {
      if (teacherImage(choice.image) && base.some((item) => item.id === choice.image) &&
          !items.some((item) => item.id === choice.image)) {
        choice = { ...choice, image: items[0]?.id ?? null };
      }
      base = items;
      refreshLocal();
    },
    setOwnImages(items) {
      const before = new Set(own.map((item) => item.id));
      own = items;
      refreshLocal(items.find((item) => !before.has(item.id)));
    },
    select,
    follow(value) {
      localChoice = displayed;
      following = value;
      displayChoice();
    },
    present() {
      following = true;
      select(displayed);
    },
    setHidden(key, value) {
      const a = assets.get(key);
      if (!a?.item || a.item.hidden === value) return;
      if (value) hidden.add(key);
      else hidden.delete(key);
      a.item.hidden = value;
      libraryChanged();
    },
    writing(entry) {
      if (!closed) writer.change(entry);
    },
    mark(m) {
      if (closed || marks.length >= maxMarks || !validDrawing(m)) return;
      writer.reset();
      const index = marks.push(m) - 1;
      broadcast({ type: "ink", index, m, clock: clock() });
    },
    peerJoined,
    peerLeft,
    receive(peerId, msg) {
      const p = members.get(peerId);
      if (closed || !p?.live || !msg || typeof msg !== "object") return;
      switch (msg.type) {
        case "hello":
          if (label(msg.name, 60)) {
            const next = validId(msg.layer) ? msg.layer : undefined;
            if (p.layer && p.layer !== next && p.drawings.length)
              remember(p.layer, p.name, p.drawings);
            previousLayers.delete(next);
            p.layer = next;
            p.name = msg.name;
            clearWriting(p);
            p.revision = 0;
            p.drawings = [];
            peerLayers();
            if (next) shareEarlierWork(peerId);
          }
          break;
        case "earlier": {
          if (msg.key === layer || !validId(msg.key) || !label(msg.author, 60) ||
              [...members.values()].some(member => member.layer === msg.key) ||
              !position(msg.index) || msg.index >= maxMarks || !validDrawing(msg.m)) return;
          if (!msg.index) remember(msg.key, msg.author, []);
          const old = previousLayers.get(msg.key);
          if (!old || old.drawings.length !== msg.index) return;
          old.drawings.push({ ...msg.m, t: 0 });
          peerLayers();
          break;
        }
        case "file":
          receiveFile(peerId, msg);
          break;
        case "read":
          if (teacherImage(msg.key)) return;
          return sendChunks(peerId, assets.get(msg.key), msg.offset);
        case "chunk":
          receiveChunk(peerId, msg, assets.get(msg.key));
          break;
        case "unavailable": {
          const a = assets.get(msg.key);
          if (a?.download?.peerId === peerId) finishTransfer(a, false);
          break;
        }
        case "choice":
          acceptChoice(msg.choice);
          break;
        case "writing":
          receiveWriting(p, msg, peerLayers);
          break;
        case "ink": {
          const m = msg.m;
          if (
            msg.index !== p.drawings.length ||
            msg.index >= maxMarks ||
            !validDrawing(m) ||
            !Number.isFinite(msg.clock) ||
            msg.clock < m.t
          )
            return;
          const t = Math.max(
            p.drawings.at(-1)?.t ?? -Infinity,
            clock() + m.t - msg.clock,
          );
          clearWriting(p);
          p.drawings.push({ ...m, t });
          peerLayers();
          break;
        }
      }
    },
    close() {
      closed = true;
      writer.reset();
      for (const peer of members.values()) clearWriting(peer);
      members.clear();
      previousLayers.clear();
      assets.clear();
      hidden.clear();
      onPeers([]);
    },
  };
}
