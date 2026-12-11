// The original board is still represented by null. Additional pages travel
// like pictures so that old readers, late arrivals and offline copies work too.
export const isPage = (item) => /^tavle-[a-f0-9-]{36}$/.test(item.id);

export function orderedPages(items) {
  const pages = items.filter(isPage);
  // Two pupils can create a page at the same time. Order ties by id at every
  // seat, without ever changing the id used by drawings and timeline events.
  const number = (item) => Number(item.title.match(/^Tavle (\d+)$/)?.[1]) || 0;
  pages.sort((a, b) => number(a) - number(b) || a.id.localeCompare(b.id));
  return pages.map((page, index) => {
    const title = "Tavle " + (index + 2);
    return page.title === title ? page : { ...page, title };
  });
}

let white;
export async function newPage(items) {
  if (!white) {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 9;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    white = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg"));
    if (white?.type !== "image/jpeg") {
      white = null;
      throw Error("Kunne ikke lage en ny tavle.");
    }
  }
  return {
    id: "tavle-" + crypto.randomUUID(),
    title: "Tavle " + (items.filter(isPage).length + 2),
    blob: white,
  };
}
