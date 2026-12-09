import { prepareImage } from "./kafe-room.js";

// The same handout can be chosen independently on different laptops. Its
// original bytes identify it even if the file is renamed or JPEG encoding differs.
async function imageId(file) {
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return (
    "foto-" +
    Array.from(new Uint8Array(hash), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("")
  );
}

export function enablePupilPictures(onChange, onBusy) {
  const get = (id) => document.getElementById(id);
  get("joinPupil").before(get("ownPicturePicker").content);
  const files = get("ownPictures"),
    add = get("addOwnPictures"),
    state = get("ownPictureState"),
    list = get("ownPictureFiles"),
    items = new Map();

  function changed() {
    list.hidden = !items.size;
    state.textContent = items.size
      ? items.size + (items.size === 1 ? " bilde" : " bilder")
      : "";
    onChange([...items.values()]);
  }
  function addRow(file, id) {
    const row = document.createElement("li"),
      title = document.createElement("span"),
      remove = document.createElement("button");
    title.textContent = file.name;
    remove.type = "button";
    remove.className = "subtle";
    remove.textContent = "Fjern";
    remove.setAttribute("aria-label", "Fjern " + file.name);
    remove.onclick = () => {
      const next = row.nextElementSibling || row.previousElementSibling;
      items.delete(id);
      row.remove();
      changed();
      (next?.querySelector("button") || add).focus();
    };
    row.append(title, remove);
    list.append(row);
  }
  add.onclick = () => files.click();
  files.onchange = () => {
    const batch = [...files.files];
    files.value = "";
    return addFiles(batch);
  };
  async function addFiles(batch) {
    if (!batch.length || files.disabled) return;
    files.disabled = add.disabled = true;
    onBusy(true);
    const failed = [];
    try {
      for (const [index, file] of batch.entries()) {
        state.textContent =
          "Åpner bilde " + (index + 1) + " av " + batch.length + " …";
        try {
          const id = await imageId(file);
          if (items.has(id)) continue;
          const image = await prepareImage(file);
          items.set(id, { ...image, id });
          addRow(file, id);
        } catch {
          failed.push(file.name);
        }
      }
      changed();
      if (failed.length)
        state.textContent =
          "Kunne ikke åpne " +
          failed.map((n) => "«" + n + "»").join(", ") +
          ". Velg et bilde i JPEG-, PNG-, WebP- eller AVIF-format.";
    } finally {
      files.disabled = add.disabled = false;
      onBusy(false);
    }
  }
  return addFiles;
}
