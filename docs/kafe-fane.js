// Also embedded in the portable HTML. Keep this function self-contained.
// The only information in the URL is a random, single-use handshake ID.
export function openInTab(file, address, win = window) {
  return new Promise((resolve, reject) => {
    const page = new URL(address);
    const id = win.crypto.randomUUID();
    page.hash = "fil/" + id;
    const tab = win.open(page.href, "_blank");
    if (!tab) return reject(Error("Tillat at en ny fane åpnes, og prøv igjen."));
    let sent = false;
    const closed = win.setInterval(() => {
      if (tab.closed) finish("Fanen ble lukket. Du kan prøve igjen.");
    }, 1000);
    let timer = win.setTimeout(() => finish("Ingen kontakt med Kafédialog. Sjekk nettet og prøv igjen."), 45000);
    function finish(error) {
      win.clearInterval(closed);
      win.clearTimeout(timer);
      win.removeEventListener("message", receive);
      if (error) reject(Error(error));
      else resolve();
    }
    function receive(event) {
      if (event.origin !== page.origin || event.source !== tab || event.data?.id !== id) return;
      if (!sent && event.data.type === "kafe-ready") {
        sent = true;
        win.clearTimeout(timer);
        timer = win.setTimeout(() => finish("Se i den nye fanen om prosjektet ble åpnet."), 180000);
        try {
          tab.postMessage({ type: "kafe-project", id, file }, page.origin);
        } catch {
          finish("Kunne ikke overføre filen. Dra den inn i Kafédialog.");
        }
      } else if (sent && event.data.type === "kafe-done") {
        finish(event.data.ok === true ? "" : "Filen kunne ikke åpnes. Se feilmeldingen i den nye fanen.");
      }
    }
    win.addEventListener("message", receive);
  });
}

export function receiveProject(open, status, win = window) {
  const match = /^#fil\/([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/.exec(win.location.hash);
  if (!match || win.top !== win) return;
  const id = match[1], source = win.opener;
  win.history.replaceState(null, "", "#samle");
  const fallback = "Dra den nedlastede filen hit, eller velg «Åpne lærerprosjekt».";
  if (!source || source.closed) return status(fallback);
  status("Venter på prosjektfilen …");
  const timeout = win.setTimeout(() => {
    win.removeEventListener("message", receive);
    status(fallback);
  }, 45000);
  async function receive(event) {
    // file: is an opaque origin in some browsers. Also require the exact
    // launching window, launch ID and a single data-only Blob.
    if (event.source !== source || ![win.location.origin, "file://", "null"].includes(event.origin)) return;
    const data = event.data;
    if (data?.type !== "kafe-project" || data.id !== id || !(data.file instanceof Blob)) return;
    win.removeEventListener("message", receive);
    win.clearTimeout(timeout);
    win.opener = null;
    let ok = false;
    try {
      status("Kontrollerer prosjektfilen …");
      ok = await open(new File([data.file], "Bord.kafeprosjekt"));
      if (!ok) status("Prosjektet ble ikke åpnet. " + fallback);
    } catch {
      status("Kunne ikke åpne prosjektfilen. " + fallback);
    }
    // Never send pupil data back to an opener. A file: URL requires "*".
    source.postMessage({ type: "kafe-done", id, ok: ok === true }, "*");
  }
  win.addEventListener("message", receive);
  source.postMessage({ type: "kafe-ready", id }, "*");
}

export function confirmProject(files, open) {
  // Chrome usually launches one window per file. Keep multi-file selection
  // in the existing project chooser instead of dropping extra files.
  if (files.length !== 1) return open(files);
  const dialog = document.getElementById("launchDialog");
  if (dialog.open) return;
  const button = document.getElementById("launchTab");
  const here = document.getElementById("launchHere");
  const cancel = dialog.querySelector("button.subtle");
  const message = document.getElementById("launchStatus");
  const chrome = /Chrome\//.test(navigator.userAgent) && !/Edg\/|OPR\//.test(navigator.userAgent);
  button.textContent = chrome ? "Åpne i Chrome" : "Åpne i ny fane";
  document.getElementById("launchName").textContent = files[0].name;
  message.textContent = "";
  button.disabled = here.disabled = cancel.disabled = false;
  dialog.oncancel = e => { if (button.disabled) e.preventDefault(); };
  here.onclick = () => { dialog.close(); open(files); };
  button.onclick = async () => {
    button.disabled = here.disabled = cancel.disabled = true;
    message.textContent = "Åpner prosjektet i en ny fane …";
    try {
      const url = new URL("./kafe.html?v=kd42", location.href);
      await openInTab(files[0], url);
      dialog.close();
      document.getElementById("status").textContent = "Prosjektet er åpnet i en ny fane. Du kan lukke dette vinduet.";
    } catch (error) {
      message.textContent = error.message;
      button.disabled = here.disabled = cancel.disabled = false;
    }
  };
  dialog.onclose = () => { button.onclick = here.onclick = null; };
  dialog.showModal();
}
