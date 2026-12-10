# ViaVia   

ViaVia plant de mooiste route naar je bestemming: langs water en groen, over rustige binnenwegen en, als je dat wilt, langs goed gekozen plekken onderweg zoals uitzichtpunten, cafés, restaurants, ponten en bezienswaardigheden. De snelste route staat er altijd naast als vergelijking en kun je met één tik volgen.

Gebouwd met Next.js (App Router), TypeScript, Tailwind CSS v4, MapLibre GL JS en Capacitor. Alle kaart- en routediensten zijn gratis en hebben geen API-key nodig:

| Wat | Dienst | Waar |
| --- | --- | --- |
| Kaart (eigen stijlen) | OpenFreeMap vector-tiles, met terugval op CARTO | `lib/mapstyle.ts`, `components/MapView.tsx` |
| Zoeken + autocomplete | Nominatim, via eigen API-route (User-Agent, throttle, cache) | `app/api/geocode/route.ts` |
| Routes | OSRM publieke server | `app/api/route/route.ts` |
| Plekken onderweg | Nominatim (met adres), Wikipedia, Overpass, en optioneel Geoapify | `app/api/pois/route.ts`, `lib/sources.ts` |
| Omgeving (water, groen) | Overpass API (4 mirrors) | `app/api/pois/route.ts` |

## Functies

- **Drie route-stijlen.**
  - *Mooie route*: alleen de mooiste weg, zonder automatische stops.
  - *Met highlights*: een mooie route met een paar goed gekozen plekken onderweg.
  - *Avontuurlijk*: meer binnendoor, smalle wegen en bijzondere plekken, met wat meer tijd.
- **Kies wat je onderweg wilt tegenkomen**: uitzichtpunten, koffie, restaurants, ponten, natuur & water en bezienswaardigheden (meerdere tegelijk).
- **Eigen tussenstops**, zoals in Google Maps: zoeken, toevoegen (tot 5), verwijderen en slepen om de volgorde te wijzigen. De mooiste route gaat langs jouw stops, eventueel aangevuld met highlights.
- **Hoe de mooiste route gekozen wordt** (`lib/planner.ts`, `lib/interest.ts`):
  - De omgeving van de route wordt opgehaald: rivieren, meren, bos- en natuurgebieden (als lijnen, zodat "langs de rivier" echt klopt), plus woonwijken en industrie.
  - Elke plek krijgt een score: wat het is, of het bekend is (Wikipedia/Wikidata), terras, water of groen in de buurt; ketens, industrie en drukke woonwijken kosten punten.
  - Meerdere routevarianten worden doorgerekend: met en zonder snelweg, en via onzichtbare stuurpunten over mooie wegen (dijkwegen, wegen door bos, `scenic=yes`). Per variant wordt gemeten welk deel langs water en groen loopt en hoeveel over de snelweg, afgewogen tegen de extra tijd.
  - Per stijl een redelijke grens: Mooie route max. ~30% langer, Met highlights ~45%, Avontuurlijk ~75% (bij korte ritten altijd een paar minuten).
  - Stuurpunten zijn onzichtbaar: de navigatie kondigt ze niet aan.
- **Het verhaal van de route**: "Een mooie route langs de Lek en door Amelisweerd, zonder onnodige omwegen. Via uitzichtpunt De Horn en een koffiestop bij Café Aan de Dijk." (`lib/story.ts`, met lidwoorden die kloppen in `lib/describe.ts`).
- **Overzicht** met reistijd, vergelijking met de snelste route, aandeel water en groen, de route als tijdlijn (vertrek, stops met toelichting, openingstijden en website, bestemming) en plekken waar je langs rijdt. Een automatisch gekozen stop kun je overslaan; de route wordt dan opnieuw gepland.
- **Actuele files (Nederland)** via de open data van NDW: op de snelste route en op jouw route, meegeteld in reistijden en tijdens het rijden met een gesproken waarschuwing.
- **Navigatie**: afslag voor afslag met spraak (NL/EN), rijstroken, maximumsnelheid, volgende stop, "Volgende stop overslaan" en "Direct naar bestemming", herberekenen met rijrichting, simulatie om te testen.
- **Ritoverzicht** na aankomst met wat je tegenkwam, deelbaar als afbeelding, en een paar mijlpalen.
- **Delen**: een afbeelding met kaartje, verhaal en highlights, plus een link die de route (met je stops en stijl) opnieuw plant.
- **Kaartweergaven**: standaard (rustig en helder, licht en donker), Ontdekken (toont waar je al reed) en een paar speelse stijlen.
- **NL en EN**, metrisch en imperiaal; automatisch donker na zonsondergang.

## Mappenstructuur

```
viavia/
├── app/
│   ├── api/
│   │   ├── geocode/route.ts     # Nominatim zoeken + reverse geocoding (taalbewust, gecachet)
│   │   ├── maxspeed/route.ts    # Maximumsnelheden per routesegment via Overpass (node-ID's van OSRM)
│   │   ├── pois/route.ts        # Overpass: plekken (uitzicht, koffie, eten, pont, bezienswaardigheden, mooie wegen) en omgeving
│   │   ├── report/route.tsx     # Deelbare ritrapport-afbeelding
│   │   ├── share/route.tsx      # Deelbare afbeelding van een geplande route
│   │   ├── traffic/route.ts     # Actuele files en afsluitingen (NDW)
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
│   ├── KindIcon.tsx             # Icoon en kleur per soort plek
│   ├── MapStyleSheet.tsx        # Kiezer voor kaartthema en voertuig
│   ├── MapView.tsx              # MapLibre, thema's, pins, voertuig, camera, Ontdek-mist
│   ├── NavigationView.tsx       # Afslagkaart, snelheid, volgende stop, opties, ritoverzicht
│   ├── OptionsSheet.tsx         # Routevoorkeuren, taal, eenheden, weergave, simulatie
│   ├── RouteOptions.tsx         # Route-stijl en "wat wil je tegenkomen?"
│   ├── SearchPanel.tsx          # Vertrek, tussenstops (slepen) en bestemming
│   ├── TrafficIcon.tsx
│   └── ServiceWorker.tsx        # Registreert public/sw.js
├── hooks/
│   └── useNavigation.ts         # GPS/simulatie, herberekenen, spraak, wake lock, stops overslaan
├── lib/
│   ├── badges.ts                # Mijlpalen en totalen (localStorage)
│   ├── deeplinks.ts
│   ├── describe.ts              # Feitelijke omschrijving per plek, lidwoorden bij namen
│   ├── explore.ts               # Gereden sporen voor de Ontdek-kaart
│   ├── geo.ts
│   ├── highlights.ts            # Wat je tegenkomt, geteld per soort
│   ├── traffic.ts               # Welke files op je route liggen, en hoeveel ze kosten
│   ├── ndw.ts                   # Leest de NDW-verkeersdata (DATEX II)
│   ├── interest.ts              # Score per plek, en hoeveel van een route langs water en groen loopt
│   ├── kinds.ts                 # Kleur per soort plek
│   ├── story.ts                 # Het verhaal van de route
│   ├── i18n.tsx                 # Teksten NL/EN, eenheden, formattering
│   ├── icon-art.tsx
│   ├── mapstyle.ts              # Eigen kaartstijlen en kleuren per thema
│   ├── native.ts                # Capacitor ↔ web: GPS, spraak, wakker houden, trillen, delen
│   ├── navigation.ts            # Instructies en voortgang op de route
│   ├── patterns.ts              # Patronen voor de speelse kaartstijlen (canvas)
│   ├── planner.ts               # Kiest de mooiste route: varianten, stuurpunten, highlights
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

## Accounts (optioneel)

Inloggen (e-mail of Google), opgeslagen routes, eigen plekken (Thuis, Werk) op al je apparaten en sterren met reacties bij plekken draaien op Supabase. Zonder de Supabase-sleutels werkt de app gewoon, alleen zonder die functies. Alle stappen staan in **[SUPABASE.md](SUPABASE.md)**.

## Waar de plekken vandaan komen

De app vraagt plekken bij meerdere bronnen tegelijk op, elk met een eigen tijdslimiet, en voegt ze samen. Valt er één uit, dan werken de andere gewoon door.

| Bron | Sleutel nodig? | Levert |
| --- | --- | --- |
| Nominatim (OpenStreetMap) | Nee | Cafés, restaurants, uitzichtpunten, kastelen, molens, musea, picknickplekken, met adres, openingstijden en website |
| Wikipedia | Nee | Bekende plekken in de buurt ("Bekende plek") |
| Overpass (OpenStreetMap) | Nee | Alles hierboven plus ponten, mooie wegen en de omgeving (water en groen). Weigert soms verkeer van cloudservers |
| Geoapify | Ja, gratis (3.000 verzoeken per dag) | Snel en compleet, met adres. Wordt automatisch gebruikt als de sleutel er is |

**Geoapify aanzetten (optioneel):** maak een gratis account op geoapify.com, maak een project aan en kopieer de API-sleutel. Zet hem in Vercel bij *Settings → Environment Variables* als `GEOAPIFY_KEY` en doe een nieuwe deploy.

**Controleren welke bronnen werken:** open `https://jouw-site.vercel.app/api/pois?check=1`. Je ziet per bron "ok" of de reden waarom het mislukte.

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
- **Spraak en wake lock** starten pas na de tik op *Start route*, omdat mobiele browsers dat eisen. Ondersteunt je browser geen wake lock, dan krijg je een melding.
- **Kaartthema's en storingen**: de thema's draaien op de tiles van OpenFreeMap. Hapert die server, dan valt de app terug op de gewone CARTO-kaart (zonder thema) tot OpenFreeMap weer reageert.
- **Maxspeed**: de publieke OSRM-server kent geen `annotations=maxspeed`. Daarom haalt de app bij de start van de navigatie (en na elke herberekening) één keer de `maxspeed`-tags van de wegen op via Overpass. Ontbreekt die tag, dan geen snelheidsbord.
- Voorkeuren en het gekozen thema worden lokaal in de browser bewaard.
