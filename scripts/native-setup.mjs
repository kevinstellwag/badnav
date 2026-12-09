#!/usr/bin/env node
/**
 * Zet de native projecten goed voor navigatie. Veilig om vaker te draaien.
 *
 *  - native-shell/error.html: foutpagina met de juiste server-URL
 *  - iOS  (ios/App/App/Info.plist): locatie-teksten + achtergrondmodi (locatie, audio)
 *  - Android (AndroidManifest.xml + strings.xml): locatie-, foreground-service-,
 *    notificatie- en wake-lock-rechten
 *
 * Gebruik: `npm run cap:sync` (draait dit script en daarna `cap sync`).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const serverUrl = process.env.CAP_SERVER_URL ?? "https://de-slechtste-route.vercel.app";
const log = (msg) => console.log(`  ✓ ${msg}`);

/* ---------------------------------------------------------- Foutpagina */
{
  const tpl = join(root, "native-shell/error.template.html");
  const out = join(root, "native-shell/error.html");
  writeFileSync(out, readFileSync(tpl, "utf8").replaceAll("%%SERVER_URL%%", serverUrl));
  log(`foutpagina → ${serverUrl}`);
}

/* ------------------------------------------------------------------ iOS */
const plistPath = join(root, "ios/App/App/Info.plist");
if (existsSync(plistPath)) {
  let plist = readFileSync(plistPath, "utf8");
  const strings = {
    NSLocationWhenInUseUsageDescription:
      "Je locatie is nodig om je tijdens het rijden zo omslachtig mogelijk te begeleiden. / Your location is used to guide you while driving.",
    NSLocationAlwaysAndWhenInUseUsageDescription:
      "Zo blijft de navigatie werken als je scherm uit is of je even een andere app opent. / Keeps navigation running with the screen off.",
    NSLocationAlwaysUsageDescription:
      "Zo blijft de navigatie werken als je scherm uit is. / Keeps navigation running with the screen off.",
  };
  const insertBeforeEnd = (xml) => {
    const i = plist.lastIndexOf("</dict>");
    plist = plist.slice(0, i) + xml + plist.slice(i);
  };
  for (const [key, value] of Object.entries(strings)) {
    if (!plist.includes(`<key>${key}</key>`)) {
      insertBeforeEnd(`\t<key>${key}</key>\n\t<string>${value}</string>\n`);
      log(`Info.plist: ${key}`);
    }
  }
  // Achtergrond: locatie (GPS met scherm uit) en audio (gesproken aanwijzingen).
  const modes = ["location", "audio"];
  if (!plist.includes("<key>UIBackgroundModes</key>")) {
    insertBeforeEnd(`\t<key>UIBackgroundModes</key>\n\t<array>\n${modes.map((m) => `\t\t<string>${m}</string>\n`).join("")}\t</array>\n`);
    log("Info.plist: UIBackgroundModes (location, audio)");
  } else {
    plist = plist.replace(/(<key>UIBackgroundModes<\/key>\s*<array>)([\s\S]*?)(<\/array>)/, (_m, a, body, c) => {
      let b = body;
      for (const m of modes) if (!b.includes(`<string>${m}</string>`)) b += `\t\t<string>${m}</string>\n\t`;
      return a + b + c;
    });
    log("Info.plist: UIBackgroundModes bijgewerkt");
  }
  writeFileSync(plistPath, plist);
} else {
  console.log("  – geen iOS-project (npx cap add ios)");
}

/* -------------------------------------------------------------- Android */
const manifestPath = join(root, "android/app/src/main/AndroidManifest.xml");
if (existsSync(manifestPath)) {
  let xml = readFileSync(manifestPath, "utf8");
  const perms = [
    "android.permission.ACCESS_COARSE_LOCATION",
    "android.permission.ACCESS_FINE_LOCATION",
    "android.permission.FOREGROUND_SERVICE",
    "android.permission.FOREGROUND_SERVICE_LOCATION",
    "android.permission.POST_NOTIFICATIONS",
    "android.permission.WAKE_LOCK",
  ];
  for (const p of perms) {
    if (!xml.includes(`android:name="${p}"`)) {
      xml = xml.replace("</manifest>", `    <uses-permission android:name="${p}" />\n</manifest>`);
      log(`AndroidManifest: ${p.split(".").pop()}`);
    }
  }
  if (!xml.includes('android:name="android.hardware.location.gps"')) {
    xml = xml.replace("</manifest>", `    <uses-feature android:name="android.hardware.location.gps" android:required="false" />\n</manifest>`);
  }
  writeFileSync(manifestPath, xml);

  const stringsPath = join(root, "android/app/src/main/res/values/strings.xml");
  if (existsSync(stringsPath)) {
    let s = readFileSync(stringsPath, "utf8");
    if (!s.includes("capacitor_background_geolocation_notification_channel_name")) {
      s = s.replace(
        "</resources>",
        `    <string name="capacitor_background_geolocation_notification_channel_name">Navigatie</string>\n</resources>`,
      );
      writeFileSync(stringsPath, s);
      log("strings.xml: notificatiekanaal");
    }
  }
} else {
  console.log("  – geen Android-project (npx cap add android)");
}
