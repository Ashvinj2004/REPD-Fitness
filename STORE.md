# Shipping REPD to the Play Store and App Store

REPD is one React codebase wrapped with **Capacitor**, which produces a real Android app (`android/`) and iOS app (`ios/`). App ID: `app.repd.tracker`. Change it in `capacitor.config.ts` *before* the first upload, because it can never change afterwards.

## Everyday workflow

```powershell
npm run build
```
```powershell
npx cap sync
```

`npx cap sync` copies the web build into both native projects. Then build Android locally (below) or push to Codemagic for iOS.

## Android (builds on this PC)

Needs Android Studio, which is already installed.

```powershell
npx cap open android
```

That opens the project in Android Studio. **Run ▶** installs it on a phone connected by USB (turn on Developer options → USB debugging first). A debug APK can also be built from the terminal:

```powershell
cd android; $env:JAVA_HOME="C:\Program Files\Android\Android Studio\jbr"; .\gradlew assembleDebug
```

The APK ends up at `android/app/build/outputs/apk/debug/app-debug.apk`.

### Publish on Google Play
1. Create a Play Console developer account at <https://play.google.com/console> (one-time US$25).
2. Create the app. Fill in the store listing, content rating and target audience, and use `https://<your-domain>/privacypolicy.html` as the privacy policy (the file is in `public/`; finish its draft text first).
3. **Data safety form:** declare health & fitness data (steps, calories), personal info (email if signed in), and photos. Say it's used for app functionality, not shared, and can be deleted on request.
4. **Health Connect declaration:** Play requires a separate declaration for each Health Connect permission. Declare read access to steps, active calories and distance, with the reason "show the user's own activity toward their daily cardio goal".
5. Build a signed release bundle: in Android Studio, **Build → Generate Signed App Bundle**, then create an upload key. Back that key up, because losing it is painful. Upload the `.aab` to the **Internal testing** track first.

## iOS: cloud builds with Codemagic (no Mac needed)

1. Join the **Apple Developer Program** (US$99/year) at <https://developer.apple.com/programs/>.
2. In **App Store Connect**, create the app with bundle ID `app.repd.tracker`. Under Certificates, Identifiers & Profiles → Identifiers → `app.repd.tracker`, enable **HealthKit** and **Sign in with Apple**.
3. In App Store Connect → Users and Access → Integrations, create an **API key** (App Manager role) and download the `.p8` file.
4. Push this repo to GitHub, then sign in at <https://codemagic.io> with GitHub and add the repo.
5. In Codemagic, go to Team settings → Integrations → Developer Portal and add the API key with the name `REPD App Store Connect key`. Codemagic then creates certificates and profiles automatically.
6. Add an environment group named `firebase` containing your `VITE_FIREBASE_*` values.
7. Run the **iOS → TestFlight** workflow (`codemagic.yaml`). Install the build on your iPhone with the TestFlight app.
8. Submit for review from App Store Connect. Fill in **App Privacy** (health & fitness, contact info), and explain in the review notes that Health data is only read to show the user's own steps and calories.

## Things the stores require (already handled or to do)

| Requirement | Status |
|---|---|
| Health permission explanations (iOS `NSHealthShareUsageDescription`) | ✅ in `ios/App/App/Info.plist` |
| HealthKit entitlement | ✅ `ios/App/App/App.entitlements` (enable HealthKit on the App ID too) |
| Health Connect privacy policy screen (Android) | ✅ `public/privacypolicy.html`, shipped inside the app. **Finish the draft text and add a contact email.** |
| Camera permission text | ✅ iOS Info.plist / Android manifest |
| **Sign in with Apple** whenever Google sign-in is offered (App Store guideline 4.8) | ⏳ next step, with native Google sign-in |
| Native Google sign-in (web pop-ups don't work inside store apps) | ✅ Android: `@capgo/capacitor-social-login` → Firebase credential. The Android app is registered in Firebase with the **debug** key's SHA-1/SHA-256. **Before Play:** add your **upload key** and Play's **app signing key** SHA-1s (`firebase apps:android:sha:create`). `android/app/google-services.json` is git-ignored, so give Codemagic a copy as a secure file. iOS: needs an iOS client ID when the iOS app is registered. |
| Account deletion inside the app (both stores require it when accounts exist) | ⏳ add with native sign-in |
| App icons and splash screens | ⏳ generate with `npx @capacitor/assets generate` from a 1024×1024 icon |

## Health data: what you'll actually get

- **Steps:** every phone records these. Android records them via Health Connect (most phones also write steps from Samsung Health or Google Fit). iPhones record them natively.
- **Active calories and distance during cardio:** recorded when a **watch** or a fitness app writes them. A phone alone often records steps but no calories. In that case REPD falls back to its MET estimate (or the number you type from the machine).
- Health Connect comes built in on Android 14+. On older Android, users install "Health Connect by Android" from Play.
