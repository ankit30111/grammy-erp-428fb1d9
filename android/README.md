# The Android app

It shows https://erp.grammyelectronics.com full screen (a Trusted Web Activity), so a new version of the ERP is in the app at once. A new APK is needed
only when the icon, the name, the shortcuts or the kinds of files that can be shared change: raise `versionCode` in `app/build.gradle` then.

Build: `ANDROID_HOME=… ERP_KEYSTORE=/path/grammy-erp.jks ERP_KEY_PASSWORD=… gradle assembleRelease`. The key is **not** in this repository; the owner has it.
Without the same key a new APK cannot be installed over the old one. Its fingerprint is in `public/.well-known/assetlinks.json`; without that file on the
site, the app shows an address bar. Sharing files into the ERP: `public/sw.js`, `share_target` in `public/manifest.webmanifest` and in `strings.xml`, taken by `Intake.tsx`.
