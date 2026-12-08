/**
 * Kleine laag om window.speechSynthesis heen.
 * Mobiele browsers staan spraak pas toe na een gebruikersactie, dus `unlock()`
 * wordt aangeroepen vanuit de klik op "Start navigatie".
 */

let muted = false;
let unlocked = false;
let voices: SpeechSynthesisVoice[] = [];

function supported() {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

function loadVoices() {
  if (!supported()) return;
  voices = window.speechSynthesis.getVoices();
}

if (supported()) {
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
  supported,
  unlock(lang: string) {
    if (!supported() || unlocked) return;
    // Een stille uiting binnen de klik zet de audio "open" op iOS/Android.
    const u = new SpeechSynthesisUtterance(" ");
    u.lang = lang;
    u.volume = 0;
    window.speechSynthesis.speak(u);
    unlocked = true;
  },
  speak(text: string, lang: string, opts: { interrupt?: boolean } = {}) {
    if (!supported() || muted || !text) return;
    const synth = window.speechSynthesis;
    if (opts.interrupt) synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    const v = pickVoice(lang);
    if (v) u.voice = v;
    u.rate = 1.02;
    u.pitch = 1;
    synth.speak(u);
  },
  setMuted(m: boolean) {
    muted = m;
    if (m && supported()) window.speechSynthesis.cancel();
  },
  isMuted() {
    return muted;
  },
  cancel() {
    if (supported()) window.speechSynthesis.cancel();
  },
};
