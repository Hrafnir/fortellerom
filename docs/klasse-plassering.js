import {
  distribute,
  emptySeats,
  parseRoster,
  resizeSeats,
  swapSeats,
} from "./klasse-fordeling.js?v=sky2";
import { el } from "./view.js";

const $ = (id) => document.getElementById(id);
const normalName = (s) => s.trim().replace(/\s+/gu, " ");

// Change one occurrence so two pupils with the same name remain separate.
function updateList(text, oldName, name) {
  const rows = text.split(/\r\n|[\r\n]/u).filter((line) => line.trim());
  const i = oldName
    ? rows.findIndex((line) => normalName(line) === oldName)
    : -1;
  if (i >= 0) {
    if (name) rows[i] = name;
    else rows.splice(i, 1);
  } else if (name) rows.push(name);
  return rows.join("\n");
}

export function seatPlanner(tables, { allowFour = true } = {}) {
  const roster = $("names"),
    sizeSelect = $("seatingSize"),
    quickSize = $("conversationSize"),
    dialog = $("moveSeat"),
    tableSelect = $("moveBoard"),
    targetSelect = $("moveTarget");
  const feedback = (text) => {
    $("seatMessage").textContent = text;
  };
  let tableSize = allowFour && quickSize?.value === "4" ? 4 : 3,
    seats = emptySeats(tableSize),
    controls = [],
    moving,
    dragged;
  const boardNumber = (i) => Math.floor(i / tableSize) + 1;
  const seatNumber = (i) => (i % tableSize) + 1;
  const readNames = (text) => parseRoster(text, tableSize);
  function makeControl(_, i) {
    const row = el("div", "seat-row"),
      name = el("input", "seat-name"),
      lock = el("button", "seat-lock"),
      move = el("button", "seat-move", "Flytt");
    row.dataset.seat = String(i);
    name.placeholder = "Ledig plass";
    name.maxLength = 60;
    name.setAttribute(
      "aria-label",
      "Navn ved bord " + boardNumber(i) + ", plass " + seatNumber(i),
    );
    lock.type = move.type = "button";
    name.oninput = () => {
      move.hidden = lock.hidden = !name.value.trim();
    };
    name.onchange = () => editSeat(i, name.value);
    name.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        name.blur();
      }
    };
    name.onpaste = (e) => {
      if (seats[i].locked) return;
      const text = e.clipboardData?.getData("text");
      if (!text || !/[\r\n\t]/.test(text)) return;
      e.preventDefault();
      try {
        const names = readNames(text);
        const available = seats
          .map((_, n) => n)
          .filter(
            (n) =>
              n >= i && boardNumber(n) === boardNumber(i) && !seats[n].locked,
          );
        if (names.length > available.length)
          throw Error(
            "Det er for få ledige eller ulåste plasser fra denne raden. Lim hele klasselisten inn i feltet Klasseliste.",
          );
        names.forEach((n, j) => editSeat(available[j], n));
      } catch (err) {
        feedback(err.message);
      }
    };
    lock.onclick = () => {
      seats[i].locked = !seats[i].locked;
      renderSeat(i);
      feedback(
        seats[i].name +
          (seats[i].locked
            ? " beholder plassen ved bord "
            : " er låst opp ved bord ") +
          boardNumber(i) +
          ".",
      );
    };
    move.onclick = () => openMove(i);
    move.title = "Klikk for å velge plass, eller dra til en annen elevplass";
    move.ondragstart = (e) => {
      if (!seats[i].name || seats[i].locked) {
        e.preventDefault();
        return;
      }
      dragged = i;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("application/x-fortellerom-plass", String(i));
    };
    move.ondragend = () => {
      dragged = undefined;
      for (const c of controls) c.row.classList.remove("drop-seat");
    };
    row.ondragover = (e) => {
      if (dragged === undefined || dragged === i || seats[i].locked) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      row.classList.add("drop-seat");
    };
    row.ondragleave = (e) => {
      if (!row.contains(e.relatedTarget)) row.classList.remove("drop-seat");
    };
    row.ondrop = (e) => {
      if (dragged === undefined) return;
      e.preventDefault();
      if (dragged !== i && !seats[i].locked) movePupil(dragged, i);
      dragged = undefined;
      row.classList.remove("drop-seat");
    };
    row.append(name, lock, move);
    tables[boardNumber(i) - 1].append(row);
    return { row, name, lock, move };
  }
  function renderSeat(i) {
    const { row, name, lock, move } = controls[i],
      seat = seats[i];
    name.value = seat.name;
    name.readOnly = seat.locked;
    row.classList.toggle("is-locked", seat.locked);
    move.hidden = lock.hidden = !seat.name;
    lock.textContent = seat.locked ? "Låst" : "Lås";
    lock.setAttribute("aria-pressed", String(seat.locked));
    lock.setAttribute(
      "aria-label",
      (seat.locked ? "Lås opp plassen til " : "Lås plassen til ") + seat.name,
    );
    move.disabled = seat.locked;
    move.draggable = !!seat.name && !seat.locked;
    move.setAttribute("aria-label", "Flytt " + seat.name);
  }
  function editSeat(i, value) {
    const name = normalName(value),
      old = seats[i].name;
    if (!seats[i].locked && name !== old) {
      roster.value = updateList(roster.value, old, name);
      seats[i] = { name, locked: false };
      feedback(
        "Plass " +
          seatNumber(i) +
          " ved bord " +
          boardNumber(i) +
          " er oppdatert.",
      );
    }
    renderSeat(i);
  }
  function apply(randomize) {
    try {
      const names = readNames(roster.value);
      seats = distribute(seats, names, { randomize });
      roster.value = names.join("\n");
      controls.forEach((_, i) => renderSeat(i));
      const locked = seats.filter((s) => s.locked).length;
      const count =
        names.length +
        (names.length === 1 ? " elev fordelt." : " elever fordelt.");
      feedback(
        locked
          ? count +
              " " +
              (locked === 1 ? "1 plass er låst." : locked + " plasser er låst.")
          : count,
      );
    } catch (err) {
      feedback(err.message);
    }
  }
  function listMatchesSeats() {
    const names = readNames(roster.value).sort();
    const placed = seats
      .map((s) => s.name)
      .filter(Boolean)
      .sort();
    return (
      names.length === placed.length &&
      names.every((name, i) => name === placed[i])
    );
  }
  roster.oninput = () => {
    try {
      feedback(
        listMatchesSeats()
          ? ""
          : "Velg en fordeling for å ta i bruk den endrede klasselisten.",
      );
    } catch (err) {
      feedback(err.message);
    }
  };
  $("distribute").onclick = () => apply(true);
  $("inOrder").onclick = () => apply(false);
  function openMove(i) {
    moving = i;
    $("moveTitle").textContent =
      "Flytt " + seats[i].name + " fra bord " + boardNumber(i);
    tableSelect.replaceChildren(new Option("Velg bord", ""));
    tables.forEach((_, t) => {
      const option = new Option("Bord " + (t + 1), String(t));
      option.disabled = seats
        .slice(t * tableSize, (t + 1) * tableSize)
        .every((s, n) => s.locked || t * tableSize + n === i);
      tableSelect.add(option);
    });
    setTargets();
    dialog.showModal();
    tableSelect.focus();
  }
  function setTargets() {
    targetSelect.replaceChildren(new Option("Velg plass", ""));
    targetSelect.disabled = !tableSelect.value;
    if (tableSelect.value) {
      const start = Number(tableSelect.value) * tableSize;
      let firstEmpty;
      for (let n = start; n < start + tableSize; n++) {
        const seat = seats[n];
        const option = new Option(
          "Plass " +
            seatNumber(n) +
            " · " +
            (seat.name || "Ledig") +
            (seat.locked ? " (låst)" : ""),
          String(n),
        );
        option.disabled = seat.locked || n === moving;
        targetSelect.add(option);
        if (!option.disabled && !seat.name) firstEmpty ??= n;
      }
      if (firstEmpty !== undefined) targetSelect.value = String(firstEmpty);
    }
    describeMove();
  }
  function describeMove() {
    const selected = targetSelect.value,
      target = selected !== "" ? seats[Number(selected)] : null;
    $("moveConfirm").disabled = !target;
    $("moveConfirm").textContent = target?.name ? "Bytt plass" : "Flytt elev";
    $("moveHint").textContent = target?.name
      ? seats[moving].name + " og " + target.name + " bytter plass."
      : tableSelect.value && !target
        ? "Velg eleven som skal bytte plass."
        : "";
  }
  tableSelect.onchange = setTargets;
  targetSelect.onchange = describeMove;
  $("moveCancel").onclick = () => dialog.close();
  $("moveForm").onsubmit = (e) => {
    e.preventDefault();
    if (targetSelect.value === "") return;
    const dest = Number(targetSelect.value);
    movePupil(moving, dest);
    dialog.close();
    controls[dest].move.focus();
  };
  function movePupil(from, to) {
    seats = swapSeats(seats, from, to);
    renderSeat(from);
    renderSeat(to);
    const first =
      seats[to].name + " er flyttet til bord " + boardNumber(to) + ".";
    feedback(
      seats[from].name
        ? first +
            " " +
            seats[from].name +
            " er flyttet til bord " +
            boardNumber(from) +
            "."
        : first,
    );
  }
  function rebuild() {
    dragged = moving = undefined;
    if (dialog.open) dialog.close();
    for (const table of tables) table.replaceChildren();
    controls = seats.map(makeControl);
    controls.forEach((_, i) => renderSeat(i));
  }
  function changeSize(event) {
    const next = Number(event.target.value);
    if (allowFour && next !== tableSize) {
      try {
        const previous = seats;
        seats = resizeSeats(previous, next);
        const movedFourth =
          next === 3 && previous.some((s, i) => i % 4 === 3 && s.name);
        tableSize = next;
        rebuild();
        roster.oninput();
        if (movedFourth && !$("seatMessage").textContent)
          feedback(
            "Elevene på plass 4 har fått ledige plasser. Sjekk fordelingen før du deler kodene.",
          );
      } catch (error) {
        feedback(error.message);
        if (event.target === quickSize) {
          $("preparedSetup").open = true;
          $("seatMessage").scrollIntoView({ block: "center" });
        }
      }
    }
    sizeSelect.value = String(tableSize);
    if (quickSize) quickSize.value = String(tableSize);
  }
  sizeSelect.parentElement.hidden = !allowFour;
  sizeSelect.addEventListener("change", changeSize);
  quickSize?.addEventListener("change", changeSize);
  sizeSelect.value = String(tableSize);
  rebuild();
  return {
    clear(){
      seats=emptySeats(tableSize);roster.value="";rebuild();roster.oninput();
    },
    get size() {
      return tableSize;
    },
    groups() {
      if (!listMatchesSeats()) {
        const msg =
          "Klasselisten er endret. Velg «Fordel tilfeldig» eller «Fordel i listens rekkefølge» før du lagrer.";
        feedback(msg);
        $("distribute").focus();
        throw Error(msg);
      }
      return tables.map((_, i) =>
        seats
          .slice(i * tableSize, (i + 1) * tableSize)
          .map((s) => s.name)
          .filter(Boolean),
      );
    },
  };
}
