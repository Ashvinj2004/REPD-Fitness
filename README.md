# REPD — gym tracker PWA

Mobile-first, offline-first gym tracker. It has three sections:

- **Workout**: Bro, PPL or Upper/Lower splits generated for your goal, or build/import your own. Logs sets with last session's numbers pre-filled, double progression ("↑ add weight"), saving of partial workouts, and deload reminders.
- **Diet**: calorie, macro and water targets calculated from your body data and goal, with carbs shifted between training and rest days. Food log with a built-in food list, Open Food Facts search, quick add and saved foods, plus a creatine check-off.
- **Progress**: morning weigh-ins with a 7-day average and a weight coach, waist tracking, body-scan comparisons (upload a PDF, screenshot or photo, or enter the numbers yourself), PRs (automatic plus manual), lift charts with estimated 1RM, progress photos and workout history.

Data lives in IndexedDB on the phone, so the app works fully offline. Signing in with Google backs everything up to Firebase Firestore and syncs it across devices. Without Firebase config the app runs in local-only mode, with JSON export/import for backups.

The evidence behind every number is in [RESEARCH.md](RESEARCH.md).

**Store apps:** the same code ships as native Android and iOS apps through Capacitor. See [STORE.md](STORE.md) for building, Health Connect / Apple Health, and publishing to Google Play and the App Store (iOS builds run on Codemagic's cloud Macs, so no Mac is needed).

## Run locally

```powershell
npm install
npm run dev
```

Open the printed URL. To try it on your phone, use the "Network" URL while the phone is on the same Wi-Fi.

```powershell
npm test        # unit tests: progression, rotation, nutrition maths, Excel import, scan OCR parsing
npm run build   # production build into dist/
```

> **Windows note:** Vite is pinned to v7 because Windows Application Control on this machine blocks the native `rolldown` binary that Vite 8 uses.

## Set up Google sign-in (Firebase, free tier)

1. Go to <https://console.firebase.google.com>, choose **Add project**, and skip Analytics.
2. **Build → Authentication → Get started → Sign-in method → Google → Enable.** Pick a support email.
3. **Build → Firestore Database → Create database.** Choose production mode and a region near you, e.g. `asia-south1`.
4. **Project settings (⚙) → Your apps → Web (`</>`)** to register an app. Copy the config values.
5. Copy `.env.example` to `.env.local` and paste in the values:
   ```
   VITE_FIREBASE_API_KEY=...
   VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
   VITE_FIREBASE_PROJECT_ID=your-project
   VITE_FIREBASE_STORAGE_BUCKET=your-project.appspot.com
   VITE_FIREBASE_MESSAGING_SENDER_ID=...
   VITE_FIREBASE_APP_ID=...
   ```
   These are public identifiers, not secrets. The security rules are what protect the data.
6. Restart `npm run dev`. The welcome screen now shows **Continue with Google**.
7. **AI calorie estimates ("✨ Ask REPD"), free:** in the Firebase console, open **Build → AI Logic → Get started**, choose the **Gemini Developer API**, and let it enable the APIs. This works on the free Spark plan with no card. The Gemini key stays inside Firebase, not in the app. Optionally set `VITE_GEMINI_MODEL` in `.env.local` to pick a different Gemini model (default `gemini-3.5-flash-lite`, which answers in about 6 s on the free tier; `gemini-3.5-flash` took about 30 s).
   - **App Check** (AI Logic enforces it, so the AI won't work without it):
     1. Create a key at <https://www.google.com/recaptcha/admin/create>. It becomes a **Fraud Defense** key in your Google Cloud project. Add the domains `localhost`, `repd-11179.web.app` and `repd-11179.firebaseapp.com`. Without billing it's free for up to 10,000 checks a month.
     2. Go to Firebase → **App Check → Apps → REPD web → Register → Fraud Defense (formerly reCAPTCHA Enterprise)**, enter the **site key**, and save. Don't use the deprecated "reCAPTCHA" (classic) option.
     3. Put the same site key in `.env.local` as `VITE_RECAPTCHA_SITE_KEY`.
     4. For development, go to **⋮ → Manage debug tokens**, add the value of `VITE_APPCHECK_DEBUG_TOKEN` from `.env.local`, and save.
   - **Free-tier privacy:** Google may use free-tier requests to improve its models. The Ask screen tells users this. Switching the Firebase project to the paid tier later removes that, at a fraction of a rupee per estimate.

## Deploy (Firebase Hosting, recommended)

Hosting on Firebase keeps the sign-in domain and the app domain the same, so Google sign-in works reliably in installed PWAs on both iOS and Android.

```powershell
npm install -g firebase-tools
```
```powershell
firebase login
```
```powershell
firebase use --add
```
Pick your project when prompted. Then deploy:
```powershell
npm run build
```
```powershell
firebase deploy --only hosting,firestore:rules
```

Your app is live at `https://<project>.web.app`. On your phone, open it and use **Share → Add to Home Screen** (iOS) or **⋮ → Install app** (Android).

### Alternative: Vercel or GitHub Pages

- **Vercel:** import the repo, set framework to Vite, and add the `VITE_FIREBASE_*` variables in Project Settings → Environment Variables. Then add the Vercel domain to Firebase → Authentication → Settings → **Authorized domains**.
- **GitHub Pages:** build with `$env:VITE_BASE='/<repo-name>/'; npm run build` and publish `dist/`. Add `<user>.github.io` to the authorized domains. Pop-up sign-in works there; redirect sign-in on iOS can be unreliable off Firebase Hosting.

## Importing your own plan

Use Workout → Edit plan → **Import from Excel / CSV**, or the last option in onboarding. The first sheet needs these columns:

| Day | Exercise | Sets | Reps | Start (kg) | Rest | Notes |
|---|---|---|---|---|---|---|
| 1 · Push A | Bench press | 4 | 5–7 | 50 | 2–3 min | Main lift |
| 2 · Pull A | Pull-ups | 4 | Max | BW | 2–3 min | |
| 7 · Rest | | | | | | |

`Max` means as many reps as possible, and `BW` means bodyweight. Rest accepts `90 s`, `2 min` or `2–3 min`.

## How it works

| Thing | Where |
|---|---|
| Local DB schema and sync-aware writes | `src/lib/db.ts` |
| Google sign-in and Firestore sync (last write wins, by `updatedAt`) | `src/lib/cloud.ts` |
| Calories, macros, water, weight coach | `src/lib/nutrition.ts` |
| Split templates and goal-based rep schemes | `src/lib/programs.ts` |
| Rotation, double progression, PRs, weekly summary | `src/lib/training.ts` |
| Excel/CSV plan import | `src/lib/planImport.ts` |
| Scan reading: PDF text (pdf.js) or OCR (tesseract.js), on-device | `src/lib/media.ts` |

**Finishing early:** Finish saves every set you ticked ✓ or typed numbers into. Pre-filled sets you never touched are left out, and the workout is marked “Partial” in history. Partial sessions never trigger an “↑ add weight” suggestion for an exercise you didn’t finish.

**Body-scan upload:** accepts a PDF (InBody app or gym email export), a screenshot, or a photo of the printout. PDFs with real text are read directly with pdf.js, instantly and offline. Scanned PDFs and photos go through OCR with tesseract.js; the first use downloads about 10 MB of language data, so it needs a connection that time. Everything is read on the phone, and the file is never uploaded or stored. Always check the numbers it reads.

**Food search:** only the search text is sent to Open Food Facts. The built-in food list works offline.
