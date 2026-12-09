// A classic script also runs when the browser blocks ES modules on file URLs.
if (location.protocol === "file:") {
  const invitation = new URLSearchParams(location.hash.slice(1)).get("gruppe");
  const code = (invitation || "").toUpperCase().replace(/[-\s]/g, "");
  const pupil = document.getElementById("pupilWebLink");
  if (/^(?:[2-9A-HJ-NP-Z]{8}|[2-9A-HJ-NP-Z]{12})$/.test(code)) {
    pupil.hash = "gruppe=" + code;
  } else if (
    location.pathname.endsWith("/klasse.html") && /^[A-Z2-9]{10}$/.test(code)
  ) {
    pupil.href = new URL("klasse.html", pupil.href).href;
    pupil.hash = "gruppe=" + code;
  }
} else {
  const entry = document.getElementById("fileEntry");
  entry.setAttribute("role", "status");
  entry.textContent = "Åpner Kafédialog …";
  document.querySelector(".topbar nav").hidden = false;
  import(document.currentScript.dataset.module).then(
    () => {
      entry.remove();
      document.querySelector("main").hidden = false;
    },
    () => {
      entry.textContent = "Kunne ikke åpne Kafédialog. Sjekk nettforbindelsen og last siden på nytt.";
    },
  );
}
