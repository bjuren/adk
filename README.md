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
- **Flere nettbrett**: synkronisering via Firebase. Hver turnering får sin egen PIN, og brett-nettbrettene velger turneringen fra en nedtrekksliste. Hvert brett henter selv neste ledige kamp. To brett kan ikke starte samme kamp, og hovednettbrettet viser alle brett med live stilling.
- **Spill utenom turnering** (menyen **Spill**):
  - **Lokal kamp:** X01 (301/501/701, best of 1–13), Cricket (2–4 spillere) og Killer (2–8 spillere). Spill mot hverandre, mot gjester eller mot bot på nivå 1–10, som tilsvarer et 3-pils snitt på ca. 24–94.
  - **Trening:** 121 checkout, Around the clock, Bob's 27, Doubles training, Halve it, Random checkout, Score training og Singles training.
  - **Highscore:** topp 10 i hver kategori, som snitt i X01, MPR i Cricket, seire i Killer og hvert treningsspill. Du kan filtrere på alle tider, i år eller denne måneden, og velge mellom beste resultat per spiller eller alle resultater. Bots er ikke med.
  - Resultatene lagres i en historikk med rekord for hvert treningsspill. Lokale kamper og trening lagres bare på nettbrettet og teller ikke i turneringsstatistikken.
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

Det finnes to typer nettbrett:

- **Hovednettbrett:** lager turneringer og administrerer spillere. Det logger inn én gang med en **admin-PIN**.
- **Brett-nettbrett:** står ved skivene. De velger turneringen fra en nedtrekksliste og skriver inn **turnerings-PIN-en**. Appen lager den PIN-en når turneringen opprettes.

### Oppsett i Firebase (én gang)

I [Firebase-konsollen](https://console.firebase.google.com/project/adk-dart):

1. **Authentication → Sign-in method:** slå på **Anonymous**.
2. **Authentication → Settings → Authorized domains:** legg til `bjuren.github.io`.
3. **Firestore Database:** opprett databasen i produksjonsmodus, i Europa (f.eks. `europe-north1`).
4. **Firestore Database → Rules:** lim inn [`firebase/firestore.rules`](firebase/firestore.rules) uendret, og trykk **Publish**. Filen inneholder ingen PIN.
5. **Admin-PIN:** gå til **Firestore Database → Data**, åpne `clubs` → `adk` og trykk **Start collection**.
   - Collection ID: `config`
   - Document ID: `admin`
   - Felt: `pin`, type **string**, verdi = admin-PIN-en du velger.

   Ingen kan lese dette dokumentet fra appen. For å bytte admin-PIN endrer du feltet her. Nettbrett som allerede er logget inn, beholder tilgangen.

### På nettbrettene

**Hovednettbrett:** gå til **Innstillinger → Flere nettbrett → Hovednettbrett? Logg inn med admin-PIN**. Det første hovednettbrettet laster opp spillerne og turneringene sine.

**Hver turnering får sin egen PIN.** På hovednettbrettet står den øverst til høyre i turneringen. Trykk på den for å vise den stort. Der kan du også **lage ny PIN**. Da mister brett-nettbrettene tilgangen og må skrive inn den nye.

**Brett-nettbrett:**

1. Gå til **Innstillinger → Flere nettbrett**.
2. Velg turneringen i nedtrekkslisten, skriv inn turnerings-PIN-en og trykk **Bli med**.
3. Velg **Dette nettbrettet er: Brett 1, Brett 2** og så videre.

Brett-nettbrett kan bare score kamper og trekke Monrad i turneringen de er med i. Endringer de gjør i spillere eller andre turneringer, sendes ikke videre.

### Under turneringen

- **Brett-nettbrett** åpner til brettvisningen. Der trykker du **Spill denne kampen**, og appen velger neste kamp der ingen av spillerne står i en annen kamp.
- **Hovednettbrettet** har fanen **Brett** i turneringen, med live restscore for hvert brett.
- En kamp kan bare startes på ett nettbrett. Bruk **Ta over scoringen** hvis et nettbrett går tomt for strøm.
- Mister et nettbrett nettet, fortsetter det å score, og endringene sendes når nettet er tilbake. Monrad må trekkes på et nettbrett som er på nett.
- Firebase-konfigurasjonen i `js/sync.js` er ikke hemmelig. Tilgangen styres av reglene og PIN-ene.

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
| `js/scorer.js` | Scoringsskjermen (turnering og lokal X01) |
| `js/games.js` | Lokal kamp (Cricket, Killer) og treningsspill, menyer og historikk |
| `js/bot.js` | Datamotstander: pilsimulering og strategi, 10 nivåer |
| `js/export.js` | Google Sheets, CSV og utklippstavle |
| `js/store.js` | Lagring (localStorage) |
| `js/sync.js` | Synk mellom nettbrett (Firestore) og brett-reservering |
| `js/vendor/firebase.js` | Firebase SDK 13.4 (app, auth, firestore), bygget med esbuild |
| `firebase/firestore.rules` | Sikkerhetsregler med klubb-PIN |
| `google-apps-script/Code.gs` | Mottaker i Google Sheets |
