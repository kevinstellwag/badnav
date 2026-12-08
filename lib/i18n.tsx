"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { regionConfig, regionFromLanguage } from "./region";
import type { BadgeId, Difficulty, Locale, StopKind, Units } from "./types";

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
    end: "Waar moet je eigenlijk heen?",
    startLabel: "Startpunt",
    endLabel: "Bestemming",
    clear: "Wissen",
    locate: "Gebruik mijn huidige locatie",
    options: "Opties",
    swap: "Omdraaien",
    failed: "Zoeken hapert even. Probeer het zo nog eens.",
    none: "Niks gevonden. Ook niet heel erg slecht.",
  },
  sheet: {
    idleTitle: "Waar wil je níet snel heen?",
    idleSub: "Vul een startpunt en bestemming in. Wij doen de rest, verkeerd.",
    readySub: "Kies hoe erg het mag worden.",
    cta: "Verpest mijn route",
    difficulty: "Moeilijkheidsgraad",
    prefs: "Voorkeuren",
    active: (n) => `${n} actief`,
    stages: {
      fastest: "Eerst even kijken hoe het wél moet…",
      pois: "Ponten, uitzichten en drempels zoeken…",
      worst: "De omweg zorgvuldig verslechteren…",
    },
    errorTitle: "Dat ging zelfs voor ons te ver.",
    retry: "Nog een keer proberen",
    startNav: "Start navigatie",
    emergency: "Nooduitgang",
    google: "Google Maps",
    apple: "Apple Maps",
    fastest: "Snelste route",
    headline: (normal, now, ferries, rb) =>
      [
        `Normaal ${normal}`,
        `Nu ${now}`,
        [ferries ? `${ferries} ${ferries === 1 ? "pont" : "ponten"}` : "", `${rb} ${rb === 1 ? "rotonde" : "rotondes"}`]
          .filter(Boolean)
          .join(", "),
      ].join(" · "),
    subline: (extra, pct, dist, fastDist) => `+${extra} (+${pct}%) · ${dist} in plaats van ${fastDist}`,
    stopsUpTo: (n) => `Tot ${n} absurde ${n === 1 ? "tussenstop" : "tussenstops"}, altijd met de auto bereikbaar.`,
  },
  difficulty: {
    easy: { label: "Easy", sub: "+15–25%" },
    medium: { label: "Medium", sub: "+35–55%" },
    hard: { label: "Hard", sub: "+60–85%" },
    hardcore: { label: "Hardcore", sub: "+85%+", tagline: "Je hebt dit zelf aangezet. Niet huilen." },
  },
  kinds: {
    ferry: "Pont",
    view: "Uitzicht",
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
    sub: "Wat mag er wel en niet mee op deze dwaaltocht?",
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
    arrivedTitle: "Je bent er. Eindelijk.",
    arrivedSub: "Dat had sneller gekund. Dat was ook niet de bedoeling.",
    prankReveal: "Eigen schuld",
    back: "Terug naar overzicht",
    stop: "Stop",
    mute: "Geluid uit",
    unmute: "Geluid aan",
    recenter: "Hercentreer",
    emergency: "Nooduitgang",
    giveUp: "Snelste route (opgeven)",
    arrival: "aankomst",
    sim: "Simulatie",
    then: "Daarna",
    limit: "Max",
    gpsWaiting: "Wachten op GPS…",
  },
  speech: {
    start: (n) =>
      n
        ? `Navigatie gestart. ${n === 1 ? "Eén tussenstop" : `${n} tussenstops`} die niemand nodig heeft. Daar gaan we.`
        : "Navigatie gestart. Daar gaan we.",
    reroute: "Je week af van de route. Knap, op deze route. Ik reken opnieuw.",
    stopReached: (name) => `Tussenstop bereikt: ${name}. Neem het in je op.`,
    arrive: "Je hebt je bestemming bereikt. Uiteindelijk.",
    prankArrive: (name) => `Overigens: ${name}. Dat was eigen schuld.`,
    penalty:
      "Eerder op deze rit reed je harder dan mocht. Daarom heb ik een extra omweg toegevoegd. Rustig aan, we hebben toch geen haast.",
    penaltyBanner: "Je reed eerder te hard. Daar hoort een extra omweg bij.",
    giveUp: "Prima. De snelste route. Ik zeg verder niks.",
    inDistance: (d, instr) => `Over ${d}, ${instr.charAt(0).toLowerCase()}${instr.slice(1)}`,
  },
  notes: {
    overpassDown: "Overpass gaf niet thuis, dus we hebben zelf een omweg via binnenwegen verzonnen. Met liefde.",
    nothingFound: "Geen pont, uitzicht of rare straat te bekennen. We rijden gewoon even de verkeerde kant op.",
    noFerry: "Geen autopont binnen redelijke omrijafstand. Je zult het met droog land moeten doen.",
    excludeIgnored: "De routeserver weigerde sommige wegen te vermijden. Hij is ook maar een server.",
    notWorseEnough: "Erger kregen we het niet. De wegen zijn hier helaas goed op orde.",
    tagsMissing: "Geen drempels of smalle wegen gevonden in de kaartdata. Je krijgt een extra lus als troost.",
  },
  attribution: [
    "Kaart © OpenFreeMap · CARTO · Data © OpenStreetMap-bijdragers · Routes via OSRM",
    "Parodie. Rijd veilig en houd je aan de regels, ook als de route nergens op slaat.",
  ],
  more: {
    then: (instr) => `, en daarna meteen ${instr}`,
    follow: (road, d) => (road ? `Volg ${road} voor ${d}.` : `Rij ${d} rechtdoor.`),
    gpsSearching: "GPS zoeken…",
    gpsWeak: "GPS-signaal zwak",
    overview: "Overzicht",
    lanes: "Rijstroken",
    bgTitle: "De Slechtste Route navigeert",
    bgMessage: "Je locatie wordt gebruikt om je zo omslachtig mogelijk te begeleiden.",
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
      share: "Deel je spijt",
      shareText: (extra) => `Ik reed ${extra} om met De Slechtste Route. Met opzet.`,
      driven: "Gereden",
      extra: "Extra t.o.v. snelste",
      roundabouts: "Rotondes",
      ferries: "Ponten",
      reroutes: "Keer afgeweken",
      penalty: "Strafomweg",
      gaveUp: "Opgegeven",
      yes: "Ja",
      no: "Nee",
    },
    badge: {
      firstRide: { title: "Eerste spijt", desc: "Je eerste rit uitgereden." },
      tenRides: { title: "Vaste klant", desc: "Tien ritten. Je weet wat je doet. Of juist niet." },
      ferry: { title: "Zeebenen", desc: "Een pont genomen die niet nodig was." },
      roundabouts50: { title: "Duizelig", desc: "Vijftig rotondes in totaal." },
      hourLost: { title: "Uur kwijt", desc: "Samen een uur langer gereden dan nodig." },
      hardcore: { title: "Hardcore overleefd", desc: "Een Hardcore-rit uitgereden zonder op te geven." },
      penalty: { title: "Betrapt", desc: "Een strafomweg gekregen voor te hard rijden." },
      prank: { title: "Eigen schuld", desc: "Ingetrapt in de flauwe streek." },
      quitter: { title: "Opgever", desc: "Toch de snelste route gekozen. We zeggen niks." },
      nightOwl: { title: "Nachtbraker", desc: "Een rit uitgereden in het donker." },
    },
  },
};

const en: Messages = {
  search: {
    start: "Starting point",
    end: "Where are you actually going?",
    startLabel: "Starting point",
    endLabel: "Destination",
    clear: "Clear",
    locate: "Use my current location",
    options: "Options",
    swap: "Swap",
    failed: "Search is having a moment. Try again shortly.",
    none: "Nothing found. Not even something bad.",
  },
  sheet: {
    idleTitle: "Where would you like to not get to quickly?",
    idleSub: "Enter a start and a destination. We'll handle the rest, incorrectly.",
    readySub: "Choose how bad it's allowed to get.",
    cta: "Ruin my route",
    difficulty: "Difficulty",
    prefs: "Preferences",
    active: (n) => `${n} active`,
    stages: {
      fastest: "Checking how it's supposed to be done…",
      pois: "Looking for ferries, viewpoints and speed bumps…",
      worst: "Carefully making the detour worse…",
    },
    errorTitle: "That was too much, even for us.",
    retry: "Try again",
    startNav: "Start navigation",
    emergency: "Emergency exit",
    google: "Google Maps",
    apple: "Apple Maps",
    fastest: "Fastest route",
    headline: (normal, now, ferries, rb) =>
      [
        `Usually ${normal}`,
        `Now ${now}`,
        [ferries ? `${ferries} ${ferries === 1 ? "ferry" : "ferries"}` : "", `${rb} ${rb === 1 ? "roundabout" : "roundabouts"}`]
          .filter(Boolean)
          .join(", "),
      ].join(" · "),
    subline: (extra, pct, dist, fastDist) => `+${extra} (+${pct}%) · ${dist} instead of ${fastDist}`,
    stopsUpTo: (n) => `Up to ${n} unnecessary ${n === 1 ? "stop" : "stops"}, all reachable by car.`,
  },
  difficulty: {
    easy: { label: "Easy", sub: "+15–25%" },
    medium: { label: "Medium", sub: "+35–55%" },
    hard: { label: "Hard", sub: "+60–85%" },
    hardcore: { label: "Hardcore", sub: "+85%+", tagline: "You turned this on yourself. No crying." },
  },
  kinds: {
    ferry: "Ferry",
    view: "Viewpoint",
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
    sub: "What's allowed on this pointless journey?",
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
    arrivedTitle: "You've arrived. Eventually.",
    arrivedSub: "That could have been faster. That was never the point.",
    prankReveal: "Your own fault",
    back: "Back to overview",
    stop: "Stop",
    mute: "Mute",
    unmute: "Unmute",
    recenter: "Re-center",
    emergency: "Emergency exit",
    giveUp: "Fastest route (give up)",
    arrival: "arrival",
    sim: "Simulation",
    then: "Then",
    limit: "Limit",
    gpsWaiting: "Waiting for GPS…",
  },
  speech: {
    start: (n) =>
      n
        ? `Navigation started. ${n === 1 ? "One stop" : `${n} stops`} nobody asked for. Off we go.`
        : "Navigation started. Off we go.",
    reroute: "You've left the route. Impressive, given the route. Recalculating.",
    stopReached: (name) => `Stop reached: ${name}. Take it all in.`,
    arrive: "You have arrived at your destination. Eventually.",
    prankArrive: (name) => `By the way: ${name}. That one was your own fault.`,
    penalty:
      "Earlier on this drive you were over the speed limit. So I've added a small detour. No rush. There never was.",
    penaltyBanner: "You were speeding earlier. That comes with a detour.",
    giveUp: "Fine. The fastest route. I won't say anything.",
    inDistance: (d, instr) => `In ${d}, ${instr.charAt(0).toLowerCase()}${instr.slice(1)}`,
  },
  notes: {
    overpassDown: "The map data server didn't answer, so we improvised a detour on back roads ourselves.",
    nothingFound: "No ferries, viewpoints or odd streets around. We'll just head the wrong way for a bit.",
    noFerry: "No car ferry within a reasonable detour. You'll have to make do with dry land.",
    excludeIgnored: "The routing server declined to avoid some roads. It's only a server.",
    notWorseEnough: "We couldn't make it any worse. The roads here are annoyingly well planned.",
    tagsMissing: "No speed bumps or narrow roads in the map data here. Have an extra loop instead.",
  },
  attribution: [
    "Map © OpenFreeMap · CARTO · Data © OpenStreetMap contributors · Routing by OSRM",
    "Parody. Drive safely and obey traffic laws, even when the route makes no sense.",
  ],
  more: {
    then: (instr) => `, then immediately ${instr}`,
    follow: (road, d) => (road ? `Follow ${road} for ${d}.` : `Continue straight for ${d}.`),
    gpsSearching: "Finding GPS…",
    gpsWeak: "Weak GPS signal",
    overview: "Overview",
    lanes: "Lanes",
    bgTitle: "The Worst Route is navigating",
    bgMessage: "Your location is being used to guide you as inefficiently as possible.",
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
      share: "Share your regret",
      shareText: (extra) => `I took a ${extra} detour with The Worst Route. On purpose.`,
      driven: "Driven",
      extra: "Extra vs fastest",
      roundabouts: "Roundabouts",
      ferries: "Ferries",
      reroutes: "Times off-route",
      penalty: "Penalty detour",
      gaveUp: "Gave up",
      yes: "Yes",
      no: "No",
    },
    badge: {
      firstRide: { title: "First regret", desc: "Finished your first drive." },
      tenRides: { title: "Regular", desc: "Ten drives. You know what you're doing. Or don't." },
      ferry: { title: "Sea legs", desc: "Took a ferry that wasn't necessary." },
      roundabouts50: { title: "Dizzy", desc: "Fifty roundabouts in total." },
      hourLost: { title: "Hour lost", desc: "An hour longer than needed, all drives combined." },
      hardcore: { title: "Survived Hardcore", desc: "Finished a Hardcore drive without giving up." },
      penalty: { title: "Caught", desc: "Earned a penalty detour for speeding." },
      prank: { title: "Your own fault", desc: "Fell for the pointless stop." },
      quitter: { title: "Quitter", desc: "Chose the fastest route after all. We won't mention it." },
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
