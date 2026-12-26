# Vectora ERP — Android and iOS

The phone apps are native shells around the deployed ERP. Login, pages, and offline sync stay in the web ERP. After a deploy of the website, the installed apps load the new pages on the next launch or when they return to the foreground.

## What updates inside the app

- New ERP pages, login changes, bug fixes, and most product work: deploy the Next.js app. The phone does not need a new install.
- Native shell changes: a new Android APK or a new iOS install is required. That includes a new WebView permission, a new native plugin, a changed bundle identifier, or a raised minimum OS version.

The app reads `GET /api/mobile/release` on the ERP. `contentRevision` follows the Vercel git commit. When that value changes, the app clears the offline cache and reloads.

## Configure the ERP URL

The default URL is `https://vectora-erp-taupe.vercel.app`.

```bash
cd mobile
VECTORA_ERP_URL="https://vectora-erp-taupe.vercel.app" npx cap sync
```

For a local ERP:

```bash
# iOS simulator
VECTORA_ERP_URL="http://127.0.0.1:3000" npx cap sync ios

# Android emulator
VECTORA_ERP_URL="http://10.0.2.2:3000" npx cap sync android
```

## Build

```bash
cd mobile
npm install
npx cap sync
```

Android debug APK:

```bash
cd mobile/android
./gradlew assembleDebug
```

The APK is `mobile/android/app/build/outputs/apk/debug/app-debug.apk`. Install it with `adb install -r` or by opening the APK on the phone and allowing installs from that source.

### Download from the ERP

Signed-in users can download the Android app from `/widget-bureau`. To update that download on Windows, sync the production URL and run the distribution build:

```powershell
cd mobile
npx cap sync android
powershell -ExecutionPolicy Bypass -File .\build-android.ps1
```

This creates a signed, non-debuggable APK at `mobile/releases/Vectora-ERP.apk`, which must be committed with the release. By default, it uses `%USERPROFILE%\.android\debug.keystore`, matching the APKs previously distributed for direct installation. Keep this key for future updates. To use another key, set `VECTORA_ANDROID_KEYSTORE`, `VECTORA_ANDROID_KEY_ALIAS`, and `VECTORA_ANDROID_KEYSTORE_PASSWORD`. Users must uninstall an existing app before installing one signed with a different key.

iOS simulator:

```bash
cd mobile/ios/App
xcodebuild -scheme App -destination 'platform=iOS Simulator,name=iPhone 27.2' -configuration Debug
```

A physical iPhone build needs an Apple Developer team. This repository does not include Apple or Google store credentials.

## Store publishing that still needs accounts

- Google Play: Play Console account, signing key, store listing.
- Apple App Store or TestFlight: Apple Developer account, certificates, provisioning profiles.

Until those accounts exist, Android can be installed from the debug or release APK, and iOS can be run in the simulator.

## Calendar and today's tasks widget

After signing in, tap **Mon agenda** in the mobile app. The widget has **Calendrier** and **Tâches du jour** tabs, uses the current ERP session and permissions, and keeps the last synchronized data for offline viewing. The same widget is available at `/widget-mobile`. The in-app widget works with the existing mobile apps after the website is deployed.

In the in-app widget, tap the percentage at the bottom to adjust the size of its text and controls from 70% to 130%. The widget initially follows the ERP's display scale, and a change made in the widget is saved separately on that device.

The home-screen widget requires a new Android or iOS build:

- Android: open **Mon agenda**, tap the phone icon, then **Ajouter à l'écran d'accueil**. You can also long-press the home screen, choose **Widgets**, and add **Vectora Agenda**.
- iOS: long-press the home screen, add a widget, and choose **Vectora ERP** → **Vectora Agenda**. Interactive controls require iOS 17 or later; on iOS 16, tapping the widget opens the full widget in the app.

For iOS signing, enable the App Group `group.digital.vectora.erp` and the shared Keychain group for both the App and VectoraAgendaWidget targets in your Apple Developer team. Both targets use the entitlements files included in this project.

## Optional native update URLs

Set these on the ERP host when a new binary exists:

- `VECTORA_MIN_ANDROID_VERSION` / `VECTORA_MIN_IOS_VERSION`
- `VECTORA_LATEST_ANDROID_VERSION` / `VECTORA_LATEST_IOS_VERSION`
- `VECTORA_ANDROID_APK_URL` — HTTPS URL of a newer APK. The Android app can download and install it.
- `VECTORA_IOS_STORE_URL` — App Store or TestFlight URL. iOS cannot install a new binary from inside the app without Apple distribution.

## Android notifications

Install the Android build that includes notifications, sign in, open the notification bell in the ERP, and tap **Activer**. Allow Android notifications when prompted. The same panel lets the user choose categories, send a test, and disable notifications. Signing out removes the device registration and clears displayed notifications.

For immediate delivery, configure Firebase Cloud Messaging:

1. Create a Firebase project and add an Android app with package name `digital.vectora.erp`.
2. Set `FIREBASE_ANDROID_CONFIG` on the ERP server to the contents of that app's `google-services.json`, as JSON or base64.
3. Create a service account with permission to send Firebase Cloud Messaging messages, and set `FIREBASE_SERVICE_ACCOUNT` on the ERP server to its JSON key, as JSON or base64. Keep this key secret.
4. Redeploy the ERP. The installed Android app receives the public client configuration from the server, so enabling Firebase does not require rebuilding the APK.

Without Firebase, or on phones without Google Play services, the app checks for notifications every 20 seconds while open. In the background, Android checks at intervals of at least 15 minutes and may delay checks to save battery. Force-stopping the app prevents background delivery until the user opens it again.
