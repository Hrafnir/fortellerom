// All guides use the same 1008 × 810 drawing in the teacher key and on the board.
// The JPEG contains the empty guide and the shuffled cards, no answer key.
import { digestionSlots } from "./kafe-kortplasser.js?v=kd33";

const organs = [
  ["Munnhule", 448, 119],
  ["Spiserør", 508, 206],
  ["Lever", 402, 308],
  ["Magesekk", 595, 329],
  ["Galleblære", 395, 379],
  ["Bukspyttkjertel", 552, 410],
  ["Tykktarm", 369, 554],
  ["Tynntarm", 540, 587],
  ["Endetarm", 501, 735],
];

export const digestion = {
  mode: "photo",
  guide: "fordoyelse",
  title: "Fordøyelsessystemet",
  words: [6, 2, 1, 8, 4, 7, 0, 5, 3].map((i) => organs[i][0]),
  background: "",
  images: 0,
  count: organs.length,
};
export const digestionTask =
  "Hvor blir det av brødskiva med ost? Bytt på å flytte ett kort til et felt og forklare hva organet gjør. Følg så matens vei gjennom kroppen. Hvilke tre organer hjelper til uten at maten går gjennom dem?";

export function digestionPicture(solved = false) {
  const canvas = document.createElement("canvas");
  canvas.width = 1008;
  canvas.height = 810;
  const c = canvas.getContext("2d");
  c.lineJoin = c.lineCap = "round";
  function tint(y, end, a, b) {
    const fill = c.createLinearGradient(0, y, 0, end);
    fill.addColorStop(0, a);
    fill.addColorStop(1, b);
    return fill;
  }
  function paint(path, fill, stroke, width = 3) {
    const p = new Path2D(path);
    if (fill) {
      c.fillStyle = fill;
      c.fill(p);
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = width;
      c.stroke(p);
    }
  }
  const line = (p, color, width) => paint(p, null, color, width);
  function dot(x, y, r, color) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
  const ink = "#14574f",
    edge = "#873d3b",
    pale = "#fffaf1";
  c.fillStyle = tint(0, 810, "#f7fcf9", "#ecf6f2");
  c.fillRect(0, 0, 1008, 810);
  c.fillStyle = ink;
  c.font = "bold 37px system-ui,sans-serif";
  c.fillText("Matens vei", 38, 54);
  // Profile and torso seen from the front. The patient's right is at the left.
  paint(
    "M295 809 Q304 745 314 686 C332 575 281 445 285 325 C288 247 317 239 370 226 Q451 207 458 193 L453 171 Q408 177 412 153 L406 141 L409 132 L402 124 L405 113 Q380 113 396 95 L411 71 C419 10 500 -8 556 32 Q612 76 557 151 L554 193 Q564 208 636 226 C707 243 727 267 723 364 Q715 476 696 584 Q680 660 714 809",
    tint(34, 800, "#d2ede8", "#bcded9"),
    "#8dbfb6",
    3,
  );
  line(
    "M428 75 Q438 80 448 75 M519 95 C547 73 538 119 520 118 M327 365 Q341 414 327 465 M680 365 Q666 414 680 465 M358 244 Q425 244 464 267 M648 244 Q578 244 554 260",
    "#83bcb4",
    4,
  );
  // Mouth, pharynx, oesophagus and stomach.
  paint(
    "M406 119 Q453 90 487 112 Q515 120 517 150 L519 240 Q522 268 551 269 L548 296 C492 285 498 252 498 220 L496 158 Q495 122 465 135 Q427 142 406 130 Z",
    tint(110, 240, "#d46262", "#ef9181"),
    edge,
  );
  paint(
    "M410 124 Q448 122 462 114 Q483 113 490 130 Q475 123 459 133 Q417 141 410 124Z",
    "#f8a39a",
    edge,
    2,
  );
  line("M414 120 L439 111", "#fff6e4", 7);
  line("M502 151 Q506 199 504 235", "#ffd1ad", 4);
  paint(
    "M502 373 C534 352 505 323 539 291 L524 282 L537 262 Q550 272 568 260 C626 229 661 304 623 357 C606 380 583 394 544 387 Q510 377 492 392 L482 376 Z",
    tint(270, 395, "#ffb098", "#df5a5b"),
    edge,
  );
  line("M569 274 C601 253 629 286 624 309", "#ffe1b9", 7);
  line("M599 339 Q582 374 543 368", "#c34c4d", 4);
  // Duodenum and the coiled small intestine inside the colon.
  function tube(path, w, fill, outline, highlight) {
    line(path, outline, w + 6);
    line(path, fill, w);
    c.save();
    c.translate(-1, -w * 0.21);
    line(path, highlight, w * 0.19);
    c.restore();
  }
  const bowel = (p) => tube(p, 25, "#f8a173", "#ab5041", "#ffd59f");
  bowel(
    "M492 382 C414 337 403 459 469 449 Q507 444 508 495 Q509 531 538 518 C597 489 626 543 580 549 L554 550 Q531 553 540 582 C546 609 594 560 600 599 Q604 625 565 616 C528 605 507 619 531 643 Q550 657 585 641",
  );
  // One loop turns behind the coils and returns on the left.
  bowel("M585 641 Q524 665 492 601 Q471 557 484 523");
  bowel(
    "M484 523 C435 494 392 532 435 549 L493 558 C519 563 513 593 485 590 L439 581 Q395 575 409 610 Q414 622 450 621 C500 614 520 660 482 660 L442 656 Q415 652 406 638 L386 633",
  );
  // Liver, gallbladder with duct, lobulated pancreas.
  paint(
    "M336 361 C329 296 341 259 411 252 C451 247 497 260 539 279 Q551 288 526 303 Q493 328 457 327 Q416 339 389 367 Q353 397 336 361 Z",
    tint(252, 385, "#bb5846", "#82313c"),
    "#742d36",
  );
  line("M357 307 Q370 260 437 265", "#e88e65", 7);
  line("M457 327 Q449 303 469 272", "#853541", 4);
  line("M427 344 Q435 366 433 380 L430 406 M432 364 Q417 358 400 377", "#397048", 8);
  paint("M410 364 C398 354 375 385 386 395 C404 407 414 379 410 364 Z", "#80b64b", "#376441", 3);
  line("M402 369 Q393 373 391 382", "#c2e57d", 4);
  paint(
    "M448 416 Q439 403 457 395 Q471 381 488 393 Q498 384 515 396 Q536 386 548 396 Q561 389 581 394 Q595 385 612 387 Q632 382 627 397 Q624 409 607 411 Q601 421 583 420 Q570 430 554 425 Q544 435 525 429 Q510 440 497 433 Q485 442 472 434 Q446 445 448 416Z",
    tint(384, 440, "#ffe27f", "#ec9b30"),
    "#a06524",
    3,
  );
  line("M609 397 Q556 417 506 412 L431 415", "#ac6a27", 4);
  line("M462 403 L473 415 L465 424 M512 402 L526 413 M575 400 L568 409", "#c4802c", 3);
  // Rectum, sigmoid colon, colon and appendix.
  tube("M501 715 L501 763", 31, "#ca6d6c", edge, "#ec9485");
  line("M374 633 Q390 663 368 682", edge, 14);
  line("M374 633 Q390 663 368 682", "#e27e71", 8);
  const colon =
    "M370 642 C373 597 364 519 373 483 Q377 457 426 467 Q502 489 573 466 C661 437 632 502 638 563 Q648 669 590 679 C554 687 499 669 501 715";
  tube(colon, 42, "#d77970", edge, "#f9a488");
  const path = new Path2D(colon);
  c.save();
  c.setLineDash([3, 28]);
  c.strokeStyle = "#963e414f";
  c.lineWidth = 43;
  c.lineCap = "butt";
  c.stroke(path);
  c.restore();
  // Number and leader stay visible when a card covers the white rectangle.
  digestionSlots.forEach(([x, y], i) => {
    const [word, px, py] = organs[i];
    const side = x < 500 ? 1 : -1;
    const leader = "M" + (x + side * 96) + " " + y + " H" + (x + side * 143) + " L" + px + " " + py;
    line(leader, "#ffffffdf", 8);
    line(leader, ink, 3.4);
    dot(px, py, 10, "white");
    dot(px, py, 6.8, ink);
    c.beginPath();
    c.roundRect(x - 97, y - 50, 194, 100, 14);
    c.fillStyle = solved ? "#fff" : pale;
    c.fill();
    c.setLineDash(solved ? [] : [8, 7]);
    c.lineWidth = 2.5;
    c.strokeStyle = "#63948c";
    c.stroke();
    c.setLineDash([]);
    const bx = x - side * 121;
    dot(bx, y, 20, ink);
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = "bold 24px system-ui,sans-serif";
    c.fillStyle = "white";
    c.fillText(String(i + 1), bx, y);
    if (solved) {
      const parts = word === "Bukspyttkjertel" ? ["Bukspytt-", "kjertel"] : [word];
      c.fillStyle = ink;
      c.font = "bold 28px system-ui,sans-serif";
      parts.forEach((s, j) => c.fillText(s, x, y + 32 * (j - (parts.length - 1) / 2), 178));
    }
  });
  return canvas;
}
