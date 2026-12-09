import { API, request, estimate, sizeText, prettyCode } from "./klasse-api.js";
import { downloadBoards } from "./kafe-bord.js";
import { pupilView } from "./klasse-elevvisning.js";
import { studentMode } from "./klasse-elev.js";
import { exportClass, zipName } from "./klasse-eksport.js";
import { el } from "./view.js";
import { prepareImage } from "./kafe-room.js";
const $ = (id) => document.getElementById(id),
  message = (t) => ($("message").textContent = t);
let token = sessionStorage.getItem("klasse-teacher") || "",
  active = null,
  common = true,
  timer,
  busy = false,
  loading = false;
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.has("teacher")) {
  token = hash.get("teacher");
  sessionStorage.setItem("klasse-teacher", token);
  history.replaceState(null, "", location.pathname);
}
if (token && Number(token.split(".")[0]) <= Date.now()) {
  token = "";
  sessionStorage.removeItem("klasse-teacher");
}
const call = (path, method = "GET", data) =>
  request(path, { token, method, data });
const operate = async (fn) => {
  if (busy) return;
  busy = true;
  try {
    await fn();
  } catch (e) {
    if (e.name !== "AbortError") message(e.message);
    if (e.status === 401) $("login").hidden = false;
  } finally {
    busy = false;
  }
};
const phaseNames = {
  draft: "Utkast",
  open: "Innsjekking",
  recording: "Opptak pågår",
  stopped: "Samler inn",
  sealed: "Klar til nedlasting",
  deleting: "Sletting pågår",
};
const field = (title, control) => {
  const node = el("label", "", title);
  node.append(control);
  return node;
};
const fields = Array.from({ length: 10 }, (_, i) => {
  const box = el("fieldset", "group-plan"),
    names = el("textarea"),
    task = el("textarea"),
    pics = el("input");
  names.rows = 2;
  names.placeholder = "Ett navn per linje";
  task.rows = 3;
  task.maxLength = 3000;
  pics.type = "file";
  pics.multiple = true;
  pics.accept = "image/jpeg,image/png,image/webp,image/avif";
  const taskField = field("Oppgave", task),
    picField = field("Oppgavebilder", pics);
  box.append(
    el("legend", "", "Bord " + (i + 1)),
    field("Elever (valgfritt)", names),
    taskField,
    picField,
  );
  $("groupPlans").append(box);
  return { box, names, task, pics, taskField, picField };
});
function layout(isCommon) {
  common = isCommon;
  $("commonFields").hidden = !common;
  $("commonTask").required = common;
  $("common").setAttribute("aria-pressed", String(common));
  $("different").setAttribute("aria-pressed", String(!common));
  for (const g of fields) {
    g.taskField.hidden = common;
    g.picField.hidden = common;
    g.task.required = !common;
  }
}
$("common").onclick = () => layout(true);
$("different").onclick = () => layout(false);
layout(true);
const split = (text) =>
  text
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
$("distribute").onclick = () => {
  const names = split($("names").value);
  if (names.length > 30) {
    message("Klasselisten har mer enn 30 navn.");
    return;
  }
  fields.forEach(
    (g, i) => (g.names.value = names.slice(i * 3, i * 3 + 3).join("\n")),
  );
  message(names.length + " navn fordelt på bordene.");
};
$("minutes").oninput = () => {
  $("estimate").textContent =
    "Beregnet opptaksplass for 30 elever · " +
    sizeText(
      estimate(
        Math.max(0, Number($("minutes").value) || 0),
        $("resolution").value,
      ),
    ) +
    " ved " +
    $("resolution").value +
    "p. Faktisk størrelse varierer.";
};
$("resolution").onchange = $("minutes").oninput;
$("minutes").oninput();
function mode(student) {
  $("teacher").hidden = student;
  $("student").hidden = !student;
  $("teacherTab").setAttribute("aria-pressed", String(!student));
  $("studentTab").setAttribute("aria-pressed", String(student));
}
$("teacherTab").onclick = () => mode(false);
$("studentTab").onclick = () => mode(true);
mode(hash.has("gruppe") || hash.has("elev"));
const invited = hash.has("gruppe") || hash.has("elev");
if (invited) {
  $("teacherTab").parentElement.hidden = true;
  document.querySelector(".topbar nav").hidden = true;
}
pupilView({ code: hash.get("gruppe") || "" });
studentMode(message);
$("login").href = API + "/laerer";
$("login").hidden = !!token;
$("logout").hidden = !token;
$("logout").onclick = () => {
  sessionStorage.removeItem("klasse-teacher");
  location.reload();
};
function resetDashboard() {
  clearInterval(timer);
  active = null;
  $("dashboard").hidden = true;
  $("plan").hidden = false;
  $("library").hidden = !token;
}
async function list() {
  if (!token) return;
  const rows = await call("/classes");
  $("library").hidden = false;
  $("saved").replaceChildren(
    ...rows.map((c) => {
      const row = el("div", "library-row"),
        b = el("button", "", "Åpne");
      b.onclick = () => operate(() => open(c.id));
      row.append(
        el("strong", "", c.title),
        el("span", "", phaseNames[c.phase]),
        b,
      );
      return row;
    }),
  );
  if (!rows.length)
    $("saved").textContent = "Ingen klasseøkter på serveren ennå.";
}
$("newClass").onclick = () => {
  $("plan").hidden = false;
  $("classTitle").focus();
};
$("back").onclick = () => {
  if (busy) return;
  resetDashboard();
  list().catch((e) => message(e.message));
};
$("plan").onsubmit = (e) => {
  e.preventDefault();
  const local = e.submitter?.id === "makeBoards";
  operate(async () => {
    if (!local && !token) {
      message("Logg inn som lærer før du oppretter en økt.");
      $("login").focus();
      return;
    }
    const images = new Map();
    async function transform(files) {
      if (files.length > 12)
        throw Error("Bruk maksimalt 12 bilder per oppgave.");
      const out = [];
      for (const f of files) {
        const img = await prepareImage(f);
        img.title = img.title.slice(0, 100);
        images.set(img.id, img.blob);
        out.push({ id: img.id, title: img.title });
      }
      return out;
    }
    const shared = common ? await transform($("commonPics").files) : [],
      groups = [];
    for (const g of fields) {
      const names = split(g.names.value);
      if (names.length > 3) throw Error("Hvert bord har tre elevplasser.");
      groups.push({
        task: (common ? $("commonTask") : g.task).value.trim(),
        names,
        images: common ? shared : await transform(g.pics.files),
      });
    }
    const plan = {
      title: $("classTitle").value.trim(),
      resolution: Number($("resolution").value),
      format: $("format").value,
      groups,
    };
    if (local) {
      await downloadBoards(plan, images);
      message(
        "Bordfilene er klare. Pakk ut ZIP-filen og gi hver gruppe sin bordfil. Elevene åpner den under «Ta opp med bordfil».",
      );
      return;
    }
    message("Oppretter ti bord …");
    const c = await call("/classes", "POST", plan);
    try {
      for (const [id, blob] of images)
        await request("/classes/" + c.id + "/image/" + id, {
          token,
          method: "PUT",
          data: blob,
        });
      await call("/classes/" + c.id + "/open", "POST");
    } catch (e) {
      await open(c.id);
      throw e;
    }
    await open(c.id);
    message("Økten er åpen. Del gruppekoden eller elevlenken for hvert bord.");
  });
};
const receiptKey = (c) => "nedlasting/" + c.id + "/" + c.revision;
function render(c) {
  active = c;
  $("dashTitle").textContent = c.title;
  $("instructionForm").hidden = c.phase !== "recording";
  const last = c.messages?.at(-1);
  $("lastInstruction").textContent = last
    ? (last.group ? "Bord " + last.group : "Alle bord") + " · " + last.text
    : "";
  $("phase").textContent = phaseNames[c.phase];
  const ready = c.seats.filter((s) => s.ready).length,
    done = c.seats.filter((s) => s.done).length;
  $("countReady").textContent = ready + " / 30";
  $("countDone").textContent = done + " / " + ready;
  $("received").textContent = sizeText(
    c.seats.reduce(
      (a, s) =>
        a +
        (s.done ? s.parts.reduce((n, p) => n + p.size, 0) : s.received || 0),
      0,
    ),
  );
  $("recover").hidden = c.phase !== "stopped" || done >= ready;
  $("start").hidden = c.phase !== "open";
  $("start").disabled = !ready;
  $("stop").hidden = c.phase !== "recording";
  $("download").hidden = !["stopped", "sealed"].includes(c.phase);
  $("download").disabled = !done || done < ready;
  $("cancel").hidden = !["draft", "open"].includes(c.phase);
  $("receipt").hidden = !(
    c.phase === "deleting" ||
    (c.phase === "sealed" && localStorage.getItem(receiptKey(c)))
  );
  $("dashHint").textContent = {
    draft:
      "Utkastet er ikke åpnet. Ved avbrutt bildeopplasting kan du forkaste det og opprette økten på nytt.",
    open: "Elevene klargjør kameraet på hver sin maskin før du starter.",
    recording: "Elevsporene sendes fra elevmaskinene direkte til serveren.",
    stopped: "La elevfanene stå åpne til sporene er levert.",
    sealed:
      "ZIP-filen inneholder én .kafe-fil per bord med opptak. Filene åpnes i Kafédialog.",
    deleting: "Kvitter igjen for å fullføre en avbrutt sletting.",
  }[c.phase];
  const layout = c.groups.map((g) => {
    const box = el("article", "group-status"),
      top = el("div", "section-title"),
      pupils = c.seats.filter((s) => s.g === g.number);
    top.append(
      el("h2", "", "Bord " + g.number),
      el("span", "mini", pupils.length + " / 3"),
    );
    box.append(top, el("p", "", g.task));
    const list = el("ul");
    for (let n = 0; n < 3; n++) {
      const s = pupils.find((x) => x.seat === n);
      list.append(
        el(
          "li",
          "",
          s
            ? s.name +
                " · " +
                (s.done
                  ? s.interrupted
                    ? s.parts.length
                      ? "Avbrutt · delvis levert"
                      : "Avbrutt · uten opptak"
                    : "Levert"
                  : s.received
                    ? (c.phase === "recording" ? "Opptak mottas" : "Leverer") +
                      " · " +
                      sizeText(s.received)
                    : s.ready
                      ? "Klar"
                      : "Tilkoblet")
            : g.names[n] || "Ledig plass",
        ),
      );
    }
    box.append(list);
    if (c.phase === "open") {
      const b = el("button", "", "Kopier elevlenke");
      b.onclick = () => {
        const u = new URL("klasse.html", location.href);
        u.hash = "gruppe=" + g.code;
        navigator.clipboard
          .writeText(u.href)
          .then(() => message("Lenken til bord " + g.number + " er kopiert."))
          .catch(() => message(u.href));
      };
      box.append(el("strong", "code", prettyCode(g.code)), b);
    }
    return box;
  });
  const focused = document.activeElement;
  const index = [...$("groupStatus").querySelectorAll("button")].indexOf(
    focused,
  );
  $("groupStatus").replaceChildren(...layout);
  if (index >= 0)
    $("groupStatus")
      .querySelectorAll("button")
      [index]?.focus({ preventScroll: true });
}
async function refresh(id = active?.id) {
  if (!id || loading) return;
  loading = true;
  try {
    const c = await call("/classes/" + id);
    if (active?.id === id) render(c);
  } finally {
    loading = false;
  }
}
async function open(id) {
  clearInterval(timer);
  const c = await call("/classes/" + id);
  $("plan").hidden = true;
  $("library").hidden = true;
  $("dashboard").hidden = false;
  $("confirmed").checked = false;
  $("erase").disabled = true;
  render(c);
  timer = setInterval(() => {
    if (!busy && !document.hidden) refresh().catch((e) => message(e.message));
  }, 4500);
}
for (let number = 1; number <= fields.length; number++) {
  $("messageGroup").add(new Option("Bord " + number, String(number)));
}
$("instructionForm").onsubmit = (e) => {
  e.preventDefault();
  operate(async () => {
    const updated = await call("/classes/" + active.id + "/message", "POST", {
      group: Number($("messageGroup").value),
      text: $("instruction").value.trim(),
    });
    render({ ...active, messages: updated.messages });
    $("instruction").value = "";
    message("Beskjeden er sendt.");
  });
};
for (const action of ["start", "stop"])
  $(action).onclick = () =>
    operate(async () => {
      if (
        action === "start" &&
        active.seats.filter((s) => s.ready).length < 30 &&
        !confirm("Starte med de elevene som er klare?")
      )
        return;
      if (action === "stop" && !confirm("Avslutte opptaket for alle bord?"))
        return;
      await call("/classes/" + active.id + "/" + action, "POST");
      await refresh();
    });
$("cancel").onclick = () =>
  operate(async () => {
    if (!confirm("Forkaste denne økten før opptak? Gruppekodene blir stengt."))
      return;
    await call("/classes/" + active.id + "/delete", "POST", { cancel: true });
    resetDashboard();
    await list();
    message("Den ubrukte økten er slettet.");
  });
$("download").onclick = () =>
  operate(async () => {
    let handle;
    if (window.showSaveFilePicker)
      try {
        handle = await window.showSaveFilePicker({
          suggestedName: zipName(active.title),
          types: [
            {
              description: "Klassearkiv",
              accept: { "application/zip": [".zip"] },
            },
          ],
        });
      } catch (error) {
        if (
          error.name !== "SecurityError" &&
          error.name !== "NotSupportedError"
        )
          throw error;
      }
    const base = "/classes/" + active.id;
    await call(base + "/seal", "POST");
    const c = await call(base + "/manifest");
    $("progress").hidden = false;
    $("progress").value = 0;
    message("Henter og kontrollerer opptaksdelene …");
    try {
      await exportClass(c, token, handle, (n, total) => {
        $("progress").value = total ? n / total : 0;
      });
      localStorage.setItem(receiptKey(c), "1");
      message(
        "Alle filer er hentet og kontrollert. Åpne ZIP-filen før du kvitterer for sletting.",
      );
    } finally {
      $("progress").hidden = true;
      await refresh();
    }
  });
$("confirmed").onchange = () => ($("erase").disabled = !$("confirmed").checked);
$("erase").onclick = () =>
  operate(async () => {
    if (!$("confirmed").checked) return;
    const c = active;
    await call("/classes/" + c.id + "/delete", "POST", {
      confirm: true,
      revision: c.revision,
    });
    localStorage.removeItem(receiptKey(c));
    resetDashboard();
    await list();
    message(
      "Opptak, bilder, elevnavn, gruppeoppgaver og koder er slettet fra det aktive serverlageret.",
    );
  });
if (token)
  list().catch((e) => {
    message(e.message);
    if (e.status === 401) $("login").hidden = false;
  });

$("recover").onclick = () =>
  operate(async () => {
    if (
      !confirm(
        "Avslutte ventende elevspor nå? Delene som har nådd serveren blir med i arkivet. Elevene kan ikke ettersende flere deler.",
      )
    )
      return;
    await call("/classes/" + active.id + "/recover", "POST", { confirm: true });
    await refresh();
  });
