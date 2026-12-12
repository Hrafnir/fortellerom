import { createDuelPair } from "./kafe-duellrom.js?v=kd34";
import { mountDuel } from "./kafe-duell.js?v=kd34";
import { createGroupRoom } from "./kafe-grupperom.js?v=sky3";
import { createManualTransport } from "./kafe-direkte.js?v=sky2";
import { createCloudTransport } from "./kafe-skyrom.js?v=kd30";
import { claimHost, PUBLIC_KEY, REALTIME_URL } from "./kafe-sky.js?v=sky3";
import { createGroupBoard } from "./kafe-gruppetavle.js?v=kd34";
import { takeSeat } from "./kafe-bordplass.js?v=sky3";
import {
  conversationLabel,
  readConversationCode,
} from "./kafe-samtalekode.js?v=sky2";
import { checkRoom } from "./kafe-tilkobling.js";
import { el } from "./view.js";

const $ = (id) => document.getElementById(id);

// Keep the live game mounted while the pupil switches to the worksheet or
// the room reconnects. Only a teacher assignment can turn on the lobby.
function duelLobby(self, send) {
  const box = el("section", "duel-lobby"),
    header = el("div", "actions"),
    status = el("span"),
    buttons = el("div", "actions"),
    arena = el("div");
  status.setAttribute("role", "status");
  header.append(el("strong", "", "Koordinatduellen"), status, buttons);
  box.append(header, arena);
  box.hidden = true;
  $("prompt").after(box);
  let game;
  function action(text, run, primary = false) {
    const b = el("button", primary ? "primary" : "", text);
    b.type = "button";
    b.onclick = run;
    buttons.append(b);
    return b;
  }
  const pair = createDuelPair({
    id: self.id, send,
    onMove: data => game?.receive(data),
    onChange({ enabled, others, note, current, online }) {
      box.hidden = !enabled;
      buttons.replaceChildren();
      if (current?.phase !== "playing") {
        game?.destroy();
        game = undefined;
        arena.hidden = true;
      }
      if (!enabled) return;
      if (!current) {
        status.textContent = note || (others.length ? "Velg en motspiller." : "Venter på en annen elev ved bordet.");
        for (const p of others) action("Inviter " + p.name, () => pair.challenge(p.id), true);
      } else if (current.phase === "offered") {
        status.textContent = current.peer.name + " inviterer deg til å spille.";
        action("Godta", pair.accept, true);
        action("Avslå", pair.leave);
      } else if (current.phase === "sent") {
        status.textContent = "Venter på svar fra " + current.peer.name + " …";
        action("Avbryt", pair.leave);
      } else {
        status.textContent = online ? "Mot " + current.peer.name : "På pause. Venter på kontakt med " + current.peer.name + " …";
        arena.inert = !online;
        if (!game) {
          arena.hidden = false;
          game = mountDuel(arena, { self, opponent: current.peer, send: pair.move });
        }
        const toggle = action(arena.hidden ? "Vis spillet" : "Skjul spillet", () => {
          arena.hidden = !arena.hidden;
          toggle.textContent = arena.hidden ? "Vis spillet" : "Skjul spillet";
          toggle.setAttribute("aria-expanded", String(!arena.hidden));
        });
        toggle.setAttribute("aria-expanded", String(!arena.hidden));
        action("Forlat duellen", pair.leave);
      }
    },
  });
  return {
    allow: images => pair.allow(images.some(i => i.duel === true)),
    roster: pair.roster,
    receive: pair.receive,
    close() {
      pair.allow(false);
      box.remove();
    },
  };
}

export function openGroupDesk({
  group,
  code,
  name,
  count,
  method,
  cloudRoom,
  privateLink = false,
  baseImages,
  ownImages,
  time,
  onImages,
  onSelect,
  onPeers,
  onStart,
  onSeparate,
  canStart,
  getStatus,
  prepare,
}) {
  $("workspace").before($("groupDeskTemplate").content.cloneNode(true));
  if (code) {
    $("lobbyCode").textContent = group.startsWith("samtale/")
      ? conversationLabel(code)
      : "Oppgavekode " + code;
    $("lobbyCode").hidden = false;
  }
  let seat,
    id,
    board,
    duel,
    room,
    closed = false,
    state,
    waitTimer,
    offeredHelp = false,
    generation = 0,
    startEvent;
  const retry = el("button", "", "Prøv igjen");
  retry.type = "button";
  retry.hidden = true;
  $("groupConnection").after(retry);

  const confirmSize = el("button", "primary");
  confirmSize.id = "confirmGroupSize";
  confirmSize.type = "button";
  confirmSize.hidden = true;
  $("practiceStart").before(confirmSize);
  const canResize = n => state?.connected && state.phase === "waiting" &&
    state.count > n && state.members.length === n && !closed;
  function offerSize(n) {
    if (!canResize(n)) return;
    confirmSize.textContent = "Er alle her? Bekreft " + n + (n === 1 ? " elev" : " elever");
    confirmSize.hidden = false;
    confirmSize.onclick = () => {
      confirmSize.hidden = true;
      if (canResize(n)) room.setCount(n);
    };
  }

  async function join() {
    retry.hidden = true;
    $("groupSize").disabled = true;
    $("networkHelp").hidden = true;
    $("groupConnection").textContent = "Kobler til bordet …";
    updateStart();
    let place;
    try {
      place = await takeSeat(group, cloudRoom?.roomSecret);
    } catch {
      if (closed) return;
      $("groupConnection").textContent =
        "Kunne ikke åpne plassen din ved bordet. Prøv igjen i en oppdatert nettleser.";
      retry.hidden = false;
      return;
    }
    if (closed) return place?.release();
    if (!place) {
      $("groupConnection").textContent =
        "Dette bordet er allerede åpent i en annen fane. Fortsett der, eller lukk den andre fanen og prøv igjen her.";
      retry.hidden = false;
      return;
    }
    seat = place;
    id = place.id;
    duel = duelLobby({ id, name }, (to, data) => room?.send(to, data));
    duel.allow(baseImages);
    board = createGroupBoard({
      id,
      name,
      time,
      send: (to, data) => room?.send(to, data),
      broadcast: (data) => room?.broadcast(data),
      onImages,
      onSelect,
      onPeers,
    });
    board.setBaseImages(baseImages);
    board.setOwnImages(ownImages);
    connect();
  }

  function ready() {
    return state?.members.find((pupil) => pupil.id === id)?.ready === true;
  }
  function updateStart() {
    if (startEvent) {
      $("practiceStart").textContent = "Start mitt opptak på nytt";
      $("practiceStart").disabled = !canStart();
      return;
    }
    if(canStart()&&state?.phase==="waiting"){
      $("pupilState").textContent=ready()?"Du er klar":"Kamera på";
      const others=state.members.filter(p=>!p.ready&&p.id!==id).map(p=>p.name);
      $("uploadState").textContent=ready()
        ? "Du er klar. "+(others.length?"Venter på "+others.join(", ")+".":state.members.length<state.count?"Venter på resten av gruppen.":"Venter på felles start.")
        : "Sjekk mikrofonen og trykk «Jeg er klar». Når alle er klare, teller vi ned fra fem.";
    }
    $("practiceStart").textContent = ready()
      ? "Jeg er ikke klar likevel"
      : "Jeg er klar";
    $("practiceStart").disabled =
      !state?.connected || state.phase === "started" || !canStart();
  }
  function offerHelp() {
    clearTimeout(waitTimer);
    waitTimer = undefined;
    offeredHelp = true;
    $("networkHelp").open = true;
  }
  function updateHelp(next) {
    if (
      next.phase !== "waiting" ||
      (next.connected && next.members.length === next.count)
    ) {
      clearTimeout(waitTimer);
      waitTimer = undefined;
      if (offeredHelp && !$("networkHelp").contains(document.activeElement))
        $("networkHelp").open = false;
      offeredHelp = false;
    } else if (!offeredHelp) {
      if (next.connectionIssue) offerHelp();
      else if (method === "auto" && waitTimer === undefined)
        waitTimer = setTimeout(offerHelp, 15000);
    }
  }
  function render(next) {
    if (!next.connected || next.phase !== "waiting" || next.members.length !== state?.members.length ||
        next.count !== state?.count) confirmSize.hidden = true;
    state = next;
    const { members, count, phase, connected } = next;
    duel.roster(connected ? members : []);
    retry.hidden =
      connected || phase !== "waiting" || next.connectionIssue !== "room";
    $("groupConnection").textContent = next.status;
    $("groupPresence").textContent =
      members.length > 1
        ? members.length +
          " av " +
          count +
          " elever har kontakt med hverandre." +
          (phase === "waiting" && members.length < count
            ? " Hvis alle er her, velg riktig antall elever ved bordet."
            : "")
        : count === 1
          ? "Du er alene ved dette bordet. Antall elever er satt til 1."
          : "Bare du vises ved bordet (1 av " +
            count +
            "). Venter på kontakt med medelevene.";
    $("groupMembers").replaceChildren(
      ...members.map((pupil) =>
        el(
          "li",
          pupil.ready ? "ready" : "",
          pupil.name +
            (pupil.id === id ? " (deg)" : "") +
            (pupil.ready ? " · klar" : ""),
        ),
      ),
    );
    $("groupSize").value = String(count);
    $("groupSize").disabled = phase === "started";
    for (const option of $("groupSize").options)
      option.disabled = Number(option.value) < members.length;
    $("groupReadiness").textContent =
      phase === "started"
        ? "Felles start gjennomført."
        : connected
          ? members.filter((p) => p.ready).length +
            " av " +
            count +
            " er klare." + (ready() && members.some(m => !m.ready) ? " Venter på " + members.filter(m => !m.ready).map(m => m.name).join(", ") + "." : "")
          : "";
    $("networkHelp").hidden = phase === "started";
    updateHelp(next);
    updateStart();
  }
  function connect() {
    const current = ++generation;
    retry.hidden = true;
    clearTimeout(waitTimer);
    waitTimer = undefined;
    offeredHelp = false;
    for (const member of state?.members || [])
      if (member.id !== id) board.peerLeft(member.id);
    duel.roster([]);
    room?.close();
    room = state = null;
    const direct = method === "direct";
    const pair = readConversationCode(code);
    try {
      checkRoom(pair, cloudRoom, privateLink);
    } catch (error) {
      $("groupConnection").textContent = error.message;
      $("practiceStart").disabled = true;
      $("groupSize").disabled = true;
      $("networkHelp").hidden = true;
      return;
    }
    $("roomRoute").textContent = direct
      ? "Direkte på samme nett"
      : cloudRoom
        ? "Felles tavle · privat innlevering"
        : "Felles tavle · lokalt opptak";
    $("directConnection").replaceChildren();
    $("groupCountdown").hidden = true;
    $("networkHelp").open = false;
    $("connectionReport").hidden = true;
    $("switchHelp").textContent = direct
      ? "Velg automatisk tilkobling på alle maskinene for å finne hverandre med kodene."
      : (code
          ? "Sjekk at alle ved bordet ser de samme kodene."
          : "Sjekk at alle har åpnet samme bordfil.") +
        " Med direkte tilkobling inviterer én elev de andre på lokalnettet.";
    $("switchConnection").textContent = direct
      ? "Koble automatisk"
      : "Koble direkte på samme nett";
    room = createGroupRoom({
      group,
      id,
      name,
      count,
      ...(!direct &&
        cloudRoom && {
          transport: (callbacks) =>
            createCloudTransport(callbacks, {
              cloudRoom,
              claimHost,
              suggestCount: n => { if (generation === current) offerSize(n); },
              getStatus: () => ({ ready: ready(), count: state?.count || count, ...getStatus?.() }),
              realtimeUrl: REALTIME_URL,
              publicKey: PUBLIC_KEY,
            }),
        }),
      ...(direct && {
        transport: (callbacks) =>
          createManualTransport({
            ...callbacks,
            container: $("directConnection"),
          }),
      }),
      onState(next) {
        if (current === generation) render(next);
      },
      onMessage(peer, message) {
        if (current !== generation) return;
        if (message?.type === "duel") duel.receive(peer, message);
        else board.receive(peer, message);
      },
      onPeer(peer, joined) {
        if (current === generation) {
          if (joined) board.peerJoined(peer);
          else board.peerLeft(peer);
        }
      },
      onCountdown(seconds) {
        if (current !== generation) return;
        $("groupCountdown").hidden = seconds == null;
        $("groupCountdown").textContent =
          seconds == null
            ? ""
            : seconds
              ? "Opptaket starter om " + seconds
              : "Starter opptaket …";
      },
      onStart(start) {
        if (current === generation && !startEvent) {
          startEvent = { ...start, due: performance.now() - start.lateMs };
          $("groupCountdown").hidden = true;
          $("directConnection").hidden = true;
          onStart(startEvent);
        }
      },
    });
    updateStart();
  }
  $("groupSize").onchange = () => room.setCount(Number($("groupSize").value));
  $("switchConnection").onclick = () => {
    if (startEvent) return;
    count = state?.count || count;
    method = method === "direct" ? "auto" : "direct";
    connect();
  };
  $("separateRecording").onclick = () => {
    if (!startEvent && state?.phase !== "started")
      onSeparate(state?.count || count);
  };
  $("copyConnection").onclick = async () => {
    if (!state) return;
    const report = [
      "Kafédialog · " + new Date().toISOString(),
      method === "auto"
        ? cloudRoom
          ? "Automatisk via Supabase Realtime"
          : "Automatisk via PeerJS (0.peerjs.com)"
        : "Direkte på samme nett",
      $("groupPresence").textContent,
      state.status,
    ].join("\n");
    const output = $("connectionReport");
    try {
      await navigator.clipboard.writeText(report);
      output.textContent = "Statusen er kopiert.";
    } catch {
      output.textContent = report;
    }
    output.hidden = false;
  };
  retry.onclick = () => (seat ? connect() : join());
  join();
  return {
    updateStart,
    vote() {
      if (startEvent) {
        if (canStart() && prepare()) onStart(startEvent);
      } else if (!room) return;
      else if (ready()) room.setReady(false);
      else if (canStart() && prepare()) room.setReady(true);
    },
    withdraw() {
      room?.setReady(false);
    },
    follow(value) { board?.follow(value); },
    present() { board?.present(); },
    select(image) {
      board?.select(image);
    },
    hide(image, value) {
      board?.setHidden(image, value);
    },
    writing(entry) {
      board?.writing(entry);
    },
    mark(mark) {
      board?.mark(mark);
    },
    setBaseImages(items) {
      baseImages = items;
      duel?.allow(items);
      board?.setBaseImages(items);
    },
    setOwnImages(items) {
      ownImages = items;
      board?.setOwnImages(items);
    },
    close() {
      closed = true;
      confirmSize.remove();
      generation++;
      clearTimeout(waitTimer);
      duel?.close();
      room?.close();
      board?.close();
      seat?.release();
    },
  };
}
