import {
  shipNames,
  point,
  encode,
  xy,
  task,
  fleetAtRandom,
  canPlace,
  fresh,
  score,
  outcome,
  createLink,
} from "./kafe-duell-regler.js?v=kd34";
import { chart, pointerPoint, ship } from "./kafe-duell-hav.js?v=kd34";
export { validDuelMessage } from "./kafe-duell-regler.js?v=kd34";

export function mountDuel(container, { self, opponent, send } = {}) {
  const solo = !opponent;
  const rival = opponent?.name || "Kaptein Mira";
  const root = document.createElement("section");
  root.className = "kd-duel";
  root.setAttribute("aria-label", "Koordinatduellen");
  root.innerHTML = `
  <div class="kd-head">
    <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true">
      <circle cx="24" cy="24" r="20" fill="#b1f3df" stroke="#62ccca" stroke-width="3"/>
      <path d="M24 1v8m0 30v8M1 24h8m30 0h8" stroke="#b1f3df" stroke-width="2"/>
      <path d="M34 9l-5 20-15 10 5-20z" fill="#13405b"/>
      <path d="M34 9l-5 20-10-10z" fill="#ed7656"/>
      <circle cx="24" cy="24" r="3" fill="white"/>
    </svg>
    <span class="kd-title"><small></small><strong>Koordinatduellen</strong></span>
    <div class="kd-scores" aria-live="polite">
      <span class="kd-you"></span><b>0</b><span>–</span><b>0</b><span class="kd-them"></span>
    </div>
  </div>
  <div class="kd-layout">
    <div class="kd-map">
      <canvas tabindex="0" aria-label="Sjøkart med x og y fra minus fire til fire. Klikk på et punkt eller bruk piltastene."></canvas>
    </div>
    <div class="kd-console">
      <div class="kd-challenge" aria-live="polite">
        <div class="kd-kicker"></div>
        <h3></h3>
        <p class="kd-clue"></p>
      </div>
      <div class="kd-fleet"></div>
      <button type="button" class="kd-random">Fordel skipene på nytt</button>
      <div class="kd-aim" role="group" aria-label="Koordinater">
        <label>x <input type="number" min="-4" max="4" step="1" aria-label="x-koordinat" /></label>
        <label>y <input type="number" min="-4" max="4" step="1" aria-label="y-koordinat" /></label>
      </div>
      <button type="button" class="kd-hint">Vis hint (−1 poeng)</button>
      <p class="kd-signal" role="status"></p>
      <button type="button" class="kd-go"></button>
      <p class="kd-peer"></p>
    </div>
  </div>
  <details class="kd-rules">
    <summary>Spilleregler og poeng</summary>
    <p>Velg hemmelige punkter til de tre skipene. På kartet er høyre positiv x og oppover positiv y. Det første tallet er alltid x. La det være minst ett punkt mellom skipene.</p>
    <p>I hver runde leter begge etter ett skip. Finn det fra det lyse punktet A. Velg et punkt med mus eller piltaster, eller skriv x og y i feltene. Forklar valget ditt før du slipper vannbomben.</p>
    <p>Tre forsøk per skip. Treff gir 3, 2 eller 1 poeng. Hint koster ett poeng, men et treff gir alltid minst ett. Etter tre bom får du se løsningen. Flest poeng etter tre runder vinner. Ta dere god tid!</p>
  </details>`;
  container.replaceChildren(root);
  const get = (s) => root.querySelector(s);
  get(".kd-title small").textContent = solo ? "Øvelse mot dataspiller" : "Sjøkart for to";
  get(".kd-you").textContent = self?.name || "Du";
  get(".kd-them").textContent = rival;
  const canvas = get(".kd-map canvas"),
    draw = chart(canvas);
  const kicker = get(".kd-kicker"),
    title = get("h3"),
    clue = get(".kd-clue"),
    fleet = get(".kd-fleet"),
    random = get(".kd-random"),
    aim = get(".kd-aim"),
    hint = get(".kd-hint"),
    signal = get(".kd-signal"),
    go = get(".kd-go"),
    peer = get(".kd-peer");
  const [x, y] = aim.querySelectorAll("input");
  let mine = fresh(),
    theirs = fresh(),
    ships = fleetAtRandom(),
    active = 0,
    hover = null;
  let frame,
    timer,
    retry,
    effect,
    message = "",
    closed = false;
  const setup = () => !mine.fleet.length;
  const ready = () => mine.fleet.length && theirs.fleet.length;
  const round = () => Math.min(mine.wave, theirs.wave, 2);
  const status = () => outcome(mine, theirs, round());
  const opponentStatus = () => outcome(theirs, mine, round());
  const playing = () => ready() && !status().done && !effect;
  const completed = () => round() === 2 && status().done && opponentStatus().done;
  const values = () => {
    const a = x.valueAsNumber,
      b = y.valueAsNumber;
    return Number.isInteger(a) && Number.isInteger(b) && Math.abs(a) <= 4 && Math.abs(b) <= 4
      ? encode(a, b)
      : null;
  };
  function select(p) {
    [x.value, y.value] = p == null ? ["", ""] : xy(p);
  }
  function paint() {
    const i = round(),
      target = theirs.fleet[i];
    draw({
      setup: !ready(),
      fleet: ships,
      index: ready() ? i : active,
      start: ready() ? task(i, target).start : null,
      shots: mine.plays[i],
      target,
      selection: playing() ? values() : null,
      effect,
      done: status().done,
      hover: setup() || playing() ? hover : null,
    });
  }
  const choices = shipNames.map((name, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML =
      "<canvas width='112' height='96' aria-hidden='true'></canvas><strong></strong><span></span>";
    b.querySelector("strong").textContent = name;
    const ctx = b.querySelector("canvas").getContext("2d");
    ctx.scale(2, 2);
    ship(ctx, i, 28, 26, 0.86);
    b.onclick = () => {
      active = i;
      message = "";
      render();
      canvas.focus({ preventScroll: true });
    };
    fleet.append(b);
    return b;
  });
  random.onclick = () => {
    ships = fleetAtRandom();
    active = 0;
    message = "";
    render();
  };
  function render() {
    if (closed) return;
    const i = round(),
      s = status(),
      t = opponentStatus();
    const points = root.querySelectorAll(".kd-scores b");
    points[0].textContent = score(mine, theirs);
    points[1].textContent = score(theirs, mine);
    const isSetup = setup();
    fleet.hidden = random.hidden = !isSetup;
    aim.hidden = !ready() || s.done;
    hint.hidden = aim.hidden || s.helped || mine.plays[i].length >= 2;
    go.hidden = false;
    go.disabled = false;
    signal.textContent = message;
    signal.classList.toggle("kd-good", s.hit);
    if (!ready()) {
      kicker.textContent = "Før avreise · 3 runder";
      title.textContent = isSetup ? "Skjul skipene dine" : "Flåten er klar";
      clue.textContent = isSetup
        ? "Skipene har fått hvert sitt punkt. Velg et skip og klikk på kartet for å flytte det."
        : "Du og " +
          rival +
          " leter etter ett skip om gangen. Dere får et matematisk spor i hver runde.";
      choices.forEach((b, j) => {
        b.setAttribute("aria-pressed", String(j === active));
        b.querySelector("span").textContent = point(ships[j]);
      });
      if (!message)
        signal.textContent = isSetup
          ? "Finn x langs den vannrette aksen og y langs den loddrette. Begge kan være negative."
          : "Du kan begynne når begge er klare.";
      go.textContent = isSetup ? "Jeg er klar" : "Venter på " + rival + " …";
      go.disabled = !isSetup;
      peer.textContent = solo
        ? "Finn tre skip på så få forsøk som mulig."
        : rival + (theirs.fleet.length ? " er klar." : " plasserer skip.");
    } else {
      const job = task(i, theirs.fleet[i]);
      kicker.textContent = "Runde " + (i + 1) + " av 3  ·  " + shipNames[i];
      title.textContent = job.title;
      clue.textContent = job.clue;
      const moves = mine.plays[i];
      const attempts = theirs.plays[i];
      peer.textContent =
        rival +
        (t.hit
          ? " fant " + shipNames[i] + " på " + point(ships[i]) + " på forsøk " + attempts.length + "."
          : t.done
            ? " er ferdig."
            : attempts.length
              ? " bommet på " + point(attempts.at(-1)) + " · " + (3 - attempts.length) + " igjen."
              : " leter etter " + shipNames[i] + ".");
      if (s.done) {
        const finished = completed();
        const a = score(mine, theirs),
          b = score(theirs, mine);
        const verdict = a === b ? "Uavgjort!" : a > b ? "Du vant!" : rival + " vant!";
        title.textContent = finished
          ? verdict
          : s.hit
            ? "Treff! +" + s.points + " poeng"
            : "Her lå skipet";
        if (finished) kicker.textContent = "Duellen er over · " + a + " – " + b;
        clue.textContent = job.answer;
        signal.textContent = job.talk;
        const waiting = mine.wave > i;
        go.disabled = waiting || !t.done;
        go.textContent = go.disabled
          ? "Venter på " + rival + " …"
          : finished
            ? "Spill igjen"
            : "Neste runde";
      } else {
        const p = values(),
          duplicate = p != null && moves.includes(p);
        const details =
          message ||
          (duplicate
            ? "Dette punktet er allerede prøvd."
            : moves.length
              ? "Bom på " + point(moves.at(-1)) + ". Prøv igjen!"
              : "Velg et punkt på kartet, eller skriv x og y.");
        signal.textContent = s.helped
          ? job.hint + (moves.length || message ? " " + details : "")
          : details;
        go.textContent = "Slipp vannbombe · " + (3 - moves.length) + " igjen";
        go.disabled = p == null || duplicate;
      }
    }
    paint();
  }
  function changed(a, b) {
    const previous = round(),
      wasReady = ready(),
      reset = mine.match !== a.match || (!a.fleet.length && mine.fleet.length);
    mine = a;
    theirs = b;
    if (reset) {
      cancelAnimationFrame(frame);
      effect = null;
      go.disabled = hint.disabled = x.disabled = y.disabled = false;
      ships = fleetAtRandom();
      active = 0;
    }
    if (reset || previous !== round() || (!wasReady && ready())) {
      select(null);
      hover = null;
      message = "";
    }
    if (!effect) render();
  }
  const link = solo ? null : createLink(send, changed);
  function bot() {
    if (closed || !ready()) return;
    const i = round(),
      s = opponentStatus();
    if (s.done) {
      if (mine.wave > i && i === 2) changed(fresh(mine.match + 1), fresh(mine.match + 1));
      else if (mine.wave > i) {
        changed(mine, { ...theirs, wave: i + 1 });
        planBot();
      }
      return;
    }
    let p = ships[i];
    if (theirs.plays[i].length === 0 && Math.random() < 0.68) {
      const [a, b] = xy(p);
      p = encode(a === 4 ? 3 : a + 1, b);
    }
    const plays = theirs.plays.map((shots, j) => (i === j ? [...shots, p] : shots));
    changed(mine, { ...theirs, plays });
    if (!opponentStatus().done) planBot();
  }
  function planBot() {
    clearTimeout(timer);
    timer = setTimeout(bot, 1450);
  }
  function update(next) {
    if (!solo) {
      link.update(next);
      return;
    }
    if (!ready()) {
      changed(next, { ...theirs, fleet: fleetAtRandom() });
      planBot();
    } else {
      changed(next, theirs);
      if (mine.wave > round()) bot();
    }
  }
  hint.onclick = () => update({ ...mine, hint: mine.hint | (1 << round()) });
  function launch() {
    const p = values(),
      i = round();
    if (!playing() || p == null || mine.plays[i].includes(p)) return;
    effect = { p, t: 0, hit: theirs.fleet[i] === p };
    go.disabled = hint.disabled = x.disabled = y.disabled = true;
    const start = performance.now();
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1100;
    function step(now) {
      if (closed) return;
      if (now - start < duration) {
        effect.t = Math.max(0, (now - start) / duration);
        paint();
        frame = requestAnimationFrame(step);
        return;
      }
      effect = null;
      hover = null;
      message = "";
      go.disabled = hint.disabled = x.disabled = y.disabled = false;
      select(null);
      const plays = mine.plays.map((shots, j) => (i === j ? [...shots, p] : shots));
      update({ ...mine, plays });
    }
    frame = requestAnimationFrame(step);
  }
  go.onclick = () => {
    if (effect || go.disabled) return;
    if (setup()) update({ ...mine, fleet: [...ships] });
    else if (playing()) launch();
    else if (ready() && status().done && opponentStatus().done && mine.wave === round())
      update({ ...mine, wave: mine.wave + 1 });
  };
  function selectPosition(p) {
    if (p == null || effect) return;
    if (setup()) {
      if (!canPlace(ships, active, p)) {
        const [a, b] = xy(p);
        message =
          active === 0 && !a
            ? "Luna må ligge utenfor y-aksen."
            : active === 2 && !a && !b
              ? "Polaris må ligge utenfor origo."
              : "La det være minst ett punkt mellom skipene.";
      } else {
        ships[active] = p;
        message = shipNames[active] + " ligger nå på " + point(p) + ".";
        active = (active + 1) % 3;
      }
    } else if (playing()) {
      select(p);
      message = "";
    }
    hover = null;
    render();
  }
  canvas.onclick = (e) => selectPosition(pointerPoint(canvas, e));
  canvas.onpointermove = (e) => {
    if (e.pointerType === "touch") return;
    const p = pointerPoint(canvas, e);
    if (p !== hover) {
      hover = p;
      paint();
    }
  };
  canvas.onpointerleave = () => {
    hover = null;
    paint();
  };
  canvas.onkeydown = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || (!setup() && !playing())) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      if (setup()) selectPosition(hover);
      else launch();
      return;
    }
    const delta = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[
      e.key
    ];
    if (!delta) return;
    e.preventDefault();
    const [a, b] = xy(hover ?? (setup() ? ships[active] : values()) ?? 40);
    const clamp = (n) => Math.min(4, Math.max(-4, n));
    const p = encode(clamp(a + delta[0]), clamp(b + delta[1]));
    if (setup()) {
      hover = p;
      signal.textContent = "Punkt " + point(p) + ". Trykk Enter for å velge.";
      paint();
    } else selectPosition(p);
  };
  for (const input of [x, y]) {
    input.oninput = () => {
      message = x.validity.valid && y.validity.valid ? "" : "Bruk hele tall fra −4 til 4.";
      render();
    };
    input.onkeydown = (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      if (input === x && !y.value) y.focus();
      else launch();
    };
  }
  if (link) retry = setInterval(() => link.retry(), 4000);
  render();
  return {
    receive: (packet) => link?.receive(packet),
    destroy: () => {
      closed = true;
      clearTimeout(timer);
      clearInterval(retry);
      cancelAnimationFrame(frame);
      link?.close();
      root.remove();
    },
  };
}
