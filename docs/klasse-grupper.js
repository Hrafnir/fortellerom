import { el, icon } from "./view.js";

const $ = id => document.getElementById(id);
const seatCount = table => table.count || table.names?.length || 3;
const clean = name => name.trim().replace(/\s+/gu, " ");

// Each field represents a seat, even when no roster was entered or this
// browser only knows the headcounts. Keep sparse table numbers intact.
export function groupDraft(tables) {
  return tables.map(t => ({
    number: t.number,
    names: Array.from({ length: seatCount(t) }, (_, i) => t.names?.[i] ?? ""),
  }));
}

export function moveSeat(from, index, to, swapIndex) {
  if (from === to || from.names[index] === undefined) return;
  if (swapIndex !== undefined) {
    if (to.names[swapIndex] === undefined) return;
    [from.names[index], to.names[swapIndex]] = [to.names[swapIndex], from.names[index]];
  } else {
    if (to.names.length >= 4) return;
    to.names.push(from.names.splice(index, 1)[0]);
    // An issued code must keep at least one seat.
    if (!from.names.length) from.names.push("");
  }
}

export function groupChanges(tables, draft) {
  if (tables.length !== draft.length) throw Error("Åpne gruppene på nytt.");
  const changes = [];
  const groups = tables.map((t, i) => {
    const row = draft[i];
    if (row.number !== t.number || !row.names.length || row.names.length > 4)
      throw Error("Hvert bord må ha én til fire plasser.");
    const names = row.names.map(clean);
    if (names.some(name => name.length > 60)) throw Error("Et elevnavn kan ha opptil 60 tegn.");
    const count = names.length;
    // Only this list crosses the network. No names, images or assignments.
    if (count !== seatCount(t)) changes.push({ code: t.code, previous: t.count ?? 0, count });
    return { names: names.some(Boolean) ? names : undefined, count };
  });
  return { groups, changes };
}

export function editGroups(set, save) {
  const dialog = $("groupEditor"), form = dialog.querySelector("form");
  const draft = groupDraft(set.tables);
  const grid = $("editDesks"), error = $("groupError");
  let saving = false;
  $("groupTitle").textContent = "Rediger grupper · " + set.classCode;
  $("groupNote").textContent = (set.cloud
    ? "Kodene beholdes. Navnene lagres bare i denne fanen. "
    : "Kodene beholdes. Ved lokale opptak velger elevene selv riktig antall ved bordet. ") +
    "Elever som bytter bord, må selv gå inn med riktig bordkode før opptaket starter.";
  error.textContent = "";
  function choices(menu, source) {
    menu.replaceChildren(new Option("Flytt", ""));
    for (const target of draft) {
      if (target === source) continue;
      const list = el("optgroup");
      list.label = "Bord " + target.number;
      if (target.names.length < 4) list.append(new Option("Flytt til bord " + target.number, target.number));
      target.names.forEach((name, index) => {
        const person = clean(name) || "plass " + (index + 1) + " uten navn";
        list.append(new Option("Bytt med " + person, target.number + "/" + index));
      });
      menu.append(list);
    }
  }
  function render(focus, position) {
    const refresh = [];
    grid.replaceChildren(...draft.map((group, i) => {
      const { number, names } = group;
      const desk = el("section", "edit-desk");
      desk.id = "editDesk" + number;
      const title = el("h3", "", "Bord " + number);
      title.append(el("code", "", set.tables[i].code.slice(-4)));
      desk.append(title);
      names.forEach((value, index) => {
        const row = el("div", "edit-place");
        const label = "Bord " + number + ", plass " + (index + 1);
        const name = el("input");
        name.type = "text";
        name.value = value;
        name.maxLength = 60;
        name.placeholder = "Elevnavn";
        name.setAttribute("aria-label", label);
        name.oninput = () => { names[index] = name.value; };
        name.onchange = () => refresh.forEach(update => update());
        const menu = el("select");
        menu.setAttribute("aria-label", "Flytt eller bytt plass · " + label);
        menu.hidden = draft.length < 2;
        refresh.push(() => choices(menu, group));
        menu.onchange = () => {
          if (!menu.value) return;
          const [num, swap] = menu.value.split("/").map(Number);
          const target = draft.find(g => g.number === num);
          moveSeat(group, index, target, swap);
          render(target, swap ?? target.names.length - 1);
        };
        const remove = el("button", "remove-place");
        remove.type = "button";
        remove.title = "Fjern plass";
        remove.setAttribute("aria-label", "Fjern plass · " + label);
        remove.append(icon("x"));
        remove.disabled = names.length === 1;
        if (remove.disabled) remove.title = "Behold én plass ved bordet. Du kan tømme navnefeltet.";
        remove.onclick = () => {
          names.splice(index, 1);
          render(group, Math.min(index, names.length - 1));
        };
        row.append(name, menu, remove);
        desk.append(row);
      });
      const add = el("button", "add-place", "Legg til elev");
      add.type = "button";
      add.prepend(icon("plus"));
      add.disabled = names.length === 4;
      if (add.disabled) add.textContent = "Fullt bord";
      add.onclick = () => {
        names.push("");
        render(group, names.length - 1);
      };
      const foot = el("div", "edit-desk-actions");
      foot.append(add, el("small", "", names.length + " av 4"));
      desk.append(foot);
      return desk;
    }));
    refresh.forEach(update => update());
    const total = draft.reduce((n, g) => n + g.names.length, 0);
    $("groupTotal").textContent = draft.length + " bord · " + total + (total === 1 ? " plass" : " plasser");
    if (focus) $("editDesk" + focus.number).querySelectorAll("input")[position].focus();
  }
  render();
  $("cancelGroups").onclick = () => dialog.close();
  dialog.oncancel = e => { if (saving) e.preventDefault(); };
  dialog.onclose = () => {
    grid.replaceChildren();
    form.onsubmit = dialog.onclose = dialog.oncancel = null;
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (saving) return;
    saving = true;
    grid.inert = true;
    $("cancelGroups").disabled = $("saveGroups").disabled = true;
    $("saveGroups").textContent = "Lagrer …";
    error.textContent = "";
    try {
      await save(set, groupChanges(set.tables, draft));
      dialog.close();
    } catch (e) {
      error.textContent = "Kunne ikke lagre gruppene. " + e.message;
    } finally {
      saving = false;
      grid.inert = false;
      $("cancelGroups").disabled = $("saveGroups").disabled = false;
      $("saveGroups").textContent = "Lagre grupper";
    }
  };
  dialog.showModal();
  grid.scrollTop = 0;
}
