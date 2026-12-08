import type { Locale, StopKind } from "./types";

type Reason = (name: string) => string;

/**
 * Redenen per soort tussenstop. Het Engels is geen vertaling maar een eigen,
 * drogere variant: geen Nederlandse woordgrappen.
 */
const REASONS: Record<Locale, Record<StopKind, Reason[]>> = {
  nl: {
    ferry: [
      () => "Niets zegt ‘ik heb haast’ zoals wachten op een boot die om het kwartier vaart.",
      () => "Een brug was sneller geweest. Daarom dus niet.",
      () => "Even uitstappen, uitwaaien en vaststellen dat je te laat bent.",
      () => "Nederlands enige vorm van cruise die je per ongeluk boekt.",
    ],
    water: [
      (n) => `Langs ${n}. Water maakt elke rit beter, dat is gewoon wetenschap.`,
      () => "Een stuk langs het water. Raampje open mag.",
      (n) => `${n}. Er zijn slechtere uitzichten tijdens het rijden.`,
    ],
    nature: [
      (n) => `Door ${n}. Bomen, rust en geen enkel bedrijventerrein.`,
      () => "Een stuk door het groen. Je hoeft er niets voor te doen, alleen kijken.",
      (n) => `${n}: de reden dat je niet over de snelweg ging.`,
    ],
    scenic: [
      (n) => `${n} staat in de kaartdata als mooie weg. Wij geloven ze.`,
      () => "Officieel een mooie weg. Rij hem dan ook rustig.",
      () => "Iemand vond deze weg zo mooi dat hij het in OpenStreetMap heeft gezet.",
    ],
    view: [
      () => "Je kijkt de hele dag al naar een scherm. Kijk nu even naar een weiland.",
      (n) => `${n}. Iemand heeft hier ooit een bankje neergezet. Dat moet je respecteren.`,
      () => "Het uitzicht is gratis. De vertraging ook, in zekere zin.",
      () => "Mooi plekje. Niemand vroeg erom, maar toch.",
    ],
    roundabout: [
      () => "Nederland heeft er duizenden. Zonde om er maar één te nemen.",
      () => "Eén keer rond is beleid. Twee keer rond is karakter.",
      () => "Een rotonde is gewoon een kruispunt dat niet kan kiezen.",
    ],
    street: [
      (n) => `Je kunt nooit zeggen dat je door de ${n} bent gereden als je het niet doet.`,
      (n) => `${n}. Iemand bij de gemeente had die dag een goede bui.`,
      (n) => `Rijd langzaam door de ${n}. Neem het in je op.`,
    ],
    narrow: [
      () => "Smal, maar openbaar. Tegenliggers zijn een verrassing.",
      () => "Een weg waar je elkaar groet omdat het niet anders kan.",
      () => "Breed genoeg voor één auto en veel twijfel.",
    ],
    bumps: [
      (n) => `${n}. Goed voor je geduld, slecht voor je koffie.`,
      () => "Drempels: de gemeente vraagt je vriendelijk om rustig aan te doen. Herhaaldelijk.",
      () => "Je schokdempers hadden het te makkelijk.",
    ],
    detour: [
      () => "Hier is niets. Dat is precies het punt.",
      () => "Een willekeurige binnenweg, met zorg uitgekozen door niemand.",
      () => "Lintbebouwing, een tractor, misschien een kerktoren. Geniet ervan.",
      () => "Geen bezienswaardigheid, wel een mooie binnendoorweg.",
    ],
    loop: [
      () => "Een extra lus, omdat de kaartdata hier geen drempels kent. Wij wel.",
      () => "Rondje om de kerk. Of om iets anders. Dat zie je wel.",
    ],
    prank: [
      () => "Een parkeerplaats. Je parkeert niet. Je rijdt erin en weer eruit. Dat was het.",
      () => "Een ruime keerlus zonder enig doel. Hardcore stond aan. Dit is wat dat betekent.",
    ],
    penalty: [
      () => "Straf voor eerder te hard rijden. Rustig aan, er is toch geen haast.",
      () => "Je reed te hard. Deze omweg is je verdiende loon.",
    ],
  },
  en: {
    ferry: [
      () => "Nothing says ‘in a hurry’ like waiting for a boat that leaves every fifteen minutes.",
      () => "A bridge would have been faster. Which is exactly why we didn't.",
      () => "A brief, unscheduled cruise. You're welcome.",
    ],
    water: [
      (n) => `Along ${n}. Water improves any drive. That's just science.`,
      () => "A stretch by the water. Window down is allowed.",
      (n) => `${n}. There are worse views from a driver's seat.`,
    ],
    nature: [
      (n) => `Through ${n}. Trees, quiet, and not a single business park.`,
      () => "A stretch through the green. No effort required, just look.",
      (n) => `${n}: the reason you didn't take the motorway.`,
    ],
    scenic: [
      (n) => `${n} is tagged as a scenic road in the map data. We believe them.`,
      () => "Officially a scenic road. So take it easy.",
      () => "Someone liked this road enough to mark it scenic in OpenStreetMap.",
    ],
    view: [
      () => "You've been staring at a screen all day. Stare at a field for a change.",
      (n) => `${n}. Someone once put a bench here. Respect that.`,
      () => "The view is free. The delay is also free, in a sense.",
    ],
    roundabout: [
      () => "One lap is a decision. Two laps is a personality.",
      () => "A roundabout is just an intersection that couldn't commit.",
      () => "Plenty of them here. It would be rude to only use one.",
    ],
    street: [
      (n) => `You can't say you've driven down ${n} unless you actually do.`,
      (n) => `${n}. Someone in the planning office was having a good day.`,
      (n) => `Take ${n} slowly. It deserves your attention.`,
    ],
    narrow: [
      () => "Narrow, but public. Oncoming traffic is a surprise feature.",
      () => "A road where you wave at people because there's no other option.",
      () => "Wide enough for one car and a fair amount of doubt.",
    ],
    bumps: [
      (n) => `${n}. Good for your patience. Bad for your coffee.`,
      () => "Speed bumps: the town politely asking you to slow down. Repeatedly.",
      () => "Your suspension was having it too easy.",
    ],
    detour: [
      () => "There's nothing here. That's the point.",
      () => "A random back road, carefully selected by no one.",
      () => "No landmark here, just a pleasant back road.",
    ],
    loop: [
      () => "An extra loop, because the map data here has no speed bumps. We improvised.",
      () => "A lap around the block. Which block? You'll see.",
    ],
    prank: [
      () => "A parking lot. You won't park. You'll drive in and drive out. That was it.",
      () => "A generous turnaround with no purpose whatsoever. You enabled Hardcore. This is what that means.",
    ],
    penalty: [
      () => "Penalty detour for speeding earlier. There was never any rush.",
      () => "You were over the limit. This detour is the consequence.",
    ],
  },
};

export function reasonFor(kind: StopKind, name: string, locale: Locale, rnd: () => number = Math.random): string {
  const list = REASONS[locale][kind];
  return list[Math.floor(rnd() * list.length)](name);
}

const DETOUR_NAMES: Record<Locale, string[]> = {
  nl: ["Binnenweg zonder reden", "Omweg met dorpskern", "Polderweg nergens heen", "Lus langs de kerktoren", "Achterafweggetje", "Kronkelstuk"],
  en: ["Back road, no reason", "Detour through town", "Road to nowhere in particular", "Loop past the church", "Scenic-ish shortcut", "The long way"],
};

const LOOP_NAMES: Record<Locale, string[]> = {
  nl: ["Extra lus", "Rondje voor de sier", "Bonuslus"],
  en: ["Extra loop", "Lap of honour", "Bonus loop"],
};

const PENALTY_NAMES: Record<Locale, string[]> = {
  nl: ["Strafomweg", "Afkoelrondje"],
  en: ["Penalty detour", "Cool-down lap"],
};

/** Namen voor tussenstops zonder OSM-naam. */
const FALLBACK_NAMES: Record<Locale, Record<"view" | "peak" | "ferry" | "scenic" | "water" | "nature" | "narrow" | "bumps" | "roundabout" | "roundaboutOne" | "parking", (n?: number) => string>> = {
  nl: {
    view: () => "Naamloos uitzichtpunt",
    peak: () => "Een heuvel (echt waar)",
    ferry: () => "Naamloos pontje",
    scenic: () => "Mooie binnenweg",
    water: () => "Stukje water",
    nature: () => "Stukje natuur",
    narrow: () => "Smal weggetje",
    bumps: (n) => `Drempelparadijs (${n ?? 1})`,
    roundabout: (n) => `Rotondecluster (${n ?? 1} stuks)`,
    roundaboutOne: () => "Eenzame rotonde",
    parking: () => "Parkeerplaats zonder doel",
  },
  en: {
    view: () => "Unnamed viewpoint",
    peak: () => "A hill (genuinely)",
    ferry: () => "Unnamed ferry",
    scenic: () => "Scenic back road",
    water: () => "A bit of water",
    nature: () => "A bit of nature",
    narrow: () => "Narrow lane",
    bumps: (n) => `Speed bump cluster (${n ?? 1})`,
    roundabout: (n) => `Roundabout cluster (${n ?? 1})`,
    roundaboutOne: () => "A lonely roundabout",
    parking: () => "Pointless parking lot",
  },
};

export function fallbackName(locale: Locale, key: keyof (typeof FALLBACK_NAMES)["nl"], n?: number) {
  return FALLBACK_NAMES[locale][key]?.(n) ?? "";
}

export function detourName(locale: Locale, i: number) {
  const l = DETOUR_NAMES[locale];
  return l[i % l.length];
}
export function loopName(locale: Locale, i: number) {
  const l = LOOP_NAMES[locale];
  return l[i % l.length];
}
export function penaltyName(locale: Locale, i: number) {
  const l = PENALTY_NAMES[locale];
  return l[i % l.length];
}

/** Droge opmerkingen tijdens het rijden (af en toe uitgesproken). */
export const DRIVE_REMARKS: Record<Locale, string[]> = {
  nl: [
    "Ter info: de snelste route was nu al klaar geweest. Deze is leuker.",
    "Lekker bezig. Kijk ook even om je heen.",
    "Nog even volhouden. Of niet, dat mag ook.",
    "Als iemand vraagt waar je bent: onderweg. Technisch klopt dat.",
  ],
  en: [
    "For the record, the fastest route would be done by now. This one's nicer.",
    "Doing well. Do look around a bit.",
    "Hang in there. Or don't. Either is fine.",
    "If anyone asks, you're on your way. Technically true.",
  ],
};
