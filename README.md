# Evenly

Household expenses for two (or more): each person's monthly fixed costs with a reference dollar,
plus a Tricount-style shared list that splits evenly and settles up, and private income and
savings tracking that never leaves the phone. Android app built with React Native + Expo on
Supabase. UI in Spanish.

It replaces a personal Google Sheets budget and Tricount for a two-person household, and has been
in daily use on two phones since November 2026.

<p>
  <img src="docs/screenshots/sign-in.png" width="160" alt="Sign-in screen">
  <img src="docs/screenshots/fixed.png" width="160" alt="Fixed costs for the month, with shared ones split and a USD estimate">
  <img src="docs/screenshots/shared.png" width="160" alt="Shared expenses with the running balance and Settle up">
  <img src="docs/screenshots/income.png" width="160" alt="Monthly income in pesos and dollars, stored only on the phone">
  <img src="docs/screenshots/savings.png" width="160" alt="Savings: wallets of pesos, dollars and crypto added into one total with a daily chart, stored only on the phone">
</p>

## What it does

- **Fixed costs (`Fijos`)**: each person keeps a private list of monthly concepts (rent, car,
  utilities, subscriptions…) and enters each month's amount. Unpaid months show as pending, and a
  month total is shown in pesos and, with the month's **reference dollar**, as a USD estimate,
  a common way to track costs in Argentina's inflationary economy. **Evolución** charts every
  month's total.
- **Shared expenses (`Compartidos`)**: a Tricount-style list for the household. Anyone adds an
  expense, it is split equally among the members, and a running balance shows who owes whom.
  **Saldar** (settle) records a transfer for all or part of the balance.
- **Shared fixed costs**: a fixed concept marked as shared (one person pays electricity, the
  other internet) automatically becomes a shared expense, and appears read-only on the other
  member's fixed costs with their share.
- **Income (`Ingresos`)**: each person's monthly income in pesos or dollars. It never leaves the
  phone (encrypted local storage) and can be exported and imported as a file.
- **Savings (`Ahorros`)**: each person's wallets (an exchange, a bank, cash…) holding pesos,
  dollars and crypto, added into one total with a 30-day chart, a split by wallet and by coin, and
  an `ARS | USD` switch. Coin prices come from CoinGecko's public API (the last ones are kept for
  when there is no connection) and pesos convert at the month's reference dollar. Like income, it
  never leaves the phone and can be exported and imported; an eye in the header hides every
  amount.
- **Household**: sign in with Google, create a household and invite others with a code. Light
  and dark theme.

## Technical highlights

- **React Native + Expo** (SDK 58, Expo Router, TypeScript strict), Android-first, built in the
  cloud with **EAS Build** and updated **over the air** with EAS Update.
- **Supabase** (Postgres, Auth, Row Level Security) as the whole backend: no server code. RLS
  keeps each person's fixed costs private, and the business rules live in SQL, so the app never
  repeats them: equal split by the members active on each expense's date, balances as a view,
  and a trigger that turns shared fixed costs into shared expenses atomically.
- Money as whole pesos in `bigint`; shares and balances computed as `numeric` and rounded only
  for display, so rounding errors never accumulate.
- **Native Google Sign-In** handing the ID token to Supabase; session in Android keystore-backed
  secure storage.
- Local-first savings: wallets live in encrypted device storage; coin prices come from a keyless
  public API, throttled to one request a minute, with the last known price kept for offline use;
  and every write is validated first, so a bad value can never leave the data unreadable. Covered
  by a runnable smoke check (`tools/savings-smoke.ts`).
- Idempotent import of the original spreadsheet's history (`tools/excel-import.ts`, validated
  with Zod).
- CI on GitHub Actions: ESLint, Oxlint, Prettier and `tsc`, plus an RLS check run against a local
  Supabase stack. The non-trivial logic has small runnable smoke checks (`tools/*-smoke.ts`).
- Runs on free tiers only: **USD 0 per month**.

Design and reasoning behind every decision: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Task
board, with what departed from each plan: [docs/TASKS.md](docs/TASKS.md).

## Setup

Requirements: Node 24 (`.nvmrc`), Docker (for the local Supabase stack), and for running on a
phone:

- JDK 17 (`sudo apt install openjdk-17-jdk`). It can live next to a newer default Java: Gradle
  reads `JAVA_HOME`, not the `java` on the `PATH`.
- Android Studio, only for its SDK manager: SDK Platform 37 and Build-Tools 37.0.0 (the versions
  React Native 0.88 compiles with; check `node_modules/react-native/gradle/libs.versions.toml`
  after an upgrade).
- In `~/.bashrc`, then open a new terminal:

  ```bash
  export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
  export ANDROID_HOME=$HOME/Android/Sdk
  export PATH=$PATH:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator
  ```

```bash
npm ci
cp .env.example .env
git config core.hooksPath .githooks
```

The pre-commit hook rejects env files and, when [gitleaks](https://github.com/gitleaks/gitleaks)
is installed, scans staged content for secrets.

## Development

The app uses native modules, so it runs in a **development build** installed on the phone, not in
Expo Go. The build holds the native code; the JavaScript comes live from Metro on this machine.

The dev build is a separate app, **Evenly Dev** (`ar.tesolin.evenly.dev`), so it installs next to
the production APK. `npm start` and `npm run android` select it through `APP_VARIANT=development`;
after changing the variant or anything in `app.config.ts`, regenerate the native project once with
`APP_VARIANT=development npx expo prebuild --clean --platform android` before `npm run android`.

### Connecting the phone (wireless debugging)

Works on Android 11+ with the phone and the machine on the same network; no USB cable needed.

1. Phone: Settings → About phone → tap **Build number** seven times. Then in **Developer options**
   turn on **Wireless debugging**. On Xiaomi also turn on **Install via USB**: it gates every
   `adb` install, wireless included.
2. **Pair, once per machine.** In Wireless debugging tap **Pair device with pairing code**. The
   dialog shows a 6-digit code and an IP:port **used only for pairing**. Keep it open and run:

   ```bash
   adb pair 192.168.x.x:PAIRING_PORT CODE
   ```

3. **Connect, every session.** The Wireless debugging screen shows **IP address & port**, a
   different port that changes whenever wireless debugging or the phone restarts:

   ```bash
   adb connect 192.168.x.x:PORT
   adb devices    # the phone must say "device"
   ```

   If it is listed twice (the manual connection and an `_adb-tls-connect` one found on the
   network), `adb disconnect` the manual one; the other survives port changes.

### Daily loop

```bash
set -a; . ./.env; set +a; npx supabase start   # local backend, with the Google client ID
adb devices                                    # phone connected? otherwise adb connect
npm start                                      # Metro; press `a` to open the app on the phone
```

Rebuild with `npm run android` (5–20 min) only after a **native** change: a new library with
native code, `app.json` / config plugins, or a new Expo SDK. JavaScript changes and `.env` edits
need only a Metro restart. `android/` is generated by the build and gitignored; never edit it.

`EXPO_PUBLIC_SUPABASE_URL` holds this machine's LAN IP. If the router hands out a new one, update
`.env` and restart Metro.

### Troubleshooting

| Symptom                                                   | Cause and fix                                                                                                                        |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `adb: command not found`                                  | The terminal was opened before editing `~/.bashrc`: `source ~/.bashrc` or open a new one. Don't `apt install adb` (older, conflicts) |
| `adb devices` empty or `offline` over USB                 | USB hubs and docks often time out with `adb`. Plug in directly, or use wireless debugging                                            |
| `adb pair` → `protocol fault` or hangs at the code prompt | Used the connect port, or the pairing dialog closed. Reopen it and pair with the port it shows                                       |
| `INSTALL_FAILED_USER_RESTRICTED`                          | The install prompt on the phone timed out. `adb install -r android/app/build/outputs/apk/debug/app-debug.apk` and accept it quickly  |
| Metro gone after a failed `npm run android`               | Expo quits on install failure. `npm start`                                                                                           |
| Google sign-in fails with `DEVELOPER_ERROR`               | The Android OAuth client's package or SHA-1 doesn't match the build (see below)                                                      |
| Google sign-in works but Supabase rejects the token       | The local stack started without `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`: stop it and start it with `.env` exported                        |
| The app can't reach Supabase                              | Wrong LAN IP in `.env`, or a firewall blocking port 54321                                                                            |

## Google Sign-In (one-time setup)

The app signs in with Google through a native dialog and hands the ID token to Supabase. Three
things have to exist before the sign-in button works:

1. **Google Cloud OAuth clients** ([console](https://console.cloud.google.com/apis/credentials),
   any project; no billing). Create two clients:
   - **Web application**. Its client ID is `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` in `.env`; it is
     what issues the ID token.
   - **Android**, with package name `ar.tesolin.evenly` and the **SHA-1** of every keystore that
     signs the app. The dev build signs with the debug keystore Expo's template copies into
     `android/app/` on prebuild (not `~/.android/debug.keystore`). After the first
     `npm run android`, or `npx expo prebuild`:

     ```bash
     keytool -J-Duser.language=en -list -v -keystore android/app/debug.keystore -storepass android | grep SHA1
     ```

     With the SDK 58 template it is `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25`
     (shared by every Expo project, which is fine for a dev build).

     The EAS build signs with the EAS-managed keystore, which has its own SHA-1 (see
     [Distribution](#distribution)). An Android client holds a single fingerprint, so that one
     gets a second Android client with the same package.

   Nothing from the Android client goes into the code: Google matches it by package and SHA-1.

2. **Supabase**: on the hosted project, Authentication → Sign In / Providers → Google → enable it
   and paste the **Web** client ID (and secret). The local stack already has the provider in
   `supabase/config.toml`; it takes the client ID from the environment, so export `.env` before
   starting it:

   ```bash
   set -a; . ./.env; set +a; npx supabase start
   ```

   The phone must reach the local API: put the machine's LAN IP in `EXPO_PUBLIC_SUPABASE_URL`
   (`http://192.168.x.x:54321`), not `127.0.0.1`.

3. `.env`: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` and
   `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`. They are inlined at build time, so restart Metro after
   changing them.

The session is kept in `expo-secure-store` and survives restarts; the header menu signs out.

## Spreadsheet import (one-time)

`tools/excel-import.ts` loads the fixed-cost history from the "Gastos mensuales" spreadsheet into
one account (see [ARCHITECTURE.md](docs/ARCHITECTURE.md#spreadsheet-import)). The CSVs go in
`data/`, which is gitignored: personal financial data never enters the repo.

1. In Google Sheets, open the **En pesos** sheet and choose **File → Download → Comma-separated
   values (.csv)**. This exports only the open sheet. Save it as `data/pesos.csv`.
2. Do the same with the **En dolares** sheet and save it as `data/dolares.csv`.
3. In `.env`, set `SUPABASE_SERVICE_ROLE_KEY` (locally: `SERVICE_ROLE_KEY` from
   `npx supabase status -o json`). The import writes to the Supabase project in
   `EXPO_PUBLIC_SUPABASE_URL`. The user has to have signed in to the app once.
4. Run it. It is idempotent, so it can be repeated after fixing the spreadsheet:

   ```bash
   npm run import -- --email you@gmail.com --pesos data/pesos.csv --dollars data/dolares.csv
   ```

## Distribution

The phones run an APK built by EAS Build (`preview` profile in `eas.json`) against the hosted
Supabase project. JavaScript changes reach them over the air through EAS Update (`expo-updates`,
channel `preview`); no Play Store.

### One-time setup

1. **Hosted Supabase.** Create a project at [supabase.com](https://supabase.com/dashboard) (free
   plan), then apply the migrations to it:

   ```bash
   npx supabase login
   npx supabase link --project-ref <project-ref>
   npx supabase db push --remote   # CLI v3 targets the local stack unless told otherwise
   ```

   In the dashboard, Authentication → Sign In / Providers → Google: enable it and paste the
   **Web** client ID and secret.

2. **Expo project.** Create a free account at [expo.dev](https://expo.dev). In a fork, first
   delete `owner`, `extra.eas` and `updates` from `app.json`: they point at the maintainer's EAS
   project. Then:

   ```bash
   npx eas-cli@latest login
   npx eas-cli@latest init               # adds extra.eas.projectId to app.json
   npx eas-cli@latest update:configure   # adds updates.url to app.json
   ```

3. **Build environment.** The APK reads the hosted project, not `.env`: set the three public
   variables on EAS's `preview` environment. The key is the **publishable** key (`sb_publishable_…`,
   Project Settings → API Keys in the Supabase dashboard; it replaces the legacy anon key, and the
   variable keeps its old `ANON_KEY` name). They ship inside the app, so plain text is fine:

   ```bash
   npx eas-cli@latest env:set --environment preview --visibility plaintext --name EXPO_PUBLIC_SUPABASE_URL --value https://<project-ref>.supabase.co
   npx eas-cli@latest env:set --environment preview --visibility plaintext --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value <publishable-key>
   npx eas-cli@latest env:set --environment preview --visibility plaintext --name EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID --value <web-client-id>
   ```

4. **Signing SHA-1.** The first build creates an EAS-managed keystore; its SHA-1 is on
   expo.dev → the project → Credentials → Android. In Google Cloud create a **second Android
   OAuth client** (same package, that SHA-1); keep the debug one for the dev build. Until then
   sign-in fails with `DEVELOPER_ERROR`. While the OAuth app is in Testing mode, every account that signs in must be
   listed as a test user.

### Building and installing

```bash
npx eas-cli@latest build --profile preview --platform android
```

It runs in Expo's cloud (free tier: low-priority queue). When it finishes it prints a link and a
QR code: open it on each phone, download the APK and install it (Android asks to allow installs
from the browser once).

### Publishing an update

```bash
npm run update -- --message "what changed"
```

The phones download it in the background and apply it **the next time the app is opened after
closing it fully**. The script pins `--environment preview`: without it EAS asks for one, and an
environment without the variables (`production`) falls back to `.env`, shipping an update that
points at the local Supabase.

### When a new APK is needed

An update can only change JavaScript and assets. Anything native needs a new build: a library with
native code, `app.json` changes (icon, splash, permissions, plugins) or an Expo SDK upgrade. Bump
`version` in `app.json` first: `runtimeVersion` follows it (`appVersion` policy), so the new APK
stops accepting updates built for the old native code, and vice versa. The Android `versionCode`
is incremented by EAS on every build, so a newer APK always installs over the old one, keeping the
session and data.

## Checks

```bash
npm run lint          # ESLint + Oxlint with the vendored anti-slop rules
npm run format:check  # Prettier
npm run typecheck     # tsc --noEmit
```

CI runs the same three on every push to `main` and on pull requests.

## License

[MIT](LICENSE)
