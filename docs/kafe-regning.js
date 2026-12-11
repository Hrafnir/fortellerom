// x, y and w are thousandths of the board. Each committed term or strike
// belongs to its author's timeline. It never changes another pupil's mark.
export const operators = ["", "=", "+", "−", "·", "÷", ":", "≈", "≠", "<", ">", "≤", "≥", "⇒", "⇔", "±"];
export const rows = [100, 300, 500, 700, 900];
const height = 562.5;
const signWidth = 35;
const validText = s => typeof s === "string" && s.length <= 72 && !/[\u0000-\u001f\u007f]/.test(s);
export function validMath(m) {
  if (![m.x, m.y, m.w].every(Number.isInteger) || m.x < 0 || m.w < 2 || m.x + m.w > 1000) return false;
  if (m.strike === true) return m.y >= 25 && m.y <= 975;
  return m.strike === undefined && rows.includes(m.y) && operators.includes(m.sign) &&
    m.w >= (m.sign ? signWidth : 0) + 10 && validText(m.upper) && !!m.upper.trim() &&
    validText(m.lower) && (!m.lower || !!m.lower.trim());
}

const raised = "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻ";
const superscript = Object.fromEntries([..."0123456789+−abcdefghijklmnoprstuvwxyz"].map((c, i) => [c, raised[i]]));
export function mathText(s) {
  return s.trim().replaceAll("*", "·").replaceAll("-", "−")
    .replaceAll("/", "÷").replaceAll("<=>", "⇔").replaceAll(">=", "≥").replaceAll("<=", "≤")
    .replaceAll("!=", "≠").replaceAll("=>", "⇒").replace(/\bpi\b/gi, "π")
    .replace(/\bsqrt\(/gi, "√(")
    .replace(/\^(?:\(([0-9a-pr-z+−]+)\)|(−?\d+|[a-pr-z]))/g, (_, a, b) =>
      [...(a || b)].map(c => superscript[c]).join(""));
}

// A product splits at explicit multiplication outside parentheses only.
// Never offer e.g. the 3 in 2 + 3 as an independent factor to cancel.
export function factors(s) {
  let level = 0, start = 0;
  const ranges = [];
  for (let i = 0; i <= s.length; i++) {
    if (s[i] === "(") level++;
    if (s[i] === ")") level--;
    if (level < 0) return [];
    if (level) continue;
    if ((/[+−-]/.test(s.charAt(i)) && s.slice(start, i).trim()) ||
        /[=÷:<>±≈≠≤≥]/.test(s.charAt(i))) return [];
    if (i === s.length || /[·×*]/.test(s[i])) {
      const part = s.slice(start, i), text = part.trim();
      if (!text) return [];
      ranges.push({ start: start + part.indexOf(text), text });
      start = i + 1;
    }
  }
  return level ? [] : ranges;
}

const font = '32px "Cambria Math", "STIX Two Math", "Times New Roman", serif';
export function termSize(ctx, upper, lower, sign) {
  ctx.save();
  ctx.font = font;
  const size = Math.max(...[upper, lower].map(s => ctx.measureText(s).width));
  ctx.restore();
  return Math.ceil(size + (lower ? 23 : 12) + (sign ? signWidth : 0));
}

// All recordings retain their original horizontal spacing, even on a
// different computer with different system fonts.
export function nextSign(marks, row, left) {
  if (left != null) return "";
  const previous = marks.filter(m => m.kind === "math" && !m.strike && m.y === row)
    .reduce((last, m) => !last || m.x > last.x ? m : last, null);
  if (!previous || /[=+·÷−≈<>≤≥⇒⇔(]$/.test(previous.upper)) return "";
  return !previous.lower && /[=<>≤≥≠]/.test(previous.upper) ? "⇒" : "=";
}

export function nextTerm(ctx, marks, draft) {
  const { row, left, sign, color } = draft;
  const upper = mathText(draft.upper), lower = mathText(draft.lower);
  const terms = marks.filter(m => m.kind === "math" && !m.strike && m.y === row);
  const x = left ?? Math.max(24, ...terms.map(m => m.x + m.w + 7));
  const op = sign ?? nextSign(terms, row, left);
  const w = termSize(ctx, upper, lower, op);
  if (x + w > 986) throw Error("For lite plass. Velg «Ny linje» eller del opp uttrykket.");
  return { kind: "math", x, y: row, w, upper, lower, sign: op, color };
}

function geometry(ctx, m) {
  const left = m.x + (m.sign ? signWidth : 0);
  const y = m.y * height / 1000, center = (left + m.x + m.w) / 2;
  const line = (text, offset) => {
    const natural = ctx.measureText(text).width;
    const width = Math.min(natural, Math.max(1, m.x + m.w - left - 8));
    return { text, x: center - width / 2, width, y: y + offset, ratio: width / (natural || 1) };
  };
  const lines = m.lower ? [line(m.upper, -23), line(m.lower, 22)] : [line(m.upper, 0)];
  return { left, y, lines };
}

export function factorAt(ctx, marks, x, y) {
  ctx.save();
  ctx.font = font;
  try {
    for (const m of [...marks].reverse()) {
      if (m.kind !== "math" || m.strike || x < m.x - 4 || x > m.x + m.w + 4) continue;
      for (const line of geometry(ctx, m).lines) {
        if (Math.abs(y * height / 1000 - line.y) > 21) continue;
        for (const f of factors(line.text)) {
          const before = line.text.slice(0, f.start);
          const start = line.x + ctx.measureText(before).width * line.ratio;
          const width = ctx.measureText(f.text).width * line.ratio;
          if (x >= start - 5 && x <= start + width + 5)
            return { kind: "math", strike: true, x: Math.round(start - 2),
              y: Math.round(line.y * 1000 / height), w: Math.round(width + 4), color: "#c63731" };
        }
      }
    }
  } finally { ctx.restore(); }
}

export function drawMath(ctx, m) {
  ctx.save();
  ctx.scale(ctx.canvas.width / 1000, ctx.canvas.height / height);
  ctx.fillStyle = ctx.strokeStyle = m.color;
  ctx.lineCap = "round";
  ctx.font = font;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const stroke = (x, y, end, bottom, thickness) => {
    ctx.lineWidth = thickness;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(end, bottom);
    ctx.stroke();
  };
  const end = m.x + m.w;
  if (m.strike) {
    const y = m.y * height / 1000;
    stroke(m.x, y + 14, end, y - 16, 3);
  } else {
    const { left, y, lines } = geometry(ctx, m);
    if (m.sign) ctx.fillText(m.sign, m.x + 4, y, signWidth - 6);
    if (m.lower) stroke(left + 2, y, end - 2, y, 2.1);
    for (const l of lines) ctx.fillText(l.text, l.x, l.y, l.width);
  }
  ctx.restore();
}

export function grid(ctx) {
  ctx.save();
  const { width, height } = ctx.canvas;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i <= 40; i++) {
    ctx.fillStyle = "#eaf1f5";
    ctx.fillRect(Math.round(i * width / 40), 0, 1, height);
    ctx.fillStyle = i % 5 ? "#eaf1f5" : "#c9dde3";
    ctx.fillRect(0, Math.round(i * height / 25), width, 1);
  }
  ctx.restore();
}
