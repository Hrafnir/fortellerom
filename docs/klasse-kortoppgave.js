import { digestion, digestionTask, digestionPicture } from "./kafe-fordoyelse.js?v=kd33";
import { el } from "./view.js";
import { jpeg } from "./kafe-regneark.js?v=kd43";
import { placementOf, slotRect, cardLimit, placementFile } from "./kafe-kort.js?v=kd34";
import { cafeTask, example, placementCanvas } from "./kafe-kortmotiv.js?v=kd34";

function crop(image, x, y, w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w);
  canvas.height = Math.round(h);
  canvas.getContext("2d").drawImage(image, x, y, w, h, 0, 0, canvas.width, canvas.height);
  return canvas;
}
async function decoded(file) {
  const img = new Image(),
    url = URL.createObjectURL(file);
  try {
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function placementEditor(file, save) {
  const dialog = el("dialog", "sheet-dialog placement-dialog");
  dialog.setAttribute("aria-labelledby", "placement-heading");
  dialog.innerHTML = `
    <div class="sheet-heading"><h2 id="placement-heading">Plasseringsoppgave</h2>
      <button type="button" class="subtle">Avbryt</button></div>
    <p>Elevene flytter kort sammen og forklarer valgene. Du vurderer svarene selv.</p>
    <div class="placement-content">
      <div class="placement-options">
        <label>Navn på oppgaven<input name="title" maxlength="36" placeholder="Plasseringsoppgave"></label>
        <label>Bakgrunn<select name="mode">
          <option value="photo">Eget bilde</option><option value="text">Tekst og kategorier</option>
          <option value="cafe">Eksempel · En el café</option>
          <option value="digestion">Eksempel · Fordøyelsessystemet</option>
        </select></label>
        <label>Velg bilde<input type="file" name="photo" accept="image/png,image/jpeg,image/webp"></label>
        <label>Kategorier, én per linje<textarea name="background" maxlength="800" rows="3" placeholder="Frukt&#10;Grønnsaker"></textarea></label>
        <label>Ord, ett kort per linje<textarea name="words" rows="5" placeholder="la manzana&#10;el tomate"></textarea></label>
        <label>Legg til bildekort<input type="file" name="photos" accept="image/png,image/jpeg,image/webp" multiple></label>
        <div class="card-pictures"></div>
      </div>
      <div class="placement-preview">
        <div class="actions"><button type="button" class="use-cafe">En el café</button>
        <button type="button" class="use-digestion">Fordøyelsessystemet</button></div>
        <strong></strong><div class="card-preview"></div>
        <p>Bruk inntil 16 kort per oppgave. Bland gjerne ord og bilder.</p>
        <div class="actions">
          <a class="try-example" href="./proveklasse.html?v=kd39#kort" target="_blank" rel="noopener">Prøv kaféeksempelet som elev ↗</a>
          <a class="teacher-key" href="./eksempler/fordoyelse-laerer.html" target="_blank" rel="noopener" hidden>Lærerveiledning og fasit ↗</a>
        </div>
      </div>
    </div>
    <div class="sheet-footer"><span role="alert"></span><button type="button" class="primary">Legg til oppgave</button></div>`;
  const find = (s) => dialog.querySelector(s),
    by = (name) => find('[name="' + name + '"]');
  const mode = by("mode"),
    title = by("title"),
    words = by("words"),
    background = by("background");
  const error = find("[role=alert]"),
    submit = find(".primary"),
    preview = find(".card-preview");
  const figure = digestionPicture();
  let photo,
    photos = [],
    busy = false;
  const clean = (f) =>
    f.value
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
  function settings() {
    const list = clean(words);
    return {
      title: title.value.trim() || "Plasseringsoppgave",
      ...(mode.value === "digestion"
        ? { mode: "photo", guide: digestion.guide }
        : { mode: mode.value }),
      words: list,
      background: mode.value === "text" ? background.value : "",
      images: photos.length,
      count: photos.length + list.length,
    };
  }
  function refresh() {
    const data = settings();
    const anatomy = data.guide === digestion.guide;
    const picture = anatomy ? figure : photo;
    by("photo").parentElement.hidden = mode.value !== "photo";
    find(".teacher-key").hidden = !anatomy;
    find(".try-example").href = "./proveklasse.html?v=kd39#" + (anatomy ? "fordoyelse" : "kort");
    find(".try-example").textContent = anatomy
      ? "Prøv fordøyelsen som elev ↗"
      : "Prøv kaféeksempelet som elev ↗";
    background.parentElement.hidden = data.mode !== "text";
    const n = data.count;
    find(".placement-preview strong").textContent = "Elevvisning · " + n + " kort";
    const groups = clean(background);
    const problem =
      n > cardLimit
        ? "Fordel kortene på flere oppgaver."
        : data.words.some((w) => w.length > 36)
          ? "Bruk maks 36 tegn per kort."
          : data.mode === "photo" && !picture
            ? "Velg et bakgrunnsbilde."
            : data.mode === "text" && (!groups.length || groups.length > 8)
              ? "Skriv fra én til åtte kategorier."
              : !n
                ? "Legg til minst ett ord eller bilde."
                : "";
    error.textContent = problem;
    submit.disabled = busy || !!problem;
    if (n <= cardLimit) preview.replaceChildren(placementCanvas(data, picture, photos));
    else preview.replaceChildren();
    const icons = find(".card-pictures");
    icons.replaceChildren();
    photos.forEach((img, i) => {
      const remove = el("button");
      remove.type = "button";
      remove.setAttribute("aria-label", "Fjern bildekort " + (i + 1));
      remove.title = "Fjern bildekort";
      const thumb = crop(img, 0, 0, img.width, img.height);
      remove.append(thumb, " ×");
      remove.onclick = () => {
        photos.splice(i, 1);
        refresh();
      };
      icons.append(remove);
    });
  }
  function populate(value) {
    title.value = value.title;
    words.value = value.words.join("\n");
    background.value = value.background;
    mode.value = value.guide === digestion.guide ? "digestion" : value.mode;
  }
  function sample() {
    const preset = mode.value === "cafe" ? example : mode.value === "digestion" ? digestion : null;
    if (preset && !words.value.trim() && !photos.length) {
      words.value = preset.words.join("\n");
      if (!title.value.trim()) title.value = preset.title;
    }
    refresh();
  }
  function useExample(preset) {
    if (
      (words.value.trim() || photos.length || background.value || photo || title.value) &&
      !confirm("Erstatte innholdet i dette utkastet med «" + preset.title + "»?")
    )
      return;
    photo = null;
    photos = [];
    populate(preset);
    refresh();
  }
  find(".use-cafe").onclick = () => useExample(example);
  find(".use-digestion").onclick = () => useExample(digestion);
  mode.onchange = sample;
  for (const field of [title, words, background]) field.oninput = refresh;
  async function load(fn) {
    busy = true;
    dialog.querySelector(".placement-content").inert = true;
    submit.disabled = true;
    try {
      await fn();
      busy = false;
      refresh();
    } catch {
      busy = false;
      refresh();
      error.textContent = "Bildet kunne ikke åpnes. Velg PNG, JPG eller WebP.";
    } finally {
      dialog.querySelector(".placement-content").inert = false;
    }
  }
  by("photo").onchange = (e) =>
    load(async () => {
      const f = e.target.files[0];
      e.target.value = "";
      if (!f) return;
      const img = await decoded(f);
      const scale = Math.min(1, 1008 / img.width, 810 / img.height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      photo = canvas;
    });
  by("photos").onchange = (e) => {
    const files = Array.from(e.target.files);
    e.target.value = "";
    if (files.length + photos.length + clean(words).length > cardLimit) {
      error.textContent = "Du kan legge inn opptil 16 kort.";
      return;
    }
    load(async () => {
      for (const f of files) {
        const img = await decoded(f);
        const scale = Math.min(1, 250 / img.width, 100 / img.height);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        photos.push(canvas);
      }
    });
  };
  if (file) submit.textContent = "Lagre endringer";
  submit.onclick = async () => {
    submit.disabled = true;
    const data = settings();
    try {
      const blob = placementFile(await jpeg(preview.firstChild), data);
      if (!dialog.open) return;
      save(
        blob,
        data.mode === "cafe"
          ? cafeTask
          : data.guide === digestion.guide
            ? digestionTask
            : "Flytt kortene dit dere mener de hører hjemme. Begrunn valgene sammen.",
      );
      dialog.close();
    } catch {
      error.textContent = "Kunne ikke lage oppgaven. Prøv igjen.";
      submit.disabled = false;
    }
  };
  find(".subtle").onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  if (!file) {
    refresh();
    return;
  }
  load(async () => {
    const data = placementOf(file);
    const img = await decoded(file);
    populate(data);
    if (mode.value === "photo") photo = crop(img, 0, 0, 1008, 810);
    for (let i = data.words.length; i < data.count; i++) {
      const { x, y, w, h } = slotRect(data.count, i);
      photos.push(crop(img, x * 1.44 + 11, y * 0.81 + 7, w * 1.44 - 22, h * 0.81 - 17));
    }
  });
}
