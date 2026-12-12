import { validDuelMessage } from "./kafe-duell-regler.js?v=kd34";

// Invitations and game packets are addressed to one existing member of this
// table. They never enter the drawing history, recording or file transfer.
export function createDuelPair({ id, send, onChange, onMove }) {
  let enabled = false,
    current,
    retry,
    expire;
  let others = [];
  const find = (peer) => others.find((p) => p.id === peer);
  const changed = (note = "") =>
    onChange({
      enabled,
      others,
      note,
      current,
      online: !!find(current?.peer.id),
    });
  const tell = (to, ticket, op, data) => {
    if (enabled && find(to)) send(to, { type: "duel", to, ticket, op, ...(data && { data }) });
  };
  function clearTimers() {
    clearTimeout(expire);
    clearInterval(retry);
  }
  function leave(note = "", notify = true) {
    const old = current;
    current = undefined;
    clearTimers();
    if (notify && old) tell(old.peer.id, old.ticket, "left");
    changed(note);
  }
  function play(confirm) {
    clearTimers();
    current.phase = "playing";
    if (confirm) tell(current.peer.id, current.ticket, "accepted");
    changed();
  }
  function invite(peer, incoming) {
    const ticket = incoming || crypto.randomUUID();
    current = { peer, ticket, phase: incoming ? "offered" : "sent" };
    expire = setTimeout(() => leave("Invitasjonen utløp. Prøv igjen."), 45000);
    changed();
    if (!incoming) {
      const resend = () => tell(peer.id, ticket, "invite");
      retry = setInterval(resend, 4000);
      resend();
    }
  }
  return {
    allow(value) {
      if (enabled === value) return;
      if (!value && current) leave();
      enabled = value === true;
      changed();
    },
    roster(members) {
      const next = members.filter((p) => p.id !== id).map(({ id, name }) => ({ id, name }));
      if (
        others.length === next.length &&
        next.every((p, i) => p.id === others[i].id && p.name === others[i].name)
      )
        return;
      const reconnect = current?.phase === "playing" && !find(current.peer.id);
      others = next;
      if (!enabled) return;
      if (current && current.phase !== "playing" && !find(current.peer.id))
        return leave("Invitasjonen ble avbrutt. Vent på at begge er tilkoblet igjen.");
      if (reconnect) tell(current.peer.id, current.ticket, "resume");
      changed();
    },
    challenge(peer) {
      const target = find(peer);
      if (enabled && !current && target) invite(target);
    },
    accept() {
      if (enabled && current?.phase === "offered" && find(current.peer.id)) play(true);
    },
    leave: () => leave(),
    move(data) {
      if (current?.phase === "playing" && validDuelMessage(data))
        tell(current.peer.id, current.ticket, "move", data);
    },
    receive(from, msg) {
      const peer = find(from);
      if (
        !enabled ||
        !peer ||
        msg?.type !== "duel" ||
        msg.to !== id ||
        typeof msg.ticket !== "string" ||
        !/^[a-f0-9-]{36}$/.test(msg.ticket) ||
        Object.keys(msg).length !== (msg.op === "move" ? 5 : 4)
      )
        return;
      const { ticket, op } = msg;
      const same = current?.peer.id === from && current.ticket === ticket;
      if (op === "invite") {
        if (!current) return invite(peer, ticket);
        if (same) {
          if (current.phase === "playing") tell(from, ticket, "accepted");
          return;
        }
        // Crossing invitations are mutual consent. Keep the lower seat's ticket.
        if (from === current.peer.id && current.phase === "sent") {
          if (from < id) {
            current.ticket = ticket;
            play(true);
          }
          return;
        }
        return tell(from, ticket, "busy");
      }
      if (!same) {
        if (op === "resume" || op === "move") tell(from, ticket, "left");
        return;
      }
      if (op === "left") return leave(peer.name + " avsluttet.", false);
      if (op === "busy" && current.phase === "sent") return leave(peer.name + " er opptatt.", false);
      if (op === "accepted" && current.phase === "sent") return play(false);
      if (current.phase === "playing" && op === "move" && validDuelMessage(msg.data)) onMove(msg.data);
    },
  };
}
