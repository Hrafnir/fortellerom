(() => {
  const $ = (selector) => document.querySelector(selector);
  const guide = $("#guide");
  for (const link of document.querySelectorAll(".explain")) {
    link.setAttribute("aria-haspopup", "dialog");
    link.addEventListener("click", (event) => {
      if (typeof guide.showModal !== "function") return;
      event.preventDefault();
      guide.showModal();
    });
  }
  guide.addEventListener("click", (event) => {
    if (event.target !== guide) return;
    const rect = guide.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      guide.close();
  });

  const scene = $(".scene"),
    prompt = $(".prompt"),
    spark = $("#spark"),
    dismiss = $("#dismiss");
  const friends = Array.from(document.querySelectorAll(".friend"));
  const motion = $("#motion"),
    reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const canvas = $(".wave canvas"),
    ctx = canvas.getContext("2d");
  const pointer = { x: 0, y: 0, goalX: 0, goalY: 0, wave: -1 };
  let animate = !reduced.matches;
  const pref = "kafedialog-motion";
  try {
    const user = localStorage.getItem(pref);
    if (user && !reduced.matches) animate = user === "on";
  } catch {
    /* Some school browsers disable storage. */
  }

  // A small conversation starter for each voice, chosen locally.
  const questions = {
    curious: [
      "Hvordan ville hverdagen vært uten klokker?",
      "Hva er det smarteste vi kan lære av dyr?",
      "Kan man høre noe i verdensrommet?",
      "Hvis null er ingenting, hvorfor trenger vi det?",
      "Hvordan kan vi vite at noe er sant?",
      "Kan noe være levende uten å ha en hjerne?",
    ],
    think: [
      "Er det alltid riktig å fortelle sannheten?",
      "Hva gjør noen til en god lytter?",
      "Hva ville du endret på skolen din?",
      "Når er det bra å være uenig?",
      "Kan man være modig uten å være redd?",
      "Hva har du lært av å gjøre feil?",
    ],
    imagine: [
      "Hvilket fag ville du funnet opp?",
      "Hvordan ville du forklart en farge uten ord?",
      "Hva hadde skjedd om alle kunne lese tanker?",
      "Kan en robot være en venn?",
      "Hvor ville du reist med en tidsmaskin?",
      "Hva burde folk om hundre år få vite om oss?",
    ],
  };
  let speaker = -1;
  const last = new Map();
  function ask(i) {
    const friend = friends[i],
      topic = friend.dataset.character;
    const list = questions[topic];
    const n = last.has(topic)
      ? (last.get(topic) + 1) % list.length
      : Math.floor(Math.random() * list.length);
    last.set(topic, n);
    speaker = i;
    prompt.classList.add("asking");
    dismiss.hidden = false;
    $("#spark span").textContent = list[n];
    spark.setAttribute("aria-label", list[n] + " Nytt spørsmål");
    if (!animate) return;
    burst(friend);
    const face = friend.querySelector(".expression");
    face.animate(
      [
        { transform: "translate(0,0)" },
        { transform: "translate(0,-7px) scale(1.04)", offset: 0.32 },
        { transform: "translate(0,2px)", offset: 0.65 },
        { transform: "translate(0,0)" },
      ],
      { duration: 510, easing: "ease-out" },
    );
    prompt.animate(
      [
        { opacity: 0.5, transform: "translateY(-7px) scale(.94)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 250, easing: "ease-out" },
    );
    wavePulse = 1;
  }
  friends.forEach((friend, i) => friend.addEventListener("click", () => ask(i)));
  spark.addEventListener("click", () => ask((speaker + 1) % friends.length));
  function closeQuestion() {
    speaker = -1;
    prompt.classList.remove("asking");
    $("#spark span").textContent = "Trykk på oss!";
    spark.setAttribute("aria-label", "Trykk på oss for å få et samtalespørsmål");
    if (document.activeElement === dismiss) spark.focus({ preventScroll: true });
    dismiss.hidden = true;
  }
  dismiss.addEventListener("click", closeQuestion);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !guide.open && speaker !== -1) closeQuestion();
  });
  prompt.hidden = false;

  // Draw each little spray independently of the illustration's movement.
  const colors = ["#ff7b48", "#7654ce", "#16af74", "#ffbb1b"];
  function burst(friend) {
    const a = friend.getBoundingClientRect(),
      b = scene.getBoundingClientRect();
    for (let i = 0; i < 12; i++) {
      const angle = ((i + Math.random() * 0.7) * Math.PI) / 6;
      const bit = document.createElement("i");
      bit.className = "confetti";
      bit.style.left = a.left - b.left + a.width * (0.5 + Math.cos(angle) * 0.45) + "px";
      bit.style.top = a.top - b.top + a.height * (0.5 + Math.sin(angle) * 0.4) + "px";
      bit.style.background = colors[i % colors.length];
      bit.style.borderRadius = i % 3 === 0 ? "50%" : "2px";
      scene.append(bit);
      const dx = Math.cos(angle) * a.width * 0.27,
        dy = Math.sin(angle) * a.height * 0.3;
      const fly = bit.animate(
        [
          { transform: "scale(0)" },
          {
            transform: "translate(" + dx * 0.55 + "px," + (dy * 0.6 - 12) + "px) rotate(120deg)",
            opacity: 1,
            offset: 0.3,
          },
          { transform: "translate(" + dx + "px," + (dy + 18) + "px) rotate(290deg) scale(.5)", opacity: 0 },
        ],
        { duration: 630 + Math.random() * 230, easing: "cubic-bezier(.15,.65,.38,1)" },
      );
      fly.onfinish = fly.oncancel = () => bit.remove();
    }
  }

  // A decorative voice trace. It uses no microphone or audio input.
  let waveWidth = 0,
    waveHeight = 0,
    wavePulse = 0,
    waveRect,
    sceneRect;
  const peaks = [
    [0.09, 0.24, 0.04],
    [0.24, 0.7, 0.05],
    [0.32, 0.45, 0.04],
    [0.5, 0.88, 0.055],
    [0.68, 0.35, 0.07],
    [0.8, 0.74, 0.04],
    [0.92, 0.22, 0.03],
  ];
  let columns = [];
  function measure() {
    sceneRect = scene.getBoundingClientRect();
    waveRect = canvas.getBoundingClientRect();
    waveWidth = waveRect.width;
    waveHeight = waveRect.height;
    if (!waveWidth) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(waveWidth * dpr);
    canvas.height = Math.round(waveHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.floor(waveWidth / 8);
    columns = Array.from({ length: count }, (_, i) => {
      const x = (i + 0.5) / count;
      const level = peaks.reduce((n, [p, m, w]) => n + m * Math.exp(-(((x - p) / w) ** 2)), 0);
      return { x, level };
    });
    drawWave(0);
  }
  function drawWave(t) {
    if (!waveWidth) return;
    const palette = ["#64c99e", "#ffaf50", "#b69beb"];
    ctx.clearRect(0, 0, waveWidth, waveHeight);
    ctx.lineCap = "round";
    ctx.lineWidth = 4;
    for (let i = 0; i < columns.length; i++) {
      const { x, level } = columns[i];
      const hover = pointer.wave < 0 ? 0 : Math.max(0, 1 - Math.abs(pointer.wave - x) * 10);
      const variation = 0.61 + 0.23 * Math.sin(4 * t + i * 2.35) + 0.15 * Math.sin(i * 4.8 - 6 * t);
      const height = waveHeight * 0.46 * Math.min(1, (level + hover * 0.82 + wavePulse * 0.62) * variation);
      ctx.strokeStyle = palette[x < 0.38 ? 0 : x < 0.6 ? 1 : 2];
      ctx.globalAlpha = Math.min(1, 0.47 + level * 0.53 + hover);
      ctx.beginPath();
      ctx.moveTo(x * waveWidth, waveHeight / 2 - height);
      ctx.lineTo(x * waveWidth, waveHeight / 2 + height + 0.15);
      ctx.stroke();
    }
  }

  // Look around without measuring the page on every pointer event.
  function rest() {
    pointer.goalX = pointer.goalY = 0;
    pointer.wave = -1;
  }
  window.addEventListener(
    "pointermove",
    (e) => {
      if (!animate || guide.open || e.pointerType === "touch") return;
      const norm = (value) => Math.max(-1, Math.min(1, value));
      pointer.goalX = norm(((e.clientX - sceneRect.left) / sceneRect.width) * 2 - 1);
      pointer.goalY = norm(((e.clientY - sceneRect.top) / sceneRect.height) * 2 - 1);
      const withinWave = e.clientY >= waveRect.top && e.clientY <= waveRect.bottom && waveWidth;
      pointer.wave = withinWave ? (e.clientX - waveRect.left) / waveWidth : -1;
    },
    { passive: true },
  );
  document.documentElement.addEventListener("pointerleave", rest);
  window.addEventListener("blur", rest);
  window.addEventListener("scroll", measure, { passive: true });
  window.addEventListener("resize", measure);
  if ("ResizeObserver" in window) new ResizeObserver(measure).observe(scene);
  let frame,
    lastFrame = 0,
    elapsed = 0;
  const heads = friends.map((group, i) => ({
    group,
    look: group.querySelector(".look"),
    blink: group.querySelector(".blink"),
    mouth: group.querySelector(".mouth"),
    nextBlink: 2.3 + i * 1.4,
    hover: 0,
    isOver: false,
  }));
  heads.forEach((head) => {
    head.group.addEventListener("pointerenter", (e) => {
      head.isOver = e.pointerType !== "touch";
    });
    head.group.addEventListener("pointerleave", () => {
      head.isOver = false;
    });
  });
  // The two foreground characters also react to the corresponding role.
  for (const [selector, head] of [
    [".pupil", heads[2]],
    [".teacher", heads[1]],
  ]) {
    const link = $(selector);
    const react = () => {
      head.isOver =
        link.matches(":focus-visible") || (matchMedia("(hover:hover)").matches && link.matches(":hover"));
      if (head.isOver && animate) {
        head.nextBlink = elapsed + 0.14;
        wavePulse = 0.55;
      }
    };
    for (const event of ["pointerenter", "pointerleave", "focus", "blur"])
      link.addEventListener(event, react);
  }
  function render(now) {
    frame = requestAnimationFrame(render);
    if (now - lastFrame < 1000 / 36) return;
    const dt = Math.min(0.06, (now - lastFrame) / 1000);
    lastFrame = now;
    elapsed += dt;
    const t = elapsed;
    pointer.x += (pointer.goalX - pointer.x) * dt * 7;
    pointer.y += (pointer.goalY - pointer.y) * dt * 7;
    heads.forEach((h, i) => {
      const phase = t * 1.34 + i * 2;
      h.hover += (Number(h.isOver) - h.hover) * dt * 8;
      const dx = Math.cos(phase * 0.8) * 3 + pointer.x * (i === 0 ? -5 : 5);
      const dy = Math.sin(phase) * 7 - h.hover * 10 + pointer.y * (i === 0 ? -4 : 4);
      const spin = Math.cos(phase * 0.83) * 1.4 + h.hover * (i === 1 ? -4 : 3);
      h.group.style.transform =
        "translate(" + dx + "px," + dy + "px) rotate(" + spin + "deg) scale(" + (1 + 0.035 * h.hover) + ")";
      h.look.style.transform = "translate(" + pointer.x * 8 + "px," + pointer.y * 6 + "px)";
      const blink = Math.abs(h.nextBlink - t);
      h.blink.style.transform = blink < 0.12 ? "scaleY(" + Math.max(0.085, blink / 0.12) + ")" : "";
      if (t - h.nextBlink > 0.13) h.nextBlink = t + 3 + Math.random() * 5;
      h.mouth.style.transform =
        "scale(" + (1 + h.hover * 0.08) + "," + (1 + h.hover * 0.16 + 0.045 * Math.sin(phase * 2)) + ")";
    });
    wavePulse *= 0.94;
    drawWave(t);
  }
  function syncMotion() {
    cancelAnimationFrame(frame);
    if (!animate || document.hidden || guide.open) return;
    lastFrame = performance.now();
    frame = requestAnimationFrame(render);
  }
  function setMotion(on) {
    animate = on;
    document.documentElement.classList.toggle("still", !on);
    $("#motion span").textContent = on ? "Stopp bevegelse" : "Start bevegelse";
    if (!on) {
      rest();
      wavePulse = 0;
      for (const effect of scene.getAnimations({ subtree: true })) effect.cancel();
      for (const node of document.querySelectorAll(".friend,.look,.blink,.mouth"))
        node.style.transform = "";
    }
    drawWave(0);
    syncMotion();
  }
  motion.addEventListener("click", () => {
    setMotion(!animate);
    try {
      localStorage.setItem(pref, animate ? "on" : "off");
    } catch {}
  });
  reduced.addEventListener?.("change", (e) => setMotion(!e.matches));
  document.addEventListener("visibilitychange", syncMotion);
  new MutationObserver(syncMotion).observe(guide, { attributes: true, attributeFilter: ["open"] });
  measure();
  motion.hidden = false;
  setMotion(animate);
})();
