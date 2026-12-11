// Connection notes can be exchanged as files (e.g. AirDrop) or clipboard text.
export function directPanel(container, transport) {
  const content = document.createElement("div");
  content.className = "picture-picker";
  content.innerHTML = `
    <p>Bruk samme lokale nett. Én elev inviterer de andre, én om gangen. Del koblingsfilene med for eksempel AirDrop, eller kopier teksten.</p>
    <div class="actions" data-part="roles">
      <button type="button" data-part="host">Jeg inviterer</button>
      <button type="button" data-part="guest">Jeg har en invitasjon</button>
    </div>
    <div class="picture-picker" data-part="output" hidden>
      <strong data-part="sendHelp"></strong>
      <div class="actions">
        <button type="button" data-part="download"></button>
        <button type="button" data-part="copy">Kopier tekst</button>
      </div>
      <textarea data-part="copyText" rows="2" readonly aria-label="Koblingstekst til kopiering" hidden></textarea>
    </div>
    <div class="picture-picker" data-part="input" hidden>
      <label><span data-part="receiveHelp"></span>
        <input type="file" accept=".kafekobling,text/plain" data-part="file">
      </label>
      <details data-part="pasteBox"><summary>Lim inn koblingstekst</summary>
        <label>Koblingstekst<textarea rows="2" spellcheck="false" data-part="paste"></textarea></label>
        <button type="button" data-part="apply">Bruk teksten</button>
      </details>
    </div>
    <button type="button" data-part="again" hidden></button>
    <button class="subtle" type="button" data-part="back" hidden>Velg rolle på nytt</button>
    <p role="status" data-part="status"></p>`;
  container.replaceChildren(content);
  const get = (id) => content.querySelector('[data-part="' + id + '"]');
  let pending = false,
    host,
    outgoing,
    closed = false;
  const status = (text) => {
    get("status").textContent = text;
  };
  function input(label) {
    get("input").hidden = false;
    get("receiveHelp").textContent = label;
    get("pasteBox").open = false;
    get("paste").value = get("file").value = "";
  }
  function output(note) {
    outgoing = note;
    get("output").hidden = false;
    get("sendHelp").textContent = host
      ? "Send invitasjonen til én medelev."
      : "Send svaret tilbake til eleven som inviterte deg.";
    get("download").textContent = host
      ? "Last ned invitasjon"
      : "Last ned svar";
    get("copyText").value = note;
    get("copyText").hidden = true;
  }
  function another(label) {
    get("again").textContent = label;
    get("again").hidden = false;
  }
  async function run(action) {
    if (pending || closed) return;
    pending = true;
    try {
      await action();
    } catch (error) {
      if (!closed)
        status(error.message || "Klarte ikke å åpne koblingen. Prøv igjen.");
    } finally {
      pending = false;
    }
  }
  async function invite() {
    get("roles").hidden = true;
    if (host === undefined) get("back").hidden = false;
    host = true;
    get("again").hidden = get("output").hidden = get("input").hidden = true;
    status("Lager invitasjon …");
    another("Lag ny invitasjon");
    const note = await transport.offer();
    if (closed) return;
    output(note);
    input("Åpne svarfilen du får tilbake");
    status("");
  }
  function join() {
    transport.chooseRole(false);
    get("back").hidden = false;
    host = false;
    get("roles").hidden = get("again").hidden = get("output").hidden = true;
    input("Åpne invitasjonsfilen fra medeleven");
    status("");
  }
  async function receive(text) {
    if (host) {
      await transport.accept(text);
      if (closed) return;
      get("input").hidden = get("output").hidden = true;
      status("Kobler til medeleven …");
    } else {
      const note = await transport.answer(text);
      if (closed) return;
      output(note);
      get("input").hidden = true;
      another("Bruk en ny invitasjon");
      status("Venter på at medeleven åpner svaret ditt.");
    }
  }
  get("host").onclick = () => run(invite);
  get("guest").onclick = () => run(join);
  get("again").onclick = () => run(host ? invite : join);
  get("back").onclick = () =>
    run(() => {
      transport.resetRole();
      host = undefined;
      get("roles").hidden = false;
      get("input").hidden =
        get("output").hidden =
        get("again").hidden =
        get("back").hidden =
          true;
      get("host").focus();
      status("");
    });
  get("file").onchange = () =>
    run(async () => {
      const file = get("file").files[0];
      get("file").value = "";
      if (!file) return;
      if (file.size > 128 * 1024)
        throw Error("Velg en liten .kafekobling-fil fra medeleven.");
      await receive(await file.text());
    });
  get("apply").onclick = () => run(() => receive(get("paste").value));
  get("download").onclick = () => {
    const url = URL.createObjectURL(
      new Blob([outgoing], { type: "text/plain" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = (host ? "Invitasjon" : "Svar") + ".kafekobling";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  get("copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(outgoing);
      status(host ? "Invitasjonen er kopiert." : "Svaret er kopiert.");
    } catch {
      const field = get("copyText");
      field.hidden = false;
      field.focus();
      field.select();
      status("Kopier den markerte teksten.");
    }
  };
  return {
    connected(isHost, seats) {
      get("back").hidden = true;
      get("input").hidden = get("output").hidden = get("again").hidden = true;
      status("Direktekoblingen er klar.");
      if (isHost && seats < 3) another("Inviter neste elev");
    },
    lost(message, isHost, seats, pairing) {
      get("back").hidden = seats > 0;
      status(message);
      if (pairing) return;
      get("input").hidden = get("output").hidden = true;
      another(isHost ? "Lag ny invitasjon" : "Bruk en ny invitasjon");
    },
    close() {
      closed = true;
      content.remove();
    },
  };
}
