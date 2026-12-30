# QuickShuttle Google Maps API Full Setup

This guide resets Maps setup from start to finish for:

- Passenger app Android
- Passenger app iOS
- Driver app Android
- Backend route, directions, and places APIs
- Admin web map/route tools

## Current Local Findings

Checked on 2026-06-14:

| Area | File | Current status |
|---|---|---|
| Backend directions | `backend/.env` | Uses `GOOGLE_MAPS_DIRECTIONS_API_KEY` |
| Backend places | `backend/.env` | Uses `GOOGLE_MAPS_PLACES_API_KEY` |
| Admin web map | `frontend/.env` | Uses `VITE_GOOGLE_MAPS_JS_API_KEY` |
| Passenger app local env | `C:\Users\Lenovo\Desktop\gitrepos\PassengerApp\.env` | Uses `EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY`, `EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY`, and optional `EXPO_PUBLIC_GOOGLE_GEOCODING_API_KEY` |
| Passenger EAS env | `C:\Users\Lenovo\Desktop\gitrepos\PassengerApp\eas.json` | Needs checking before every build because EAS env can override `.env` |
| Driver app local env | `C:\Users\Lenovo\Documents\GitHub\DriverQuickShuttle\quickshuttle-driver-app\.env` | Uses `EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY` |
| Driver app config | `app.config.js` | Injects Android manifest metadata for Maps SDK |
| Passenger app config | `app.config.js` | Injects Android manifest metadata for Maps SDK |

Important: if `eas.json` contains an old Maps key, the APK can still be built with the wrong key even when `.env` looks correct.

## Google Cloud APIs To Enable

Open Google Cloud Console for project `QuickShuttle / quickshutle`, then enable:

- Maps SDK for Android
- Maps SDK for iOS
- Maps JavaScript API
- Places API
- Directions API
- Routes API
- Geocoding API, if passenger app city/location lookup is used

## Recommended Key Split

Use separate keys by platform/restriction. Do not use one Android-restricted key for iOS or web.

| Key purpose | Restriction type | APIs allowed |
|---|---|---|
| Native Android apps key | Android apps | Maps SDK for Android |
| Native iOS passenger key | iOS apps | Maps SDK for iOS |
| Admin web key | Websites | Maps JavaScript API, Places API |
| Backend directions/routes key | IP addresses, server IP only | Directions API, Routes API |
| Backend places key | IP addresses, server IP only | Places API, Geocoding API if needed |

## Android Package Names

Add these package names in the Android-restricted Maps key:

```text
Passenger Android package:
com.quickshuttle.passenger

Driver Android package:
com.montythakur.quickshuttledriverapp
```

## Android SHA-1 Fingerprints

Use EAS signing certificate SHA-1, not local debug SHA-1.

Driver SHA-1 currently provided:

```text
48:8F:18:C7:68:FA:C2:E3:01:7A:57:B0:91:7F:13:64:0C:E9:17:5E
```

Get Passenger SHA-1:

```powershell
cd C:\Users\Lenovo\Desktop\gitrepos\PassengerApp
eas credentials -p android
```

Then select:

```text
Android
preview or production, whichever profile builds the APK
Keystore: Manage everything needed to build your project
View credentials or Download existing keystore
```

Copy `SHA1 Fingerprint`.

Get Driver SHA-1 again if needed:

```powershell
cd C:\Users\Lenovo\Documents\GitHub\DriverQuickShuttle\quickshuttle-driver-app
eas credentials -p android
```

## Android Key Setup

In Google Cloud:

1. Go to APIs & Services -> Credentials.
2. Open the Android Maps key.
3. Application restrictions: `Android apps`.
4. Add all required rows:

```text
Package name: com.quickshuttle.passenger
SHA-1: <Passenger EAS SHA-1>

Package name: com.montythakur.quickshuttledriverapp
SHA-1: 48:8F:18:C7:68:FA:C2:E3:01:7A:57:B0:91:7F:13:64:0C:E9:17:5E
```

5. API restrictions: restrict key.
6. Select only:

```text
Maps SDK for Android
```

7. Click `Save`.
8. Wait 5-10 minutes before testing.

If the Google Cloud screen still shows the blue `Save` button, settings are not applied yet.

## Passenger Android Env Setup

Set the Android Maps key in both `.env` and `eas.json`.

Passenger `.env`:

```env
EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY=<ANDROID_MAPS_KEY>
EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY=<IOS_MAPS_KEY>
EXPO_PUBLIC_GOOGLE_GEOCODING_API_KEY=<OPTIONAL_GEOCODING_KEY>
```

Passenger `eas.json` must use the same current Android key in both `preview.env` and `production.env`:

```json
"EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY": "<ANDROID_MAPS_KEY>",
"EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY": "<IOS_MAPS_KEY>",
"EXPO_PUBLIC_GOOGLE_GEOCODING_API_KEY": "<OPTIONAL_GEOCODING_KEY>"
```

Do not leave an older key in `eas.json`.

Verify what EAS config will use:

```powershell
cd C:\Users\Lenovo\Desktop\gitrepos\PassengerApp
npx expo config --json
```

Check:

```text
android.package = com.quickshuttle.passenger
android.config.googleMaps.apiKey = your current Android Maps key
android.googleServicesFile = ./google-services.json
```

## Driver Android Env Setup

Driver `.env`:

```env
EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY=<ANDROID_MAPS_KEY>
```

Do not use the old generic `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` name for new driver builds.

Verify:

```powershell
cd C:\Users\Lenovo\Documents\GitHub\DriverQuickShuttle\quickshuttle-driver-app
npx expo config --json
```

Check:

```text
android.package = com.montythakur.quickshuttledriverapp
android.config.googleMaps.apiKey = your current Android Maps key
android.googleServicesFile = ./google-services.json
```

## Passenger iOS Setup

iOS cannot use an Android-app-restricted API key.

Create a separate iOS Maps key:

1. Google Cloud -> APIs & Services -> Credentials -> Create API key.
2. Application restrictions: `iOS apps`.
3. Add bundle identifier:

```text
com.quickshuttle.passenger
```

4. API restrictions: restrict key.
5. Select:

```text
Maps SDK for iOS
```

6. Save.

Recommended env variable:

```env
EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY=<IOS_MAPS_KEY>
```

Current Passenger `app.config.js` already resolves iOS Maps from `EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY`.

Expected behavior:

```text
Android manifest -> Android Maps key
iOS GMSApiKey -> iOS Maps key
```

Verify iOS config:

```powershell
cd C:\Users\Lenovo\Desktop\gitrepos\PassengerApp
npx expo config --json
```

Check:

```text
ios.bundleIdentifier = com.quickshuttle.passenger
ios.config.googleMapsApiKey = iOS Maps key
```

## Backend Maps Setup

Backend is not for native map tiles. It is used for route creation, directions, distances, places search, and stop lookup.

Backend file:

```text
backend/.env
```

Required:

```env
GOOGLE_MAPS_DIRECTIONS_API_KEY=<SERVER_DIRECTIONS_OR_ROUTES_KEY>
GOOGLE_MAPS_PLACES_API_KEY=<SERVER_PLACES_KEY>
```

Optional:

```env
GOOGLE_MAPS_ROUTES_API_KEY=<SERVER_ROUTES_KEY>
GOOGLE_PLACES_COMPONENT_COUNTRY=in
```

Backend key restrictions:

```text
Application restrictions: IP addresses
Allowed IP: your live backend server public IP
```

API restrictions:

For `GOOGLE_MAPS_DIRECTIONS_API_KEY` / `GOOGLE_MAPS_ROUTES_API_KEY`:

```text
Directions API
Routes API
```

For `GOOGLE_MAPS_PLACES_API_KEY`:

```text
Places API
Geocoding API, if backend geocode endpoints are used
```

After changing backend env, restart backend:

```powershell
pm2 restart quickshuttle
```

or whatever process name is used on the server.

## Admin Web Maps Setup

Admin frontend file:

```text
frontend/.env
```

Required:

```env
VITE_GOOGLE_MAPS_JS_API_KEY=<WEB_MAPS_JS_KEY>
VITE_GOOGLE_MAPS_PLACES_API_KEY=<WEB_PLACES_KEY_OR_EMPTY_IF_JS_KEY_HAS_PLACES>
```

Web key restrictions:

```text
Application restrictions: Websites
Allowed referrers:
https://quickshuttle.in/*
https://www.quickshuttle.in/*
http://localhost:5174/*
http://localhost:5173/*
```

API restrictions:

```text
Maps JavaScript API
Places API
```

Directions for admin route distance comes through backend, not browser.

## Fresh APK Build Steps

Passenger Android APK:

```powershell
cd C:\Users\Lenovo\Desktop\gitrepos\PassengerApp
npx expo config --json
eas build -p android --profile preview --clear-cache
```

Driver Android APK:

```powershell
cd C:\Users\Lenovo\Documents\GitHub\DriverQuickShuttle\quickshuttle-driver-app
npx expo config --json
eas build -p android --profile preview --clear-cache
```

Install the new APKs. Old APKs will still contain the old API key and old manifest.

## Validation Checklist

Before building:

- Google Cloud key page is saved.
- `Maps SDK for Android` is enabled.
- Driver package + EAS SHA-1 row exists.
- Passenger package + EAS SHA-1 row exists.
- Passenger `eas.json` does not contain an old Maps key.
- Passenger `npx expo config --json` shows the expected Android key.
- Driver `npx expo config --json` shows the expected Android key.

After installing APK:

- Open Driver active journey map.
- Open Passenger live tracking map.
- If route line appears but tiles are blank, the native Maps SDK key is still rejected.
- If tiles appear but route line does not, backend route/polyline data is the issue, not native map key.

## Fast Diagnosis For Blank APK Map

Use this table:

| Symptom | Likely cause |
|---|---|
| Expo Go map works, APK map blank | Android Maps key restriction/package/SHA-1 mismatch or old APK built with old key |
| APK shows route line but no map tiles | Maps SDK for Android key rejected |
| APK shows map tiles but no route | Backend route/polyline issue |
| Passenger APK blank but Driver APK works | Passenger package/SHA-1 missing or Passenger `eas.json` uses old key |
| Driver APK blank but Passenger APK works | Driver package/SHA-1 missing |
| Both APKs blank | Maps SDK for Android not enabled, billing disabled, key not saved, or wrong key in EAS env |

## Exact Google Cloud Android Rows Needed

Add these rows to the Android Maps key:

```text
com.quickshuttle.passenger
<Passenger EAS SHA-1>

com.montythakur.quickshuttledriverapp
48:8F:18:C7:68:FA:C2:E3:01:7A:57:B0:91:7F:13:64:0C:E9:17:5E
```

Then click `Save`.

## Notes

- API key changes in Google Cloud can take 5-10 minutes.
- EAS build cache can keep old native config, so use `--clear-cache`.
- Do not test native Maps SDK behavior in Expo Go as proof for APK. Expo Go uses Expo's shell app/package, not your release package and signing certificate.
- Do not use local debug SHA-1 for release APK testing.
- Do not use an Android-restricted key for iOS.
