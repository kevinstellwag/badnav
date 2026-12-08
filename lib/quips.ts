import type { StopKind } from "./types";

const REASONS: Record<StopKind, ((name: string) => string)[]> = {
  ferry: [
    () => "Niets zegt ‘ik heb haast’ zoals wachten op een boot die om het kwartier vaart.",
    () => "Een brug was sneller geweest. Daarom dus niet.",
    () => "Even uitstappen, uitwaaien en vaststellen dat je te laat bent.",
    () => "Nederlands enige vorm van cruise die je per ongeluk boekt.",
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
    () => "Richting aangeven bij het verlaten. Dit is je kans om te oefenen.",
  ],
  street: [
    (n) => `Je kunt nooit zeggen dat je door de ${n} bent gereden als je het niet doet.`,
    (n) => `${n}. Iemand bij de gemeente had die dag een goede bui.`,
    (n) => `De ${n} staat niet op je bucketlist. Nog niet.`,
    (n) => `Rijd langzaam door de ${n}. Neem het in je op.`,
  ],
  detour: [
    () => "Hier is niets. Dat is precies het punt.",
    () => "Een willekeurige binnenweg, met zorg uitgekozen door niemand.",
    () => "Lintbebouwing, een tractor, misschien een kerktoren. Geniet ervan.",
    () => "We konden niets interessants vinden, dus we gaan gewoon even de verkeerde kant op.",
  ],
};

export function reasonFor(kind: StopKind, name: string, rnd: () => number = Math.random): string {
  const list = REASONS[kind];
  return list[Math.floor(rnd() * list.length)](name);
}

export const KIND_LABEL: Record<StopKind, string> = {
  ferry: "Pont",
  view: "Uitzicht",
  roundabout: "Rotondes",
  street: "Straatnaam",
  detour: "Omweg",
};

const DETOUR_NAMES = [
  "Binnenweg zonder reden",
  "Omweg met dorpskern",
  "Polderweg nergens heen",
  "Lus langs de kerktoren",
  "Achterafweggetje",
  "Kronkelstuk",
];

export function detourName(i: number) {
  return DETOUR_NAMES[i % DETOUR_NAMES.length];
}

export const LOADING_LINES = [
  "Omwegen aan het verzinnen…",
  "Pontdienstregelingen aan het negeren…",
  "Rotondes aan het tellen…",
  "Snelwegen zorgvuldig aan het vermijden…",
];
