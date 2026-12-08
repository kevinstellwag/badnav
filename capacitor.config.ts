import type { CapacitorConfig } from "@capacitor/cli";

/**
 * De native app laadt je live Vercel-site. Zo blijven de API-routes werken en
 * hoef je de app niet opnieuw te bouwen bij elke update van de website.
 *
 * Zet je eigen URL in CAP_SERVER_URL (of pas de standaard hieronder aan) en
 * draai daarna `npx cap sync`.
 */
const serverUrl = process.env.CAP_SERVER_URL ?? "https://de-slechtste-route.vercel.app";

const config: CapacitorConfig = {
  appId: "nl.deslechtsteroute.app",
  appName: "De Slechtste Route",
  // Lokale map: alleen de foutpagina zonder internet.
  webDir: "native-shell",
  server: {
    url: serverUrl,
    cleartext: false,
    errorPath: "error.html",
  },
  android: {
    // Voorkomt dat locatie-updates na 5 minuten op de achtergrond stoppen.
    useLegacyBridge: true,
  },
  ios: {
    contentInset: "never",
  },
  plugins: {
    StatusBar: {
      overlaysWebView: true,
    },
  },
};

export default config;
