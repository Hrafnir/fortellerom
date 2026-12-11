# Drift av privat innlevering i Kafédialog

[Brukerveiledningen](../README.md#automatisk-innlevering-med-supabase) beskriver lærerens og elevenes steg. Kontroller skolens godkjenning av tjenesten, tilgangene og rutinene for lokale kopier før dere tar opp elever.

## Tilgang for lærere

Hver lærernøkkel gir full tilgang til egne klasser. Opprett én per lærer på en trygg maskin. Kjør for eksempel følgende kommando fra prosjektmappen.

```sh
node supabase/create-teacher.mjs kollega1
```

1. Kjør SQL-setningen fra terminalen i riktig prosjekts SQL Editor. Den registrerer et SHA-256-avtrykk. Behold en oversikt over hvem hvert avtrykk tilhører.
2. Overfør filen `privat/Kafedialog-kollega1.txt` til læreren via en godkjent, privat kanal. Nøkkelfiler skal holdes utenfor Git, delte mapper og elevlenker.
3. Læreren velger filen på lærersiden og trykker **Koble til**. Nettleseren husker nøkkelen og kobler til automatisk som standard. Alle som har tilgang til nettleserprofilen kan da få tilgang til lærerens klasser. Fjern krysset for å bruke bare én fane på en delt maskin. Velg **Logg ut og glem nøkkelen** før du forlater maskinen.

Ved tap eller mistanke om misbruk, sperr nøkkelen i SQL Editor med riktig avtrykk. Allerede utstedte nedlastingslenker kan gjelde i opptil ti minutter. Klassene utløper fortsatt automatisk. En ny nøkkel får egne klasser.

```sql
update kafe_private.teachers set active = false where key_hash = '<avtrykk>';
```

## Installasjon i et nytt Supabase-prosjekt

Rebus Platform er allerede satt opp. For en eldre installasjon med tre plasser, kjør [utvidelsen til fire](kafedialog-fire-plasser.sql) før du oppdaterer funksjonen. Opprettelsesskriptet er beregnet på en ny installasjon.

1. Kontroller at Realtime Broadcast er tilgjengelig, at filgrensen tillater deler på 5 MiB, og at eksisterende Storage-regler ikke gir tilgang på tvers av bøtter.
2. Kjør [kafedialog.sql](kafedialog.sql) én gang. Det oppretter det interne skjemaet `kafe_private`, den private bøtten `kafedialog-elevfiler` og utvidelsene pg_cron og pg_net. Hold skjemaet utenfor Data API.
3. Publiser [kafedialog](functions/kafedialog/index.ts) fra reporoten med Supabase CLI og innstillingene i [config.toml](config.toml). Funksjonen bruker Supabase-miljøvariablene `SUPABASE_DB_URL`, `SUPABASE_SERVICE_ROLE_KEY` og `SUPABASE_URL`. Den sjekker lærernøkler, øktkoder og planlagte jobber selv. Del kun offentlig prosjektnøkkel og URL med klienten. Bruk samme versjon av [kodevalideringen](../docs/kafe-samtalekode.js) i funksjonen og klienten.
4. Oppdater prosjektreferanse, offentlig nøkkel, lenke til forbruk, kvoter og fakturaperiode i klienten og funksjonen ved prosjektbytte. Sett riktig funksjonsadresse i [kafedialog-cron.sql](kafedialog-cron.sql) og kjør skriptet. Kontroller jobben `kafedialog-expiry-v1` i Cron og en faktisk sletting i Storage.
5. Registrer en lærernøkkel og prøv en hel økt med testdata på skolens nett. Test HTTPS, WebSocket, lokal kopi, ny opplasting etter nettbrudd, ZIP, åpning av elevfilene og sletting.

## Oppgradering av eksisterende installasjoner

Kjør [kafedialog-oppgaver.sql](kafedialog-oppgaver.sql) før du oppdaterer funksjonen og publiserer klienten. Oppgraderingen legger til to valgfrie felter ved hvert bord. Nye installasjoner har allerede feltene.

## Lagring og sletting

- Kodeparet gir tilgang til bordet og mulighet til å levere. Del det kun med riktig gruppe. Opptil ti bord med fire deltakere støttes. Tre er standard. Hvert bord kan sende inntil ni ulike filer på inntil 1 GiB hver. En gjenopptatt opplasting med samme fil-ID teller én gang.
- Elevens lokale kopi kan inneholde navn, lyd, bilde, tegninger og tidsstempler. Nettleserdata kan bli ryddet. Be eleven beholde den nedlastede filen til læreren har kontrollert innleveringen.
- Hvert lærerbildes SHA-256-avtrykk identifiserer bildet under klassens private lagringsmappe. Oppgaven publiseres samlet når alle bildene er lagret. Elevene får tidsbegrensede lenker til bildene for sitt bord. Tidligere bildeversjoner og eventuelle mellomlagrede bilder slettes sammen med resten av økten.
- Siste verifiserte fildel ferdigstiller opptaket selv om eleven mister kontakten før sluttbekreftelsen. Klienten kontrollerer størrelsen og SHA-256-avtrykket for hver del ved nedlasting. En pågående opplasting sperrer bare for kvittering. Etter 15 minutter uten aktivitet krever sletting av uferdige filer ny nedlasting og egen bekreftelse. Serveren kontrollerer begge fillistene på nytt ved sletting.
- Kvittering stenger økten og starter sletting av hele klassens filer via Storage API og tilhørende øktdata i databasen. Utløp er sju døgn etter at kodene ble laget. Jobben kjører hvert femte minutt og forsøker avbrutte slettinger på nytt. Lokale kopier og leverandørens ordinære sikkerhetskopier har egne rutiner.
- Forbrukspanelet viser størrelsen på lagrede filer i prosjektet nå og et anslag over Kafédialogs nedlastinger siden den 16. Summen øker når nedlastingslenker bestilles. Dagssummer uten navn og klassekoder ryddes etter 62 dager. Bruk organisasjonens forbruksside i Supabase for fakturering og trafikk fra andre tjenester.
