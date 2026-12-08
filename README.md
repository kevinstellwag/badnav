# ViaVia

ViaVia vindt leukere binnendoorwegen en avontuurlijke routes: langs uitzichten, ponten, smalle polderweggetjes en rare straatnamen. De normale, snelste route staat er altijd naast als vergelijking, en je kunt hem met één tik volgen.

Gebouwd met Next.js (App Router), TypeScript, Tailwind CSS v4, MapLibre GL JS en Capacitor. Alle kaart- en routediensten zijn gratis en hebben geen API-key nodig:

| Wat | Dienst | Waar |
| --- | --- | --- |
| Kaart (eigen stijlen) | OpenFreeMap vector-tiles, met terugval op CARTO | `lib/mapstyle.ts`, `components/MapView.tsx` |
| Zoeken + autocomplete | Nominatim, via eigen API-route (User-Agent, throttle, cache) | `app/api/geocode/route.ts` |
| Routes | OSRM publieke server | `app/api/route/route.ts` |
| Highlights onderweg | Overpass API (3 mirrors), met terugval op berekende binnendoorwegen | `app/api/pois/route.ts` |

## Functies

- **Mooiste route, niet de langste**: elke mogelijke stop krijgt een interessantheidsscore (`lib/interest.ts`). Uitzichtpunten, toppen, ponten en officieel mooie wegen (`scenic=yes`) scoren hoog; water en natuur in de buurt (meren, rivieren, bos, natuurgebied) geven een bonus; smalle wegen buiten de bebouwde kom tellen extra. Industrie, bedrijventerreinen en woonwijken kosten punten. De planner kiest eerst op schoonheid en combineert soorten (uitzicht + water + pont), binnen een redelijk omrijbudget per niveau. Alleen als er niets te vinden is, kiest hij zelf binnendoorwegen.
- **Actuele files (Nederland)**: files, ongevallen en afsluitingen uit de gratis open data van NDW (`actueel_beeld.xml.gz`, elke minuut ververst, geen sleutel nodig). De server haalt het bestand hoogstens eens per 90 seconden op (`app/api/traffic`). In het overzicht zie je de file op de normale route en of je ViaVia filevrij is, de reistijden rekenen de vertraging mee, en staat de normale route vast dan zegt de app eerlijk dat de ViaVia vandaag sneller is. Tijdens het rijden ververst het verkeer elke 3 minuten, telt de vertraging mee in je aankomsttijd en waarschuwt de stem zo'n 3 km van tevoren. Buiten Nederland is er (nog) geen verkeersinfo.
- **Het verhaal van de route**: in het overzicht, het ritrapport en de deelafbeelding staat in één zin wat je tegenkomt, bijvoorbeeld *"Met de pont over de Lek, langs uitzichtpunt De Horn en door het Kromme Rijnbos."* (`lib/story.ts`). Plus hoeveel procent van de rit langs water en groen loopt; die stukken lichten groen op op de kaart.
- **Route-overzicht**: kaart over het hele scherm, zwevende zoekpil, versleepbare bottom sheet, licht/donker.
- **ViaVia eerst, normaal als optie**: na het plannen zie je de ViaVia met wat je tegenkomt (ponten, uitzichten, rare straatnamen, smalle wegen, rotondes). Daaronder *Of de normale route · 28 min*: met één tik volg je die. Tijdens het rijden kun je via *Meer opties* alsnog overstappen op de snelste route.
- **Hoe avontuurlijk**: Easy (omweg met uitzicht), Medium (meer binnendoor), Hard (smal, rond en raar), Hardcore (alles ontdekken, met een paar verborgen verrassingen als easter egg).
- **Delen**: *Deel deze ViaVia* maakt een afbeelding met de route, de highlights en de vergelijking met de normale route, plus een link. Wie de link opent, krijgt dezelfde start, bestemming en niveau en plant meteen een eigen ViaVia.
- **Meer tussenstops**: Easy 2, Medium 3, Hard 4, Hardcore 5 (een pont telt als één stop met twee oevers). Plus een lijstje *Onderweg*: leuke plekken die vlak langs de route liggen, zonder dat je stopt.
- **Eigen kaartstijlen** op de vector-tiles van OpenFreeMap (`lib/mapstyle.ts`), met zes thema's:
  - *Standaard*: warm papier en asfalt, licht en donker.
  - *Ontdek*: de hele kaart is mist; alleen waar je ooit reed wordt zichtbaar (bewaard op je toestel).
  - *Snoepland*: pastel, hagelslag, zuurstok-route.
  - *Legoland*: groene bouwplaat met noppen, blauwe noppen-water, gekleurde steentjes als gebouwen.
  - *Zombieland*: vies groen, bloedrode gloeiende route, vignet.
  - *Space*: sterrenhemel, neonwegen met gloed.
- **Voertuigen**: pijl, jeep, snoepkar, Lego-auto, zombieauto, ruimteschip. Standaard passend bij het thema, of zelf kiezen.
- **Huisstijl**: omleidingsgeel met zwart, warm papier en lettertype Overpass (afgeleid van de letter op Amerikaanse wegwijzers). Tussenstops zijn ruitvormige bordjes.
- **Moeilijkheidsgraad**: Easy (+15–25%), Medium (+35–55%), Hard (+60–85%), Hardcore (+85%+).
  - Easy: uitzichten en water, geen krappe straten.
  - Medium: ook smallere openbare buitenwegen (nooit fietspaden).
  - Hard: rotondes, drempels (`traffic_calming=bump|hump|table`) en smalle wegen; ontbreken die tags, dan een extra lus.
  - Hardcore: alles van Hard, plus één verborgen "Eigen schuld"-stop (een openbare parkeerplaats om in en uit te rijden). De reden zie je pas bij aankomst.
- **In-app navigatie**: live GPS, meedraaiende en gekantelde kaart, afslagkaart bovenin, balk onderin, gesproken aanwijzingen (met mute), Screen Wake Lock.
  - **Vloeiend**: de pijl rijdt met 60 fps langs de route tussen GPS-metingen door en wordt zacht bijgestuurd.
  - **Map-matching**: kiest het routedeel dat past bij je rijrichting en vorige positie, dus geen sprongen naar parallelwegen of de andere rijbaan.
  - **Slim herberekenen**: drempel schaalt mee met de GPS-nauwkeurigheid (min. 45 m), pas na 3 metingen en 4 s (of direct bij een grote afwijking of tegengestelde richting), cooldown 15 s, en je rijrichting gaat mee naar OSRM zodat je niet onnodig moet omkeren.
  - **Aankondigingen op tijd**: ruim 25 s en 7 s vóór de afslag (op de snelweg ook ~1 minuut van tevoren), twee snelle afslagen in één zin, en "Volg … voor 3 km" bij lange stukken.
  - **Opwarmen**: wacht op een nauwkeurige eerste positie; sta je ver van de start, dan rekent hij vanaf je echte plek.
  - **Tunnels**: zonder GPS rijdt de pijl tot 30 s door op je laatste snelheid, met een melding "GPS-signaal zwak".
  - **Eerlijke aankomsttijd**: mengt de OSRM-schatting met je echte tempo.
  - **Mooier**: al gereden stuk grijs, "Daarna"-regel, rijstrookpijlen, afslagpijl op de kaart, 3D-gebouwen, camera die inzoomt bij afslagen, overzichtsknop, trillen bij afslagen.
- **Automatisch thema**: donker als de zon onder is op je positie (of kies Licht/Donker).
- **Ritrapport**: bij aankomst je statistieken, plus een deelbare afbeelding via `/api/report` (WhatsApp, Instagram, enz.).
- **Badges**: tien badges, zoals "Eerste spijt", "Duizelig", "Betrapt" en "Opgever". Bekijk ze in Voorkeuren.
- **Offline basis**: een service worker bewaart de app-shell, zodat de app ook bij slecht bereik opent.
- **Native app via Capacitor** (iOS en Android): GPS en spraak blijven werken met het scherm uit.
- **Hardcore te-hard-straf**: bij minimaal +12 km/u (of +8 mph) boven de maximumsnelheid uit OpenStreetMap (OSRM levert de node-ID's, `/api/maxspeed` zoekt de `maxspeed`-tags op via Overpass), 8 seconden aaneengesloten, volgt na 2–4 minuten één melding en een extra omweg. Maximaal één keer per rit; zonder bekende maxspeed gebeurt er niets.
- **Simuleer rit** (Voorkeuren → Testen): de pijl rijdt de route 8× versneld af, met spraak en een te-hard-piek in de eerste 3 km.
- **NL/EN**: eigen toon per taal, km of mi automatisch op basis van taal en regio (handmatig te wisselen), spraak in `nl-NL`, `en-GB` of `en-US`.
- **Regio-bewust**: in de Benelux en het VK staan ponten en rotondes vooraan, in Noord-Amerika snelwegen vermijden en extra omwegen.
- **Nooduitgang**: Google Maps, Apple Maps en de snelste route als kleine knoppen.

## Mappenstructuur

```
viavia/
├── app/
│   ├── api/
│   │   ├── geocode/route.ts     # Nominatim zoeken + reverse geocoding (taalbewust, gecachet)
│   │   ├── maxspeed/route.ts    # Maximumsnelheden per routesegment via Overpass (node-ID's van OSRM)
│   │   ├── pois/route.ts        # Overpass: ponten, uitzichten, rotondes, drempels, smalle wegen, parkeerplaatsen
│   │   ├── report/route.tsx     # Deelbare ritrapport-afbeelding
│   │   ├── share/route.tsx      # Deelbare afbeelding van een geplande ViaVia
│   │   └── route/route.ts       # OSRM: stappen + node-ID's, cache
│   ├── pwa-icon/[size]/route.tsx
│   ├── apple-icon.tsx
│   ├── icon.tsx
│   ├── globals.css
│   ├── layout.tsx               # viewport, safe-areas, I18nProvider
│   ├── manifest.ts
│   └── page.tsx
├── components/
│   ├── App.tsx                  # Hoofdscherm: overzicht ↔ navigatie
│   ├── BottomSheet.tsx
│   ├── DifficultySelector.tsx   # Hoe avontuurlijk: Easy / Medium / Hard / Hardcore
│   ├── KindIcon.tsx             # Icoontje per soort highlight
│   ├── MapStyleSheet.tsx        # Kiezer voor kaartthema en voertuig
│   ├── MapView.tsx              # MapLibre, thema's, pins, voertuig, camera, Ontdek-mist
│   ├── NavigationView.tsx       # Afslagkaart, snelheid, balk, noodknoppen, aankomst
│   ├── OptionsSheet.tsx         # Voorkeuren, taal, eenheden, simulatie
│   ├── SearchPill.tsx
│   └── ServiceWorker.tsx        # Registreert public/sw.js
├── hooks/
│   └── useNavigation.ts         # GPS/simulatie, herberekenen, spraak, wake lock, straf
├── lib/
│   ├── badges.ts                # Badges en totalen (localStorage)
│   ├── deeplinks.ts
│   ├── explore.ts               # Gereden sporen voor de Ontdek-kaart
│   ├── geo.ts
│   ├── highlights.ts            # Wat je tegenkomt, geteld per soort
│   ├── traffic.ts               # Welke files op je route liggen, en hoeveel ze kosten
│   ├── ndw.ts                   # Leest de NDW-verkeersdata (DATEX II)
│   ├── interest.ts              # Interessantheidsscore per stop en mooie stukken route
│   ├── story.ts                 # De routezin: "met de pont over de Lek, langs …"
│   ├── i18n.tsx                 # Teksten NL/EN, eenheden, formattering
│   ├── icon-art.tsx
│   ├── mapstyle.ts              # Eigen kaartstijlen en kleuren per thema
│   ├── native.ts                # Capacitor ↔ web: GPS, spraak, wakker houden, trillen, delen
│   ├── navigation.ts            # Instructies en voortgang op de route
│   ├── patterns.ts              # Noppen, hagelslag, sterren, viezigheid (canvas)
│   ├── planner.ts               # Kiest de mooiste ViaVia binnen het budget
│   ├── quips.ts                 # Droge teksten per taal
│   ├── region.ts                # Regio-instellingen
│   ├── simulator.ts             # Simuleer rit
│   ├── speech.ts                # Spraak (native TTS of speechSynthesis) met mute
│   ├── sun.ts                   # Zonnestand voor automatisch nachtthema
│   ├── types.ts
│   └── vehicles.ts              # SVG-voertuigen per thema
├── android/                     # Native Android-project (Capacitor)
├── ios/                         # Native iOS-project (Capacitor, Swift Package Manager)
├── assets/                      # Bron voor app-icoon en splash
├── native-shell/                # Foutpagina voor de app zonder internet
├── public/sw.js                 # Service worker
├── scripts/native-setup.mjs     # Zet permissies en achtergrondmodi in de native projecten
├── capacitor.config.ts
├── .env.example
├── next.config.ts
├── package.json
├── postcss.config.mjs
└── tsconfig.json
```

## Zuinig met publieke servers

- OSRM-routes worden gecachet, zowel in de browser als per serverinstantie, en coördinaten worden afgerond zodat bijna-gelijke verzoeken dezelfde cache raken.
- Overpass-resultaten worden 30 minuten per query gecachet, met drie mirrors en een korte time-out per mirror.
- Nominatim krijgt maximaal 1 verzoek per seconde, met een debounce in de zoekpil.
- Na een wijziging van de instellingen wacht de app even voordat hij opnieuw rekent, en herberekenen tijdens het rijden heeft een cooldown van 15 seconden.

## 1. Lokaal starten

Je hebt [Node.js](https://nodejs.org) 20 of nieuwer nodig.

```bash
cd viavia
npm install
cp .env.example .env.local    # optioneel: zet je e-mail in CONTACT_INFO
npm run dev
```

Open http://localhost:3000. Wil je op je telefoon testen in hetzelfde wifi-netwerk? Start met `npm run dev -- -H 0.0.0.0` en open `http://<ip-van-je-computer>:3000`. Let op: "huidige locatie" werkt in de browser alleen via `https` of `localhost`. Test dat dus op Vercel.

## 2. Naar GitHub

1. Maak op https://github.com/new een nieuwe, lege repository, bijvoorbeeld `viavia`. Vink geen README of .gitignore aan.
2. In de projectmap:

```bash
git init
git add .
git commit -m "Eerste versie van ViaVia"
git branch -M main
git remote add origin https://github.com/<jouw-gebruikersnaam>/viavia.git
git push -u origin main
```

## 3. Live zetten op Vercel

1. Ga naar https://vercel.com, log in met GitHub en kies **Add New → Project**.
2. Importeer je repository. Vercel herkent Next.js automatisch, dus aan de build-instellingen hoef je niets te veranderen.
3. Optioneel onder **Environment Variables**: `CONTACT_INFO` = je e-mail of GitHub-URL. Nominatim vraagt om contactgegevens in de User-Agent.
4. Klik **Deploy**. Na ongeveer een minuut heb je een URL zoals `https://viavia.vercel.app`.
5. Elke `git push` naar `main` zet daarna automatisch een nieuwe versie live.

## 4. Op je beginscherm zetten

- **iPhone (Safari):** open de Vercel-URL → deelknop → *Zet op beginscherm*.
- **Android (Chrome):** open de URL → menu ⋮ → *App installeren* of *Toevoegen aan startscherm*.

De app opent dan schermvullend, zonder adresbalk, met een eigen icoon en safe-area-ondersteuning voor de notch en de home-indicator. Later kun je hem met [Capacitor](https://capacitorjs.com) in een echte app verpakken.

## 5. Native app met Capacitor (iOS en Android)

De native app laadt je **live Vercel-site** in een native schil. Daardoor werken de API-routes gewoon, en elke update op Vercel staat meteen ook in de app. Zelf toegevoegd zijn:

| Wat | Plugin | Waarom |
| --- | --- | --- |
| GPS op de achtergrond | `@capacitor-community/background-geolocation` | Blijft navigeren met scherm uit of in een andere app |
| Spraak | `@capacitor-community/text-to-speech` | Aanwijzingen ook met scherm uit; muziek wordt even zachter |
| Scherm aan | `@capacitor-community/keep-awake` | Betrouwbaarder dan de web-API |
| Trillen | `@capacitor/haptics` | Tik bij afslagen, op iPhone ook |
| Delen | `@capacitor/share` + `@capacitor/filesystem` | Ritrapport via het deelmenu |
| Overig | `@capacitor/status-bar`, `@capacitor/app`, `@capacitor/local-notifications` | Statusbalk, Android-terugknop, toestemming voor de GPS-melding op Android 13+ |

Dezelfde code draait op het web en in de app (`lib/native.ts` kiest zelf). De mappen `ios/` en `android/` zijn al aangemaakt, met permissies, achtergrondmodi, iconen en splash.

### Wat je nodig hebt

- **Node.js 24 of nieuwer** (eis van de Capacitor 9 CLI).
- **iOS**: een Mac met **Xcode 27 of nieuwer**; de app vraagt minimaal iOS 16. Voor je eigen iPhone volstaat een gratis Apple ID. Voor TestFlight of de App Store heb je het Apple Developer Program nodig (€99 per jaar).
- **Android**: **Android Studio 2026.1.1 of nieuwer** (met de meegeleverde JDK 21); de app vraagt minimaal Android 8 (API 26). Voor de Play Store een ontwikkelaarsaccount ($25 eenmalig).

### Stappen

1. Zet je Vercel-URL in de config. Pas de standaard in `capacitor.config.ts` aan of gebruik een omgevingsvariabele:
   ```bash
   export CAP_SERVER_URL=https://jouw-project.vercel.app
   ```
2. Installeer en synchroniseer:
   ```bash
   npm install
   npm run cap:sync
   ```
   `cap:sync` zet eerst de permissies goed (`scripts/native-setup.mjs`) en draait daarna `cap sync`.
3. **iPhone**:
   ```bash
   npm run cap:ios
   ```
   Xcode opent. Kies bij *Signing & Capabilities* je team, sluit je iPhone aan en druk op ▶︎. Sta locatie toe en kies bij voorkeur *Altijd*, zodat de navigatie met scherm uit doorloopt.
4. **Android**:
   ```bash
   npm run cap:android
   ```
   Android Studio opent. Wacht tot Gradle klaar is, kies je toestel en druk op ▶︎. Sta locatie en meldingen toe; tijdens het navigeren staat er een melding "ViaVia navigeert".

Maak je later `ios/` of `android/` opnieuw aan (`npx cap add …`), draai dan opnieuw `npm run cap:sync`.

### Goed om te weten (native)

- **App Store**: Apple keurt apps die alleen een website tonen soms af (richtlijn 4.2). Deze app heeft echte native functies (GPS op de achtergrond, native spraak, trillen, delen), wat helpt. Garanties zijn er niet. Wil je zekerheid, dan kan de interface later ook in de app zelf worden gebundeld, met alleen de API op Vercel.
- **Icoon wijzigen**: vervang de PNG's in `assets/` en genereer de iconen opnieuw, bijvoorbeeld met `npx @capacitor/assets generate`, of zet ze handmatig in Xcode en Android Studio.
- **Batterij**: GPS op de achtergrond kost stroom. De watcher stopt zodra je op *Stop* tikt of aankomt.

## Goed om te weten

- **Fair use.** De publieke OSRM-, Nominatim- en Overpass-servers zijn gratis maar niet bedoeld voor veel verkeer. Voor een testversie is dat prima. Groeit de app, draai dan eigen instanties of neem een betaalde dienst.
- **Snelwegen en tol vermijden.** Dat gebeurt via de `exclude`-optie van OSRM. Ondersteunt de server een combinatie niet, dan bouwt de API-route het stap voor stap af en meldt de app dat.
- **Apple Maps-tussenstops** werken via het nieuwe URL-formaat vanaf iOS 18.4. Oudere iOS-versies tonen alleen start en bestemming.
- **Google Maps** heeft geen URL-parameter om snelwegen te vermijden. Die keuze zit wel in de Apple Maps-link (`avoid=highways,tolls`).
- **Spraak en wake lock** starten pas na de tik op *Start navigatie*, omdat mobiele browsers dat eisen. Ondersteunt je browser geen wake lock, dan krijg je een melding.
- **Kaartthema's en storingen**: de thema's draaien op de tiles van OpenFreeMap. Hapert die server, dan valt de app terug op de gewone CARTO-kaart (zonder thema) tot OpenFreeMap weer reageert.
- **Maxspeed**: de publieke OSRM-server kent geen `annotations=maxspeed`. Daarom haalt de app bij de start van de navigatie (en na elke herberekening) één keer de `maxspeed`-tags van de wegen op via Overpass. Ontbreekt die tag, dan geen snelheidsbord en geen straf.
- Voorkeuren en het gekozen thema worden lokaal in de browser bewaard.
