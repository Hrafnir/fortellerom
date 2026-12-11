import { cameraConstraints, recordingOptions } from "./kafe-settings.js";

const $ = (id) => document.getElementById(id);

export function pupilView({ practice = false, code = "" } = {}) {
  $("student").innerHTML = `
    <form id="join" class="panel card">
      <h2>Finn kafébordet ditt</h2>
      <p id="joinHelp"></p>
      <label id="codeLabel">Gruppekode<input id="code" required maxlength="24" autocapitalize="characters" autocomplete="off" placeholder="XXXXX-XXXXX"></label>
      <label>Ditt navn<input id="name" required maxlength="60" autocomplete="given-name"></label>
      <button type="submit" class="primary" id="joinPupil">Bli med</button>
      <details id="recordInfo"><summary>Læreren får opptaket av deg og tavlen din</summary>
        <p>Læreren får navnet ditt, bilde, lyd og det du viser på tavlen. Elevene ved bordet ditt kan se det du tegner, skriver og peker på. Du får en lokal elevfil på maskinen din. Serverkopien lagres privat til læreren har lastet den ned og bekreftet sletting.</p>
      </details>
    </form>
    <section id="desk" hidden>
      <div class="teacher-banner" id="teacherBanner" role="alert" hidden><strong>Beskjed fra læreren</strong><p></p></div>
      <div class="section-title"><h2 id="groupName"></h2><strong id="pupilState" role="status"></strong></div>
      <div id="workspace" class="student-layout pupil-workspace">
        <div class="panel card equipment">
          <h2 id="myName"></h2>
          <p id="uploadState" role="status"></p>
          <button type="button" class="primary" id="camera">Klargjør kamera og mikrofon</button>
          <video id="preview" playsinline autoplay muted hidden aria-label="Forhåndsvisning fra kameraet ditt"></video>
          <button type="button" class="primary" id="practiceStart" hidden>Start prøveopptak</button>
          <button type="button" class="primary" id="confirmFrame" hidden>Jeg er klar</button>
          <button type="button" id="syncMark" hidden>Sett synkmerke</button><span id="markState" role="status"></span>
          <button type="button" id="endMine" hidden>Avslutt mitt opptak</button>
          <button type="button" id="retry" hidden>Prøv levering igjen</button>
        </div>
        <div class="panel card task-card">
          <h2>Oppgaven</h2><p id="prompt"></p>
          <div class="gallery" id="choices" aria-label="Velg tavlebakgrunn"></div>
          <div id="picture" class="picture-stage"></div>
          <div id="boardTools" class="board-tools" hidden></div>
        </div>
      </div>
    </section>`;
  const linked = /^[A-Z2-9]{10}$/.test(
    code.replace(/[-\s]/g, "").toUpperCase(),
  );
  $("code").value = code;
  $("codeLabel").hidden = practice || linked;
  $("code").required = !practice;
  $("recordInfo").hidden = practice;
  $("joinHelp").textContent = practice
    ? "Bruk testnavnet eller skriv ditt eget. Opptaket blir på maskinen din. Du kan spille det av etterpå."
    : linked
      ? "Bordet er valgt. Skriv navnet ditt for å bli med."
      : "Skriv gruppekoden fra læreren og navnet ditt.";
  if (practice) $("name").value = "Testelev";
  else {
    const a = document.createElement("a");
    a.href = "./test-elev.html?lokal";
    a.textContent =
      "Har du klassekode og bordkode, en oppgavekode eller en bordfil? Åpne elevsiden";
    $("join").append(a);
  }
}

export function openDesk(group, name, task) {
  $("join").hidden = true;
  $("desk").hidden = false;
  $("groupName").textContent = group;
  $("myName").textContent = name;
  $("prompt").textContent = task;
}

export function pictureChoices(images, choose, hide, pages) {
  const fragment = document.createDocumentFragment();
  function choiceButton(item) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.image = item.id;
    b.textContent = item.title;
    b.onclick = () => choose(item.id || null);
    return b;
  }
  if (pages) {
    const tabs = document.createElement("div");
    tabs.className = "board-pages";
    tabs.setAttribute("role", "group");
    tabs.setAttribute("aria-label", "Tavler");
    tabs.append(choiceButton({ id: "", title: "Tavle 1" }));
    for (const page of pages.items) tabs.append(choiceButton(page));
    const add = document.createElement("button");
    add.type = "button";
    add.className = "new-board";
    add.textContent = "Ny tavle";
    add.setAttribute("aria-label", "Ny tavle");
    add.title = "Åpne en tom tavle. Tegningene på de andre tavlene blir liggende.";
    add.onclick = () => pages.create(add);
    tabs.append(add);
    if (pages.math) {
      const math = document.createElement("button");
      math.type = "button";
      math.className = "new-board new-math";
      math.textContent = "Regnetavle";
      math.title = "Regn med brøker, ligninger og uttrykk på en ny rutet tavle.";
      math.onclick = () => pages.math(math);
      tabs.append(math);
    }
    fragment.append(tabs);
  } else fragment.append(choiceButton({ id: "", title: "Blank tavle" }));
  for (const item of images) {
    const b = choiceButton(item);
    if (item.url) {
      const img = new Image();
      img.loading = "lazy";
      img.decoding = "async";
      img.src = item.url;
      img.alt = "";
      b.prepend(img);
    }
    if (hide && item.id) {
      const card = document.createElement("div"),
        control = document.createElement("button");
      card.className = "shared-picture";
      control.type = "button";
      control.className = "subtle";
      control.textContent = "Skjul for meg";
      control.setAttribute("aria-label", "Skjul " + item.title + " for meg");
      control.onclick = () => hide(item.id);
      card.append(b, control);
      fragment.append(card);
    } else fragment.append(b);
  }
  $("choices").replaceChildren(fragment);
}

export function selectPicture(board, image, id, sheet) {
  board.setImage(id, image?.url, sheet);
  for (const b of $("choices").querySelectorAll("button[data-image]"))
    b.setAttribute("aria-pressed", String((b.dataset.image || null) === id));
}

export async function openCamera(resolution, format) {
  if (!window.MediaRecorder || !navigator.mediaDevices?.getUserMedia)
    throw Error(
      "Nettleseren kan ikke ta opp her. Åpne lenken i et vanlig nettleservindu på maskinen.",
    );
  recordingOptions(resolution, format);
  return navigator.mediaDevices.getUserMedia(cameraConstraints(resolution));
}

export function cameraHelp(error) {
  switch (error.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Kamera eller mikrofon er blokkert. Åpne nettstedstillatelsene ved adresselinjen, tillat begge og prøv igjen.";
    case "NotFoundError":
      return "Nettleseren finner ikke kamera eller mikrofon. Koble til utstyret og prøv igjen.";
    case "NotReadableError":
      return "Kameraet eller mikrofonen kan være i bruk. Lukk andre programmer som bruker utstyret, og prøv igjen.";
    case "OverconstrainedError":
      return "Kameraet støtter ikke denne opptaksstørrelsen. Prøv et annet kamera eller be læreren velge en annen størrelse.";
    default:
      return error.message || "Kunne ikke åpne kamera og mikrofon. Prøv igjen.";
  }
}
