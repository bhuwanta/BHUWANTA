# Bhuwanta Caller

The Android app on each telecaller's company phone. Someone clicks **Call** in the CRM, this app dials the number, and after the call it uploads the phone's own recording to Google Drive.

It cannot record calls itself, because Android does not allow that. **Auto-record must be switched on in the phone's dialler**, and the dialler must save recordings where other apps can read them.

It is installed from an APK, not from Google Play, because Play restricts apps that read the call log and all files.

## Build

Needs JDK 17 or newer and the Android SDK. Put the SDK path in `local.properties` (`sdk.dir=...`).

```bash
./gradlew testDebugUnitTest   # tests
./gradlew assembleDebug       # for the emulator, talks to a CRM on http://10.0.2.2:3000
./gradlew assembleRelease     # for the phones, talks only to https://bhuwanta.com
```

The release APK is `app/build/outputs/apk/release/app-release.apk`.

## Signing

The key is kept outside the repo, in `~/bhuwanta-android-signing/`:

- `caller.jks`: the key
- `caller-signing.properties`: `storeFile`, `storePassword`, `keyAlias`, `keyPassword`

Set `CALLER_SIGNING_FILE` to use another location. Without the file the release build is unsigned and won't install.

**Back up both files.** If the key is lost, no update can be installed over the old app: every phone has to uninstall, reinstall and pair again.

## Releasing an update

1. Raise `versionCode` by 1 (and `versionName`) in `app/build.gradle.kts`.
2. Build the release APK, copy it to `public/downloads/bhuwanta-caller.apk` and change the version in `src/lib/calls/app-download.ts`. **Download app** on the CRM's Leads page then gives the new one.
3. Install it on each phone over the old one. The pairing is kept.

## Where things are

| File | Does |
|---|---|
| `Services.kt` | Receives the dial signal, "Ready for calls" notification, restart after reboot |
| `Dialer.kt` | Claims the call from the CRM once, then dials |
| `Sync.kt` | Reads the call log, reports calls, uploads recordings, retries |
| `Recordings.kt`, `Matcher.kt` | Find the recording that belongs to a call |
| `Setup.kt`, `MainActivity.kt` | Permissions, pairing and the setup screen |
| `Guides.kt` | The help behind the ⓘ button on each step, by phone brand |

The server side is in `src/app/api/phone/` and `src/lib/calls/`. Firebase settings come from the CRM when a phone is paired, so there is no `google-services.json`.
