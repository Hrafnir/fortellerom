import { el } from "./view.js";
import { makeBoard } from "./kafe-board.js?v=kd43";
import { mathEditor } from "./kafe-regneverktoy.js?v=kd43";
import { jpeg, teacherSheet } from "./kafe-regneark.js?v=kd43";

function prepareSheet(previous, allowed, save) {
  const dialog = el("dialog", "sheet-dialog");
  dialog.setAttribute("aria-labelledby", "sheet-title");
  dialog.innerHTML = '<div class="sheet-heading"><h2 id="sheet-title">Regnetavle</h2>' +
    '<button type="button" class="subtle">Avbryt</button></div>' +
    '<p>Skriv starten på oppgaven, eller gi elevene en tom tavle. De kan regne videre sammen.</p>' +
    '<div class="picture-stage"></div><div class="board-tools"></div>' +
    '<div class="sheet-footer"><label><input type="checkbox"> La elevene bruke kalkulator i oppgaven</label>' +
    '<button type="button" class="primary"></button></div><div role="alert"></div>';
  const check = dialog.querySelector("input");
  check.checked = allowed;
  const submit = dialog.querySelector(".primary"), message = dialog.querySelector("[role=alert]");
  submit.textContent = previous ? "Lagre endringer" : "Legg til regnetavle";
  dialog.querySelector(".subtle").onclick = () => dialog.close();
  const board = makeBoard(dialog.querySelector(".picture-stage"), dialog.querySelector(".board-tools"), {
    time: () => 0, status: text => { message.textContent = text; }, onMark: () => {},
    draft: previous?.marks || [], mathEditor,
  });
  // The checkbox controls pupil access, independently of the teacher's own tools.
  board.setImage("math-draft", null, { terms: [], calculator: true });
  board.start();
  submit.onclick = async () => {
    submit.disabled = true;
    try {
      const { canvas, marks, terms } = board.snapshot();
      const photo = await jpeg(canvas);
      if (!dialog.open) return;
      save({ photo, marks, terms }, check.checked);
      dialog.close();
    } catch (e) { message.textContent = e.message; }
    finally { submit.disabled = false; }
  };
  dialog.onclose = () => { board.stop(); dialog.remove(); };
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector(".math-input input").focus({ preventScroll: true });
}

// One switch per assignment, also when each table receives different work.
// Keep the same File objects across tables so identical files upload only once.
export function sheetPicker(box, actions, list, changed) {
  const open = el("button", "prepare-sheet", "+ Regnetavle");
  open.type = "button";
  open.title = "Lag en regnetavle med eller uten kalkulator";
  const option = el("label", "sheet-option"), allow = el("input");
  allow.type = "checkbox";
  option.hidden = true;
  option.append(allow, "Tillat kalkulator på regnetavlene");
  actions.append(open);
  box.append(option);
  let number = 0;
  const sheets = new Map();
  function update(id, value, allowed) {
    const next = new Map(sheets);
    if (value) next.set(id, value);
    else next.delete(id);
    for (const [key, data] of next)
      next.set(key, { ...data, file: teacherSheet(key, data.photo, data.terms, allowed, data.marks) });
    sheets.clear();
    for (const [key, data] of next) sheets.set(key, data);
    option.hidden = !sheets.size;
    allow.checked = sheets.size > 0 && allowed;
  }
  function edit(id, item) {
    prepareSheet(sheets.get(id), allow.checked, (data, allowed) => put(id,item,data,allowed));
  }
  function put(id, item, data, allowed) {
    update(id, data, allowed);
    if (!item) {
      const row = el("li", "sheet-file"),
        title = "Regnetavle " + id;
      const change = el("button", "subtle", "Rediger"),
        remove = el("button", "subtle", "Fjern");
      change.type = remove.type = "button";
      change.setAttribute("aria-label", "Rediger " + title);
      remove.setAttribute("aria-label", "Fjern " + title);
      change.onclick = () => edit(id, row);
      remove.onclick = () => {
        update(id, null, allow.checked);
        row.remove();
        changed();
        open.focus();
      };
      row.append(el("span", "", title), change, remove);
      list.append(row);
      number = id;
    }
    changed();
  }
  allow.onchange = () => {
    update(0, null, allow.checked);
    changed();
  };
  open.onclick = () => edit(number + 1);
  const files = () => Array.from(sheets.values(), (sheet) => sheet.file);
  files.material = () =>
    Array.from(sheets.values(), ({ marks }) => ({ marks, calculator: allow.checked }));
  files.append = (items) => {
    for (const data of items)
      put(number + 1, null, data, sheets.size ? allow.checked : data.calculator);
  };
  files.replace = (items) => {
    sheets.clear();
    number = 0;
    for (const row of list.querySelectorAll(".sheet-file")) row.remove();
    option.hidden = true;
    allow.checked = false;
    files.append(items);
  };
  return files;
}
