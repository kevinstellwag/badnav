# De Slechtste Route

Een parodie op navigatie-apps: hij plant expres omslachtige, grappige autoroutes, met veerponten, uitzichtpunten, rotondeclusters en rare straatnamen.

Gebouwd met Next.js (App Router), TypeScript, Tailwind CSS v4 en MapLibre GL JS. Alle kaart- en routediensten zijn gratis en hebben geen API-key nodig:

| Wat | Dienst | Waar |
| --- | --- | --- |
| Kaart (licht/donker) | OpenFreeMap `liberty` / `dark`, met automatische terugval op CARTO Positron / Dark Matter | `components/MapView.tsx` |
| Zoeken + autocomplete | Nominatim, via eigen API-route (User-Agent, throttle, cache) | `app/api/geocode/route.ts` |
| Routes | OSRM publieke server | `app/api/route/route.ts` |
| Tussenstops | Overpass API (3 mirrors), met terugval op berekende omwegen | `app/api/pois/route.ts` |

## Mappenstructuur

```
de-slechtste-route/
├── app/
│   ├── api/
│   │   ├── geocode/route.ts     # Nominatim zoeken + reverse geocoding
│   │   ├── pois/route.ts        # Overpass: ponten, uitzichten, rotondes, rare straatnamen
│   │   └── route/route.ts       # OSRM-proxy, telt rotondes en ponten
│   ├── pwa-icon/[size]/route.tsx# 192/512 px PNG-icoon voor het manifest
│   ├── apple-icon.tsx           # iOS beginscherm-icoon
│   ├── icon.tsx                 # favicon
│   ├── globals.css              # Tailwind v4 + thema
│   ├── layout.tsx               # viewport, safe-areas, thema zonder flits
│   ├── manifest.ts              # PWA-manifest
│   └── page.tsx
├── components/
│   ├── App.tsx                  # Hoofdscherm, state en bottom sheet-inhoud
│   ├── BottomSheet.tsx          # Versleepbaar, 3 standen
│   ├── ChaosSelector.tsx
│   ├── MapView.tsx              # MapLibre, lagen, pins, badges, fallback
│   ├── OptionsSheet.tsx         # Voorkeuren met schakelaars
│   └── SearchPill.tsx           # Zwevende zoekpil met autocomplete
├── lib/
│   ├── deeplinks.ts             # Google Maps- en Apple Maps-links
│   ├── geo.ts                   # Afstanden, lijnen, opmaak
│   ├── icon-art.tsx             # Het app-icoon
│   ├── planner.ts               # De "slimme slechte" routelogica
│   ├── quips.ts                 # Droogkomische teksten
│   └── types.ts
├── .env.example
├── next.config.ts
├── package.json
├── postcss.config.mjs
└── tsconfig.json
```

## Zo werkt de routelogica

1. OSRM berekent eerst de normale snelste route (de vergelijking).
2. Uit het chaos-niveau volgt een doel: Licht ≈ +20%, Flink ≈ +50%, Spijt ≈ +100%.
3. Overpass zoekt langs de route (in een strook waarvan de breedte meeschaalt met de gewenste omweg) naar autoponten (`motorcar=yes`), uitzichtpunten, rotondeclusters en straten met rare namen. Alleen wegen waar auto's mogen rijden komen in aanmerking.
4. Er worden 1 tot 3 tussenstops gekozen die samen ongeveer de gewenste extra afstand opleveren. Een gevraagde pont gaat altijd mee als er een binnen bereik ligt. Beide oevers worden waypoints, dus je moet echt overvaren.
5. OSRM berekent de autoroute langs de stops. Valt de reistijd buiten de bandbreedte van het chaos-niveau, dan stuurt de planner tot 4 keer bij: stops weglaten, vervangen, of een berekende omweg verder naar buiten leggen.
6. Reageert Overpass niet, of vindt hij niets? Dan verzint de planner zelf een omweg haaks op de route via binnenwegen en meldt dat droogjes.

Google Maps-links accepteren op mobiel maar een paar tussenstops, daarom gebruikt de planner nooit meer dan 3 waypoints (een pont telt voor twee).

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
- Voorkeuren en het gekozen thema worden lokaal in de browser bewaard.
