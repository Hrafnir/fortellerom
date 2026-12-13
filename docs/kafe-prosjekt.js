// Keep the same project reader for double-click, file picker and drag/drop.
// The OS grants read access to the selected file. Never store its handle.
export function acceptProjects(queue, open, report) {
  if (typeof queue?.setConsumer !== "function") return;
  queue.setConsumer(async ({ files }) => {
    if (!files?.length) return;
    try {
      if (!files.every(h => h.kind === "file" && /\.kafeprosjekt$/i.test(h.name)))
        return report("Velg en .kafeprosjekt-fil. Elevopptak åpnes med «Velg ZIP eller filer».");
      await open(await Promise.all(files.map(handle => handle.getFile())));
    } catch {
      report("Fikk ikke åpnet prosjektet. Velg «Åpne lærerprosjekt» og finn filen på maskinen.");
    }
  });
}

export function installHelp() {
  const details = document.getElementById("projectInstall");
  const button = document.getElementById("installApp");
  let offer;
  if (window.matchMedia("(display-mode: standalone)").matches) {
    document.getElementById("installInBrowser").hidden = true;
    document.getElementById("installState").textContent = "Du bruker appen. Velg Kafédialog som standard for .kafeprosjekt på maskinen.";
  }
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    offer = event;
    button.hidden = false;
  });
  button.onclick = async () => {
    if (!offer) return;
    const prompt = offer;
    offer = null;
    button.hidden = true;
    try {
      await prompt.prompt();
    } catch {
      details.open = true;
    }
  };
  window.addEventListener("appinstalled", () => {
    offer = null;
    button.hidden = true;
    document.getElementById("installInBrowser").hidden = true;
    document.getElementById("installState").textContent = "Kafédialog er installert. Prøv å dobbeltklikke på prosjektfilen.";
  });
  if (location.hash === "#installer") {
    details.open = true;
    details.scrollIntoView({ block: "nearest" });
  }
}

export function projectContents(session) {
  const videos = session.people.filter(p => p.blob?.size);
  const expected = session.expectedCount || session.people.length;
  const names = videos.map(p => p.name).join(" · ");
  const missing = session.people.filter(p => !p.blob?.size).map(p => p.name);
  const interrupted = videos.filter(p => p.interrupted).map(p => p.name);
  const warnings = [];
  if (expected !== videos.length)
    warnings.push(videos.length + " av " + expected + " forventede elevspor. Sjekk utvalget før du deler.");
  if (missing.length) warnings.push("Uten opptak fra " + missing.join(", ") + ".");
  if (interrupted.length) warnings.push("Avbrutte opptak fra " + interrupted.join(", ") + ".");
  const bytes = [...videos, ...session.images].reduce((total, item) => total + (item.blob?.size || 0), 0);
  return { names, count: videos.length, bytes, warning: warnings.join(" ") };
}

// No session ID, name, room code or file data belongs in the hand-off URL.
export function projectAddress(href) {
  return new URL("./kafe.html#samle", href).href;
}

export function copyProjectAddress() {
  const field = document.getElementById("projectAddress");
  const message = document.getElementById("addressStatus");
  field.value = projectAddress(location.href);
  field.hidden = false;
  field.select();
  message.textContent = "Kopier lenken og send prosjektfilen separat.";
  navigator.clipboard?.writeText(field.value).then(() => {
    message.textContent = "Lenken er kopiert. Husk å sende selve prosjektfilen også.";
  }).catch(() => {});
}
