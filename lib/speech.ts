/**
 * Spraak. In de native app via de TTS-plugin (blijft hoorbaar met scherm uit),
 * in de browser via window.speechSynthesis.
 * Mobiele browsers staan spraak pas toe na een gebruikersactie, dus `unlock()`
 * wordt aangeroepen vanuit de klik op "Start navigatie".
 */

import { isNative, nativeSpeak, nativeStopSpeaking } from "./native";

let muted = false;
let unlocked = false;
let voices: SpeechSynthesisVoice[] = [];

function webSupported() {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

function loadVoices() {
  if (!webSupported()) return;
  voices = window.speechSynthesis.getVoices();
}

if (webSupported()) {
  loadVoices();
  window.speechSynthesis.addEventListener?.("voiceschanged", loadVoices);
}

function pickVoice(lang: string): SpeechSynthesisVoice | undefined {
  if (!voices.length) loadVoices();
  const norm = (l: string) => l.replace("_", "-").toLowerCase();
  const want = norm(lang);
  return (
    voices.find((v) => norm(v.lang) === want && v.localService) ??
    voices.find((v) => norm(v.lang) === want) ??
    voices.find((v) => norm(v.lang).startsWith(want.slice(0, 2)))
  );
}

export const speech = {
  supported: () => isNative() || webSupported(),
  unlock(lang: string) {
    if (isNative() || !webSupported() || unlocked) return;
    // Een stille uiting binnen de klik zet de audio "open" op iOS/Android.
    const u = new SpeechSynthesisUtterance(" ");
    u.lang = lang;
    u.volume = 0;
    window.speechSynthesis.speak(u);
    unlocked = true;
  },
  speak(text: string, lang: string, opts: { interrupt?: boolean } = {}) {
    if (muted || !text) return;
    if (isNative()) {
      void nativeSpeak(text, lang, Boolean(opts.interrupt)).then((ok) => {
        if (!ok) webSpeak(text, lang, opts.interrupt);
      });
      return;
    }
    webSpeak(text, lang, opts.interrupt);
  },
  setMuted(m: boolean) {
    muted = m;
    if (m) speech.cancel();
  },
  isMuted() {
    return muted;
  },
  cancel() {
    if (isNative()) void nativeStopSpeaking();
    if (webSupported()) window.speechSynthesis.cancel();
  },
};

function webSpeak(text: string, lang: string, interrupt?: boolean) {
  if (!webSupported()) return;
  const synth = window.speechSynthesis;
  if (interrupt) synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  const v = pickVoice(lang);
  if (v) u.voice = v;
  u.rate = 1.02;
  u.pitch = 1;
  synth.speak(u);
}
