// A teacher-enabled duel also gives the group a printable coordinate plane.
// Like a Regnetavle, it travels as a JPEG in the existing assignment formats.
const title = "Koordinatduellen";
const marker = new TextEncoder().encode("KAFEDUELL1\n");
const header = new Uint8Array([255, 216, 255, 254, 0, marker.length + 2, ...marker]);
let generated;

export const isDuelSheet = (file) => !!file && file === generated;

export async function allowsDuel(item) {
  if (item.title !== title || !item.blob) return false;
  const bytes = new Uint8Array(await item.blob.slice(0, header.length).arrayBuffer());
  return header.every((b, i) => bytes[i] === b);
}

export function duelSheet() {
  if (generated) return generated;
  const canvas = document.createElement("canvas");
  canvas.width = 1440;
  canvas.height = 810;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fafdfc";
  ctx.fillRect(0, 0, 1440, 810);
  ctx.fillStyle = "#e0f2ea";
  ctx.fillRect(820, 0, 620, 810);
  ctx.translate(410, 405);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 23px sans-serif";
  for (let i = -4; i <= 4; i++) {
    const p = i * 80;
    ctx.lineWidth = i ? 2 : 4;
    ctx.strokeStyle = i ? "#b7d3cd" : "#154a46";
    ctx.beginPath();
    ctx.moveTo(p, -344);
    ctx.lineTo(p, 344);
    ctx.moveTo(-344, p);
    ctx.lineTo(344, p);
    ctx.stroke();
    ctx.fillStyle = "#154a46";
    ctx.fillText(String(i), p - 19, 21);
    if (i) ctx.fillText(String(-i), -21, p + 19);
  }
  ctx.fillText("x", 366, 0);
  ctx.fillText("y", 0, -367);
  ctx.textAlign = "left";
  ctx.font = "bold 42px sans-serif";
  ctx.fillText(title, 460, -294);
  ctx.font = "27px sans-serif";
  ctx.fillText("Sett et punkt i (3, 2).", 460, -220);
  ctx.fillText("Hvor havner punktet hvis dere …", 460, -173);
  for (const [i, text] of [
    "speiler det om y-aksen?",
    "flytter det 2 til venstre og 1 opp?",
    "roterer det 90° mot klokka om origo?",
  ].entries()) {
    ctx.font = "bold 26px sans-serif";
    ctx.fillText(String(i + 1), 460, -65 + i * 66);
    ctx.font = "26px sans-serif";
    ctx.fillText(text, 508, -65 + i * 66);
  }
  ctx.font = "25px sans-serif";
  ctx.fillText("Start i (3, 2) hver gang. Forklar for", 460, 220);
  ctx.fillText("hverandre hvordan dere tenker.", 460, 258);
  const data = canvas.toDataURL("image/jpeg", 0.93);
  if (!data.startsWith("data:image/jpeg;base64,")) throw Error("Kunne ikke lage koordinatsystemet.");
  const bytes = Uint8Array.from(atob(data.split(",")[1]), (c) => c.charCodeAt(0));
  generated = new File([header, bytes.subarray(2)], title + ".jpg", { type: "image/jpeg" });
  return generated;
}
