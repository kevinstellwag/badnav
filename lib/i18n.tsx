"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { regionConfig, regionFromLanguage } from "./region";
import type { CarId } from "./cars";
import type { MapTheme } from "./mapstyle";
import type { BadgeId, Category, Locale, Prefs, RouteStyle, StopKind, TrafficKind, Units } from "./types";
import type { VehicleId } from "./vehicles";

/* -------------------------------------------------------------------------- */
/*  Teksten. Toon: helder, warm, betrouwbaar en licht eigenwijs.               */
/*  Engels is geen letterlijke vertaling maar eigen, natuurlijk Engels.        */
/* -------------------------------------------------------------------------- */

export interface Messages {
  search: {
    start: string;
    end: string;
    via: string;
    startLabel: string;
    endLabel: string;
    viaLabel: (n: number) => string;
    clear: string;
    locate: string;
    options: string;
    swap: string;
    addStop: string;
    removeStop: string;
    reorder: string;
    maxStops: (n: number) => string;
    failed: string;
    none: string;
    currentLocation: string;
    loop: string;
    loopBack: string;
    loopDuration: string;
  };
  plan: {
    idleTitle: string;
    idleSub: string;
    readyTitle: (to: string) => string;
    loopTitle: (from: string) => string;
    loopBack: (time: string) => string;
    loopEnd: string;
    depart: string;
    departNow: string;
    departHint: string;
    arrive: (time: string) => string;
    openAtArrival: string;
    closingAtArrival: (min: number) => string;
    closedAtArrival: (opens?: string) => string;
    cta: string;
    style: string;
    styles: Record<RouteStyle, { label: string; sub: string; desc: string }>;
    categories: string;
    categoriesHint: string;
    cats: Record<Category, string>;
    prefs: string;
    prefsSummary: (n: number) => string;
    stages: { fastest: string; places: string; route: string };
    errorTitle: string;
    errorSub: string;
    retry: string;
    start: string;
    followFastest: string;
    slower: (extra: string) => string;
    same: string;
    faster: (time: string) => string;
    scenicShare: (pct: number) => string;
    quiet: string;
    yourRoute: string;
    sights: string;
    sightsSub: string;
    startPoint: string;
    destination: string;
    yourStop: string;
    skipStop: string;
    at: (dist: string) => string;
    website: string;
    hours: string;
    why: string;
    wikipedia: string;
    removeStop: string;
    another: string;
    share: string;
    shareText: (from: string, to: string, story: string, time: string, link: string) => string;
    openIn: string;
    google: string;
    apple: string;
    count: (kind: StopKind, n: number) => string;
    tweak: string;
  };
  place: {
    close: string;
    info: string;
    cuisine: string;
    terrace: string;
    wheelchair: Record<"yes" | "limited" | "no", string>;
    osm: string;
    like: string;
    liked: string;
    likeHint: string;
    whySight: string;
    add: string;
    remove: string;
    more: string;
  };
  kinds: Record<StopKind, string>;
  /** Korte teksten voor het zwevende afslagbord in de rij-weergave. */
  sign: { left: string; right: string; straight: string; slightLeft: string; slightRight: string; uturn: string; roundabout: (n?: number) => string; arrive: string };
  mapStyle: {
    title: string;
    sub: string;
    open: string;
    themes: Record<MapTheme, { label: string; sub: string }>;
    vehicle: string;
    vehicleAuto: string;
    groupMap: string;
    groupDrive: string;
    groupDriveSub: string;
    car: string;
    carHint: string;
    cars: Record<CarId, string>;
    vehicles: Record<VehicleId, string>;
    exploreKm: (km: string) => string;
    exploreClear: string;
    exploreEmpty: string;
  };
  fab: { another: string; dark: string; light: string; center: string };
  toast: { geoUnsupported: string; geoDenied: string; geoFailed: string; wakeLock: string; stopSkipped: string; tooMany: string };
  options: {
    title: string;
    sub: string;
    route: string;
    app: string;
    testing: string;
    language: string;
    units: string;
    done: string;
    close: string;
    items: Record<keyof Prefs, { title: string; sub: string }>;
    simulate: { title: string; sub: string };
    voice: { title: string; sub: string };
  };
  nav: {
    rerouting: string;
    arrivedTitle: string;
    arrivedSub: string;
    back: string;
    stop: string;
    mute: string;
    unmute: string;
    recenter: string;
    more: string;
    skipStop: string;
    direct: string;
    arrival: string;
    sim: string;
    simSpeed: string;
    simReal: string;
    then: string;
    limit: string;
    gpsWaiting: string;
    nextStop: string;
  };
  speech: {
    start: (stops: number) => string;
    reroute: string;
    stopReached: (name: string) => string;
    arrive: string;
    skipped: string;
    direct: string;
    inDistance: (dist: string, instruction: string) => string;
  };
  notes: {
    placesDown: string;
    nothingFound: string;
    noFerry: string;
    excludeIgnored: string;
    alreadyBest: string;
    closedSkipped: string;
    loopShort: string;
  };
  traffic: {
    kinds: Record<TrafficKind, string>;
    /** "File op de A12" */
    what: (kind: TrafficKind, road?: string) => string;
    jamDelay: (delay: string) => string;
    faster: (time: string) => string;
    onNormal: string;
    onVia: string;
    /** "na 23 km · 4 km lang" */
    where: (at: string, length: string | null) => string;
    clearVia: string;
    source: string;
    /** Gesproken waarschuwing. */
    ahead: (kind: TrafficKind, road: string | undefined, dist: string, minutes: number) => string;
    /** Banner tijdens het rijden. */
    banner: (kind: TrafficKind, dist: string, delay: string) => string;
  };
  attribution: [string, string];
  more: {
    then: (instr: string) => string;
    follow: (road: string, dist: string) => string;
    gpsSearching: string;
    gpsWeak: string;
    overview: string;
    lanes: string;
    bgTitle: string;
    bgMessage: string;
    theme: string;
    themeAuto: string;
    themeLight: string;
    themeDark: string;
    badges: string;
    badgesNew: string;
    badgesCount: (n: number, total: number) => string;
    offline: string;
    report: {
      title: string;
      share: string;
      shareText: (story: string) => string;
      driven: string;
      vsFastest: string;
      ferries: string;
      scenic: string;
      seen: string;
      seenCount: (n: number) => string;
    };
    badge: Record<BadgeId, { title: string; desc: string }>;
  };
}

const TRAFFIC_NL: Record<TrafficKind, string> = {
  jam: "File",
  slow: "Langzaam verkeer",
  accident: "Ongeval",
  closure: "Afsluiting",
  roadworks: "Werkzaamheden",
  hazard: "Let op",
};
const TRAFFIC_EN: Record<TrafficKind, string> = {
  jam: "Traffic jam",
  slow: "Slow traffic",
  accident: "Accident",
  closure: "Road closed",
  roadworks: "Roadworks",
  hazard: "Hazard",
};

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

const nl: Messages = {
  search: {
    start: "Vertrekpunt",
    end: "Waar wil je heen?",
    via: "Tussenstop",
    startLabel: "Vertrekpunt",
    endLabel: "Bestemming",
    viaLabel: (n) => `Tussenstop ${n}`,
    clear: "Wissen",
    locate: "Mijn locatie gebruiken",
    options: "Routevoorkeuren",
    swap: "Omdraaien",
    addStop: "Tussenstop toevoegen",
    removeStop: "Tussenstop verwijderen",
    reorder: "Sleep om de volgorde te wijzigen",
    maxStops: (n) => `Je kunt maximaal ${n} tussenstops toevoegen.`,
    failed: "Zoeken lukt even niet. Probeer het zo opnieuw.",
    none: "Geen resultaten. Probeer een plaats, adres of bezienswaardigheid.",
    currentLocation: "Huidige locatie",
    loop: "Rondrit",
    loopBack: "Terug naar je vertrekpunt",
    loopDuration: "Hoe lang wil je rijden?",
  },
  plan: {
    idleTitle: "Waar wil je heen?",
    idleSub: "ViaVia plant de mooiste route ernaartoe. Met of zonder stops onderweg.",
    readyTitle: (to) => `Naar ${to}`,
    loopTitle: (from) => `Rondrit vanaf ${from}`,
    loopBack: (time) => `Rondrit · terug rond ${time}`,
    loopEnd: "Terug bij je vertrekpunt",
    depart: "Vertrek",
    departNow: "Nu",
    departHint: "Bepaalt welke cafés en restaurants open zijn als je er bent.",
    arrive: (time) => `± ${time}`,
    openAtArrival: "Open bij aankomst",
    closingAtArrival: (min) => `Sluit ${min} min na aankomst`,
    closedAtArrival: (opens) => (opens ? `Dicht bij aankomst · open vanaf ${opens}` : "Dicht bij aankomst"),
    cta: "Plan route",
    style: "Routestijl",
    styles: {
      scenic: { label: "Mooie route", sub: "Zonder stops", desc: "De mooiste weg naar je bestemming, zonder automatische stops." },
      highlights: { label: "Met highlights", sub: "Mooi + stops", desc: "Een mooie route met een paar goed gekozen plekken onderweg." },
      adventure: { label: "Avontuurlijk", sub: "Meer binnendoor", desc: "Smalle wegen, binnendoor en bijzondere plekken. Neemt wat meer tijd." },
    },
    categories: "Wat wil je onderweg tegenkomen?",
    categoriesHint: "Kies ‘Met highlights’ of ‘Avontuurlijk’ om plekken onderweg toe te voegen.",
    cats: {
      view: "Uitzichtpunten",
      coffee: "Koffie",
      food: "Restaurants",
      ferry: "Ponten",
      nature: "Natuur & water",
      sights: "Bezienswaardigheden",
    },
    prefs: "Routevoorkeuren",
    prefsSummary: (n) => (n ? `${n} ${n === 1 ? "voorkeur" : "voorkeuren"} actief` : "Geen beperkingen"),
    stages: {
      fastest: "Snelste route berekenen…",
      places: "Mooie wegen en plekken zoeken…",
      route: "De mooiste route kiezen…",
    },
    errorTitle: "Route plannen lukte niet",
    errorSub: "Controleer je verbinding en probeer het opnieuw.",
    retry: "Opnieuw proberen",
    start: "Start route",
    followFastest: "Snelste route volgen",
    slower: (x) => `${x} langer dan de snelste route`,
    same: "Even snel als de snelste route",
    faster: (x) => `Vandaag ${x} sneller dan de snelste route`,
    scenicShare: (pct) => `${pct}% langs water en groen`,
    quiet: "Grotendeels binnendoor",
    yourRoute: "Je route",
    sights: "Onderweg zie je",
    sightsSub: "Plekken vlak langs de route, zonder te stoppen.",
    startPoint: "Vertrek",
    destination: "Bestemming",
    yourStop: "Jouw stop",
    skipStop: "Overslaan",
    at: (d) => `na ${d}`,
    website: "Website",
    hours: "Openingstijden",
    why: "Waarom deze stop?",
    wikipedia: "Wikipedia",
    removeStop: "Stop uit de route halen",
    another: "Andere route",
    share: "Route delen",
    shareText: (from, to, story, time, link) => `Mooie route van ${from} naar ${to} (${time}). ${story} Bekijk de route: ${link}`,
    openIn: "Openen in",
    google: "Google Maps",
    apple: "Apple Maps",
    count: (kind, n) => {
      const w: Record<StopKind, [string, string]> = {
        custom: ["tussenstop", "tussenstops"],
        ferry: ["pont", "ponten"],
        view: ["uitzichtpunt", "uitzichtpunten"],
        cafe: ["koffiestop", "koffiestops"],
        restaurant: ["restaurant", "restaurants"],
        sight: ["bezienswaardigheid", "bezienswaardigheden"],
        water: ["stuk langs het water", "stukken langs het water"],
        nature: ["natuurgebied", "natuurgebieden"],
        scenic: ["mooie weg", "mooie wegen"],
        narrow: ["binnenweg", "binnenwegen"],
      };
      return `${n} ${w[kind][n === 1 ? 0 : 1]}`;
    },
    tweak: "Route aanpassen",
  },
  place: {
    close: "Sluiten",
    info: "Informatie",
    cuisine: "Keuken",
    terrace: "Terras",
    wheelchair: { yes: "Rolstoeltoegankelijk", limited: "Deels rolstoeltoegankelijk", no: "Niet rolstoeltoegankelijk" },
    osm: "Bekijk op OpenStreetMap",
    like: "Duimpje geven",
    liked: "Je vindt dit een leuke plek",
    likeHint: "Je duimpjes worden alleen op dit toestel bewaard.",
    whySight: "Waarom de moeite waard?",
    add: "Als stop toevoegen",
    remove: "Uit de route halen",
    more: "Info",
  },
  sign: {
    left: "Links af",
    right: "Rechts af",
    straight: "Rechtdoor",
    slightLeft: "Links aanhouden",
    slightRight: "Rechts aanhouden",
    uturn: "Keren",
    roundabout: (n) => (n ? `Rotonde: afslag ${n}` : "Rotonde"),
    arrive: "Bestemming",
  },
  kinds: {
    custom: "Tussenstop",
    view: "Uitzichtpunt",
    cafe: "Koffie",
    restaurant: "Restaurant",
    ferry: "Pont",
    water: "Water",
    nature: "Natuur",
    sight: "Bezienswaardigheid",
    scenic: "Mooie weg",
    narrow: "Binnenweg",
  },
  mapStyle: {
    title: "Kaartweergave",
    sub: "Kies hoe de kaart eruitziet.",
    open: "Kaartweergave",
    themes: {
      standard: { label: "Standaard", sub: "Helder en rustig" },
      satellite: { label: "Satelliet", sub: "Luchtfoto's met namen" },
      explore: { label: "Ontdekken", sub: "Toont waar je al reed" },
      candy: { label: "Snoep", sub: "Speels en kleurrijk" },
      lego: { label: "Blokjes", sub: "Bouwstenen-stijl" },
      drive: { label: "Avondstad", sub: "Game-sfeer bij zonsondergang" },
      clean3d: { label: "Strak", sub: "Rustig, helder en professioneel" },
      zombie: { label: "Nacht", sub: "Donker en sfeervol" },
      space: { label: "Neon", sub: "Sterren en neon" },
    },
    vehicle: "Positiepijl",
    groupMap: "Kaart",
    groupDrive: "3D rijden",
    groupDriveSub: "Navigeren in de derde persoon, achter je eigen auto.",
    car: "Jouw auto",
    carHint: "In 3D, met vering: hij duikt bij remmen en helt in bochten.",
    cars: { sedan: "Sedan", taxi: "Taxi", sport: "Sportwagen", pickup: "Pick-up", lowrider: "Lowrider", van: "Busje" },
    vehicleAuto: "Bij weergave",
    vehicles: { arrow: "Pijl", rover: "Jeep", candy: "Snoepkar", lego: "Blokauto", sedan: "Sedan", zombie: "Nachtauto", spaceship: "Ruimteschip" },
    exploreKm: (km) => `${km} ontdekt`,
    exploreClear: "Ontdekte kaart wissen",
    exploreEmpty: "Nog niets ontdekt. Rij een route en de kaart kleurt mee.",
  },
  fab: { another: "Andere route", dark: "Donkere kaart", light: "Lichte kaart", center: "Centreren" },
  toast: {
    geoUnsupported: "Dit apparaat kan je locatie niet bepalen.",
    geoDenied: "Geef ViaVia toegang tot je locatie om te navigeren.",
    geoFailed: "Je locatie is nu niet te bepalen. Probeer het buiten nog eens.",
    wakeLock: "Je scherm kan uitgaan tijdens het rijden. Zet automatisch vergrendelen even uit.",
    stopSkipped: "Stop overgeslagen. De route is aangepast.",
    tooMany: "Je hebt al het maximale aantal tussenstops.",
  },
  options: {
    title: "Instellingen",
    sub: "Voorkeuren voor je routes en de app.",
    route: "Route",
    app: "App",
    testing: "Testen",
    language: "Taal",
    units: "Eenheden",
    done: "Klaar",
    close: "Sluiten",
    items: {
      avoidMotorways: { title: "Snelwegen vermijden", sub: "Ook bij langere ritten alleen over gewone wegen." },
      avoidTolls: { title: "Tolwegen vermijden", sub: "Geen wegen waar je tol betaalt." },
      avoidFerries: { title: "Ponten vermijden", sub: "Geen veerponten in de route." },
    },
    simulate: { title: "Rit simuleren", sub: "Rijdt de route versneld af, handig om de navigatie te bekijken." },
    voice: { title: "Gesproken aanwijzingen", sub: "Staat dit uit, dan start de navigatie zonder geluid. Onderweg kun je het nog aanzetten." },
  },
  nav: {
    rerouting: "Route wordt aangepast…",
    arrivedTitle: "Je bent er",
    arrivedSub: "Fijn dat je de mooie route nam.",
    back: "Klaar",
    stop: "Stoppen",
    mute: "Geluid uit",
    unmute: "Geluid aan",
    recenter: "Centreren",
    more: "Meer opties",
    skipStop: "Volgende stop overslaan",
    direct: "Direct naar bestemming",
    arrival: "aankomst",
    sim: "Simulatie",
    simSpeed: "Snelheid van de simulatie",
    simReal: "1× = echt tempo",
    then: "Daarna",
    limit: "Maximumsnelheid",
    gpsWaiting: "Wachten op GPS…",
    nextStop: "Volgende stop",
  },
  speech: {
    start: (n) => (n ? `De route is gestart. Onderweg ${n === 1 ? "één stop" : `${n} stops`}. Goede reis.` : "De route is gestart. Goede reis."),
    reroute: "De route is aangepast.",
    stopReached: (name) => `Je bent bij ${name}.`,
    arrive: "Je bent op je bestemming.",
    skipped: "Stop overgeslagen.",
    direct: "We rijden nu direct naar je bestemming.",
    inDistance: (dist, instr) => `Over ${dist}: ${lower(instr)}`,
  },
  notes: {
    placesDown: "De gegevens over plekken onderweg zijn even niet bereikbaar. Deze route is zonder die gegevens gepland.",
    nothingFound: "Langs deze route vonden we geen plekken die bij je keuzes passen. De route zelf is wel op schoonheid gekozen.",
    noFerry: "Er ligt geen geschikte pont op deze route.",
    excludeIgnored: "Niet al je routevoorkeuren waren hier haalbaar.",
    alreadyBest: "De snelste route is hier ook de mooiste. Een mooiere weg zou flink om zijn.",
    closedSkipped: "Een paar mooie plekken zijn dicht als je er langskomt. Die hebben we overgeslagen.",
    loopShort: "In deze omgeving lukte een rondrit van precies die lengte niet. Dit is de beste die past.",
  },
  traffic: {
    kinds: TRAFFIC_NL,
    what: (k, road) => (road ? `${TRAFFIC_NL[k]} op de ${road}` : TRAFFIC_NL[k]),
    jamDelay: (d) => `+${d} file`,
    faster: (time) => `Vandaag ${time} sneller dan de snelste route: daar staat file.`,
    onNormal: "Op de snelste route",
    onVia: "Op deze route",
    where: (at, len) => (len ? `na ${at} · ${len} lang` : `na ${at}`),
    clearVia: "Deze route is filevrij.",
    source: "Verkeersinfo: NDW",
    ahead: (k, road, dist, min) => {
      const where = road ? ` op de ${road}` : "";
      const extra = min >= 1 ? ` Reken op ongeveer ${min} ${min === 1 ? "minuut" : "minuten"} extra.` : "";
      return `${TRAFFIC_NL[k]}${where} over ${dist}.${extra}`;
    },
    banner: (k, dist, delay) => (delay ? `${TRAFFIC_NL[k]} over ${dist} · +${delay}` : `${TRAFFIC_NL[k]} over ${dist}`),
  },
  attribution: ["Kaartdata © OpenStreetMap-bijdragers", "Routes via OSRM · Plekken via Overpass"],
  more: {
    then: (instr) => `, daarna ${lower(instr)}`,
    follow: (road, dist) => (road ? `Volg ${road} voor ${dist}.` : `Volg de weg voor ${dist}.`),
    gpsSearching: "Locatie zoeken…",
    gpsWeak: "Zwak GPS-signaal",
    overview: "Overzicht",
    lanes: "Rijstroken",
    bgTitle: "ViaVia navigeert",
    bgMessage: "Je route loopt op de achtergrond door.",
    theme: "Weergave",
    themeAuto: "Automatisch",
    themeLight: "Licht",
    themeDark: "Donker",
    badges: "Mijlpalen",
    badgesNew: "Nieuwe mijlpaal",
    badgesCount: (n, total) => `${n} van ${total} behaald`,
    offline: "Geen internetverbinding. Routes plannen lukt weer zodra je online bent.",
    report: {
      title: "Ritoverzicht",
      share: "Rit delen",
      shareText: (story) => `Net een mooie route gereden met ViaVia. ${story}`.trim(),
      driven: "Gereden",
      vsFastest: "T.o.v. snelste route",
      ferries: "Ponten",
      scenic: "Water en groen",
      seen: "Onderweg",
      seenCount: (n) => `${n} ${n === 1 ? "plek" : "plekken"}`,
    },
    badge: {
      firstRide: { title: "Eerste rit", desc: "Je eerste route met ViaVia gereden." },
      tenRides: { title: "Vaste rijder", desc: "Tien routes met ViaVia gereden." },
      ferry: { title: "Overgevaren", desc: "Onderweg een pont genomen." },
      scenic: { title: "Groene route", desc: "Meer dan de helft van de rit langs water en groen." },
      explorer: { title: "Ontdekker", desc: "25 plekken tegengekomen onderweg." },
      coffee: { title: "Koffiepauze", desc: "Onderweg gestopt voor koffie." },
      longRide: { title: "Lange rit", desc: "Meer dan 150 kilometer in één rit." },
      nightOwl: { title: "Avondrit", desc: "Aangekomen na zonsondergang." },
    },
  },
};

const en: Messages = {
  search: {
    start: "Starting point",
    end: "Where to?",
    via: "Stop",
    startLabel: "Starting point",
    endLabel: "Destination",
    viaLabel: (n) => `Stop ${n}`,
    clear: "Clear",
    locate: "Use my location",
    options: "Route preferences",
    swap: "Swap",
    addStop: "Add stop",
    removeStop: "Remove stop",
    reorder: "Drag to reorder",
    maxStops: (n) => `You can add up to ${n} stops.`,
    failed: "Search isn't responding right now. Please try again in a moment.",
    none: "No results. Try a town, address or landmark.",
    currentLocation: "Current location",
    loop: "Round trip",
    loopBack: "Back to your starting point",
    loopDuration: "How long do you want to drive?",
  },
  plan: {
    idleTitle: "Where to?",
    idleSub: "ViaVia plans the most beautiful way there. With or without stops along the way.",
    readyTitle: (to) => `To ${to}`,
    loopTitle: (from) => `Round trip from ${from}`,
    loopBack: (time) => `Round trip · back around ${time}`,
    loopEnd: "Back at your starting point",
    depart: "Departure",
    departNow: "Now",
    departHint: "Determines which cafés and restaurants are open when you get there.",
    arrive: (time) => `± ${time}`,
    openAtArrival: "Open when you arrive",
    closingAtArrival: (min) => `Closes ${min} min after you arrive`,
    closedAtArrival: (opens) => (opens ? `Closed when you arrive · opens ${opens}` : "Closed when you arrive"),
    cta: "Plan route",
    style: "Route style",
    styles: {
      scenic: { label: "Scenic", sub: "No stops", desc: "The most beautiful way to your destination, with no automatic stops." },
      highlights: { label: "Highlights", sub: "Scenic + stops", desc: "A scenic route with a few well-chosen places along the way." },
      adventure: { label: "Adventurous", sub: "Back roads", desc: "Narrow lanes, back roads and unusual places. Takes a little longer." },
    },
    categories: "What would you like to see?",
    categoriesHint: "Choose ‘Highlights’ or ‘Adventurous’ to add places along the way.",
    cats: {
      view: "Viewpoints",
      coffee: "Coffee",
      food: "Restaurants",
      ferry: "Ferries",
      nature: "Nature & water",
      sights: "Landmarks",
    },
    prefs: "Route preferences",
    prefsSummary: (n) => (n ? `${n} ${n === 1 ? "preference" : "preferences"} on` : "No restrictions"),
    stages: {
      fastest: "Calculating the fastest route…",
      places: "Finding scenic roads and places…",
      route: "Choosing the most beautiful route…",
    },
    errorTitle: "Couldn't plan this route",
    errorSub: "Check your connection and try again.",
    retry: "Try again",
    start: "Start route",
    followFastest: "Take the fastest route",
    slower: (x) => `${x} longer than the fastest route`,
    same: "As quick as the fastest route",
    faster: (x) => `${x} faster than the fastest route today`,
    scenicShare: (pct) => `${pct}% along water and greenery`,
    quiet: "Mostly quiet roads",
    yourRoute: "Your route",
    sights: "Along the way",
    sightsSub: "Places right by the road, no stop needed.",
    startPoint: "Start",
    destination: "Destination",
    yourStop: "Your stop",
    skipStop: "Skip",
    at: (d) => `after ${d}`,
    website: "Website",
    hours: "Opening hours",
    why: "Why this stop?",
    wikipedia: "Wikipedia",
    removeStop: "Remove stop from route",
    another: "Another route",
    share: "Share route",
    shareText: (from, to, story, time, link) => `A beautiful route from ${from} to ${to} (${time}). ${story} See the route: ${link}`,
    openIn: "Open in",
    google: "Google Maps",
    apple: "Apple Maps",
    count: (kind, n) => {
      const w: Record<StopKind, [string, string]> = {
        custom: ["stop", "stops"],
        ferry: ["ferry", "ferries"],
        view: ["viewpoint", "viewpoints"],
        cafe: ["coffee stop", "coffee stops"],
        restaurant: ["restaurant", "restaurants"],
        sight: ["landmark", "landmarks"],
        water: ["waterside stretch", "waterside stretches"],
        nature: ["nature area", "nature areas"],
        scenic: ["scenic road", "scenic roads"],
        narrow: ["back road", "back roads"],
      };
      return `${n} ${w[kind][n === 1 ? 0 : 1]}`;
    },
    tweak: "Adjust route",
  },
  place: {
    close: "Close",
    info: "Information",
    cuisine: "Cuisine",
    terrace: "Terrace",
    wheelchair: { yes: "Wheelchair accessible", limited: "Partly wheelchair accessible", no: "Not wheelchair accessible" },
    osm: "View on OpenStreetMap",
    like: "Give a thumbs up",
    liked: "You like this place",
    likeHint: "Your thumbs-ups are saved on this device only.",
    whySight: "Why it’s worth a look",
    add: "Add as stop",
    remove: "Remove from route",
    more: "Info",
  },
  sign: {
    left: "Turn left",
    right: "Turn right",
    straight: "Straight on",
    slightLeft: "Keep left",
    slightRight: "Keep right",
    uturn: "U-turn",
    roundabout: (n) => (n ? `Roundabout: exit ${n}` : "Roundabout"),
    arrive: "Destination",
  },
  kinds: {
    custom: "Stop",
    view: "Viewpoint",
    cafe: "Coffee",
    restaurant: "Restaurant",
    ferry: "Ferry",
    water: "Water",
    nature: "Nature",
    sight: "Landmark",
    scenic: "Scenic road",
    narrow: "Back road",
  },
  mapStyle: {
    title: "Map style",
    sub: "Choose how the map looks.",
    open: "Map style",
    themes: {
      standard: { label: "Standard", sub: "Clear and calm" },
      satellite: { label: "Satellite", sub: "Aerial imagery with labels" },
      explore: { label: "Explore", sub: "Shows where you've driven" },
      candy: { label: "Candy", sub: "Playful and colourful" },
      lego: { label: "Blocks", sub: "Building-brick style" },
      drive: { label: "Sunset city", sub: "Game vibe at sunset" },
      clean3d: { label: "Clean", sub: "Calm, clear and professional" },
      zombie: { label: "Night", sub: "Dark and moody" },
      space: { label: "Neon", sub: "Stars and neon" },
    },
    vehicle: "Position marker",
    groupMap: "Map",
    groupDrive: "3D driving",
    groupDriveSub: "Navigate in third person, right behind your own car.",
    car: "Your car",
    carHint: "In 3D with suspension: it dives when braking and leans into bends.",
    cars: { sedan: "Sedan", taxi: "Taxi", sport: "Sports car", pickup: "Pickup", lowrider: "Lowrider", van: "Van" },
    vehicleAuto: "Match style",
    vehicles: { arrow: "Arrow", rover: "Jeep", candy: "Candy cart", lego: "Block car", sedan: "Sedan", zombie: "Night car", spaceship: "Spaceship" },
    exploreKm: (km) => `${km} explored`,
    exploreClear: "Clear explored map",
    exploreEmpty: "Nothing explored yet. Drive a route and the map fills in.",
  },
  fab: { another: "Another route", dark: "Dark map", light: "Light map", center: "Recenter" },
  toast: {
    geoUnsupported: "This device can't determine your location.",
    geoDenied: "Allow ViaVia to use your location to navigate.",
    geoFailed: "Your location can't be found right now. Try again outdoors.",
    wakeLock: "Your screen may turn off while driving. Consider disabling auto-lock.",
    stopSkipped: "Stop skipped. Your route has been updated.",
    tooMany: "You already have the maximum number of stops.",
  },
  options: {
    title: "Settings",
    sub: "Preferences for your routes and the app.",
    route: "Route",
    app: "App",
    testing: "Testing",
    language: "Language",
    units: "Units",
    done: "Done",
    close: "Close",
    items: {
      avoidMotorways: { title: "Avoid motorways", sub: "Stick to ordinary roads, even on longer drives." },
      avoidTolls: { title: "Avoid tolls", sub: "No roads where you pay a toll." },
      avoidFerries: { title: "Avoid ferries", sub: "No ferry crossings on your route." },
    },
    simulate: { title: "Simulate drive", sub: "Plays the route back at speed, useful for previewing navigation." },
    voice: { title: "Spoken directions", sub: "When off, navigation starts silently. You can still turn it on during the drive." },
  },
  nav: {
    rerouting: "Updating route…",
    arrivedTitle: "You've arrived",
    arrivedSub: "Glad you took the scenic way.",
    back: "Done",
    stop: "End",
    mute: "Mute",
    unmute: "Unmute",
    recenter: "Recenter",
    more: "More options",
    skipStop: "Skip next stop",
    direct: "Go straight to destination",
    arrival: "arrival",
    sim: "Simulation",
    simSpeed: "Simulation speed",
    simReal: "1× = real time",
    then: "Then",
    limit: "Speed limit",
    gpsWaiting: "Waiting for GPS…",
    nextStop: "Next stop",
  },
  speech: {
    start: (n) => (n ? `Your route has started, with ${n === 1 ? "one stop" : `${n} stops`} along the way. Enjoy the drive.` : "Your route has started. Enjoy the drive."),
    reroute: "Your route has been updated.",
    stopReached: (name) => `You've reached ${name}.`,
    arrive: "You've arrived at your destination.",
    skipped: "Stop skipped.",
    direct: "Heading straight to your destination.",
    inDistance: (dist, instr) => `In ${dist}, ${lower(instr)}`,
  },
  notes: {
    placesDown: "Information about places along the way is temporarily unavailable. This route was planned without it.",
    nothingFound: "We didn't find places matching your choices along this route. The route itself was still chosen for its scenery.",
    noFerry: "There's no suitable ferry on this route.",
    excludeIgnored: "Not all of your route preferences were possible here.",
    alreadyBest: "The fastest route is also the most scenic here. A nicer road would mean a long detour.",
    closedSkipped: "A few nice places will be closed when you pass by, so we skipped them.",
    loopShort: "A round trip of exactly that length wasn't possible around here. This is the closest fit.",
  },
  traffic: {
    kinds: TRAFFIC_EN,
    what: (k, road) => (road ? `${TRAFFIC_EN[k]} on the ${road}` : TRAFFIC_EN[k]),
    jamDelay: (d) => `+${d} traffic`,
    faster: (time) => `${time} faster than the fastest route today: it's jammed.`,
    onNormal: "On the fastest route",
    onVia: "On this route",
    where: (at, len) => (len ? `after ${at} · ${len} long` : `after ${at}`),
    clearVia: "This route is clear.",
    source: "Traffic info: NDW",
    ahead: (k, road, dist, min) => {
      const where = road ? ` on the ${road}` : "";
      const extra = min >= 1 ? ` Expect about ${min} ${min === 1 ? "minute" : "minutes"} extra.` : "";
      return `${TRAFFIC_EN[k]}${where} in ${dist}.${extra}`;
    },
    banner: (k, dist, delay) => (delay ? `${TRAFFIC_EN[k]} in ${dist} · +${delay}` : `${TRAFFIC_EN[k]} in ${dist}`),
  },
  attribution: ["Map data © OpenStreetMap contributors", "Routing by OSRM · Places via Overpass"],
  more: {
    then: (instr) => `, then ${lower(instr)}`,
    follow: (road, dist) => (road ? `Follow ${road} for ${dist}.` : `Continue for ${dist}.`),
    gpsSearching: "Finding your location…",
    gpsWeak: "Weak GPS signal",
    overview: "Overview",
    lanes: "Lanes",
    bgTitle: "ViaVia is navigating",
    bgMessage: "Your route continues in the background.",
    theme: "Appearance",
    themeAuto: "Automatic",
    themeLight: "Light",
    themeDark: "Dark",
    badges: "Milestones",
    badgesNew: "New milestone",
    badgesCount: (n, total) => `${n} of ${total} reached`,
    offline: "No internet connection. You can plan routes again once you're back online.",
    report: {
      title: "Trip summary",
      share: "Share trip",
      shareText: (story) => `Just drove a beautiful route with ViaVia. ${story}`.trim(),
      driven: "Driven",
      vsFastest: "Vs. fastest route",
      ferries: "Ferries",
      scenic: "Water and greenery",
      seen: "Along the way",
      seenCount: (n) => `${n} ${n === 1 ? "place" : "places"}`,
    },
    badge: {
      firstRide: { title: "First drive", desc: "Your first route with ViaVia." },
      tenRides: { title: "Regular", desc: "Ten routes driven with ViaVia." },
      ferry: { title: "Across the water", desc: "Took a ferry along the way." },
      scenic: { title: "Green route", desc: "More than half the drive along water and greenery." },
      explorer: { title: "Explorer", desc: "Passed 25 places along the way." },
      coffee: { title: "Coffee break", desc: "Stopped for coffee on the way." },
      longRide: { title: "Long drive", desc: "Over 150 kilometres in a single trip." },
      nightOwl: { title: "Evening drive", desc: "Arrived after sunset." },
    },
  },
};

export const MESSAGES: Record<Locale, Messages> = { nl, en };

/* -------------------------------------------------------------------------- */
/*  Eenheden en formattering                                                   */
/* -------------------------------------------------------------------------- */

const M_PER_MI = 1609.344;
const M_PER_FT = 0.3048;
export const KMH_PER_MPH = 1.609344;

function num(locale: Locale, v: number, digits: number) {
  return v.toLocaleString(locale === "nl" ? "nl-NL" : "en-US", { maximumFractionDigits: digits });
}

export function formatDistance(m: number, locale: Locale, units: Units): string {
  if (units === "imperial") {
    const mi = m / M_PER_MI;
    if (mi < 0.1) return `${num(locale, Math.max(50, Math.round(m / M_PER_FT / 50) * 50), 0)} ft`;
    return `${num(locale, mi, mi < 100 ? 1 : 0)} mi`;
  }
  if (m < 995) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  const km = m / 1000;
  return `${num(locale, km, km < 100 ? 1 : 0)} km`;
}

/** Afstand zoals je hem hardop zegt ("300 meter", "1,5 kilometer", "500 feet"). */
export function spokenDistance(m: number, locale: Locale, units: Units): string {
  if (units === "imperial") {
    const ft = m / M_PER_FT;
    if (ft < 1000) {
      const r = Math.max(100, Math.round(ft / 100) * 100);
      return `${r} feet`;
    }
    const mi = Math.round((m / M_PER_MI) * 4) / 4;
    const s = mi === 0.25 ? "a quarter mile" : mi === 0.5 ? "half a mile" : mi === 0.75 ? "three quarters of a mile" : `${num(locale, mi, 1)} ${mi === 1 ? "mile" : "miles"}`;
    return s;
  }
  if (m < 1000) {
    const r = m < 200 ? Math.round(m / 10) * 10 : Math.round(m / 50) * 50;
    return locale === "nl" ? `${r} meter` : `${r} metres`;
  }
  const km = Math.round(m / 100) / 10;
  return locale === "nl" ? `${num(locale, km, 1)} kilometer` : `${num(locale, km, 1)} ${km === 1 ? "kilometre" : "kilometres"}`;
}

export function formatDuration(sec: number, locale: Locale): string {
  const min = Math.max(0, Math.round(sec / 60));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  const hu = locale === "nl" ? "u" : "h";
  return m === 0 ? `${h} ${hu}` : `${h} ${hu} ${m} min`;
}

export function formatClock(date: Date, locale: Locale): string {
  return date.toLocaleTimeString(locale === "nl" ? "nl-NL" : "en-US", { hour: "numeric", minute: "2-digit" });
}

/** km/u → getal in de gekozen eenheid. */
export function speedValue(kmh: number, units: Units): number {
  return Math.round(units === "imperial" ? kmh / KMH_PER_MPH : kmh);
}

export function speedUnit(units: Units, locale: Locale): string {
  return units === "imperial" ? "mph" : locale === "nl" ? "km/u" : "km/h";
}

/* -------------------------------------------------------------------------- */
/*  Detectie en React-context                                                  */
/* -------------------------------------------------------------------------- */

export function detectLocale(): Locale {
  if (typeof navigator === "undefined") return "nl";
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const l of langs) {
    if (/^nl\b/i.test(l)) return "nl";
    if (/^en\b/i.test(l)) return "en";
  }
  return "en";
}

export function detectUnits(): Units {
  if (typeof navigator === "undefined") return "metric";
  return regionConfig(regionFromLanguage(navigator.language)).units;
}

export function speechLang(locale: Locale): string {
  if (locale === "nl") return "nl-NL";
  if (typeof navigator !== "undefined" && /-(gb|ie|au|nz)$/i.test(navigator.language)) return "en-GB";
  return "en-US";
}

interface I18nValue {
  locale: Locale;
  units: Units;
  t: Messages;
  setLocale: (l: Locale) => void;
  setUnits: (u: Units) => void;
  dist: (m: number) => string;
  dur: (s: number) => string;
  clock: (d: Date) => string;
  speechLang: string;
}

const Ctx = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("nl");
  const [units, setUnitsState] = useState<Units>("metric");

  useEffect(() => {
    let l: Locale | null = null;
    let u: Units | null = null;
    try {
      l = localStorage.getItem("dsr-locale") as Locale | null;
      u = localStorage.getItem("dsr-units") as Units | null;
    } catch {}
    setLocaleState(l === "nl" || l === "en" ? l : detectLocale());
    setUnitsState(u === "metric" || u === "imperial" ? u : detectUnits());
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    try {
      localStorage.setItem("dsr-locale", l);
    } catch {}
  }, []);
  const setUnits = useCallback((u: Units) => {
    setUnitsState(u);
    try {
      localStorage.setItem("dsr-units", u);
    } catch {}
  }, []);

  const value = useMemo<I18nValue>(
    () => ({
      locale,
      units,
      t: MESSAGES[locale],
      setLocale,
      setUnits,
      dist: (m) => formatDistance(m, locale, units),
      dur: (s) => formatDuration(s, locale),
      clock: (d) => formatClock(d, locale),
      speechLang: speechLang(locale),
    }),
    [locale, units, setLocale, setUnits],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18nValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useI18n buiten I18nProvider");
  return v;
}
