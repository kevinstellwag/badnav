# De Slechtste Route 

Een parodie op navigatie-apps: hij plant expres omslachtige, grappige autoroutes, met veerponten, uitzichtpunten, rotondeclusters en rare straatnamen.

Gebouwd met Next.js (App Router), TypeScript, Tailwind CSS v4 en MapLibre GL JS. Alle kaart- en routediensten zijn gratis en hebben geen API-key nodig:

| Wat | Dienst | Waar |
| --- | --- | --- |
| Kaart (licht/donker) | OpenFreeMap `liberty` / `dark`, met automatische terugval op CARTO Positron / Dark Matter | `components/MapView.tsx` |
| Zoeken + autocomplete | Nominatim, via eigen API-route (User-Agent, throttle, cache) | `app/api/geocode/route.ts` |
| Routes | OSRM publieke server | `app/api/route/route.ts` |
| Tussenstops | Overpass API (3 mirrors), met terugval op berekende omwegen | `app/api/pois/route.ts` |

## Functies

- **Route-overzicht**: kaart over het hele scherm, zwevende zoekpil, versleepbare bottom sheet, licht/donker.
- **Moeilijkheidsgraad**: Easy (+15–25%), Medium (+35–55%), Hard (+60–85%), Hardcore (+85%+).
  - Easy: uitzichten en water, geen krappe straten.
  - Medium: ook smallere openbare buitenwegen (nooit fietspaden).
  - Hard: rotondes, drempels (`traffic_calming=bump|hump|table`) en smalle wegen; ontbreken die tags, dan een extra lus.
  - Hardcore: alles van Hard, plus één verborgen "Eigen schuld"-stop (een openbare parkeerplaats om in en uit te rijden). De reden zie je pas bij aankomst.
- **In-app navigatie**: live GPS, meedraaiende en gekantelde kaart, afslagkaart bovenin, balk onderin, gesproken aanwijzingen (met mute), automatisch herberekenen bij >45 m afwijking (cooldown 15 s), Screen Wake Lock.
- **Hardcore te-hard-straf**: bij minimaal +12 km/u (of +8 mph) boven de OSRM-maxspeed, 8 seconden aaneengesloten, volgt na 2–4 minuten één melding en een extra omweg. Maximaal één keer per rit; zonder bekende maxspeed gebeurt er niets.
- **Simuleer rit** (Voorkeuren → Testen): de pijl rijdt de route 8× versneld af, met spraak en een te-hard-piek in de eerste 3 km.
- **NL/EN**: eigen toon per taal, km of mi automatisch op basis van taal en regio (handmatig te wisselen), spraak in `nl-NL`, `en-GB` of `en-US`.
- **Regio-bewust**: in de Benelux en het VK staan ponten en rotondes vooraan, in Noord-Amerika snelwegen vermijden en extra omwegen.
- **Nooduitgang**: Google Maps, Apple Maps en de snelste route als kleine knoppen.

## Mappenstructuur

```
de-slechtste-route/
├── app/
│   ├── api/
│   │   ├── geocode/route.ts     # Nominatim zoeken + reverse geocoding (taalbewust, gecachet)
│   │   ├── pois/route.ts        # Overpass: ponten, uitzichten, rotondes, drempels, smalle wegen, parkeerplaatsen
│   │   └── route/route.ts       # OSRM: stappen + maxspeed, cache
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
│   ├── DifficultySelector.tsx   # Easy / Medium / Hard / Hardcore
│   ├── MapView.tsx              # MapLibre, lagen, pins, navigatiepijl en camera
│   ├── NavigationView.tsx       # Afslagkaart, snelheid, balk, noodknoppen, aankomst
│   ├── OptionsSheet.tsx         # Voorkeuren, taal, eenheden, simulatie
│   └── SearchPill.tsx
├── hooks/
│   └── useNavigation.ts         # GPS/simulatie, herberekenen, spraak, wake lock, straf
├── lib/
│   ├── deeplinks.ts
│   ├── geo.ts
│   ├── i18n.tsx                 # Teksten NL/EN, eenheden, formattering
│   ├── icon-art.tsx
│   ├── navigation.ts            # Instructies en voortgang op de route
│   ├── planner.ts               # De "slimme slechte" routelogica
│   ├── quips.ts                 # Droge teksten per taal
│   ├── region.ts                # Regio-instellingen
│   ├── simulator.ts             # Simuleer rit
│   ├── speech.ts                # speechSynthesis met mute
│   └── types.ts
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
cd de-slechtste-route
npm install
cp .env.example .env.local    # optioneel: zet je e-mail in CONTACT_INFO
npm run dev
```

Open http://localhost:3000. Wil je op je telefoon testen in hetzelfde wifi-netwerk? Start met `npm run dev -- -H 0.0.0.0` en open `http://<ip-van-je-computer>:3000`. Let op: "huidige locatie" werkt in de browser alleen via `https` of `localhost`. Test dat dus op Vercel.

## 2. Naar GitHub

1. Maak op https://github.com/new een nieuwe, lege repository, bijvoorbeeld `de-slechtste-route`. Vink geen README of .gitignore aan.
2. In de projectmap:

```bash
git init
git add .
git commit -m "Eerste versie van De Slechtste Route"
git branch -M main
git remote add origin https://github.com/<jouw-gebruikersnaam>/de-slechtste-route.git
git push -u origin main
```

## 3. Live zetten op Vercel

1. Ga naar https://vercel.com, log in met GitHub en kies **Add New → Project**.
2. Importeer de repository `de-slechtste-route`. Vercel herkent Next.js automatisch, dus aan de build-instellingen hoef je niets te veranderen.
3. Optioneel onder **Environment Variables**: `CONTACT_INFO` = je e-mail of GitHub-URL. Nominatim vraagt om contactgegevens in de User-Agent.
4. Klik **Deploy**. Na ongeveer een minuut heb je een URL zoals `https://de-slechtste-route.vercel.app`.
5. Elke `git push` naar `main` zet daarna automatisch een nieuwe versie live.

## 4. Op je beginscherm zetten

- **iPhone (Safari):** open de Vercel-URL → deelknop → *Zet op beginscherm*.
- **Android (Chrome):** open de URL → menu ⋮ → *App installeren* of *Toevoegen aan startscherm*.

De app opent dan schermvullend, zonder adresbalk, met een eigen icoon en safe-area-ondersteuning voor de notch en de home-indicator. Later kun je hem met [Capacitor](https://capacitorjs.com) in een echte app verpakken.

## Goed om te weten

- **Fair use.** De publieke OSRM-, Nominatim- en Overpass-servers zijn gratis maar niet bedoeld voor veel verkeer. Voor een testversie is dat prima. Groeit de app, draai dan eigen instanties of neem een betaalde dienst.
- **Snelwegen en tol vermijden.** Dat gebeurt via de `exclude`-optie van OSRM. Ondersteunt de server een combinatie niet, dan bouwt de API-route het stap voor stap af en meldt de app dat.
- **Apple Maps-tussenstops** werken via het nieuwe URL-formaat vanaf iOS 18.4. Oudere iOS-versies tonen alleen start en bestemming.
- **Google Maps** heeft geen URL-parameter om snelwegen te vermijden. Die keuze zit wel in de Apple Maps-link (`avoid=highways,tolls`).
- **Spraak en wake lock** starten pas na de tik op *Start navigatie*, omdat mobiele browsers dat eisen. Ondersteunt je browser geen wake lock, dan krijg je een melding.
- **Maxspeed**: of de publieke OSRM-server maximumsnelheden meestuurt, verschilt per regio en per server. Zonder die data werkt de te-hard-straf niet.
- Voorkeuren en het gekozen thema worden lokaal in de browser bewaard.
