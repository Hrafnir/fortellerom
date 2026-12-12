import { newSession } from "./kafe-store.js?v=kd34";
import { newAssessment } from "./kafe-vurdering.js?v=fag1";

export const criteria = [
  "Forklarer framgangsmåten",
  "Bruker matematiske begreper",
  "Bygger videre på andres ideer",
];
export function house(canvas) {
  canvas.width = 960;
  canvas.height = 540;
  const ctx = canvas.getContext("2d");
  const box = (x, y, w, h, c) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  };
  const line = (a, b, x, y) => {
    ctx.beginPath();
    ctx.moveTo(a, b);
    ctx.lineTo(x, y);
    ctx.stroke();
  };
  const ink = "#205348";
  box(0, 0, 960, 540, "#fbfdfc");
  ctx.strokeStyle = "#e4eee7";
  for (let x = 0; x < 960; x += 24) line(x, 0, x, 540);
  for (let y = 0; y < 540; y += 24) line(0, y, 960, y);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  box(110, 200, 480, 240, "#c3e4d6");
  ctx.strokeRect(110, 200, 480, 240);
  ctx.beginPath();
  ctx.moveTo(110, 200);
  ctx.lineTo(350, 80);
  ctx.lineTo(590, 200);
  ctx.closePath();
  ctx.fillStyle = "#f0cb82";
  ctx.fill();
  ctx.stroke();
  for (const x of [158, 446]) {
    box(x, 260, 96, 96, "#b4d8e6");
    ctx.strokeRect(x, 260, 96, 96);
    line(x + 48, 260, x + 48, 356);
    line(x, 308, x + 96, 308);
  }
  box(302, 260, 96, 180, ink);
  box(318, 276, 64, 60, "#b4d8e6");
  ctx.lineWidth = 2;
  line(87, 80, 87, 440);
  line(110, 463, 590, 463);
  for (const y of [80, 200, 440]) line(80, y, 94, y);
  for (const x of [110, 590]) line(x, 456, x, 470);
  ctx.fillStyle = ink;
  ctx.font = "600 24px system-ui";
  ctx.fillText("8 m", 325, 498);
  ctx.fillText("2 m", 19, 150);
  ctx.fillText("4 m", 19, 335);
  return canvas;
}
export async function exampleSession() {
  const s = newSession("Prøveøkt · Bord 8");
  s.duration = 18;
  s.task = "Finn arealet av veggen. Lytt til Siri, Noah og Maja. Bytt mikrofon ved 0:06 og 0:12.";
  const blob = await new Promise((resolve) => house(document.createElement("canvas")).toBlob(resolve));
  s.images = [{ id: "house", title: "Husveggen", blob }];
  const examples = ["Rektangel + trekant", "8 · 4 = 32 m²", "32 + 8 = 40 m²"];
  s.people = await Promise.all(
    ["Siri", "Noah", "Maja"].map(async (name, i) => {
      const r = await fetch(new URL("./assets/prove-" + i + ".mp4", import.meta.url));
      if (!r.ok) throw Error("Kunne ikke hente prøveopptak. Last siden på nytt.");
      return {
        id: "demo" + i,
        name,
        blob: await r.blob(),
        offset: 0,
        end: 18,
        syncAt: 0,
        history: [{ t: 0, image: "house" }],
        drawings: [
          {
            kind: "text",
            t: 6 * i + 1,
            x: 645,
            y: 230 + 165 * i,
            text: examples[i],
            color: "#234880",
            image: "house",
          },
        ],
      };
    }),
  );
  // Follow Siri out to the working area, then back to the original image.
  // The calculation remains available via "Finn arbeid" after she returns.
  const right = { image: "house", ox: 920, color: "#234880" };
  s.people[0].drawings.push(
    { kind: "view", image: "house", t: 3, x: right.ox, y: 0, ms: 600 },
    { ...right, kind: "text", t: 3.1, x: 350, y: 170, text: "Trekanten på toppen" },
    { ...right, kind: "pen", t: 3.2, points: [[255,550,0],[505,328,120],[755,550,240],[255,550,360]] },
    { ...right, kind: "pen", t: 3.6, points: [[505,328,0],[505,550,100]] },
    { ...right, kind: "text", t: 3.7, x: 350, y: 670, text: "8 m · 2 m ÷ 2 = 8 m²" },
    { kind: "view", image: "house", t: 5.5, x: 0, y: 0, ms: 500 },
  );
  s.assessment = newAssessment(s);
  let selected = criteria;
  try {
    const list = JSON.parse(sessionStorage.getItem("demo-rubric"));
    if (Array.isArray(list)) selected = criteria.filter((c) => list.includes(c));
  } catch {}
  Object.assign(s.assessment, { subject: "Matematikk", criteria: selected });
  s.notes = [{ person: "demo0", t: 2, text: "Deler opp figuren i to kjente former.", bookmark: true }];
  return s;
}
