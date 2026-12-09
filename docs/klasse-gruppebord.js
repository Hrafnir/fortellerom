import { createGroupRoom } from "./kafe-grupperom.js";
import { createManualTransport } from "./kafe-direkte.js";
import { createGroupBoard } from "./kafe-gruppetavle.js";
import { el } from "./view.js";

const $ = (id) => document.getElementById(id);

export function openGroupDesk({
  group,
  name,
  count,
  method,
  baseImages,
  ownImages,
  time,
  onImages,
  onSelect,
  onPeers,
  onStart,
  canStart,
  prepare,
}) {
  $("workspace").before($("groupDeskTemplate").content.cloneNode(true));
  const id = crypto.randomUUID();
  let room,
    state,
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
  function render(next) {
    state = next;
    const { members, count, phase, connected } = next;
    $("groupConnection").textContent = next.status;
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
    updateStart();
  }
  function connect() {
    const current = ++generation;
    for (const member of state?.members || [])
      if (member.id !== id) board.peerLeft(member.id);
    room?.close();
    room = state = null;
    const direct = method === "direct";
    $("directConnection").replaceChildren();
    $("groupCountdown").hidden = true;
    $("networkHelp").open = false;
    $("switchHelp").textContent = direct
      ? "Hvis gruppen vil bruke PeerJS til å finne hverandre, velger alle automatisk tilkobling."
      : "Hvis romtjenesten er blokkert, kan alle ved bordet velge direkte tilkobling og utveksle en invitasjon på skolenettet.";
    $("switchConnection").textContent = direct
      ? "Koble automatisk"
      : "Koble direkte på samme nett";
    room = createGroupRoom({
      group,
      id,
      name,
      count,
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
      room.close();
      board.close();
    },
  };
}
