# Accounts instellen (Supabase)

ViaVia werkt zonder account. Met Supabase krijgen gebruikers erbij:

- **Inloggen**, met e-mail en wachtwoord of met Google;
- **opgeslagen routes**;
- **eigen plekken** (Thuis, Werk en eigen namen) op al hun apparaten;
- **sterren en reacties** bij plekken, met een knop om reacties te melden.

Zolang de twee sleutels hieronder ontbreken, zijn die functies onzichtbaar. Eigen plekken werken dan alleen op het toestel zelf.

Reken op ongeveer 20 minuten.

---

## 1. Project aanmaken

1. Ga naar [supabase.com](https://supabase.com) en maak een gratis account aan.
2. Kies **New project**:
   - Naam: `viavia`.
   - Regio: **West EU (Frankfurt)** of **Central EU**. Die staan dicht bij je gebruikers en vallen onder de AVG.
   - Database-wachtwoord: kies een sterk wachtwoord en bewaar het, je hebt het later niet meer nodig in de app.
3. Wacht tot het project klaar is (ongeveer een minuut).

## 2. Database inrichten

1. Open in Supabase **SQL Editor** en kies **New query**.
2. Plak de hele inhoud van `supabase/schema.sql` en klik **Run**.
3. Controleer onder **Table Editor** dat deze tabellen er zijn: `profiles`, `saved_routes`, `saved_places`, `ratings`, `rating_reports`.

Het script mag je later gerust nog eens draaien, bijvoorbeeld na een update.

Het script regelt de beveiliging (Row Level Security):

- Iedereen kan alleen zijn eigen routes, plekken, beoordelingen en meldingen maken, wijzigen of verwijderen.
- Iedereen kan beoordelingen lezen, maar alleen via twee views zonder e-mailadressen of gebruikers-ID's.
- Een gemelde reactie wordt direct afgeschermd voor anderen. De sterren tellen wel mee.

De **Security Advisor** van Supabase meldt mogelijk dat `ratings_public` en `place_rating_summary` "security definer views" zijn. Dat is bewust zo: ze laten precies zien wat openbaar mag, en niets meer.

### Updates van de database

Komt er later een update-bestand bij in `supabase/` (bijvoorbeeld `update-2-plekken.sql` of `update-3-delen.sql`)? Draai het op dezelfde manier: plak het in een **New query** en klik **Run**. Heb je `schema.sql` pas na die update voor het eerst gedraaid, dan zit de update er al in. Opnieuw draaien kan geen kwaad.

## 3. Sleutels in Vercel zetten

1. Open in Supabase **Project Settings → API Keys** (of **Data API**) en kopieer:
   - de **Project URL**, zoiets als `https://abcdefgh.supabase.co`;
   - de **anon public key** of **publishable key**. Die mag openbaar zijn.

   Gebruik **nooit** de `service_role`- of `secret`-sleutel in de app.
2. Ga in Vercel naar je project, open **Settings → Environment Variables** en voeg toe, voor Production, Preview en Development:

   ```
   NEXT_PUBLIC_SUPABASE_URL      = https://abcdefgh.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY = eyJ… (of sb_publishable_…)
   ```

3. Kies **Deployments → … → Redeploy**. Dit is nodig omdat de sleutels tijdens het bouwen in de app worden gezet.
4. Lokaal: zet dezelfde twee regels in `.env.local`.

## 4. Adressen voor inloggen (URL Configuration)

In Supabase, onder **Authentication → URL Configuration**:

- **Site URL:** `https://de-slechtste-route.vercel.app` (of je eigen domein).
- **Redirect URLs.** Voeg deze drie toe:

  ```
  https://de-slechtste-route.vercel.app/**
  http://localhost:3000/**
  nl.deslechtsteroute.app://auth-callback
  ```

  Heb je een eigen domein? Zet dat er ook bij, bijvoorbeeld `https://viavia.nl/**`.

## 5. E-mail en wachtwoord

1. Zet onder **Authentication → Sign In / Providers → Email** **Enable Email provider** aan en laat **Confirm email** aan staan.
2. Ga naar **Authentication → Emails → Templates** en pas twee sjablonen aan. Dan werken de links in de mails in elke browser, ook als iemand zich in de app aanmeldde:

   **Confirm signup.** Vervang de link door:

   ```html
   <h2>Bevestig je e-mailadres</h2>
   <p>Welkom bij ViaVia. Tik op de knop om je account te activeren.</p>
   <p><a href="{{ .SiteURL }}/?token_hash={{ .TokenHash }}&type=email">E-mailadres bevestigen</a></p>
   ```

   **Reset password.** Vervang de link door:

   ```html
   <h2>Nieuw wachtwoord</h2>
   <p>Tik op de knop om een nieuw wachtwoord voor ViaVia te kiezen.</p>
   <p><a href="{{ .SiteURL }}/?token_hash={{ .TokenHash }}&type=recovery">Nieuw wachtwoord kiezen</a></p>
   ```

3. **Mail-server.** De ingebouwde mail van Supabase is alleen om te testen: hij verstuurt maar een paar mails per uur, en alleen naar leden van je Supabase-team. Voor echte gebruikers stel je eigen SMTP in onder **Project Settings → Authentication → SMTP Settings**. Resend, Postmark en Brevo hebben alle drie een gratis instap.
   - Afzender: bijvoorbeeld `ViaVia <noreply@jouwdomein.nl>`.
   - Testen zonder SMTP: zet tijdelijk **Confirm email** uit. Nieuwe accounts zijn dan meteen actief.

## 6. Inloggen met Google

**A. In Google Cloud** ([console.cloud.google.com](https://console.cloud.google.com)):

1. Maak een project aan, bijvoorbeeld "ViaVia".
2. Vul onder **Google Auth Platform → Branding** (vroeger heette dit OAuth consent screen) in:
   - app-naam ViaVia, je e-mailadres en het logo;
   - bij de domeinen: `vercel.app` (of je eigen domein) en `supabase.co`.
3. Kies bij **Audience** voor **External** en zet de app op **In production**. Daarmee kan iedereen inloggen, niet alleen testgebruikers.
4. Ga naar **Clients → Create client** en kies **Web application**:
   - **Authorized JavaScript origins:** `https://de-slechtste-route.vercel.app`
   - **Authorized redirect URIs:** `https://abcdefgh.supabase.co/auth/v1/callback` (dit adres zie je ook in Supabase bij de Google-provider)
5. Kopieer de **Client ID** en het **Client secret**.

**B. In Supabase:**

1. Ga naar **Authentication → Sign In / Providers → Google**.
2. Zet de provider aan, plak de Client ID en het Client secret, en kies **Save**.

## 7. De iPhone- en Android-app

Google staat inloggen in een ingebedde webview niet toe. De app opent daarom de systeembrowser en komt terug via `nl.deslechtsteroute.app://auth-callback`. E-mail en wachtwoord werken zonder deze stappen.

```bash
npm install
npx cap sync
```

`npx cap sync` installeert onder andere de nieuwe Browser-plugin in de native projecten.

**iOS.** Voeg in `ios/App/App/Info.plist` binnen het hoofd-`<dict>` toe (of bestaat `CFBundleURLTypes` al, voeg dan alleen het binnenste `<dict>` toe):

```xml
<key>CFBundleURLTypes</key>
<array>
  <dict>
    <key>CFBundleURLName</key>
    <string>nl.deslechtsteroute.app</string>
    <key>CFBundleURLSchemes</key>
    <array>
      <string>nl.deslechtsteroute.app</string>
    </array>
  </dict>
</array>
```

**Android.** Voeg in `android/app/src/main/AndroidManifest.xml`, binnen de `<activity>` van `MainActivity` (naast de bestaande `<intent-filter>`), toe:

```xml
<intent-filter>
  <action android:name="android.intent.action.VIEW" />
  <category android:name="android.intent.category.DEFAULT" />
  <category android:name="android.intent.category.BROWSABLE" />
  <data android:scheme="nl.deslechtsteroute.app" android:host="auth-callback" />
</intent-filter>
```

Bouw de app daarna opnieuw (Xcode / Android Studio).

**App Store.** Als een app inloggen met Google aanbiedt, vraagt Apple vaak om ook "Sign in with Apple" aan te bieden (richtlijn 4.8). Een account verwijderen kan al in de app (**Account → Account verwijderen**), want dat is verplicht.

## 8. Testen

1. Open de site en tik op het persoon-icoon rechtsboven in het zoekpaneel. Maak dan een account aan.
2. Plan een route en tik op **Opslaan**. De route staat daarna onder **Account → Opgeslagen routes**.
3. Tik op een stop en geef sterren. Kijk daarna in **Table Editor → ratings** of de rij er staat.
4. Stel Thuis in via het vertrekveld. Log in op een ander apparaat: daar staat Thuis ook.

## 9. Modereren

Zo handel je gemelde reacties af in de **SQL Editor**:

```sql
-- Gemelde reacties
select id, place_name, stars, comment, report_count, updated_at
  from public.ratings where status = 'reported' order by updated_at desc;

-- Verbergen (blijft weg voor iedereen behalve de schrijver)
update public.ratings set status = 'hidden' where id = '…';

-- Melding onterecht: weer tonen
update public.ratings set status = 'visible' where id = '…';
```

Op dezelfde manier kun je in de **Table Editor** in de tabel `ratings` filteren op `status = reported` en de status daar aanpassen.

Gebruikers kunnen de status niet zelf veranderen. Dat dwingt de database af: de trigger `ratings_guard` en de RLS-regels zorgen ervoor.

## Wat waar staat

| Bestand | Wat |
|---|---|
| `supabase/schema.sql` | Tabellen, beveiliging (RLS), triggers en views |
| `lib/supabase.ts` | Supabase-client (alleen actief met de sleutels) |
| `lib/auth.tsx` | Inloggen, Google (web + app), wachtwoord herstellen, account verwijderen |
| `lib/savedRoutes.ts` | Opgeslagen routes |
| `lib/savedPlaces.ts` | Thuis, Werk en eigen plekken (lokaal + account) |
| `lib/ratings.ts` | Sterren, reacties, melden, taalfilter |
| `components/AccountSheet.tsx` | Inlog- en accountscherm |
| `components/PlacesSheet.tsx` | Eigen plekken beheren |
| `components/RatingSection.tsx` | Beoordelingen in het infovenster van een plek |
