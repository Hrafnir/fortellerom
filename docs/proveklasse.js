import { digestion, digestionTask, digestionPicture } from "./kafe-fordoyelse.js?v=kd33";
import { cafeTask, example, placementCanvas } from "./kafe-kortmotiv.js?v=kd34";
import { house, criteria } from "./prove-data.js?v=kd34";
import { makeBoard } from "./kafe-board.js?v=kd34";
import { mathEditor } from "./kafe-regneverktoy.js?v=kd34";
import { el } from "./view.js";
const $ = (id) => document.getElementById(id);
const picture = house($("picture")).toDataURL();
for (const label of criteria) {
  const row = el("label", "check"),
    input = el("input");
  input.type = "checkbox";
  input.checked = true;
  input.value = label;
  row.append(input, label);
  $("rubrics").append(row);
}
$("rubrics").onchange = save;
function save() {
  try {
    sessionStorage.setItem(
      "demo-rubric",
      JSON.stringify([...$("rubrics").querySelectorAll(":checked")].map((i) => i.value)),
    );
  } catch {}
}
save();
let two = false,
  delivered = false,
  focus = 4,
  board;
const direct = new Map([
  ["#fordoyelse", "digestionCards"],
  ["#kort", "cafeCards"],
  ["#regnetavle", "mathSheet"],
]).get(location.hash);
const instructions = { cafeCards: cafeTask, digestionCards: digestionTask };
if (direct === "mathSheet")
  instructions.mathSheet =
    "En rettvinklet trekant har kateter på 4 cm og 3 cm. Tegn trekanten og finn lengden på hypotenusen.";
let duel;
function view(name) {
  for (const b of document.querySelectorAll("[data-page]")) {
    b.setAttribute("aria-pressed", String(name === b.dataset.page));
    $(b.dataset.page).hidden = name !== b.dataset.page;
  }
  const active = board ? document.querySelector('.demo-pages [aria-pressed="true"]')?.id : direct;
  $("prompt").textContent = instructions[active] ?? $("instruction").value;
  if (name === "tables") tables();
  if (name === "duell" && !duel) {
    duel = import("./kafe-duell.js?v=kd34").then(({mountDuel}) => mountDuel($("duell"))).catch(()=>{
      duel = null;
      $("duell").textContent = "Kunne ikke åpne Koordinatduellen. Last siden på nytt.";
    });
  }
}
function tables() {
  const count = 2 - Number(two) - Number(delivered);
  $("attn").textContent = count ? count + " bord trenger deg" : "Alle bord er i gang eller ferdige";
  $("demoGrid").replaceChildren();
  for (let n = 1; n <= 10; n++) {
    const needs = (n === 4 && !two) || (n === 7 && !delivered);
    const b = el("button", needs ? "desk3 attention3" : "desk3");
    b.append(
      el("strong", "", "Bord " + n),
      el(
        "span",
        "",
        needs
          ? n === 4
            ? "2 av 3 klare"
            : "2 av 3 levert"
          : [2, 7, 8, 10].includes(n)
            ? "3 av 3 levert"
            : "Tar opp",
      ),
    );
    b.setAttribute("aria-pressed", String(n === focus));
    b.onclick = () => {
      focus = n;
      tables();
    };
    $("demoGrid").append(b);
  }
  const d = $("demoDetail");
  d.replaceChildren(el("h2", "", "Bord " + focus));
  function action(text, label, fn) {
    const b = el("button", "primary", label);
    b.onclick = fn;
    d.append(el("p", "", text), b);
  }
  if (focus === 4 && !two)
    action("Én elev er borte. De to andre er klare.", "Foreslå 2 elever", () => {
      d.replaceChildren();
      action(
        "Elevvisning · Én elev bekrefter antallet. Etterpå trykker begge «Jeg er klar» på nytt.",
        "Bekreft 2 elever",
        () => {
          two = true;
          tables();
        },
      );
    });
  else if (focus === 7 && !delivered)
    action(
      "En elev har en lokal kopi og må prøve igjen fra sin egen maskin.",
      "Vis elevens skjerm",
      () => {
        d.replaceChildren();
        action(
          "Elevvisning · Opptaket er lagret her. Læreren venter på filen.",
          "Prøv å levere på nytt",
          () => {
            delivered = true;
            tables();
          },
        );
      },
    );
  else if (focus === 8)
    action(
      "Alle har levert. Du kan øve på vurdering med tre korte eksempelopptak.",
      "Vurder bord 8",
      () => (location.href = "./kafe.html?v=kd34#demo"),
    );
  else if (count)
    action("Alt i orden her.", "Vis neste bord som trenger deg", () => {
      focus = two ? 7 : 4;
      tables();
    });
  else
    action("Alt i orden. Prøv den felles tavlen før du vurderer bord 8.", "Se som elev", () =>
      view("student"),
    );
}
for (const b of document.querySelectorAll("[data-page]")) b.onclick = () => view(b.dataset.page);
$("begin").onclick = () => view("tables");
$("asStudent").onclick = () => view("student");
$("ready").onclick = () => {
  $("ready").disabled = true;
  let seconds = direct ? 0 : 5;
  const tick = () => {
    if (seconds) {
      $("waiting").textContent = "Alle er klare. Tavlen åpner om " + seconds-- + " …";
      setTimeout(tick, 1000);
      return;
    }
    $("wait").hidden = true;
    $("board").hidden = false;
    const start = performance.now();
    board = makeBoard($("demoStage"), $("demoTools"), {
      mathEditor,
      time: () => (performance.now() - start) / 1000,
      onMark: () => {},
      status: (t) => ($("message").textContent = t),
    });
    const math = { terms: [], calculator: true };
    const pages = [
      // Start in the clear space to the right of the house, below a possible text note.
      [$("house"), "house", picture, { ...math, overlay: true, origin: { left: 645, row: 500 } }],
      [$("blank"), null, null, { ...math, overlay: true }],
      [$("mathSheet"), "math-draft", null, math],
      [
        $("cafeCards"),
        "cafe",
        placementCanvas(example).toDataURL(),
        { ...math, overlay: true, placement: example },
      ],
      [
        $("digestionCards"),
        "fordoyelse",
        placementCanvas(digestion, digestionPicture()).toDataURL(),
        { ...math, overlay: true, placement: digestion },
      ],
    ];
    for (const [button, id, url, config] of pages) {
      button.onclick = () => {
        for (const [item] of pages) item.setAttribute("aria-pressed", String(item === button));
        $("prompt").textContent = instructions[button.id] ?? $("instruction").value;
        board.setImage(id, url, config);
        if (button.id === "mathSheet")
          $("demoStage").querySelector(".math-input input").focus({ preventScroll: true });
      };
    }
    $(direct ?? "house").click();
    board.start();
    if (direct === "mathSheet")
      $("demoStage").querySelector(".math-input input").focus({ preventScroll: true });
  };
  tick();
};
$("deliver").onclick = () => {
  board.stop();
  $("board").hidden = true;
  $("receipt").hidden = false;
};
view(location.hash === "#duell" ? "duell" : direct || location.hash === "#elev" ? "student" : "task");
if (direct) $("ready").click();
