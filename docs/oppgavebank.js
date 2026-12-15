import { el } from "./view.js";

// The downloadable file also supplies the pupil text, attachments and rubric
// shown in the preview. Teacher guidance stays outside the pupil assignment.
export const entries = [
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
  list.append(filters, grid);
  dialog.append(header, list, detail);
  const urls = new Map();
  let selected, scroll = 0;
  function material(item) {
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
  function filter(subject) {
    for (const b of filters.children)
      b.setAttribute("aria-pressed", String(b.textContent === subject));
    for (const card of grid.children)
      card.hidden = subject !== "Alle fag" && card.dataset.subject !== subject;
  }
  for (const subject of new Set(["Alle fag", ...entries.map(item => item.subject)]))
    filters.append(button(subject, () => filter(subject)));

  function cardFor(item) {
    const card = button("", () => showDetail(item), "bank-card");
    card.dataset.subject = item.subject;
    card.dataset.entry = item.id;
    const img = el("img"), copy = el("span", "bank-copy");
    img.alt = "";
    if (item.cover) img.src = "./eksempler/" + item.cover + ".svg";
    else material(item).then(data => {
      if (dialog.open) img.src = url(data.tasks[0].pictures[0]);
    }).catch(() => { img.hidden = true; });
    copy.append(el("span", "bank-meta", item.subject + " · " + item.minutes + " min"),
      el("strong", "", item.title), el("span", "bank-summary", item.summary));
    card.append(img, copy);
    return card;
  }
  function showList() {
    const previous = selected && grid.querySelector('[data-entry="' + selected.id + '"]');
    selected = null;
    detail.hidden = back.hidden = true;
    list.hidden = false;
    title.textContent = "Oppgavebank";
    dialog.scrollTop = scroll;
    (previous || title).focus({preventScroll:true});
  }
  function preview(item, task) {
    const figures = task.boards.map(b => b.photo).concat(task.pictures);
    const visual = el("div", "bank-visual");
    if (figures.length) {
      const img = el("img"), pages = el("div", "bank-pages");
      const choose = i => {
        img.src = url(figures[i]);
        img.alt = item.alt || "Regnetavle " + (i + 1);
        Array.from(pages.children).forEach((b, n) => b.setAttribute("aria-pressed", String(i === n)));
      };
      visual.append(img);
      if (figures.length > 1) {
        figures.forEach((_, i) => {
          const b = button(String(i + 1), () => choose(i));
          b.setAttribute("aria-label", "Vis regnetavle " + (i + 1));
          pages.append(b);
        });
        visual.append(pages);
      }
      choose(0);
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
      const task = data.tasks[0], contents = el("div", "bank-content");
      const words = el("div"), criteria = el("details"), rows = el("ul");
      rows.append(...data.rubric.criteria.map(c => el("li", "", c)));
      criteria.append(el("summary", "", "Forslag til vurderingskriterier"), rows);
      words.append(el("span", "bank-meta", item.subject + " · " + item.format + " · " + data.minutes + " min"),
        el("h3", "", "Til elevene"), el("p", "bank-text", task.text), criteria);
      contents.append(preview(item, task), words);
      const foot = el("footer"), actions = el("div", "bank-actions"), error = el("p", "bank-error");
      error.setAttribute("role", "alert");
      const download = el("a", "", "Last ned mal");
      download.href = source(item);
      download.download = item.id + ".kafemal";
      function apply(only) {
        try {
          if (use(data, only)) dialog.close();
        } catch (e) { error.textContent = e.message; }
      }
      actions.append(download);
      if (target && (task.pictures.length || task.boards.length))
        actions.append(button(task.boards.length ? "Bare tavlene" : "Bare bildet", () => apply(true)));
      actions.append(button(target ? "Legg til " + target : "Bruk i ny økt", () => apply(false), "primary"));
      foot.append(error, el("small", "", target
        ? "Du beholder teksten, vedleggene og innstillingene du allerede har."
        : "Du kan redigere oppgaven før du deler den."), actions);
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
  grid.append(...entries.map(cardFor));
  filter("Alle fag");
  showList();
  dialog.showModal();
  const item = entries.find(item => item.id === entry);
  if (item) showDetail(item);
}
