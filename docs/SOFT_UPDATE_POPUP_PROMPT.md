# FULL IMPLEMENTATION PROMPT
# Soft App Update Popup — Passenger App + Driver App

> **How to use**  
> Paste this entire prompt into a new AI coding chat. Attach all three repos:  
> 1. `/Users/montythakur/Desktop/PassengerApp`  
> 2. `/Users/montythakur/Desktop/DriverQuickShuttle/quickshuttle-driver-app`  
> 3. `/Users/montythakur/Desktop/QuickShuttle` (backend + admin — version config API)  
>  
> Say: *“Follow this prompt exactly. Soft update for BOTH passenger and driver apps. User can dismiss (Later). Do not break existing features.”*

---

## 0. Goal (simple)

When a **newer store version** is live, the user opens the app and sees a **premium soft-update popup**:

- Title: e.g. “Update available”
- Short message
- **Update now** → opens correct store (Play Store on Android / App Store on iOS)
- **Later** → dismiss; app still usable (SOFT update)

This must work in:

| App | Package | Store |
|-----|---------|--------|
| **Passenger** | `com.quickshuttle.passenger` | Play / App Store passenger listing |
| **Driver** | `com.quickshuttle.driver` | Play / App Store driver listing |

Admin (or backend env) sets **separate latest versions** for passenger and driver so each app only prompts for its own update.

**SOFT only for v1** (dismiss allowed). Optional force-update flag can be added but is not required to ship soft popup.

---

## 1. Non-negotiable rules

1. **Do not break** passenger booking/payments/tickets OR driver duty/journey/QR scan/notifications.
2. **Additive only** — shared pattern, small components, public settings fields.
3. Both mobile apps: **JS/JSX only** (no TypeScript), NativeWind + theme tokens — no random hardcoded hex.
4. **iOS + Android** on both apps.
5. Compare installed native app version vs server latest version (semver `x.y.z`).
6. Open store via `Linking.openURL` (optional Android `market://details?id=...` fallback).
7. Popup must not freeze splash forever; fail open if settings API fails (no crash, no popup).
8. No removal of other features; no unrelated refactors.
9. Passenger and driver can share the same UI pattern, but **separate config keys and store URLs**.

---

## 2. Current facts (reuse)

### Passenger — `/Users/montythakur/Desktop/PassengerApp`
- Root: `app/_layout.jsx` — `BusinessSettingsProvider`, `AuthProvider`, `AlertProvider`
- Settings context: `common/contexts/BusinessSettingsContext.jsx` (already loads public settings)
- API: `services/api.js`
- Package: `com.quickshuttle.passenger`
- Version in `app.json` → `expo.version`, Android `versionCode`, iOS `buildNumber`
- Theme: `constants/theme.js`

### Driver — `/Users/montythakur/Desktop/DriverQuickShuttle/quickshuttle-driver-app`
- Root: `app/_layout.jsx` — `AuthProvider`, `DutyProvider`, `JourneyProvider`, `NotificationProvider`, `AlertProvider`
- API: `services/api.js` (add a small public settings fetch if missing — `GET /api/settings/public` is unauthenticated)
- Package: `com.quickshuttle.driver`
- Version in `app.json` (e.g. `1.0.1`)
- Theme: use existing driver theme / NativeWind patterns
- Has `expo-updates` dependency already — **do NOT** use OTA for this feature; this prompt is **store update prompt only**

### Backend — `/Users/montythakur/Desktop/QuickShuttle`
- `GET /api/settings/public` → `settingController.getPublicSettings`
- `backend/constants/publicBusinessSettings.js` → `toPublicBusinessSettings`
- `backend/models/SystemSetting.js`
- Admin settings: `frontend/src/pages/settings/` (extend if present)

---

## 3. Product behavior (exact)

### When to show (per app)
Show soft popup when soft-update enabled AND:

```
isRemoteNewer(server.latestXxxAppVersion, installedVersion) === true
```

| App | Latest version field | Soft enable flag |
|-----|----------------------|------------------|
| Passenger | `latestPassengerAppVersion` | `passengerSoftUpdateEnabled` (default true) |
| Driver | `latestDriverAppVersion` | `driverSoftUpdateEnabled` (default true) |

### Soft vs force
| Mode | Passenger flag | Driver flag | UI |
|------|----------------|-------------|-----|
| Soft (required) | `passengerSoftUpdateEnabled` | `driverSoftUpdateEnabled` | Update now + Later |
| Force (optional) | `passengerForceUpdateEnabled` | `driverForceUpdateEnabled` | Update only, no dismiss |

Implement **soft for both apps first**.

### Don’t spam
- Show at most once per cold start / session when outdated.
- **Later** dismisses for the session.
- Optional: don’t re-show on every tab focus.
- Equal version → never show.

### Timing
- After root layout mounts; fetch public settings (or reuse passenger BusinessSettings).
- Driver: fetch `GET /api/settings/public` once on launch (no auth required).

---

## 4. Backend / Admin config

### Extend `GET /api/settings/public` with:

```js
// Passenger
passengerSoftUpdateEnabled: Boolean,       // default true
passengerForceUpdateEnabled: Boolean,      // default false (optional)
latestPassengerAppVersion: String,         // e.g. "1.0.5"
passengerAndroidStoreUrl: String,
passengerIosStoreUrl: String,
passengerUpdateTitle: String,              // optional
passengerUpdateMessage: String,            // optional

// Driver
driverSoftUpdateEnabled: Boolean,          // default true
driverForceUpdateEnabled: Boolean,         // default false (optional)
latestDriverAppVersion: String,            // e.g. "1.0.2"
driverAndroidStoreUrl: String,
driverIosStoreUrl: String,
driverUpdateTitle: String,                 // optional
driverUpdateMessage: String,               // optional
```

### Defaults / env fallbacks (backend `.env.example`)
```env
PASSENGER_LATEST_APP_VERSION=1.0.4
PASSENGER_SOFT_UPDATE_ENABLED=true
PASSENGER_ANDROID_STORE_URL=https://play.google.com/store/apps/details?id=com.quickshuttle.passenger
PASSENGER_IOS_STORE_URL=https://apps.apple.com/in/app/quickshuttle/id6800335430

DRIVER_LATEST_APP_VERSION=1.0.1
DRIVER_SOFT_UPDATE_ENABLED=true
DRIVER_ANDROID_STORE_URL=https://play.google.com/store/apps/details?id=com.quickshuttle.driver
DRIVER_IOS_STORE_URL=   # fill real App Store URL when live
```

Priority: **DB SystemSetting** (admin-editable) → else **env** → else safe defaults.

### Admin UI (recommended)
One **“Mobile app updates”** card in System Settings with two sections:

**Passenger app**
- Latest version
- Soft update toggle
- Android / iOS store URLs
- Optional title/message

**Driver app**
- Latest version
- Soft update toggle
- Android / iOS store URLs
- Optional title/message

Save button: loader + disable while saving (no double submit).

Wire fields through `settingController` update whitelist via `toPublicBusinessSettings` / admin update payload.

---

## 5. Shared logic pattern (both apps)

Create in **each** app (or copy same small files — do not create a monorepo package unless already shared):

1. `utils/appVersion.js` — `isRemoteNewer(remote, local)`
2. `common/components/SoftUpdateModal.jsx` — premium modal UI
3. `common/components/SoftUpdateGate.jsx` (or hook) — fetch/compare/show

### Store URL selection
```js
const storeUrl =
  Platform.OS === "ios" ? iosStoreUrl : androidStoreUrl;
await Linking.openURL(storeUrl);
```

### Default copy
**Passenger**
- Title: `Update available`
- Message: `A newer version of QuickShuttle is ready. Update now for the latest features and fixes.`

**Driver**
- Title: `Update available`
- Message: `A newer version of the QuickShuttle Driver app is ready. Please update for the latest duty and scanning improvements.`

Buttons: `Update now` / `Later`

### Version source on device
Prefer `expo-application` → `Application.nativeApplicationVersion`.  
Fallback: `Constants.nativeAppVersion` / `Constants.expoConfig?.version`.  
Install `expo-application` if missing (match Expo SDK of that app).

---

## 6. Passenger-specific wiring

- Mount `<SoftUpdateGate appKind="passenger" />` in `PassengerApp/app/_layout.jsx` inside existing providers (after `BusinessSettingsProvider` if settings come from there).
- Reuse public settings from BusinessSettings context when possible to avoid a second network call.
- Map context fields: `latestPassengerAppVersion`, store URLs, flags, copy.
- Do not affect auth redirect or booking flows.

---

## 7. Driver-specific wiring

- Mount `<SoftUpdateGate appKind="driver" />` in `quickshuttle-driver-app/app/_layout.jsx` near root (inside `GestureHandlerRootView` / providers; must work even before login so drivers on old builds still see update).
- Add lightweight fetch of `GET /api/settings/public` in the gate (or tiny `publicSettingsApi` in `services/api.js`).
- Use driver fields only (`latestDriverAppVersion`, `driverAndroidStoreUrl`, …).
- Do not interfere with duty overlay, sockets, or screen-capture logic.

**Driver Play Store URL (default):**  
`https://play.google.com/store/apps/details?id=com.quickshuttle.driver`  

**Driver iOS URL:** use real App Store link when available; if empty and Platform is iOS, hide Update now or show friendly “Update from App Store” only when URL configured.

---

## 8. Release workflow (both apps)

After publishing a new store build:

1. Wait until listing is **live**
2. Bump matching field only:
   - Passenger release `1.0.5` → set `latestPassengerAppVersion=1.0.5`
   - Driver release `1.0.2` → set `latestDriverAppVersion=1.0.2`
3. Old installs open app → soft popup → **Update now** → correct store

Also bump each app’s `app.json` `version` / `versionCode` / `buildNumber` on every store build so installed version is correct.

---

## 9. Files likely to touch

### Backend (`QuickShuttle`)
- `backend/models/SystemSetting.js`
- `backend/constants/publicBusinessSettings.js`
- `backend/controllers/settingController.js`
- `backend/.env.example`
- Optional admin: `frontend/src/pages/settings/SystemSettings.jsx` (+ card component)

### Passenger (`PassengerApp`)
- `app/_layout.jsx`
- `common/components/SoftUpdateModal.jsx` (new)
- `common/components/SoftUpdateGate.jsx` (new)
- `utils/appVersion.js` (new)
- Business settings defaults/context if needed
- `package.json` if adding `expo-application`
- Brief README note

### Driver (`DriverQuickShuttle/quickshuttle-driver-app`)
- `app/_layout.jsx`
- `common/components/SoftUpdateModal.jsx` (new)
- `common/components/SoftUpdateGate.jsx` (new)
- `utils/appVersion.js` (new)
- `services/api.js` (public settings fetch helper)
- `package.json` if adding `expo-application`
- Brief README note

---

## 10. Acceptance criteria

### Passenger
- [ ] Older passenger build + higher `latestPassengerAppVersion` → popup
- [ ] Update now → passenger Play/App Store
- [ ] Later → dismiss, app usable
- [ ] Same version → no popup

### Driver
- [ ] Older driver build + higher `latestDriverAppVersion` → popup
- [ ] Update now → driver Play/App Store
- [ ] Later → dismiss, app usable
- [ ] Passenger version bump does **not** falsely prompt driver (and vice versa)

### Shared
- [ ] iOS + Android
- [ ] Settings/API failure → no crash
- [ ] Soft flags can disable popups
- [ ] Existing passenger & driver features untouched
- [ ] Premium, on-brand UI

---

## 11. Test plan

1. Set `latestPassengerAppVersion` higher than installed passenger → passenger popup only  
2. Set `latestDriverAppVersion` higher than installed driver → driver popup only  
3. Update now opens correct package listing  
4. Later dismisses  
5. Equal versions → no popup on either app  
6. Disable soft flags → no popup  

---

## 12. First reply required from implementing AI

1. Confirm understanding (passenger + driver) in bullets  
2. List exact files in all 3 repos  
3. Confirm soft-only for both  
4. Implement: backend public fields → passenger gate → driver gate → optional admin card  

---

## 13. Out of scope

- EAS OTA auto-apply as replacement for store update (store CTA is the goal)
- Blocking force-update UI unless flags added as optional extra
- Changing commute plans / booking / QR features in this task

---

**End of prompt. Implement soft update for Passenger and Driver; keep all existing functionality intact.**
