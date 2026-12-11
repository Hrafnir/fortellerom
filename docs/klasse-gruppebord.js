import { createGroupRoom } from "./kafe-grupperom.js?v=sky2";
import { createManualTransport } from "./kafe-direkte.js?v=sky2";
import { createCloudTransport } from "./kafe-skyrom.js";
import { claimHost, PUBLIC_KEY, REALTIME_URL } from "./kafe-sky.js";
import { createGroupBoard } from "./kafe-gruppetavle.js";
import {
  conversationLabel,
  readConversationCode,
} from "./kafe-samtalekode.js?v=sky2";
import { checkRoom } from "./kafe-tilkobling.js";
import { el } from "./view.js";

const $ = (id) => document.getElementById(id);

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
  prepare,
}) {
  $("workspace").before($("groupDeskTemplate").content.cloneNode(true));
  if (code) {
    $("lobbyCode").textContent = group.startsWith("samtale/")
      ? conversationLabel(code)
      : "Oppgavekode " + code;
    $("lobbyCode").hidden = false;
  }
  const id = crypto.randomUUID();
  let room,
    state,
    waitTimer,
    offeredHelp = false,
    generation = 0,
    startEvent;
  const board = createGroupBoard({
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

  function ready() {
    return state?.members.find((pupil) => pupil.id === id)?.ready === true;
  }
  function updateStart() {
    if (startEvent) {
      $("practiceStart").textContent = "Start mitt opptak på nytt";
      $("practiceStart").disabled = !canStart();
      return;
    }
    $("practiceStart").textContent = ready()
      ? "Trekk tilbake start"
      : "Felles start";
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
    state = next;
    const { members, count, phase, connected } = next;
    $("groupConnection").textContent = next.status;
    $("groupPresence").textContent =
      members.length > 1
        ? members.length + " av " + count + " elever har kontakt med hverandre."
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
            " har trykket start."
          : "";
    $("networkHelp").hidden = phase === "started";
    updateHelp(next);
    updateStart();
  }
  function connect() {
    const current = ++generation;
    clearTimeout(waitTimer);
    waitTimer = undefined;
    offeredHelp = false;
    for (const member of state?.members || [])
      if (member.id !== id) board.peerLeft(member.id);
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
        ? "Felles tavle via Supabase"
        : "Felles tavle via PeerJS · lokalt opptak";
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
        if (current === generation) board.receive(peer, message);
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
  connect();
  return {
    updateStart,
    vote() {
      if (startEvent) {
        if (canStart() && prepare()) onStart(startEvent);
      } else if (ready()) room.setReady(false);
      else if (canStart() && prepare()) room.setReady(true);
    },
    withdraw() {
      room.setReady(false);
    },
    select(image) {
      board.select(image);
    },
    hide(image, value) {
      board.setHidden(image, value);
    },
    mark(mark) {
      board.mark(mark);
    },
    setOwnImages(items) {
      board.setOwnImages(items);
    },
    close() {
      generation++;
      clearTimeout(waitTimer);
      room.close();
      board.close();
    },
  };
}
