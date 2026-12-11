import { criteriaList, defaultCriteria } from "./kafe-vurdering.js?v=fag1";

// The first two suggestions for a subject are preselected in multidisciplinary tasks.
export const subjects = {
  sprak: {
    name: "Språkfag",
    criteria: [
      "Gjør seg forstått med ord og uttrykk som passer til temaet",
      "Stiller oppfølgingsspørsmål på språket",
      "Uttrykker og begrunner en mening",
      "Forklarer på en annen måte når et ord mangler",
      "Knytter egne svar til det andre har sagt",
    ],
  },
  norsk: {
    name: "Norsk",
    criteria: [
      "Underbygger en tolkning med eksempler fra teksten eller bildet",
      "Begrunner egne synspunkter og svarer på motargumenter",
      "Forklarer hvordan språk og virkemidler påvirker mottakeren",
      "Bruker relevante fagbegreper i samtalen",
      "Oppsummerer og bygger videre på andres innspill",
    ],
  },
  engelsk: {
    name: "Engelsk",
    criteria: [
      "Forklarer et synspunkt på engelsk med et konkret eksempel",
      "Følger opp andres innspill med spørsmål på engelsk",
      "Bruker engelske ord og uttrykk som passer til temaet",
      "Binder sammen ideer slik at resonnementet er lett å følge",
      "Omformulerer på engelsk når noe er uklart",
    ],
  },
  spansk: {
    name: "Spansk",
    criteria: [
      "Beskriver personer, steder eller hendelser på spansk",
      "Uttrykker en mening og begrunner den på spansk",
      "Stiller og besvarer spørsmål som holder samtalen i gang",
      "Bruker verbformer som viser hvem som gjør hva og når",
      "Knytter sammen utsagn med bindeord som «y», «pero» og «porque»",
    ],
  },
  fransk: {
    name: "Fransk",
    criteria: [
      "Formidler informasjon om temaet med egne ord på fransk",
      "Stiller spørsmål og følger opp svar på fransk",
      "Forklarer en preferanse med uttrykk som «parce que»",
      "Bruker uttale og setningsmelodi som gjør budskapet forståelig",
      "Ber om avklaring eller omformulerer når noe er uklart",
    ],
  },
  tysk: {
    name: "Tysk",
    criteria: [
      "Forklarer temaet med relevante ord og uttrykk på tysk",
      "Sier seg enig eller uenig og begrunner svaret på tysk",
      "Stiller spørsmål som inviterer andre inn i samtalen",
      "Bruker ordstilling som gjør spørsmål og påstander forståelige",
      "Knytter sammen ideer med ord som «aber», «denn» og «weil»",
    ],
  },
  samfunnsfag: {
    name: "Samfunnsfag",
    criteria: [
      "Forklarer årsaker og konsekvenser med konkrete eksempler",
      "Viser hvordan ulike interesser gir ulike syn på en sak",
      "Bruker samfunnsfaglige begreper for å forklare sammenhenger",
      "Vurderer hvem som står bak en kilde og hva den kan fortelle",
      "Drøfter et motargument før eleven trekker en konklusjon",
    ],
  },
  matematikk: {
    name: "Matematikk",
    criteria: [
      "Forklarer hvorfor en framgangsmåte virker",
      "Knytter tall, figurer eller grafer til det problemet handler om",
      "Bruker matematiske begreper og symboler presist",
      "Sammenligner ulike løsningsmåter og begrunner et valg",
      "Undersøker om et svar er rimelig",
    ],
  },
  naturfag: {
    name: "Naturfag",
    criteria: [
      "Forklarer et fenomen ved hjelp av naturfaglige begreper",
      "Bruker observasjoner eller data til å begrunne en påstand",
      "Skiller mellom det som er observert og mulige forklaringer",
      "Forklarer hva en modell viser og hvilke begrensninger den har",
      "Vurderer usikkerhet eller alternative forklaringer",
    ],
  },
  krle: {
    name: "KRLE",
    criteria: [
      "Belyser et dilemma fra flere etiske perspektiver",
      "Forklarer hvordan verdier og livssyn kan påvirke valg",
      "Bruker fagbegreper om religion, livssyn eller etikk presist",
      "Viser variasjon innenfor en religion eller et livssyn",
      "Gjengir andres syn respektfullt før eleven svarer",
    ],
  },
};

const presets = {
  generell: { name: "Generell vurdering", criteria: defaultCriteria },
  tverrfaglig: {
    name: "Tverrfaglig oppgave",
    criteria: [
      "Forklarer hvordan kunnskap fra flere fag henger sammen",
      "Bruker eksempler fra ulike fag til å begrunne et svar",
      "Bygger videre på andres innspill for å belyse problemstillingen",
    ],
  },
  egne: { name: "Bare egne kriterier", criteria: [] },
};

export const templates = { ...presets, ...subjects };
export const subjectIds = Object.keys(subjects);

export function templateKey(id) {
  return id === "generell" ? "kafe-standardkriterier-v2" : "kafe-fagmal-v1/" + id;
}

function asRows(texts, limit = texts.length) {
  return texts.map((text, index) => ({ text, selected: index < limit }));
}

export function makeTemplate(id) {
  if (!Object.hasOwn(templates, id)) throw Error("Velg et fag fra listen.");
  const sections = { [id]: asRows(templates[id].criteria) };
  if (id === "tverrfaglig") {
    for (const sub of subjectIds) sections[sub] = asRows(subjects[sub].criteria, 2);
  }
  return { id, included: [], sections };
}

export function visibleSections(template) {
  return [template.id, ...template.included, "mine"].filter(id => template.sections[id]?.length);
}

export function subjectName(template) {
  if (template.id === "tverrfaglig" && template.included.length)
    return "Tverrfaglig · " + template.included.map(id => subjects[id].name).join(" + ");
  return templates[template.id].name;
}

// Only the frozen, selected criteria travel with the teacher project. Changes
// to a template later must never alter ratings in an existing assessment.
export function selectedRubric(template, extra, levels) {
  const rows = visibleSections(template).flatMap(id => template.sections[id]);
  const chosen = rows.filter(row => row.selected).map(row => row.text);
  const criteria = criteriaList([...chosen, extra].join("\n"));
  return { subject: subjectName(template), criteria, levels };
}

export function savedTemplate(template, extra, levels) {
  const rubric = selectedRubric(template, extra, levels);
  const sections = structuredClone(template.sections);
  const mine = [...(sections.mine || []).filter(r => r.selected), ...asRows(criteriaList(extra))];
  if (mine.length) sections.mine = mine;
  else delete sections.mine;
  return { ...rubric, included: [...template.included], sections };
}

export function restoreTemplate(id, saved) {
  const template = makeTemplate(id);
  if (!saved || ![0, 2, 3, 4, 5, 6].includes(saved.levels)) return null;
  try {
    if (id === "generell" && !saved.sections && Array.isArray(saved.criteria)) {
      // The original teacher preference was one plain list.
      template.sections.generell = asRows(criteriaList(saved.criteria.join("\n")));
    } else {
      if (!Array.isArray(saved.included) || !saved.sections) return null;
      if (id === "tverrfaglig")
        template.included = subjectIds.filter(sub => saved.included.includes(sub));
      for (const key of [...Object.keys(template.sections), "mine"]) {
        const rows = saved.sections[key];
        if (key === "mine" && !rows) continue;
        if (!Array.isArray(rows) || rows.length > 24 || !rows.every(r =>
          typeof r?.text === "string" && r.text.trim() && r.text.length <= 160 &&
          !/[\r\n]/.test(r.text) && typeof r.selected === "boolean")) return null;
        template.sections[key] = rows.map(({ text, selected }) => ({ text, selected }));
      }
    }
    selectedRubric(template, "", saved.levels);
    return { template, levels: saved.levels };
  } catch { return null; }
}
