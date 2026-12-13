import { htmlProject, decodeBlock } from "./kafe-htmlfil.js?v=kd41";
import { openInTab } from "./kafe-fane.js?v=kd41";

// Runs from the downloaded file. Only the callback for the user's explicit
// choice can open the site. Recordings are local blobs, never URL parameters.
function start(decode, launch) {
  const primary = document.getElementById("open");
  const save = document.getElementById("save");
  const status = document.getElementById("state");
  const blocks = [];
  let complete = false;
  if (/Chrome\//.test(navigator.userAgent) && !/Edg\/|OPR\//.test(navigator.userAgent)) {
    primary.textContent = "Åpne i Chrome";
    document.getElementById("other").hidden = true;
  }
  window.kafeBlock = (_, text) => blocks.push(new Blob([decode(text)]));
  window.kafeComplete = size => {
    const project = new Blob(blocks, { type: "application/octet-stream" });
    blocks.length = 0;
    if (!size || project.size !== size) return;
    complete = true;
    status.textContent = "";
    primary.disabled = save.disabled = false;
    primary.onclick = async () => {
      primary.disabled = true;
      status.textContent = "Åpner Kafédialog … La denne fanen stå åpen litt til.";
      try {
        await launch(project, "https://hrafnir.github.io/fortellerom/kafe.html?v=kd41");
        status.textContent = "Prosjektet er åpnet. Du kan lukke denne fanen.";
        primary.textContent = "Åpne på nytt";
      } catch (error) {
        status.textContent = error.message;
      } finally {
        primary.disabled = false;
      }
    };
    save.onclick = () => {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(project);
      link.download = "Kafédialog.kafeprosjekt";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      status.textContent = "Velg «Åpne lærerprosjekt» på Kafédialog-siden og velg filen du lastet ned.";
    };
  };
  document.addEventListener("DOMContentLoaded", () => {
    if (!complete) status.textContent = "Filen er ufullstendig. Last den ned på nytt.";
  });
}

export function browserProject(file, progress) {
  // No strings from the class, file name or session are inserted as HTML.
  const page = `<!doctype html>
<html lang="nb">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Åpne prosjekt · Kafédialog</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:18px;color:#163f36;background:#eef4ed;font:1rem/1.55 system-ui,sans-serif}
main{width:min(100%,490px);padding:clamp(22px,5vw,40px);border:1px solid #cfdfd6;border-radius:22px;background:white;box-shadow:0 16px 55px #153d3210}
header{display:flex;align-items:center;gap:11px;font-size:1.2rem;font-weight:800}
h1{font-size:clamp(1.55rem,5vw,1.95rem);line-height:1.17;letter-spacing:-.035em;margin:32px 0 12px}
p{margin:10px 0 18px;color:#476059}
button{cursor:pointer;border:none;color:white;background:#155346;padding:14px 20px;font:inherit;font-weight:700;border-radius:11px;width:100%}
button:hover{background:#103d35}button:focus-visible{outline:3px solid #208e7a;outline-offset:4px}button:disabled{opacity:.55;cursor:wait}
#state:empty{display:none}#state{font-size:.94rem;font-weight:600;color:#184f41}
#save{color:#155346;background:transparent;text-decoration:underline;text-underline-offset:3px;font-size:.9rem;padding:9px 0 0}
footer{border-top:1px solid #dae7df;margin-top:24px;padding-top:16px;font-size:.88rem;color:#4f6760}
</style>
</head>
<body>
<main>
<header><svg width="40" height="40" viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" rx="13" fill="#16463f"/><path d="M10 22v4m7-10v16m7-22v28m7-23v18m7-12v6" stroke="#bcf7ad" stroke-width="3.8" stroke-linecap="round"/></svg>Kafédialog</header>
<h1>Åpne prosjektet i Kafédialog?</h1>
<p>Du får en redigerbar kopi i en ny fane på hrafnir.github.io. Opptak og vurderinger blir på denne maskinen.</p>
<button id="open" disabled>Åpne i Kafédialog</button>
<p role="status" id="state">Gjør klar prosjektfilen …</p>
<noscript>Åpne Kafédialog i Chrome og dra denne filen inn på siden.</noscript>
<footer>
<p id="other">Vil du bruke Chrome? Høyreklikk på filen i mappen og velg <strong>Åpne med → Google Chrome</strong>.</p>
Du trenger nett for å åpne nettsiden. Hvis fanen er blokkert, kan du dra denne filen inn på Kafédialogs side for lærerprosjekter.
<button id="save" disabled>Hent ut originalfilen (.kafeprosjekt)</button>
</footer>
</main>
<script>(${start})(${decodeBlock}, ${openInTab});</script>
<!--KAFE_DATA-->
</body></html>`;
  return htmlProject(file, page, progress);
}
