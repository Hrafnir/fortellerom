import { directPanel } from "./kafe-direktevisning.js?v=sky2";

const filePrefix = "KAFEKOBLING1\n";
const maxNote = 128 * 1024;
const connectionTimeout = 25_000;

function readNote(text, group, kind) {
  let note;
  try {
    const source = text.trim();
    if (source.length <= maxNote && source.startsWith(filePrefix))
      note = JSON.parse(source.slice(filePrefix.length));
  } catch {
    // All invalid files receive the same actionable message below.
  }
  if (
    !note ||
    note.type !== kind ||
    typeof note.sdp !== "string" ||
    !/^m=application /m.test(note.sdp) ||
    /^m=(?!application )/m.test(note.sdp) ||
    typeof note.pair !== "string" ||
    note.pair.length !== 36
  )
    throw Error(
      kind === "offer"
        ? "Velg en invitasjon fra eleven ved bordet."
        : "Velg svarfilen fra eleven du inviterte.",
    );
  if (note.group !== group)
    throw Error("Koblingen tilhører et annet bord. Sjekk bordkoden.");
  return note;
}

async function gather(pc, description) {
  await pc.setLocalDescription(description);
  if (pc.iceGatheringState !== "complete") {
    await new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        pc.removeEventListener("icegatheringstatechange", check);
        resolve();
      };
      const check = () => {
        if (pc.iceGatheringState === "complete") finish();
      };
      const timer = setTimeout(finish, 5500);
      pc.addEventListener("icegatheringstatechange", check);
      check();
    });
  }
  const sdp = pc.localDescription?.sdp;
  if (!sdp || !/^a=candidate:/m.test(sdp))
    throw Error(
      "Fant ingen lokal nettverksadresse. Sjekk at nettleseren får bruke det lokale nettet, og prøv igjen.",
    );
  return sdp;
}

// The host has up to three direct channels. The common group protocol routes messages
// between guests, exactly as for the automatically connected transport.
export function createManualTransport({
  group,
  container,
  onOpen,
  onLink,
  onDrop,
  onPacket,
  onOffline,
  onStatus,
}) {
  const links = new Map();
  let host,
    panel,
    closed = false;

  function chooseRole(isHost) {
    if (closed) throw Error("Åpne direktekoblingen på nytt.");
    if (!globalThis.RTCPeerConnection)
      throw Error("Nettleseren støtter ikke direktekobling.");
    if (host !== undefined && host !== isHost)
      throw Error("Åpne direktekoblingen på nytt for å bytte rolle.");
    if (host === undefined) {
      host = isHost;
      onOpen(isHost);
    }
  }

  function release(link, reason) {
    if (links.get(link.id) !== link) return;
    links.delete(link.id);
    clearTimeout(link.timer);
    link.queue.length = 0;
    link.pc.close();
    if (closed) return;
    if (link.open) onDrop(link.id);
    if (reason) {
      onStatus(reason, "peer");
      panel?.lost(
        reason,
        host,
        links.size,
        [...links.values()].some((l) => !l.open),
      );
    }
  }
  function watch(link) {
    clearTimeout(link.timer);
    if (!link.open)
      link.timer = setTimeout(
        () =>
          release(
            link,
            "Fikk ikke kontakt. Bruk samme nett og en ny invitasjon. Skolenettet må tillate kontakt mellom elevmaskiner.",
          ),
        connectionTimeout,
      );
  }
  function flush(link) {
    const channel = link.channel;
    try {
      while (
        link.queue.length &&
        channel.readyState === "open" &&
        channel.bufferedAmount < 256 * 1024
      ) {
        channel.send(link.queue[0]);
        link.queue.shift();
      }
    } catch {
      release(
        link,
        "Forbindelsen ble avbrutt under overføringen. Koble til med en ny invitasjon.",
      );
    }
  }
  function attach(link, channel) {
    if (channel.label !== "kafe-gruppe" || link.channel || closed) {
      channel.close();
      return;
    }
    link.channel = channel;
    channel.bufferedAmountLowThreshold = 64 * 1024;
    channel.onbufferedamountlow = () => flush(link);
    channel.onopen = () => {
      if (links.get(link.id) !== link) return;
      clearTimeout(link.timer);
      link.open = true;
      onLink(link.id);
      panel?.connected(host, links.size);
    };
    channel.onmessage = (event) => {
      if (links.get(link.id) !== link || typeof event.data !== "string") return;
      let packet;
      try {
        packet = JSON.parse(event.data);
      } catch {
        return;
      }
      if (packet && typeof packet === "object") onPacket(link.id, packet);
    };
    channel.onclose = channel.onerror = () =>
      release(
        link,
        "En elev mistet forbindelsen. Bruk en ny invitasjon for å koble til igjen.",
      );
  }
  function makeLink(id, pair) {
    const pc = new RTCPeerConnection({ iceServers: [] });
    const link = { id, pair, pc, queue: [], open: false };
    links.set(id, link);
    pc.onconnectionstatechange = () => {
      if (["closed", "failed", "disconnected"].includes(pc.connectionState))
        release(
          link,
          "Direktekoblingen ble brutt. Be om en ny invitasjon ved bordet.",
        );
    };
    return link;
  }
  async function offer() {
    chooseRole(true);
    for (const old of links.values()) if (!old.open) release(old);
    const seat = ["1", "2", "3"].find((id) => !links.get(id)?.open);
    if (!seat) throw Error("Alle fire er allerede tilkoblet.");
    const link = makeLink(seat, crypto.randomUUID());
    try {
      attach(link, link.pc.createDataChannel("kafe-gruppe"));
      const sdp = await gather(link.pc, await link.pc.createOffer());
      return (
        filePrefix +
        JSON.stringify({ group, pair: link.pair, type: "offer", sdp })
      );
    } catch (error) {
      release(link);
      throw error;
    }
  }
  async function answer(text) {
    const note = readNote(text, group, "offer");
    chooseRole(false);
    const previous = links.get("0");
    if (previous?.open) throw Error("Du er allerede koblet til bordet.");
    if (previous) release(previous);
    const link = makeLink("0", note.pair);
    try {
      link.pc.ondatachannel = (event) => attach(link, event.channel);
      await link.pc.setRemoteDescription({ type: "offer", sdp: note.sdp });
      const sdp = await gather(link.pc, await link.pc.createAnswer());
      // The host may need time to receive the answer file via AirDrop or USB.
      return (
        filePrefix +
        JSON.stringify({ group, pair: note.pair, type: "answer", sdp })
      );
    } catch (error) {
      release(link);
      throw error;
    }
  }
  async function accept(text) {
    const note = readNote(text, group, "answer");
    const link = [...links.values()].find((l) => l.pair === note.pair);
    if (
      !host ||
      !link ||
      link.open ||
      link.pc.signalingState !== "have-local-offer"
    )
      throw Error(
        "Dette svaret passer ikke til den åpne invitasjonen. Sjekk at du fikk riktig svarfil.",
      );
    await link.pc.setRemoteDescription({ type: "answer", sdp: note.sdp });
    watch(link);
  }

  const transport = {
    chooseRole,
    resetRole() {
      if ([...links.values()].some((l) => l.open))
        throw Error("Du er allerede koblet sammen med en medelev.");
      for (const link of links.values()) release(link);
      host = undefined;
      onOffline("Velg hvem som skal invitere ved bordet.");
    },
    offer,
    answer,
    accept,
    send(id, packet) {
      const link = links.get(id);
      if (!link?.open) return false;
      link.queue.push(JSON.stringify(packet));
      flush(link);
      return links.get(id) === link;
    },
    close() {
      closed = true;
      for (const link of links.values()) release(link);
      panel?.close();
    },
  };
  if (container) panel = directPanel(container, transport);
  if (!globalThis.RTCPeerConnection)
    queueMicrotask(() => {
      if (!closed)
        onOffline(
          "Nettleseren støtter ikke direktekobling. Åpne siden i en oppdatert nettleser.",
          "unsupported",
        );
    });
  return transport;
}
