import { el } from "./view.js";
import { moreEntries } from "./fagbank.js?v=kd48";
import { listMyTasks, readMyTask, importMyTask, deleteMyTask } from "./mine-oppgaver.js?v=kd48";

// The downloadable file also supplies the pupil text, attachments and rubric
// shown in the preview. Teacher guidance stays outside the pupil assignment.
export const entries = [
  {
    id: "atomet", subject: "Naturfag", title: "Fra atom til molekyl",
    format: "3 tavler · Atomkort", minutes: 25,
    summary: "Utforsk periodesystemet, tegn elektronskall og bygg vann, metan og karbondioksid sammen.",
    alt: "Periodesystemet med atomnummer og symbol for alle 118 grunnstoffene.",
    pages: ["Periodesystemet", "Skallmodellen", "Molekylbygging"],
    descriptions: [
      "Karbon-12 har to elektroner i første skall og fire i andre. Fyll ut en tom modell av oksygen-16.",
      "Bygg H₂O, CH₄ og CO₂ med elleve flyttbare atomkort. Tegn bindinger med penn.",
    ],
    tip: "La alle lede én side hver. Be dem vise hvor de fant svarene og hvordan de kan sjekke hverandres modeller. Avslutt med forskjellen på CO₂ og 2 CO.",
    support: "Finn atomnummeret først. Legg to elektroner i innerste skall før dere går videre. På siste side teller dere én strek ved H, to ved O og fire ved C.",
    challenge: "Bytt oksygen-16 med oksygen-18. Hva må endres i tegningen? Kan dere fremdeles bygge de samme molekylene?",
    guide: "atomet-laerer.html",
  },
  {
    id: "havnemarkedet", subject: "Språkfag", title: "Gjett hva jeg ser!",
    format: "Bildesamtale", minutes: 12,
    summary: "Gi ledetråder, still spørsmål og sett egne ord på ting på markedet.",
    alt: "Et marked ved havna med fruktboder, en hund, en sykkel og en måke som stjeler mat.",
    tip: "Velg språk før dere begynner. La alle få gi ledetråder. Hvis noen mangler et ord, kan de beskrive hva tingen brukes til. Vent med å skrive til gruppen har gjettet.",
    support: "Øv muntlig på en farge og et stedsord. La elevene fullføre «Den er …» og «Den ligger ved siden av …» på språket dere bruker.",
    challenge: "Beskriv uten å nevne farger. Spill så ut møtet mellom fruktselgeren og den som har mistet appelsinene.",
  },
  {
    id: "brok-8-trinn", subject: "Matematikk", title: "Brøk – 8. trinn",
    format: "6 regnetavler", minutes: 20, cover: "brok",
    summary: "Fra forkorting og utvidelse til en grublis om saft. Én tavle per oppgave.",
    tip: "Bytt på å regne, forklare og stille spørsmål. Be gruppen begrunne hvorfor verdien er uendret når de forkorter eller utvider en brøk.",
    support: "La elevene tegne like store deler før de regner. Bruk «Hånd» for å finne mer plass på tavla.",
    challenge: "Sammenlign multiplikasjon og divisjon med de samme brøkene. Kan dere forutsi hvilket svar som blir størst?",
    guide: "brok-laerer.html",
  },
  {
    id: "drivhuset", subject: "Språkfag", title: "Mysteriet i drivhuset",
    format: "Bildesamtale", minutes: 15,
    summary: "Undersøk spor, prøv ut ulike forklaringer og fortell en historie sammen.",
    alt: "To ungdommer undersøker spor i et drivhus. På gulvet ligger jord, en veltet potte og en blå fjær.",
    tip: "Velg språk og la elevene oppdage detaljene selv. Vent med å dele egne teorier. Spør hva de ser som støtter en forklaring, og hva som kan tale imot den. Flere historier kan passe.",
    support: "Gi elevene uttrykk for «Jeg ser …», «Jeg tror …» og «fordi …» på språket dere øver på. La hver elev begynne med ett ord på bildet.",
    challenge: "Fortell hendelsen på nytt fra en annens synsvinkel. Hvilke detaljer endrer betydning? La en medelev foreslå en annen slutt.",
  },
  {
    id: "fordoyelsessystemet", subject: "Naturfag", title: "Fordøyelsessystemet",
    format: "Ordkort", minutes: 12,
    summary: "Følg veien til en brødskive og forklar hvilken jobb organene gjør.",
    alt: "Skisse av fordøyelsessystemet med ni flyttbare kort.",
    tip: "La én elev foreslå hvor et kort hører hjemme. En annen forklarer hva som skjer der, før den tredje stiller et oppfølgingsspørsmål. Bytt roller.",
    support: "Følg maten med fingeren fra munnen og nedover. Ta ett organ om gangen.",
    challenge: "Hvordan kan et organ hjelpe til med fordøyelsen uten at maten går gjennom det?",
    guide: "fordoyelse-laerer.html",
  },
  {
    id: "skolegaarden", subject: "Samfunnsfag", title: "Hvem får plass i skolegården?",
    format: "Rollespill", minutes: 15, cover: "skolegaard",
    summary: "Elevrådet har råd til ett tiltak. Hvem får bestemme, og hvem blir hørt?",
    tip: "Fordel tre forslag i gruppen. La elevene utforske et syn de ikke nødvendigvis deler. Spør til slutt om alle ble hørt, også de som ikke fikk viljen sin.",
    support: "Skriv tre kolonner på tavla. For hvert forslag finner dere én fordel og én ulempe for ulike elever.",
    challenge: "Prøv både flertallsvalg og forhandling. Opplevdes de to måtene å bestemme på som like rettferdige?",
  },
  {
    id: "en-el-cafe", subject: "Språkfag", title: "En el café",
    format: "Spansk · Ordkort", minutes: 10,
    summary: "Bestill på spansk, plasser ordkortene og forklar hva som står på menyen.",
    alt: "Seks matvarer og drikker med spanske ordkort ved siden av.",
    tip: "La elevene bytte på å være gjest og servitør. Den som lytter kan be om en presisering før de flytter kortet.",
    support: "Øv på spørsmålet «¿Dónde está …?» og svar med én hel setning.",
    challenge: "Spill en ny bestilling der kafeen er utsolgt for én ting. Foreslå et alternativ og forklar hvorfor.",
  },
  ...moreEntries,
];

export function combinedText(previous, task, limit = 3000) {
  // An existing or removed sheet may already have used sheet number 1.
  const instructions = task.boards.length
    ? task.text.replace("Åpne regnetavlene fra 1 til 6.", "Åpne de seks brøkoppgavene i rekkefølge.")
    : task.text;
  const text = previous + (previous.trim() ? "\n\n" : "") + instructions;
  if (text.length > limit)
    throw Error("Teksten blir " + (text.length - limit) + " tegn for lang. Kort ned oppgaven før du legger til mer.");
  return text;
}

function button(text, click, cls) {
  const b = el("button", cls, text);
  b.type = "button";
  b.onclick = click;
  return b;
}

const source = entry => "./eksempler/" + entry.id + ".kafemal";
// Reuse the public files across tables. Keep the teacher's editable version
// separate from the bank and release preview URLs when the dialog closes.
const loaded = new Map();
async function loadEntry(entry) {
  const { readTemplate } = await import("./klasse-mal.js?v=kd44");
  const response = await fetch(source(entry));
  if (!response.ok) throw Error("Kunne ikke hente oppgaven. Sjekk nettforbindelsen og prøv igjen.");
  const data = await readTemplate(await response.blob());
  if (!data.common || data.title !== entry.title) throw Error("Sjekk oppgaven og åpne banken på nytt.");
  return data;
}

export function openBank({ use, target, entry }) {
  const dialog = el("dialog", "task-bank");
  dialog.setAttribute("aria-labelledby", "bankTitle");
  const header = el("header"), title = el("h2", "", "Oppgavebank");
  title.id = "bankTitle";
  title.tabIndex = -1;
  const back = button("← Oversikt", showList);
  const close = button("Lukk", () => dialog.close(), "subtle");
  header.append(back, title, close);
  const list = el("section", "bank-list"), detail = el("section", "bank-detail");
  const filters = el("div", "bank-filters"), grid = el("div", "bank-grid");
  filters.setAttribute("role", "group");
  filters.setAttribute("aria-label", "Filtrer etter fag");
  const bar = el("div", "bank-tools");
  const ready = button("Ferdige oppgaver", () => library(false));
  const mine = button("Mine oppgaver", () => library(true));
  const search = el("input");
  search.type = "search";
  search.placeholder = "Søk i oppgavene";
  search.setAttribute("aria-label", search.placeholder);
  search.oninput = () => filter(subject);
  bar.append(ready, mine, search);
  const info = el("div", "bank-private");
  const file = el("input"), upload = button("Importer oppgavemal", () => file.click());
  file.type = "file";
  file.accept = ".kafemal";
  file.hidden = true;
  file.onchange = async () => {
    const [chosen] = file.files;
    if (!chosen) return;
    file.value = "";
    upload.disabled = true;
    try {
      const row = await importMyTask(chosen);
      if (row && dialog.open && personal) library(true);
    } catch (error) {
      notice.textContent = error.message;
    } finally {
      upload.disabled = false;
    }
  };
  info.append(el("p", "", "Lagret i denne nettleserprofilen. Alle som bruker profilen kan åpne oppgavene. Last ned en mal for å ha en kopi eller bruke den på en annen maskin."), upload, file);
  const notice = el("p", "bank-notice"), empty = el("p", "bank-empty");
  notice.setAttribute("role", "status");
  empty.setAttribute("role", "status");
  list.append(bar, info, notice, filters, grid, empty);
  dialog.append(header, list, detail);
  const urls = new Map();
  let selected, scroll = 0, personal, subject, revision = 0;
  function material(item) {
    if (item.file) return readMyTask(item);
    if (!loaded.has(item))
      loaded.set(item, loadEntry(item).catch(error => {
        loaded.delete(item);
        throw error;
      }));
    return loaded.get(item);
  }
  function url(file) {
    if (!urls.has(file)) urls.set(file, URL.createObjectURL(file));
    return urls.get(file);
  }
  function filter(value) {
    subject = value;
    const terms = search.value.trim().toLocaleLowerCase("nb").split(/\s+/);
    for (const b of filters.children)
      b.setAttribute("aria-pressed", String(b.textContent === subject));
    for (const card of grid.children) {
      card.hidden = (subject !== "Alle fag" && card.dataset.subject !== subject)
        || !terms.every(term => card.dataset.search.includes(term));
    }
    empty.textContent = grid.childElementCount
      ? "Ingen oppgaver passer til søket og fagvalget."
      : "Her kan du samle dine egne oppgaver. Velg «Lagre i Mine oppgaver» når du lager en økt, eller importer en .kafemal-fil.";
    empty.hidden = !!grid.querySelector(".bank-card:not([hidden])");
  }

  async function library(own) {
    const current = ++revision;
    personal = own;
    mine.setAttribute("aria-pressed", String(own));
    ready.setAttribute("aria-pressed", String(!own));
    info.hidden = !own;
    search.value = "";
    search.disabled = true;
    notice.textContent = own ? "Henter lagrede oppgaver …" : "";
    empty.hidden = true;
    filters.replaceChildren();
    grid.replaceChildren();
    try {
      const items = own ? await listMyTasks() : entries;
      if (current !== revision || !dialog.open) return;
      notice.textContent = "";
      const subjects = Array.from(new Set(items.map(item => item.subject))).sort((a,b) => a.localeCompare(b, "nb"));
      filters.hidden = subjects.length < 2;
      for (const name of ["Alle fag", ...subjects])
        filters.append(button(name, () => filter(name)));
      grid.append(...items.map(cardFor));
      search.disabled = !items.length;
      filter("Alle fag");
    } catch (e) {
      if (current === revision) notice.textContent = e.message;
    }
  }

  function cardFor(item) {
    const card = button("", () => showDetail(item), "bank-card");
    card.dataset.subject = item.subject;
    card.dataset.entry = item.id;
    card.dataset.search = [item.title, item.subject, item.summary, item.format, item.pages?.join(" ")].join(" ").toLocaleLowerCase("nb");
    const img = el("img"), copy = el("span", "bank-copy");
    img.alt = "";
    if (item.file) {
      card.append(el("span", "bank-stamp", item.format + " · " + new Date(item.updated).toLocaleDateString("nb-NO")));
    } else if (item.cover) img.src = "./eksempler/" + item.cover + ".svg";
    else material(item).then(data => {
      if (img.isConnected) img.src = url(data.tasks[0].pictures[0]);
    }).catch(() => { img.hidden = true; });
    copy.append(el("span", "bank-meta", item.subject + " · " + item.minutes + " min"),
      el("strong", "", item.title), el("span", "bank-summary", item.summary));
    if (!item.file) card.append(img);
    card.append(copy);
    return card;
  }
  function showList() {
    if (personal === undefined) library(false);
    const previous = selected && Array.from(grid.children).find(card => card.dataset.entry === selected.id);
    selected = null;
    detail.hidden = back.hidden = true;
    list.hidden = false;
    title.textContent = "Oppgavebank";
    dialog.scrollTop = scroll;
    (previous || title).focus({preventScroll:true});
  }
  function enlarge(image) {
    const overlay = el("dialog", "bank-zoom");
    overlay.setAttribute("aria-label", "Forstørret bilde");
    overlay.append(button("Lukk bilde", () => overlay.close()), image.cloneNode());
    dialog.append(overlay);
    overlay.onclose = () => overlay.remove();
    overlay.showModal();
  }
  function preview(item, task) {
    const figures = task.boards.map(b => b.photo).concat(task.pictures);
    const visual = el("div", "bank-visual");
    if (figures.length) {
      const img = el("img"), pages = el("div", "bank-pages");
      const choose = i => {
        img.src = url(figures[i]);
        img.alt = (i ? item.descriptions?.[i-1] : item.alt)
          || (i < task.boards.length ? "Regnetavle " + (i + 1) : "Bilde " + (i + 1 - task.boards.length));
        Array.from(pages.children).forEach((b, n) => b.setAttribute("aria-pressed", String(i === n)));
      };
      const expand = button("", () => enlarge(img), "bank-expand");
      expand.setAttribute("aria-label", "Forstørr bildet");
      expand.append(img);
      visual.append(expand);
      if (figures.length > 1) {
        figures.forEach((_, i) => {
          const label = item.pages?.[i];
          const b = button(label || String(i + 1), () => choose(i));
          if (!label) b.setAttribute("aria-label", i < task.boards.length
            ? "Vis regnetavle " + (i + 1) : "Vis bilde " + (i + 1 - task.boards.length));
          pages.append(b);
        });
        visual.append(pages);
      }
      choose(0);
    }
    if (item.file) {
      visual.hidden = !figures.length;
      return visual;
    }
    const guide = el("div", "bank-tips");
    guide.append(el("h3", "", "Til læreren"), el("p", "", item.tip),
      el("strong", "", "Støtte"), el("p", "", item.support),
      el("strong", "", "Ekstra utfordring"), el("p", "", item.challenge));
    if (item.guide) {
      const link = el("a", "", "Lærerveiledning og fasit ↗");
      link.href = "./eksempler/" + item.guide;
      link.target = "_blank";
      link.rel = "noopener";
      guide.append(link);
    }
    visual.append(guide);
    return visual;
  }
  async function showDetail(item) {
    if (!selected) scroll = dialog.scrollTop;
    selected = item;
    list.hidden = true;
    detail.hidden = back.hidden = false;
    title.textContent = item.title;
    detail.textContent = "Henter oppgaven …";
    dialog.scrollTop = 0;
    title.focus({ preventScroll: true });
    try {
      const data = await material(item);
      if (!dialog.open || selected !== item) return;
      const contents = el("div", "bank-content");
      let task = data.tasks[0];
      const words = el("div"), criteria = el("details"), rows = el("ul");
      rows.append(...data.rubric.criteria.map(c => el("li", "", c)));
      criteria.append(el("summary", "", "Forslag til vurderingskriterier"), rows);
      words.append(el("span", "bank-meta", item.subject + " · " + item.format + " · " + data.minutes + " min"));
      if (!data.common) {
        const label = el("label", "bank-pick", target ? "Hent oppgave fra" : "Forhåndsvis oppgaven for");
        const pick = el("select");
        data.tasks.forEach((_, i) => pick.append(new Option("Bord " + (i + 1), String(i))));
        pick.onchange = () => renderTask(data.tasks[Number(pick.value)]);
        label.append(pick);
        words.append(label);
      }
      const text = el("p", "bank-text");
      words.append(el("h3", "", "Til elevene"), text, criteria);
      const foot = el("footer"), actions = el("div", "bank-actions"), error = el("p", "bank-error");
      error.setAttribute("role", "alert");
      const download = el("a", "", "Last ned mal");
      download.href = item.file ? url(item.file) : source(item);
      download.download = (item.file ? item.title.replace(/[^a-zA-Z0-9æøåÆØÅ _-]/g, "-") : item.id) + ".kafemal";
      function apply(only) {
        try {
          const plan = target ? { ...data, tasks: [task] } : data;
          if (use(plan, only, !target && item.file ? item : undefined)) dialog.close();
        } catch (e) { error.textContent = e.message; }
      }
      if (item.file) {
        const remove = button("Slett", async () => {
          try {
            if (await deleteMyTask(item) && dialog.open && selected === item) {
              scroll = 0;
              showList();
              library(true);
            }
          } catch (e) { error.textContent = e.message; }
        }, "bank-delete");
        actions.append(remove);
      }
      const attachments = button("", () => apply(true));
      function renderTask(current) {
        task = current;
        text.textContent = task.text;
        error.textContent = "";
        const visual = preview(item, task);
        contents.classList.toggle("bank-plain", visual.hidden);
        contents.replaceChildren(visual, words);
        attachments.hidden = !target || !(task.pictures.length || task.boards.length);
        attachments.textContent = task.boards.length ? (task.pictures.length ? "Bare vedleggene" : "Bare tavlene")
          : (task.pictures.length > 1 ? "Bare bildene" : "Bare bildet");
      }
      renderTask(task);
      actions.append(download, attachments);
      actions.append(button(target ? "Legg til " + target : "Bruk i ny økt", () => apply(false), "primary"));
      foot.append(error, el("small", "", target
        ? "Du beholder teksten, vedleggene og innstillingene du allerede har."
        : data.common ? "Du kan redigere oppgaven før du deler den." : "Alle bordene følger med i den nye økten."), actions);
      detail.replaceChildren(contents, foot);
    } catch (e) {
      if (dialog.open && selected === item)
        detail.replaceChildren(el("p", "bank-error", e.message), button("Prøv igjen", () => showDetail(item)));
    }
  }
  dialog.onclose = () => {
    for (const src of urls.values()) URL.revokeObjectURL(src);
    dialog.remove();
    if (/^#oppgavebank(\/|$)/.test(location.hash))
      history.replaceState(null, "", location.pathname + location.search);
  };
  document.body.append(dialog);
  dialog.showModal();
  const item = entries.find(item => item.id === entry);
  if (item) showDetail(item);
  else {
    library(entry === "mine");
    showList();
  }
}
