"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { regionConfig, regionFromLanguage } from "./region";
import type { MapTheme } from "./mapstyle";
import type { BadgeId, Difficulty, Locale, StopKind, TrafficKind, Units } from "./types";
import type { VehicleId } from "./vehicles";

/* -------------------------------------------------------------------------- */
/*  Teksten. Niet letterlijk vertaald: Engels krijgt eigen droge deadpan.      */
/* -------------------------------------------------------------------------- */

export interface Messages {
  search: {
    start: string;
    end: string;
    startLabel: string;
    endLabel: string;
    clear: string;
    locate: string;
    options: string;
    swap: string;
    failed: string;
    none: string;
  };
  sheet: {
    idleTitle: string;
    idleSub: string;
    readySub: string;
    cta: string;
    difficulty: string;
    prefs: string;
    active: (n: number) => string;
    stages: { fastest: string; pois: string; worst: string };
    errorTitle: string;
    retry: string;
    startNav: string;
    emergency: string;
    google: string;
    apple: string;
    fastest: string;
    headline: (normal: string, now: string, ferries: number, roundabouts: number) => string;
    subline: (extra: string, pct: number, dist: string, fastDist: string) => string;
    stopsUpTo: (n: number) => string;
  };
  difficulty: Record<Difficulty, { label: string; sub: string; tagline?: string }>;
  via: {
    headline: (time: string) => string;
    vsNormal: (extra: string, dist: string) => string;
    orNormal: (time: string) => string;
    normalSelected: string;
    highlights: string;
    stops: string;
    noHighlights: string;
    /** "62% langs water en groen" */
    scenicShare: (pct: number) => string;
    count: (kind: StopKind, n: number) => string;
    share: string;
    shareText: (from: string, to: string, highlights: string, time: string, normal: string, link: string) => string;
    shareTitle: string;
    switchFastest: string;
    openIn: string;
    level: string;
    seen: string;
    seenCount: (n: number) => string;
    tryIt: string;
  };
  mapStyle: {
    title: string;
    sub: string;
    open: string;
    themes: Record<MapTheme, { label: string; sub: string }>;
    vehicle: string;
    vehicleAuto: string;
    vehicles: Record<VehicleId, string>;
    exploreKm: (km: string) => string;
    exploreClear: string;
    exploreEmpty: string;
  };
  mode: {
    worst: string;
    fast: string;
    fastCta: string;
    fastIdleTitle: string;
    fastIdleSub: string;
    fastHeadline: (time: string, dist: string) => string;
    fastSub: string;
    reroute: string;
    arrive: string;
    arrivedTitle: string;
  };
  kinds: Record<StopKind, string>;
  hiddenStop: { name: string; reason: string };
  fab: { shuffle: string; dark: string; light: string; center: string };
  toast: { geoUnsupported: string; geoDenied: string; geoFailed: string; noSpeedData: string; wakeLock: string };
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
    items: Record<"avoidMotorways" | "avoidTolls" | "ferries" | "views" | "roundabouts", { title: string; sub: string }>;
    simulate: { title: string; sub: string };
  };
  nav: {
    rerouting: string;
    arrivedTitle: string;
    arrivedSub: string;
    prankReveal: string;
    back: string;
    stop: string;
    mute: string;
    unmute: string;
    recenter: string;
    emergency: string;
    giveUp: string;
    arrival: string;
    sim: string;
    then: string;
    limit: string;
    gpsWaiting: string;
  };
  speech: {
    start: (stops: number) => string;
    reroute: string;
    stopReached: (name: string) => string;
    arrive: string;
    prankArrive: (name: string) => string;
    penalty: string;
    penaltyBanner: string;
    giveUp: string;
    inDistance: (dist: string, instruction: string) => string;
  };
  notes: {
    overpassDown: string;
    nothingFound: string;
    noFerry: string;
    excludeIgnored: string;
    notWorseEnough: string;
    tagsMissing: string;
  };
  traffic: {
    kinds: Record<TrafficKind, string>;
    /** "File op de A12" */
    what: (kind: TrafficKind, road?: string) => string;
    /** "+12 min" bij de normale route */
    jamDelay: (delay: string) => string;
    /** Kopregel als de ViaVia door files sneller is dan de normale route. */
    faster: (time: string) => string;
    /** "Op de normale route" */
    onNormal: string;
    /** "Ook op je ViaVia" */
    onVia: string;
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
    sights: string;
    sightsSub: (n: number) => string;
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
    openSettings: string;
    report: {
      title: string;
      share: string;
      shareText: (extra: string) => string;
      driven: string;
      extra: string;
      roundabouts: string;
      ferries: string;
      reroutes: string;
      penalty: string;
      gaveUp: string;
      yes: string;
      no: string;
    };
    badge: Record<BadgeId, { title: string; desc: string }>;
  };
}

const nl: Messages = {
  search: {
    start: "Startpunt",
    end: "Waar wil je heen?",
    startLabel: "Startpunt",
    endLabel: "Bestemming",
    clear: "Wissen",
    locate: "Gebruik mijn huidige locatie",
    options: "Opties",
    swap: "Omdraaien",
    failed: "Zoeken hapert even. Probeer het zo nog eens.",
    none: "Niks gevonden. Probeer een plaatsnaam of straat.",
  },
  sheet: {
    idleTitle: "Ontdek een leukere weg",
    idleSub: "ViaVia zoekt een leukere weg: binnendoor, langs uitzichten, ponten en rare straatnamen.",
    readySub: "Hoe avontuurlijk mag het worden?",
    cta: "Geef me een ViaVia",
    difficulty: "Hoe avontuurlijk?",
    prefs: "Voorkeuren",
    active: (n) => `${n} actief`,
    stages: {
      fastest: "Eerst de gewone route bekijken…",
      pois: "Ponten, uitzichten en binnendoorweggetjes zoeken…",
      worst: "Jouw ViaVia samenstellen…",
    },
    errorTitle: "Hier vonden we even geen ViaVia.",
    retry: "Nog een keer proberen",
    startNav: "Start ViaVia",
    emergency: "Openen in",
    google: "Google Maps",
    apple: "Apple Maps",
    fastest: "Normale route",
    headline: (normal, now, ferries, rb) =>
      [
        `Normaal ${normal}`,
        `Nu ${now}`,
        [ferries ? `${ferries} ${ferries === 1 ? "pont" : "ponten"}` : "", `${rb} ${rb === 1 ? "rotonde" : "rotondes"}`]
          .filter(Boolean)
          .join(", "),
      ].join(" · "),
    subline: (extra, pct, dist, fastDist) => `+${extra} (+${pct}%) · ${dist} in plaats van ${fastDist}`,
    stopsUpTo: (n) => `Tot ${n} bijzondere ${n === 1 ? "stop" : "stops"} onderweg, altijd met de auto bereikbaar.`,
  },
  difficulty: {
    normal: { label: "Gewoon snel", sub: "Snelste route" },
    easy: { label: "Easy", sub: "Omweg met uitzicht" },
    medium: { label: "Medium", sub: "Meer binnendoor" },
    hard: { label: "Hard", sub: "Smal, rond en raar" },
    hardcore: { label: "Hardcore", sub: "Alles ontdekken", tagline: "Maximale ontdekking. Met een paar verrassingen onderweg." },
  },
  via: {
    headline: (time) => `ViaVia · ${time}`,
    vsNormal: (extra, dist) => `+${extra} t.o.v. de normale route · ${dist}`,
    orNormal: (time) => `Of de normale route · ${time}`,
    normalSelected: "Normale route",
    highlights: "Wat je tegenkomt",
    stops: "Je stops",
    noHighlights: "Een rustige binnendoorweg zonder poespas.",
    scenicShare: (pct) => `${pct}% langs water en groen`,
    count: (kind, n) => {
      const w: Record<StopKind, [string, string]> = {
        ferry: ["pont", "ponten"],
        view: ["uitzicht", "uitzichten"],
        water: ["stuk langs het water", "stukken langs het water"],
        nature: ["natuurgebied", "natuurgebieden"],
        scenic: ["mooie weg", "mooie wegen"],
        roundabout: ["rotonde", "rotondes"],
        street: ["rare straatnaam", "rare straatnamen"],
        narrow: ["smalle weg", "smalle wegen"],
        bumps: ["drempelstuk", "drempelstukken"],
        detour: ["binnendoorweg", "binnendoorwegen"],
        loop: ["extra lus", "extra lussen"],
        prank: ["verrassing", "verrassingen"],
        penalty: ["strafomweg", "strafomwegen"],
      };
      return `${n} ${w[kind][n === 1 ? 0 : 1]}`;
    },
    share: "Deel deze ViaVia",
    shareTitle: "Mijn ViaVia",
    shareText: (from, to, hl, time, normal, link) =>
      `Mijn ViaVia van ${from} naar ${to}: ${hl}. ${time} (normaal ${normal}). Rij 'm zelf: ${link}`,
    switchFastest: "Snelste route nemen",
    openIn: "Openen in",
    level: "Niveau",
    seen: "Tegengekomen",
    seenCount: (n) => `${n} ${n === 1 ? "ontdekking" : "ontdekkingen"}`,
    tryIt: "Rij 'm zelf op",
  },
  mapStyle: {
    title: "Kaartstijl",
    sub: "Hoe wil je de wereld zien?",
    open: "Kaartstijl",
    themes: {
      standard: { label: "Standaard", sub: "Papier en asfalt" },
      explore: { label: "Ontdek", sub: "Alleen waar je reed" },
      candy: { label: "Snoepland", sub: "Hagelslag en zuurstok" },
      lego: { label: "Legoland", sub: "Noppen en blokjes" },
      zombie: { label: "Zombieland", sub: "Na de apocalyps" },
      space: { label: "Space", sub: "Sterren en neon" },
    },
    vehicle: "Voertuig",
    vehicleAuto: "Bij thema",
    vehicles: { arrow: "Pijl", rover: "Jeep", candy: "Snoepkar", lego: "Legoauto", zombie: "Zombieauto", spaceship: "Ruimteschip" },
    exploreKm: (km) => `${km} ontdekt`,
    exploreClear: "Wis ontdekte kaart",
    exploreEmpty: "Alles is nog mist. Rij een route om de kaart te ontdekken.",
  },
  mode: {
    worst: "Expres verkeerd",
    fast: "Gewoon snel",
    fastCta: "Plan de snelste route",
    fastIdleTitle: "Waar wil je heen?",
    fastIdleSub: "De snelste route, zonder omwegen of grappen.",
    fastHeadline: (time, dist) => `Snelste route · ${time} · ${dist}`,
    fastSub: "Geen tussenstops. Saai, maar snel.",
    reroute: "Route wordt herberekend.",
    arrive: "Je hebt je bestemming bereikt.",
    arrivedTitle: "Je bent er.",
  },
  kinds: {
    ferry: "Pont",
    view: "Uitzicht",
    water: "Water",
    nature: "Natuur",
    scenic: "Mooie weg",
    roundabout: "Rotondes",
    street: "Straatnaam",
    narrow: "Smalle weg",
    bumps: "Drempels",
    detour: "Omweg",
    loop: "Extra lus",
    prank: "Eigen schuld",
    penalty: "Straf",
  },
  hiddenStop: { name: "Eigen schuld", reason: "Waarom? Dat hoor je bij aankomst." },
  fab: { shuffle: "Route opnieuw schudden", dark: "Donkere modus", light: "Lichte modus", center: "Centreren" },
  toast: {
    geoUnsupported: "Je browser weet niet waar je bent. Wij ook niet.",
    geoDenied: "Geen toegang tot je locatie. Begrijpelijk, eigenlijk.",
    geoFailed: "Locatie bepalen mislukte. Typ je startpunt maar.",
    noSpeedData: "Geen snelheidslimieten bekend op deze route. De te-hard-piek is hier niet te testen.",
    wakeLock: "Je scherm kan uitgaan. Zet automatisch vergrendelen even uit.",
  },
  options: {
    title: "Voorkeuren",
    sub: "Wat wil je onderweg tegenkomen?",
    route: "Route",
    app: "App",
    testing: "Testen",
    language: "Taal",
    units: "Eenheden",
    done: "Klaar",
    close: "Sluiten",
    items: {
      avoidMotorways: { title: "Snelwegen vermijden", sub: "Binnenwegen en dorpskernen. Veel dorpskernen." },
      avoidTolls: { title: "Tolwegen vermijden", sub: "Gratis omrijden is ook omrijden." },
      ferries: { title: "Veerponten opzoeken", sub: "Een pontje in de buurt als verplichte tussenstop." },
      views: { title: "Uitzichten & mooie plekken", sub: "Uitzichtpunten en water langs een omweg." },
      roundabouts: { title: "Rotondes & gekke straatnamen", sub: "Een bewuste lus langs rare namen en veel rondjes." },
    },
    simulate: { title: "Simuleer rit", sub: "Voor op de bank. De pijl rijdt versneld de route af." },
  },
  nav: {
    rerouting: "Route herberekenen…",
    arrivedTitle: "Je bent er.",
    arrivedSub: "Via via, maar je bent er. Hopelijk was het de omweg waard.",
    prankReveal: "Eigen schuld",
    back: "Terug naar overzicht",
    stop: "Stop",
    mute: "Geluid uit",
    unmute: "Geluid aan",
    recenter: "Hercentreer",
    emergency: "Meer opties",
    giveUp: "Snelste route nemen",
    arrival: "aankomst",
    sim: "Simulatie",
    then: "Daarna",
    limit: "Max",
    gpsWaiting: "Wachten op GPS…",
  },
  speech: {
    start: (n) =>
      n
        ? `Je ViaVia begint. ${n === 1 ? "Eén mooie stop" : `${n} mooie stops`} onderweg. Geniet ervan.`
        : "Navigatie gestart.",
    reroute: "Je week af van de ViaVia. Ik zoek een nieuwe weg.",
    stopReached: (name) => `Tussenstop bereikt: ${name}. Neem het in je op.`,
    arrive: "Je bent op je bestemming. Via via, maar je bent er.",
    prankArrive: (name) => `Overigens: ${name}. Dat was eigen schuld.`,
    penalty:
      "Eerder op deze rit reed je harder dan mocht. Daarom heb ik een extra omweg toegevoegd. Rustig aan, we hebben toch geen haast.",
    penaltyBanner: "Je reed eerder te hard. Daar hoort een extra omweg bij.",
    giveUp: "Prima, we nemen de snelste route.",
    inDistance: (d, instr) => `Over ${d}, ${instr.charAt(0).toLowerCase()}${instr.slice(1)}`,
  },
  notes: {
    overpassDown: "De kaartdata reageerde even niet, dus we kozen zelf een binnendoorweg.",
    nothingFound: "Geen pont, uitzicht of rare straat in de buurt. Je krijgt een rustige binnendoorweg.",
    noFerry: "Geen autopont binnen redelijke omrijafstand. Je zult het met droog land moeten doen.",
    excludeIgnored: "De routeserver weigerde sommige wegen te vermijden. Hij is ook maar een server.",
    notWorseEnough: "Meer avontuur zat er hier niet in. De wegen zijn hier wel erg efficiënt.",
    tagsMissing: "Geen drempels of smalle wegen gevonden in de kaartdata. Je krijgt een extra lus als troost.",
  },
  traffic: {
    kinds: {
      jam: "File",
      slow: "Langzaam verkeer",
      accident: "Ongeval",
      closure: "Afsluiting",
      roadworks: "Werk in uitvoering",
      hazard: "Let op",
    },
    what: (k, road) => {
      const label = { jam: "File", slow: "Langzaam verkeer", accident: "Ongeval", closure: "Afsluiting", roadworks: "Werk in uitvoering", hazard: "Let op" }[k];
      return road ? `${label} op de ${road}` : label;
    },
    jamDelay: (d) => `+${d} file`,
    faster: (time) => `Vandaag ${time} sneller dan de normale route. Die staat vast.`,
    onNormal: "Op de normale route",
    onVia: "Ook op je ViaVia",
    clearVia: "Je ViaVia is filevrij.",
    source: "Verkeersinfo: NDW",
    ahead: (k, road, dist, min) => {
      const label = { jam: "File", slow: "Langzaam verkeer", accident: "Ongeval", closure: "Afsluiting", roadworks: "Werk in uitvoering", hazard: "Let op" }[k];
      const where = road ? ` op de ${road}` : "";
      const extra = min >= 1 ? ` Reken op zo'n ${min} ${min === 1 ? "minuut" : "minuten"} extra.` : "";
      return `${label}${where} over ${dist}.${extra}`;
    },
    banner: (k, dist, delay) => {
      const label = { jam: "File", slow: "Langzaam verkeer", accident: "Ongeval", closure: "Afsluiting", roadworks: "Werk in uitvoering", hazard: "Let op" }[k];
      return delay ? `${label} over ${dist} · +${delay}` : `${label} over ${dist}`;
    },
  },
  attribution: [
    "Kaart © OpenFreeMap · CARTO · Data © OpenStreetMap-bijdragers · Routes via OSRM",
    "Rij veilig en houd je aan de verkeersregels, ook op een ViaVia.",
  ],
  more: {
    then: (instr) => `, en daarna meteen ${instr}`,
    follow: (road, d) => (road ? `Volg ${road} voor ${d}.` : `Rij ${d} rechtdoor.`),
    gpsSearching: "GPS zoeken…",
    gpsWeak: "GPS-signaal zwak",
    overview: "Overzicht",
    sights: "Onderweg",
    sightsSub: (n) => `${n} ${n === 1 ? "ding" : "dingen"} waar je langs rijdt zonder te stoppen. Kijk vooral even.`,
    lanes: "Rijstroken",
    bgTitle: "ViaVia navigeert",
    bgMessage: "Je locatie wordt gebruikt om je langs je ViaVia te begeleiden.",
    theme: "Thema",
    themeAuto: "Auto",
    themeLight: "Licht",
    themeDark: "Donker",
    badges: "Badges",
    badgesNew: "Nieuwe badge",
    badgesCount: (n, total) => `${n} van ${total} verdiend`,
    offline: "Geen internet. Zelfs omrijden lukt zo niet.",
    openSettings: "Open instellingen",
    report: {
      title: "Ritrapport",
      share: "Deel je rit",
      shareText: (extra) => `Ik nam een ViaVia: ${extra} langer, maar een stuk leuker.`,
      driven: "Gereden",
      extra: "Langer dan normaal",
      roundabouts: "Rotondes",
      ferries: "Ponten",
      reroutes: "Keer afgeweken",
      penalty: "Strafomweg",
      gaveUp: "Opgegeven",
      yes: "Ja",
      no: "Nee",
    },
    badge: {
      firstRide: { title: "Eerste ViaVia", desc: "Je eerste ViaVia uitgereden." },
      tenRides: { title: "Vaste klant", desc: "Tien ritten. Je weet wat je doet. Of juist niet." },
      ferry: { title: "Zeebenen", desc: "Een pont genomen die niet nodig was." },
      roundabouts50: { title: "Duizelig", desc: "Vijftig rotondes in totaal." },
      hourLost: { title: "Uur genoten", desc: "Samen een uur extra onderweg geweest. Goed besteed." },
      hardcore: { title: "Hardcore overleefd", desc: "Een Hardcore-rit uitgereden zonder op te geven." },
      penalty: { title: "Betrapt", desc: "Een strafomweg gekregen voor te hard rijden." },
      prank: { title: "Eigen schuld", desc: "Ingetrapt in de flauwe streek." },
      quitter: { title: "Toch de snelle", desc: "Halverwege de snelste route gekozen. Mag best." },
      nightOwl: { title: "Nachtbraker", desc: "Een rit uitgereden in het donker." },
    },
  },
};

const en: Messages = {
  search: {
    start: "Starting point",
    end: "Where to?",
    startLabel: "Starting point",
    endLabel: "Destination",
    clear: "Clear",
    locate: "Use my current location",
    options: "Options",
    swap: "Swap",
    failed: "Search is having a moment. Try again shortly.",
    none: "Nothing found. Try a town or street name.",
  },
  sheet: {
    idleTitle: "Find a more interesting way",
    idleSub: "ViaVia finds a more interesting way: back roads, viewpoints, ferries and odd street names.",
    readySub: "How adventurous should it be?",
    cta: "Give me a ViaVia",
    difficulty: "How adventurous?",
    prefs: "Preferences",
    active: (n) => `${n} active`,
    stages: {
      fastest: "Checking the regular route first…",
      pois: "Looking for ferries, viewpoints and back roads…",
      worst: "Putting your ViaVia together…",
    },
    errorTitle: "Couldn't find a ViaVia here just now.",
    retry: "Try again",
    startNav: "Start ViaVia",
    emergency: "Open in",
    google: "Google Maps",
    apple: "Apple Maps",
    fastest: "Regular route",
    headline: (normal, now, ferries, rb) =>
      [
        `Usually ${normal}`,
        `Now ${now}`,
        [ferries ? `${ferries} ${ferries === 1 ? "ferry" : "ferries"}` : "", `${rb} ${rb === 1 ? "roundabout" : "roundabouts"}`]
          .filter(Boolean)
          .join(", "),
      ].join(" · "),
    subline: (extra, pct, dist, fastDist) => `+${extra} (+${pct}%) · ${dist} instead of ${fastDist}`,
    stopsUpTo: (n) => `Up to ${n} interesting ${n === 1 ? "stop" : "stops"} along the way, all reachable by car.`,
  },
  difficulty: {
    normal: { label: "Just fast", sub: "Fastest route" },
    easy: { label: "Easy", sub: "Scenic detour" },
    medium: { label: "Medium", sub: "More back roads" },
    hard: { label: "Hard", sub: "Narrow, round, odd" },
    hardcore: { label: "Hardcore", sub: "See everything" , tagline: "Maximum discovery. With a few surprises along the way." },
  },
  via: {
    headline: (time) => `ViaVia · ${time}`,
    vsNormal: (extra, dist) => `+${extra} vs the regular route · ${dist}`,
    orNormal: (time) => `Or the regular route · ${time}`,
    normalSelected: "Regular route",
    highlights: "What you'll see",
    stops: "Your stops",
    noHighlights: "A quiet back road, no fuss.",
    scenicShare: (pct) => `${pct}% along water and greenery`,
    count: (kind, n) => {
      const w: Record<StopKind, [string, string]> = {
        ferry: ["ferry", "ferries"],
        view: ["viewpoint", "viewpoints"],
        water: ["waterside stretch", "waterside stretches"],
        nature: ["nature area", "nature areas"],
        scenic: ["scenic road", "scenic roads"],
        roundabout: ["roundabout", "roundabouts"],
        street: ["odd street name", "odd street names"],
        narrow: ["narrow road", "narrow roads"],
        bumps: ["speed bump stretch", "speed bump stretches"],
        detour: ["back road", "back roads"],
        loop: ["extra loop", "extra loops"],
        prank: ["surprise", "surprises"],
        penalty: ["penalty detour", "penalty detours"],
      };
      return `${n} ${w[kind][n === 1 ? 0 : 1]}`;
    },
    share: "Share this ViaVia",
    shareTitle: "My ViaVia",
    shareText: (from, to, hl, time, normal, link) =>
      `My ViaVia from ${from} to ${to}: ${hl}. ${time} (usually ${normal}). Drive it yourself: ${link}`,
    switchFastest: "Switch to fastest route",
    openIn: "Open in",
    level: "Level",
    seen: "Along the way",
    seenCount: (n) => `${n} ${n === 1 ? "discovery" : "discoveries"}`,
    tryIt: "Drive it yourself at",
  },
  mapStyle: {
    title: "Map style",
    sub: "How would you like to see the world?",
    open: "Map style",
    themes: {
      standard: { label: "Standard", sub: "Paper and asphalt" },
      explore: { label: "Explore", sub: "Only where you drove" },
      candy: { label: "Candyland", sub: "Sprinkles and candy canes" },
      lego: { label: "Legoland", sub: "Studs and bricks" },
      zombie: { label: "Zombieland", sub: "After the apocalypse" },
      space: { label: "Space", sub: "Stars and neon" },
    },
    vehicle: "Vehicle",
    vehicleAuto: "Match theme",
    vehicles: { arrow: "Arrow", rover: "Jeep", candy: "Candy kart", lego: "Lego car", zombie: "Zombie car", spaceship: "Spaceship" },
    exploreKm: (km) => `${km} explored`,
    exploreClear: "Clear explored map",
    exploreEmpty: "It's all fog. Drive a route to reveal the map.",
  },
  mode: {
    worst: "Deliberately wrong",
    fast: "Just fast",
    fastCta: "Plan the fastest route",
    fastIdleTitle: "Where to?",
    fastIdleSub: "The fastest route. No detours, no jokes.",
    fastHeadline: (time, dist) => `Fastest route · ${time} · ${dist}`,
    fastSub: "No stops. Boring, but quick.",
    reroute: "Recalculating.",
    arrive: "You have arrived at your destination.",
    arrivedTitle: "You've arrived.",
  },
  kinds: {
    ferry: "Ferry",
    view: "Viewpoint",
    water: "Water",
    nature: "Nature",
    scenic: "Scenic road",
    roundabout: "Roundabouts",
    street: "Street name",
    narrow: "Narrow road",
    bumps: "Speed bumps",
    detour: "Detour",
    loop: "Extra loop",
    prank: "Your own fault",
    penalty: "Penalty",
  },
  hiddenStop: { name: "Your own fault", reason: "Why? You'll find out when you arrive." },
  fab: { shuffle: "Reshuffle route", dark: "Dark mode", light: "Light mode", center: "Center" },
  toast: {
    geoUnsupported: "Your browser doesn't know where you are. Neither do we.",
    geoDenied: "No access to your location. Fair enough.",
    geoFailed: "Couldn't find your location. Type your starting point instead.",
    noSpeedData: "No speed limits known on this route, so the speeding test won't trigger here.",
    wakeLock: "Your screen may turn off. Consider disabling auto-lock for now.",
  },
  options: {
    title: "Preferences",
    sub: "What would you like to see along the way?",
    route: "Route",
    app: "App",
    testing: "Testing",
    language: "Language",
    units: "Units",
    done: "Done",
    close: "Close",
    items: {
      avoidMotorways: { title: "Avoid highways", sub: "Back roads and small towns. Lots of small towns." },
      avoidTolls: { title: "Avoid tolls", sub: "Taking the long way is free, at least." },
      ferries: { title: "Find ferries", sub: "A nearby car ferry as a mandatory stop." },
      views: { title: "Viewpoints & scenery", sub: "Lookouts and water, via a detour." },
      roundabouts: { title: "Roundabouts & odd street names", sub: "A deliberate loop past strange names and circles." },
    },
    simulate: { title: "Simulate drive", sub: "For couch testing. The arrow drives the route at speed." },
  },
  nav: {
    rerouting: "Recalculating…",
    arrivedTitle: "You've arrived.",
    arrivedSub: "The long way round, but you made it. Hopefully it was worth it.",
    prankReveal: "Your own fault",
    back: "Back to overview",
    stop: "Stop",
    mute: "Mute",
    unmute: "Unmute",
    recenter: "Re-center",
    emergency: "More options",
    giveUp: "Switch to fastest route",
    arrival: "arrival",
    sim: "Simulation",
    then: "Then",
    limit: "Limit",
    gpsWaiting: "Waiting for GPS…",
  },
  speech: {
    start: (n) =>
      n
        ? `Your ViaVia starts now. ${n === 1 ? "One nice stop" : `${n} nice stops`} along the way. Enjoy.`
        : "Navigation started.",
    reroute: "You've left the ViaVia. Finding a new way.",
    stopReached: (name) => `Stop reached: ${name}. Take it all in.`,
    arrive: "You have arrived. The long way round, but you're here.",
    prankArrive: (name) => `By the way: ${name}. That one was your own fault.`,
    penalty:
      "Earlier on this drive you were over the speed limit. So I've added a small detour. No rush. There never was.",
    penaltyBanner: "You were speeding earlier. That comes with a detour.",
    giveUp: "Fine, fastest route it is.",
    inDistance: (d, instr) => `In ${d}, ${instr.charAt(0).toLowerCase()}${instr.slice(1)}`,
  },
  notes: {
    overpassDown: "The map data didn't respond, so we picked a back road ourselves.",
    nothingFound: "No ferries, viewpoints or odd streets nearby. You get a quiet back road instead.",
    noFerry: "No car ferry within a reasonable detour. You'll have to make do with dry land.",
    excludeIgnored: "The routing server declined to avoid some roads. It's only a server.",
    notWorseEnough: "That's all the adventure this area had. The roads here are very efficient.",
    tagsMissing: "No speed bumps or narrow roads in the map data here. Have an extra loop instead.",
  },
  traffic: {
    kinds: {
      jam: "Traffic jam",
      slow: "Slow traffic",
      accident: "Accident",
      closure: "Road closed",
      roadworks: "Roadworks",
      hazard: "Hazard",
    },
    what: (k, road) => {
      const label = { jam: "Traffic jam", slow: "Slow traffic", accident: "Accident", closure: "Road closed", roadworks: "Roadworks", hazard: "Hazard" }[k];
      return road ? `${label} on the ${road}` : label;
    },
    jamDelay: (d) => `+${d} traffic`,
    faster: (time) => `${time} faster than the regular route today. That one's jammed.`,
    onNormal: "On the regular route",
    onVia: "Also on your ViaVia",
    clearVia: "Your ViaVia is jam-free.",
    source: "Traffic info: NDW",
    ahead: (k, road, dist, min) => {
      const label = { jam: "Traffic jam", slow: "Slow traffic", accident: "Accident", closure: "Road closed", roadworks: "Roadworks", hazard: "Hazard" }[k];
      const where = road ? ` on the ${road}` : "";
      const extra = min >= 1 ? ` Expect about ${min} ${min === 1 ? "minute" : "minutes"} extra.` : "";
      return `${label}${where} in ${dist}.${extra}`;
    },
    banner: (k, dist, delay) => {
      const label = { jam: "Traffic jam", slow: "Slow traffic", accident: "Accident", closure: "Road closed", roadworks: "Roadworks", hazard: "Hazard" }[k];
      return delay ? `${label} in ${dist} · +${delay}` : `${label} in ${dist}`;
    },
  },
  attribution: [
    "Map © OpenFreeMap · CARTO · Data © OpenStreetMap contributors · Routing by OSRM",
    "Drive safely and obey traffic laws, on a ViaVia too.",
  ],
  more: {
    then: (instr) => `, then immediately ${instr}`,
    follow: (road, d) => (road ? `Follow ${road} for ${d}.` : `Continue straight for ${d}.`),
    gpsSearching: "Finding GPS…",
    gpsWeak: "Weak GPS signal",
    overview: "Overview",
    sights: "On the way",
    sightsSub: (n) => `${n} ${n === 1 ? "thing" : "things"} you'll drive past without stopping. Do look.`,
    lanes: "Lanes",
    bgTitle: "ViaVia is navigating",
    bgMessage: "Your location is used to guide you along your ViaVia.",
    theme: "Theme",
    themeAuto: "Auto",
    themeLight: "Light",
    themeDark: "Dark",
    badges: "Badges",
    badgesNew: "New badge",
    badgesCount: (n, total) => `${n} of ${total} earned`,
    offline: "No connection. Even detours need the internet.",
    openSettings: "Open settings",
    report: {
      title: "Trip report",
      share: "Share your drive",
      shareText: (extra) => `I took a ViaVia: ${extra} longer, and a lot more fun.`,
      driven: "Driven",
      extra: "Longer than usual",
      roundabouts: "Roundabouts",
      ferries: "Ferries",
      reroutes: "Times off-route",
      penalty: "Penalty detour",
      gaveUp: "Gave up",
      yes: "Yes",
      no: "No",
    },
    badge: {
      firstRide: { title: "First ViaVia", desc: "Finished your first ViaVia." },
      tenRides: { title: "Regular", desc: "Ten drives. You know what you're doing. Or don't." },
      ferry: { title: "Sea legs", desc: "Took a ferry that wasn't necessary." },
      roundabouts50: { title: "Dizzy", desc: "Fifty roundabouts in total." },
      hourLost: { title: "Hour enjoyed", desc: "An extra hour on the road, all drives combined. Well spent." },
      hardcore: { title: "Survived Hardcore", desc: "Finished a Hardcore drive without giving up." },
      penalty: { title: "Caught", desc: "Earned a penalty detour for speeding." },
      prank: { title: "Your own fault", desc: "Fell for the pointless stop." },
      quitter: { title: "Fast after all", desc: "Switched to the fastest route halfway. That's fine." },
      nightOwl: { title: "Night owl", desc: "Finished a drive in the dark." },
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
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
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
