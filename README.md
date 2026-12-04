# ADK – turneringsapp for Årdal Dartklubb

Nettapp for internturneringer, laget for nettbrett. Taster inn score kast for kast (som DartConnect), styrer gruppespill og Monrad-sluttspill, og eksporterer statistikk til Google Sheets.

Ingen server og ingen innlogging: appen er statiske filer, og all data lagres på nettbrettet.

## Funksjoner

- **Spillerdatabase**: legg til, endre navn på og se karrierestatistikk for hver spiller.
- **Ny turnering**: velg spillere (rekkefølgen kan brukes som seeding), 301/501/701 med double out.
- **Gruppespill**: velg antall grupper, tilfeldig eller seedet trekning (slange), og legs (best of 1–13). Alle møter alle, med kampene fordelt i runder. Tabellen rangeres på poeng (2 per seier), legsdifferanse, legs vunnet, innbyrdes oppgjør og snitt.
- **Monrad-sluttspill**: alle (eller topp X fra hver gruppe) går videre. Runde 1 trekkes etter gruppeplassering (gruppevinnerne seedes, 1 mot siste) eller tilfeldig, og spillere fra samme gruppe holdes fra hverandre i runde 1 når det er mulig. Deretter møter vinnere vinnere og tapere tapere, helt til alle plasser er avgjort. Du velger legs for hver runde. Ved et antall som ikke er 2, 4, 8, 16 osv. fylles feltet opp med walkover.
- **Scoring**: talltastatur og hurtigknapper (26, 41, 45, 60, 81, 85, 100, 140, 180), «Utgang», «Bust» og «Angre». Viser restscore, utgangsforslag, legs og snitt. Spør hvor mange piler som ble brukt på utgangen. Sjekker for bust og ugyldige scorer. Skjermen holdes våken, og Bluetooth-tastatur fungerer.
- **Statistikk per spiller**: 3-pils snitt, første 9-snitt, 100+, 140+, 180, beste leg (færrest piler), høyeste utgang, legs og kamper.
- **Eksport**: til Google Sheets (egne faner per turnering, en totalfane og en oversiktsfane), som CSV, eller kopiert for å lime inn.
- **Flere nettbrett**: synkronisering via Firebase. Hvert nettbrett settes opp som et brett og henter selv neste ledige kamp. To brett kan ikke starte samme kamp, og hovednettbrettet viser alle brett med live stilling.
- **Sikkerhetskopi**: last ned og gjenopprett all data som JSON.
- Kan installeres på startskjermen og virker uten nett når den er lastet.

## Publisere med GitHub Pages

1. Gå til repoet på GitHub → **Settings → Pages**.
2. Under **Source**, velg **Deploy from a branch**, så `main` og `/ (root)`, og klikk **Save**.
3. Etter et minutt eller to ligger appen på `https://bjuren.github.io/adk/`.
4. Åpne adressen på nettbrettet og velg **Legg til på Hjem-skjerm** (iPad: Del-menyen, Android: Chrome-menyen).

## Koble til Google Sheets (ca. 5 minutter)

1. Lag et nytt Google-regneark, for eksempel «ADK Dartstatistikk».
2. Velg **Utvidelser → Apps Script**. Slett alt som står der, og lim inn innholdet fra [`google-apps-script/Code.gs`](google-apps-script/Code.gs).
3. Hvis du vil, kan du sette `SECRET` øverst i skriptet til et passord.
4. Velg **Implementer → Ny implementering**, klikk tannhjulet og velg **Nettapp**.
   - Kjør som: **Meg**
   - Hvem har tilgang: **Alle**
5. Klikk **Implementer**, godkjenn tilgangene og kopier **nettapp-URL-en** (den slutter på `/exec`).
6. I appen går du til **Innstillinger**, limer inn URL-en (og passordet, hvis du satte et), lagrer og trykker **Send test**.

Etter dette trykker du **Eksport → Send til Google Sheets** i en turnering. Disse fanene blir laget eller oppdatert:

| Fane | Innhold |
| --- | --- |
| `Oversikt` | Én rad per turnering: dato, navn, antall spillere, vinner og status |
| `<dato> <navn> – Statistikk` | Plass, snitt, første 9, 100+, 140+, 180, beste leg, høyeste utgang, legs og kamper |
| `<dato> <navn> – Kamper` | Alle kamper med resultat og snitt |
| `<dato> <navn> – Grupper` | Gruppetabellene |
| `<dato> <navn> – Plassering` | Sluttresultatet |
| `Totalt – alle turneringer` | Karrierestatistikk for alle spillere |

Du kan sende flere ganger underveis. Fanene blir overskrevet med siste stand.

## Flere nettbrett (Firebase)

Appen er koblet til Firebase-prosjektet `adk-dart`. Dette gjøres én gang i [Firebase-konsollen](https://console.firebase.google.com/project/adk-dart):

1. **Authentication → Sign-in method**: slå på **Anonymous**.
2. **Authentication → Settings → Authorized domains**: legg til `bjuren.github.io`.
3. **Firestore Database**: opprett databasen i **produksjonsmodus**, med lokasjon i Europa (f.eks. `europe-north1`).
4. **Firestore Database → Rules**: lim inn innholdet fra [`firebase/firestore.rules`](firebase/firestore.rules). Bytt `1234` med klubbens PIN, og trykk **Publish**.

Deretter gjør du dette på hvert nettbrett:

1. Åpne appen og gå til **Innstillinger → Flere nettbrett**.
2. Skriv inn klubb-PIN og trykk **Koble til**. Det første nettbrettet laster opp spillerne og turneringene sine.
3. Velg **Dette nettbrettet er**: «Hovednettbrett» eller «Brett 1», «Brett 2» osv.

Slik fungerer det under en turnering:

- **Brett-nettbrett** åpner til brettvisningen. Der trykker du **Spill denne kampen**, og appen velger neste kamp der ingen av spillerne står i en annen kamp.
- **Hovednettbrettet** har fanen **Brett** i turneringen, med live restscore for hvert brett. Der kan du også sette opp neste kamp på et brett selv.
- En kamp kan bare startes på ett nettbrett. Åpner du en kamp som spilles et annet sted, vises den bare. Bruk **Ta over scoringen** hvis et nettbrett går tomt for strøm.
- Mister et nettbrett nettet, fortsetter det å score, og endringene sendes når nettet er tilbake. Monrad må trekkes på et nettbrett som er på nett.
- Firebase-konfigurasjonen i `js/sync.js` er ikke hemmelig. Tilgangen styres av PIN-en i reglene.

## Resultater på klubbens nettside

Appen kan publisere plasseringer og statistikk til nettsiden ([bjuren/klubb](https://github.com/bjuren/klubb)). Dette er av som standard, fordi spillernavn da blir offentlige.

1. Publiser de oppdaterte reglene fra `firebase/firestore.rules`. De gir alle lesetilgang til dokumentet `clubs/adk/public/summary`, og ikke til noe annet.
2. I appen: **Innstillinger → Publiser resultater på klubbens nettside**.

Sammendraget oppdateres når en kamp er ferdig. Det inneholder bare navn, plasseringer og statistikk, ikke enkeltkast. Slår du publiseringen av, slettes sammendraget.

## Regler for statistikken

- **3-pils snitt** = poeng ÷ piler × 3. En bust teller som 0 poeng og 3 piler.
- **Første 9** = snittet av de tre første rundene i hvert leg.
- **100+** = 100–139, **140+** = 140–179, **180** = 180.
- **Beste leg** = færrest piler brukt i et leg spilleren vant.
- Kamper som er registrert med manuelt resultat, teller i tabellen, men gir ikke statistikk.

## Viktig å vite

- Data lagres i nettleseren på den enheten som brukes. Bruk samme nettbrett gjennom hele turneringen, og ta sikkerhetskopi under **Innstillinger**.
- Hvis du tømmer nettleserdata eller avinstallerer appen, forsvinner dataene. Eksporter eller ta sikkerhetskopi først.

## Utvikling

Rene statiske filer (HTML, CSS og ES-moduler), uten byggesteg. Kjør lokalt slik:

```bash
python3 -m http.server 8000
# åpne http://localhost:8000
```

| Fil | Innhold |
| --- | --- |
| `js/logic.js` | Turneringslogikk: grupper, Monrad, score og statistikk (ingen DOM) |
| `js/app.js` | Visninger og navigasjon |
| `js/scorer.js` | Scoringsskjermen |
| `js/export.js` | Google Sheets, CSV og utklippstavle |
| `js/store.js` | Lagring (localStorage) |
| `js/sync.js` | Synk mellom nettbrett (Firestore) og brett-reservering |
| `js/vendor/firebase.js` | Firebase SDK 13.4 (app, auth, firestore), bygget med esbuild |
| `firebase/firestore.rules` | Sikkerhetsregler med klubb-PIN |
| `google-apps-script/Code.gs` | Mottaker i Google Sheets |
