const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function roomCode() {
  return [...crypto.getRandomValues(new Uint8Array(8))]
    .map((x) => alphabet[x % 32])
    .join("");
}
export const formatCode = (c) => c.slice(0, 4) + "-" + c.slice(4);
export const cleanCode = (c) => c.toUpperCase().replace(/[\s-]/g, "");
export const validCode = (c) =>
  c.length === 8 && [...c].every((l) => alphabet.includes(l));
export const roomId = (code) => "fortellerom-kafe-v1-" + code;
export function linkFor(code) {
  const url = new URL("./kafe.html", location.href);
  url.hash = code;
  return url.href;
}
export function connectPeer(id, onError) {
  if (!window.Peer || !window.RTCPeerConnection)
    throw Error("Denne nettleseren støtter ikke romtilkobling.");
  const peer = new window.Peer(id, { debug: 0 });
  peer.on("error", (error) => {
    const text = {
      "peer-unavailable":
        "Fant ikke rommet. Sjekk koden og at lærerrommet er åpent.",
      "unavailable-id": "Romkoden er opptatt. Lukk rommet og opprett et nytt.",
      network: "Kontakt med romtjenesten ble brutt. Sjekk nettverket.",
      "server-error": "Romtjenesten svarte ikke. Prøv på nytt.",
      "socket-error": "Romtjenesten er utilgjengelig på dette nettet.",
    };
    onError(
      text[error.type] ||
        "Tilkoblingen mislyktes. Sjekk nettverket og prøv på nytt.",
    );
  });
  return peer;
}
export function send(conn, message) {
  if (conn?.open) conn.send(message);
}
export function prepareImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image(),
      url = URL.createObjectURL(file);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(Error("Kunne ikke lese bildet."));
    };
    img.onload = () => {
      try {
        const scale = Math.min(1, 1500 / Math.max(img.width, img.height)),
          canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) =>
            blob
              ? resolve({
                  id: crypto.randomUUID(),
                  title:
                    file.name.replace(/\.[^.]+$/, "").slice(0, 160) ||
                    "Oppgavebilde",
                  blob,
                })
              : reject(Error("Kunne ikke klargjøre bildet.")),
          "image/jpeg",
          0.85,
        );
      } catch (e) {
        reject(e);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.src = url;
  });
}
