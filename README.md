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
2. Elevene åpner siden på hver sin maskin, skriver inn navn og kode og ber om å bli med. Læreren slipper dem inn. Hver elev velger **Klargjør kamera og mikrofon**, justerer rammen og velger **Del utsnitt og mikrofon**.
3. Når alle godkjente elever er klare, velger læreren **Start felles opptak**. Elevene snakker sammen ved bordet og kan velge ulike bilder underveis. Lærerens maskin tar opp separate kamera- og mikrofonsignaler og tidsfester bildebyttene på én tidslinje. Lærerrommet må holdes åpent under opptaket.
4. Velg **Avslutt opptaket** og deretter et navn for å se og høre eleven. Avspillingsposisjonen beholdes ved bytte. Et notat knyttes til eleven og tidspunktet der læreren begynte å skrive. Klikk på et lagret notat for å gå tilbake dit.
5. **Last ned øktfil** samler elevspor, oppgavebilder, bildevalg og lærernotater i én `.kafe`-fil. Åpne den med **Åpne øktfil**. Lærerens nettleser lagrer også øktene i IndexedDB og har en sletteknapp per økt. Ved brudd i en elevforbindelse beholdes den innspilte delen av sporet. De andre sporene fortsetter.

Romkoden bruker PeerJS Cloud til signalering. Elevnavn og bilder sendes på WebRTCs datakanal. Kamera og mikrofon overføres kryptert til lærerens nettleser, direkte eller via en TURN-reléserver når det er nødvendig. Mikrofonvalget følger elevens enhet og kan også fange opp stemmer rundt bordet. Før utprøving kan dere kontrollere at to elevmaskiner og lærerens maskin får kontakt på skolens nett. [PeerJS om forbindelser og nettverk](https://peerjs.com/client/faq)

PeerJS 1.5.5 er inkludert i `docs/vendor/` med MIT-lisens. Den vanlige presentasjonsmodusen bruker ingen romtjeneste.

## Klasseøkt for ti kafébord

[Åpne klasserommet](https://hrafnir.github.io/fortellerom/klasse.html) · [Prøv som elev](https://hrafnir.github.io/fortellerom/test-elev.html)

På prøvesiden kan du bruke testnavnet, klargjøre kamera og mikrofon, starte og stoppe et opptak selv og spille det av sammen med tavlen. Prøveopptaket blir lagret i denne nettleseren. Velg **Last ned øktfil (.kafe)** hvis du vil beholde det og prøve lærervisningen.

Logg inn som lærer med Fortellerom-eierens ChatGPT-konto. Velg felles oppgave eller skriv én oppgave per bord. Last opp bilder, og lim eventuelt inn klasselisten fra Excel med én elev per rad. Velg **Fordel tilfeldig** for å trekke plassene. **Lås** ved et navn beholder elevens plass ved neste trekning. Med **Flytt** kan du velge en ledig plass eller velge en medelev å bytte plass med ved et fullt bord. Fordelingen brukes både i lokale bordfiler og i klasseøkter med gruppekoder. Hvert bord i en klasseøkt får en egen kode og elevlenke.

Etter at kameraet er åpnet, kan eleven velge 16:9 (liggende), 1:1 (kvadrat) eller 9:16 (stående). Dra rammen for å plassere den, og bruk hjørnet eller skyveknappen for å endre størrelsen. Piltastene flytter den fokuserte rammen. I klasseøkten bekrefter eleven med **Jeg er klar**, i prøven med **Start prøveopptak**, og i enkeltrommet med **Del utsnitt og mikrofon**. Det valgte utsnittet låses før opptak eller deling. Mindre utsnitt får færre videopiksler og lavere målbitrate, mens mikrofonen beholder lydkvaliteten. Plassanslaget i klasseplanen tar utgangspunkt i full opptaksstørrelse.

Klargjorte elevmaskiner starter på en felles tidslinje. Hver maskin sender sitt eget spor til et privat R2-lager på ChatGPT Sites, uavhengig av lærerens maskin. Elevfanen har en midlertidig utboks for deler som venter på kvittering. Hold fanen åpen til den viser **Levert**. Ved nettbrudd prøver den på nytt. Hvis en elev ikke kommer tilbake, kan læreren avslutte en ufullstendig levering og hente de sammenhengende delene som nådde serveren.

Etter opptaket lager **Last ned alle gruppene** en ZIP med oppgavetekstene og én spillbar `.kafe`-fil per bord med opptak. Nedlastingen kontrollerer SHA-256 for hver videodel. Pakk ut ZIP-filen og åpne gruppefilene i Kafédialog for å bytte elev og ta tidsfestede notater. Når læreren har kontrollert den lokale ZIP-filen, kvitterer læreren i panelet. Tjenesten sletter elevspor, navn, oppgaver, bilder og gruppekoder fra øktens aktive lager. Leverandørens driftslogger og eventuelle sikkerhetskopier følger leverandørens rutiner.

Læreren velger 360p, 480p eller 720p før opptaket. Alle profilene bruker opptil 24 bilder per sekund og 64 kbit/s lyd. For 30 elever i 30 minutter er anslagene henholdsvis 2,8 GB, 4,1 GB og 5,8 GB. Faktisk størrelse avhenger av nettleser, motiv og vedlagte bilder. Standardvalget er 360p med automatisk filmformat. Læreren kan også velge WebM eller MP4 dersom opptaksnettleserne støtter formatet.

Under **Oppgavebilder** kan du legge til flere bilder samtidig eller åpne filvelgeren flere ganger. Hvert nytt valg legges til listen. Du kan fjerne enkeltbilder før du oppretter klasseøkten eller laster ned bordfilene. Fellesoppgaven og hvert bord har hver sin bildeliste. Antallet bilder har ingen fast grense i appen. Store samlinger trenger mer plass på maskinene og mer tid til overføring.

### Samle elevfiler uten skylagring

1. Åpne klasserommet og fyll ut oppgave, bilder og eventuelle elevnavn. Velg **Last ned bordfiler for lokale opptak**. Pakk ut ZIP-filen og del samme `.kafebord`-fil med alle tre ved hvert bord. Denne arbeidsmåten krever ingen lærerinnlogging.
2. Elevene åpner **Ta opp med bordfil**, velger filen og skriver navnet sitt. Etter kamerajusteringen trykker hver elev **Start mitt opptak**. Når alle tar opp, teller én elev til tre og alle trykker **Sett synkmerke** på tre.
3. Ved avslutning starter nedlastingen av en personlig `.kafe`-fil med kamera, mikrofon, oppgavebilder, tavle og tidsmerker. Nettleseren lagrer også opptaksdeler underveis. Under **Elevfiler på denne maskinen** kan eleven hente filen igjen i samme nettleserprofil eller slette den lokale kopien. Elevene gir hver sin fil til læreren.
4. Velg **Samle elevfiler** i lærerens grensesnitt og marker alle filene fra samme bord. Sporene plasseres etter felles synkmerke når alle har satt det. Ellers brukes starttidspunktene. Ved lokale opptak avhenger denne siste metoden av klokkene på maskinene. **Last ned øktfil** lagrer hele prosjektet med alle spor og lærernotater.

Eleven får også lokal kopi ved klasseopptak med server og ved opptak i enkeltrom. Ved brudd i serverleveringen kan læreren samle disse elevfilene på samme måte. Serverkvitteringen gjelder serverkopien. Lokal nettleserlagring kan forsvinne når nettleserdata tømmes. Den nedlastede filen kan åpnes på en annen maskin.

[Ta opp med bordfil](https://hrafnir.github.io/fortellerom/test-elev.html?lokal) · [Samle elevfiler](https://hrafnir.github.io/fortellerom/kafe.html#samle)

### Tavle, beskjeder og filmklipp

Under opptaket kan eleven velge et oppgavebilde eller **Blank tavle**, tegne, skrive og peke. Velg **Laserpeker** og trykk på tavlen. Punktet forsvinner etter 1,8 sekunder og kan spilles av på samme tidspunkt i filmen.

Elever ved samme bord ser hverandres bidrag på bildet de har åpent. Under **Vis tavlebidrag fra** kan eleven fjerne haken ved et navn for å skjule den elevens bidrag på sin egen skjerm. I en økt med bordfil velger elevene **Del tavlebidrag med gruppen** for å dele via nett. Selve opptaket kan fortsatt gjennomføres lokalt.

Skrift, streker, laserpunkter, bildeskift og angrehandlinger følger hver elevs tidslinje. I klassepanelet kan læreren sende en beskjed til ett bord eller alle ti. I enkeltrommet går beskjeden til hele rommet.

Åpne gruppefilen i Kafédialog. Velg en elev for å høre mikrofonen og se hva eleven hadde på tavlen. Dra kameraruten, endre størrelsen eller velg **Tavle fremst**. Byttet gjelder fra avspillingsposisjonen og kan fjernes under **Bildebytter**. Bruk tidslinjen eller femsekundersknappene for å finne riktig sted. Lærernotatene knyttes til tid og elev.

Under **Tavlebidrag i filmen** kan læreren vise eller skjule penn, tekst og laser for hver elev. Valgene gjelder forhåndsvisningen og hele den eksporterte filmen. Øktfilen beholder elevens originale hendelser og lærerens valg, slik at filmen kan redigeres på nytt.

Bruk **Sett start her** og **Sett slutt her** for å velge et klipp. For en film med flere utdrag, legg dem til i ønsket rekkefølge. **Lagre film på maskinen** spiller inn det valgte utsnittet med tavle, kameraruter og valgt mikrofon i sanntid. Hold fanen synlig under eksport. **Last ned øktfil** lagrer alle originalsporene, tavlene, lærerbeskjedene, notatene og klippevalgene for senere redigering.

GitHub Pages leverer elev- og lærergrensesnittet. Sites kjører `server/klasse-worker.mjs` med R2-bindingen `BUCKET`. Hemmelighetene `CLASS_TEACHER_EMAIL` og `CLASS_SIGNING_KEY` settes i Sites. Lærerinnlogging gir en kortvarig tilgangsnøkkel. Elever får tilgang til sitt eget opptak, gruppens oppgavebilder og tavlebidrag fra samme bord. ZIP-biblioteket client-zip 2.6.0 og lisensen ligger i `docs/vendor/`.

## Teknikk

GitHub Pages serverer HTML, CSS og JavaScript fra `docs/` på `main`. Presentasjonsstudioet bruker lokal lagring. Klasseøkter bruker Sites for felles data og innleveringer. Opptak bruker nettleserens MediaRecorder og krever HTTPS eller localhost. Avspilling av et opptak krever støtte for medieformatet fra elevens nettleser.

Start lokalt fra reporoten med `python3 -m http.server 8000 --directory docs` og åpne [localhost](http://localhost:8000).

Prosjektformatet inneholder signaturen `MUNTLIG01`, en 32-bits little-endian lengde, en versjonert JSON-indeks i UTF-8 og de tilhørende mediefilene etter hverandre. Bilder og opptak pakkes som binærdata. Klippepunkter og kameraplassering lagres separat, slik at originalopptaket kan redigeres videre.

Fjordbildet er en nedskalert utgave av «Geiranger Fjord Norwegen» av Fabian.aichwald. [Wikimedia Commons, CC0](https://commons.wikimedia.org/wiki/File:Geiranger_Fjord_Norwegen.jpg)
