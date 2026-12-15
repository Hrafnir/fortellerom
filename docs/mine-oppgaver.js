import { el } from "./view.js";

// Store each task as a complete .kafemal. Removing the row also removes its
// pictures and boards, without touching recordings, projects or live sessions.
async function transaction(mode, start) {
  let database;
  try {
    database = await new Promise((resolve, reject) => {
      const request = indexedDB.open("fortellerom-mine-oppgaver", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("tasks", { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        request.onsuccess = () => request.result.close();
        reject(Error("blocked"));
      };
    });
    return await new Promise((resolve, reject) => {
      const tx = database.transaction("tasks", mode);
      const request = start(tx.objectStore("tasks"));
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => resolve(request.result);
    });
  } catch (e) {
    if (e?.name === "QuotaExceededError")
      throw Error("Nettleseren har ikke nok plass. Last ned en sikkerhetskopi og frigjør plass før du prøver igjen.");
    throw Error("Får ikke tilgang til «Mine oppgaver». Sjekk at nettleseren tillater lokal lagring, og prøv igjen.");
  } finally {
    database?.close();
  }
}

export async function listMyTasks() {
  const rows = await transaction("readonly", store => store.getAll());
  return rows.sort((a, b) => b.updated - a.updated);
}

export async function readMyTask(row) {
  const { readTemplate } = await import("./klasse-mal.js?v=kd44");
  return readTemplate(row.file);
}

// Compare and change in one transaction. A stale tab must never overwrite
// newer work or bring back a task that another tab has deleted.
async function changeTask(previous, next) {
  const current = await transaction("readwrite", store => {
    const request = store.get(previous.id);
    request.onsuccess = () => {
      if (!request.result || request.result.version !== previous.version) return;
      if (next) store.put(next);
      else store.delete(previous.id);
    };
    return request;
  });
  if (!current || current.version !== previous.version)
    throw Error("Oppgaven er endret eller slettet i mellomtiden. Åpne oppgavebanken på nytt eller lagre som ny.");
}

export async function deleteMyTask(row) {
  if (!confirm("Slette «" + row.title + "» fra Mine oppgaver? Lagrede økter beholdes. Du kan ikke angre slettingen."))
    return false;
  await changeTask(row);
  return true;
}

export async function saveMyTask(data, previous) {
  const title = data.title.trim();
  if (!title) throw Error("Gi oppgaven en tittel i oppgavebanken.");
  const { encodeTemplate } = await import("./klasse-mal.js?v=kd44");
  const file = await encodeTemplate({ ...data, title });
  const text = data.tasks.map(task => task.text.trim()).find(Boolean) || "";
  const row = {
    id: previous?.id ?? crypto.randomUUID(),
    version: (previous?.version ?? 0) + 1,
    updated: Date.now(),
    title,
    subject: data.rubric.subject,
    minutes: data.minutes,
    count: data.count,
    common: data.common,
    format: data.common ? "Felles oppgave" : "Ulike oppgaver · " + data.count + " bord",
    summary: text.length > 140 ? text.slice(0, 137).trimEnd() + "…" : text,
    file,
  };
  if (previous) await changeTask(previous, row);
  else await transaction("readwrite", store => store.add(row));
  return row;
}

export async function importMyTask(file) {
  const data = await readMyTask({ file });
  return saveMyTaskDialog(data, undefined, true);
}

// Imported templates have not yet been shown in the editor. Let the teacher
// inspect all tables and selected criteria before storing a copy.
function importPreview(dialog, data) {
  const details = el("details"), urls = [];
  details.append(el("summary", "", "Se innholdet i filen"));
  details.ontoggle = () => {
    if (!dialog.open || !details.open || details.children.length > 1) return;
    for (const [index, task] of data.tasks.entries()) {
      details.append(el("strong", "", data.common ? "Felles oppgave" : "Bord " + (index + 1)), el("p", "", task.text));
      for (const file of [...task.boards.map(b => b.photo), ...task.pictures]) {
        const img = el("img");
        img.alt = "Vedlegg " + (urls.length + 1);
        img.src = URL.createObjectURL(file);
        urls.push(img.src);
        details.append(img);
      }
    }
    for (const review of [data.rubric, ...(data.rubric.reviews || [])])
      details.append(el("strong", "", review.subject), el("p", "", review.criteria.join("\n")));
  };
  dialog.addEventListener("close", () => urls.forEach(url => URL.revokeObjectURL(url)));
  dialog.querySelector(".my-task-info").after(details);
}

export function saveMyTaskDialog(data, previous, imported = false) {
  const dialog = el("dialog", "my-task-dialog");
  dialog.setAttribute("aria-labelledby", "myTaskHeading");
  dialog.innerHTML = `
    <form>
      <h2 id="myTaskHeading">Lagre i Mine oppgaver</h2>
      <p>Oppgaven lagres bare i denne nettleseren. Alle som bruker samme nettleserprofil kan åpne den. Last ned malen fra oppgavebanken for å ta en sikkerhetskopi.</p>
      <label>Tittel i oppgavebanken
        <input id="myTaskTitle" required maxlength="100" autocomplete="off" placeholder="Gi oppgaven en tittel">
      </label>
      <p class="my-task-info"></p>
      <p>Klasseliste, lærernavn, koder, opptak og elevvurderinger utelates. Unngå personopplysninger i tittel, tekst, bilder, tavler og kriterier.</p>
      <p role="alert"></p>
      <div class="dialog-actions">
        <button type="button" class="subtle">Avbryt</button>
        <button type="submit" id="createMyTask" class="primary">Lagre som ny</button>
        <button type="submit" id="updateMyTask">Oppdater</button>
      </div>
    </form>`;
  const form = dialog.querySelector("form"), title = form.querySelector("#myTaskTitle");
  const update = form.querySelector("#updateMyTask"), error = form.querySelector('[role="alert"]');
  title.value = previous?.title ?? data.title;
  update.hidden = !previous;
  const format = data.common ? "Felles oppgave" : "Ulike oppgaver til " + data.count + " bord";
  form.querySelector(".my-task-info").textContent = [data.rubric.subject, data.minutes + " min", format].join(" · ");
  if (imported) importPreview(dialog, data);
  if (previous) {
    form.querySelector(".dialog-actions").before(el("p", "", "«Oppdater» erstatter «" + previous.title + "»."));
  }
  let saved = null, busy = false;
  form.querySelector(".subtle").onclick = () => dialog.close();
  dialog.oncancel = event => { if (busy) event.preventDefault(); };
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy) return;
    const replace = event.submitter === update ? previous : undefined;
    if (replace && !confirm("Erstatte «" + previous.title + "» i Mine oppgaver? Den forrige versjonen blir slettet."))
      return;
    busy = true;
    form.setAttribute("aria-busy", "true");
    error.textContent = "Lagrer …";
    for (const field of form.elements) field.disabled = true;
    try {
      saved = await saveMyTask({ ...data, title: title.value }, replace);
      dialog.close();
    } catch (e) {
      form.removeAttribute("aria-busy");
      error.textContent = e.message;
      for (const field of form.elements) field.disabled = false;
      busy = false;
      if (!title.value.trim()) title.focus();
    }
  };
  return new Promise(resolve => {
    dialog.onclose = () => {
      dialog.remove();
      resolve(saved);
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}
