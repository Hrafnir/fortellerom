# Fortellerom

[Åpne presentasjonsstudioet](https://hrafnir.github.io/fortellerom/)

Fortellerom lar elever lage muntlige presentasjoner i nettleseren. En scene kan inneholde et bakgrunnsbilde, tekst og et opptak med mikrofon eller kamera og lyd. Kameraruten kan flyttes og skaleres både før og etter innspilling. Et nytt forsøk kan spilles av før det erstatter et tidligere opptak.

## Lag og lever en presentasjon

1. Skriv tittel og tekst til den første scenen. Velg et bakgrunnsbilde eller en farge.
2. Velg **Kun lyd** eller **Kamera og lyd**, trykk **Ta opp** og tillat bruk av de aktuelle enhetene.
3. Stopp og lytt gjennom forsøket. Velg **Bruk opptaket**. Under **Klipp opptaket** kan du justere start og slutt. Kameraruten har et håndtak i nederste høyre hjørne og egne skyveknapper.
4. Legg til flere scener. Bruk pilene under scenelisten til å endre rekkefølgen og **Spill av alle** til å se presentasjonen.
5. Velg **Lagre fil** og lever den nedlastede `.muntlig`-filen til læreren. Læreren åpner den samme nettappen, velger **Åpne fil** og trykker på avspillingsknappen.

Kladden lagres i IndexedDB i nettleserprofilen på enheten. Nedlastede prosjektfiler kan flyttes mellom maskiner. Privat nettlesermodus og sletting av nettleserdata kan fjerne kladden. Ved åpning av en fil beholdes den eksisterende kladden til brukeren velger **Rediger denne filen** og bekrefter byttet.

## Kafédialog

[Åpne kafédialog](https://hrafnir.github.io/fortellerom/kafe.html)

1. Læreren skriver inn oppgaven, oppretter et rom og legger eventuelt til oppgavebilder. Del romkoden eller elevlenken med gruppen.
2. Elevene åpner siden på hver sin maskin, skriver inn navn og kode og ber om å bli med. Læreren slipper dem inn. Hver elev velger **Del kamera og mikrofon** og ser sitt eget kamerabilde.
3. Når alle godkjente elever er klare, velger læreren **Start felles opptak**. Elevene snakker sammen ved bordet og kan velge ulike bilder underveis. Lærerens maskin tar opp separate kamera- og mikrofonsignaler og tidsfester bildebyttene på én tidslinje. Lærerrommet må holdes åpent under opptaket.
4. Velg **Avslutt opptaket** og deretter et navn for å se og høre eleven. Avspillingsposisjonen beholdes ved bytte. Et notat knyttes til eleven og tidspunktet der læreren begynte å skrive. Klikk på et lagret notat for å gå tilbake dit.
5. **Last ned øktfil** samler elevspor, oppgavebilder, bildevalg og lærernotater i én `.kafe`-fil. Åpne den med **Åpne øktfil**. Lærerens nettleser lagrer også øktene i IndexedDB og har en sletteknapp per økt. Ved brudd i en elevforbindelse beholdes den innspilte delen av sporet. De andre sporene fortsetter.

Romkoden bruker PeerJS Cloud til signalering. Elevnavn og bilder sendes på WebRTCs datakanal. Kamera og mikrofon overføres kryptert til lærerens nettleser, direkte eller via en TURN-reléserver når det er nødvendig. Mikrofonvalget følger elevens enhet og kan også fange opp stemmer rundt bordet. Før utprøving kan dere kontrollere at to elevmaskiner og lærerens maskin får kontakt på skolens nett. [PeerJS om forbindelser og nettverk](https://peerjs.com/client/faq)

PeerJS 1.5.5 er inkludert i `docs/vendor/` med MIT-lisens. Den vanlige presentasjonsmodusen bruker ingen romtjeneste.

## Teknikk

Appen består av HTML, CSS og JavaScript-moduler i `docs/`. GitHub Pages serverer mappen fra `main`. Prosjektfiler, bilder og opptak behandles lokalt i nettleseren. Opptak bruker nettleserens MediaRecorder og krever HTTPS eller localhost. Avspilling av et opptak krever støtte for medieformatet fra elevens nettleser.

Start lokalt fra reporoten med `python3 -m http.server 8000 --directory docs` og åpne [localhost](http://localhost:8000).

Prosjektformatet inneholder signaturen `MUNTLIG01`, en 32-bits little-endian lengde, en versjonert JSON-indeks i UTF-8 og de tilhørende mediefilene etter hverandre. Bilder og opptak pakkes som binærdata. Klippepunkter og kameraplassering lagres separat, slik at originalopptaket kan redigeres videre.

Fjordbildet er en nedskalert utgave av «Geiranger Fjord Norwegen» av Fabian.aichwald. [Wikimedia Commons, CC0](https://commons.wikimedia.org/wiki/File:Geiranger_Fjord_Norwegen.jpg)
