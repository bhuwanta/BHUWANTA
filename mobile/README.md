# Bhuwanta Android app

A small Android app that opens the live BDCP portal (`https://bhuwanta.com/login`) and nothing else. Website and CRM pages are blocked in `MainActivity.java`. BDCP changes deployed to the website appear in the app without a new release.

## Build

Needs JDK 21 and the Android SDK (platform 37). Set the SDK path in `android/local.properties` (`sdk.dir=...`).

```bash
cd mobile
npm install
npm run build:apk   # android/app/build/outputs/apk/release/app-release.apk  (install on a phone)
npm run build:aab   # android/app/build/outputs/bundle/release/app-release.aab (upload to Play)
```

Raise `versionCode` in `android/app/build.gradle` by 1 before every Play upload.

## Logo

The logo comes from the one uploaded in the CRM.

- Login page, dashboard and opening screen: update on their own after an upload (`BrandLogo.java`; the opening screen shows the new logo from the next launch or the one after).
- Home screen icon and Play Store icon: Android fixes these inside the app file. The build commands above rebuild them from the CRM logo (`npm run icons`), so a new logo needs a new Play release. The Play Store icon (`store-listing/icon-512.png`) is uploaded by hand in Play Console.

## Signing

Release builds are signed with the key described in `~/bhuwanta-android-signing/signing.properties` (or the file named by `BDCP_SIGNING_FILE`). Keep that folder backed up and never commit it.

## Fixed after the first Play upload

The application ID `com.bhuwanta.bdcp` can never change.
