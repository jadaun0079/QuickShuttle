# QuickShuttle Passenger + Driver Partner Store Release Audit

Audit date: August 3, 2026  
Scope: Passenger app, Driver Partner app, backend APIs, public legal pages, iOS App Store, and Google Play  
Result: Source-level blockers found and fixed. Do not submit the apps until the external checks in this document are completed.

This is an engineering and store-policy audit, not a legal opinion. Indian privacy, consumer,
transport, employment/partner, and tax language should receive final review from qualified counsel.

## 1. Current mandatory store requirements checked

### Apple App Store

- Apps submitted now must be built with Xcode 26 or later and the iOS 26 SDK.
- App Review must receive a stable build, accurate metadata, working backend, complete review notes,
  and reusable access to every authenticated feature.
- A privacy policy must be present in App Store Connect and accessible inside the app. It must
  explain collection, use, sharing, retention, deletion, and consent withdrawal.
- An app that creates accounts must allow account deletion inside the app.
- Location access must be directly relevant, requested in context, and explained by a specific
  purpose string. Background location receives additional scrutiny.
- Promotional push notifications require explicit opt-in and an in-app opt-out. Essential service
  notifications cannot be required for unrelated core functionality.
- Apps containing user-generated content must filter objectionable content, provide reporting and
  user blocking, act on reports, and publish support contact details.
- App Privacy answers must include data collected by the app and third-party SDKs. Required-reason
  API privacy manifests must be present in the final archive.
- The updated age-rating questionnaire and EU Digital Services Act trader-status task must be
  completed where applicable.

Official references:

- [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- [Upcoming App Store submission requirements](https://developer.apple.com/news/upcoming-requirements/)
- [App privacy details](https://developer.apple.com/app-store/app-privacy-details/)
- [Manage App Privacy in App Store Connect](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-app-privacy/)
- [Required-reason API privacy manifests](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api)

### Google Play

- New apps and updates must target the API level required on the submission date. From August 31,
  2026, Android 16 / API 36 is required for new apps and updates.
- Apps targeting Android 15 or later must support 16 KB memory pages. Any extension ended May 31,
  2026, so the final AAB must be checked in Play Console.
- Data Safety and a public privacy policy are mandatory and must match real collection and sharing,
  including SDK behavior.
- Apps that create accounts must offer in-app deletion and a public web page where deletion can be
  requested. The Data deletion form must name the retained data and retention reasons.
- Background location must be core functionality. The app needs a prominent disclosure before the
  runtime location prompt, a Play Console declaration, and a review video showing the feature.
- Android 14+ foreground-service types and Play Console declarations must match the real use. Live
  vehicle tracking is a location foreground-service use case.
- UGC apps must require Terms acceptance, define prohibited behavior, moderate content, and expose
  readily accessible report and block controls.
- Reviewers must receive reusable login credentials or a reliable OTP bypass that remains valid
  throughout review.
- New personal developer accounts created after November 13, 2023 must complete a closed test with
  at least 12 opted-in testers for 14 continuous days before applying for production access. New
  personal accounts must also verify a real Android 10+ device.

Official references:

- [Target API level requirements](https://developer.android.com/google/play/requirements/target-sdk)
- [16 KB page-size support](https://developer.android.com/guide/practices/page-sizes)
- [Data Safety](https://support.google.com/googleplay/android-developer/answer/10787469)
- [Account deletion requirements](https://support.google.com/googleplay/android-developer/answer/13327111)
- [Background location policy](https://support.google.com/googleplay/android-developer/answer/9799150)
- [Prominent disclosure and consent](https://support.google.com/googleplay/android-developer/answer/11150561)
- [Foreground-service declarations](https://support.google.com/googleplay/android-developer/answer/16965181)
- [User-generated content policy](https://support.google.com/googleplay/android-developer/answer/9876937)
- [App access for reviewers](https://support.google.com/googleplay/android-developer/answer/15748846)
- [New personal-account testing](https://support.google.com/googleplay/android-developer/answer/14151465)
- [New personal-account device verification](https://support.google.com/googleplay/android-developer/answer/14316361)

## 2. Source issues fixed

### Passenger app

- Corrected the configured privacy URL from `/privacy` to `/privacy-policy`; a web redirect was also
  added for older links.
- Replaced generic iOS location and photo strings with feature-specific explanations in Expo config
  and the committed native `Info.plist`.
- Removed the automatic location request when the live-tracking screen opens. Passenger location is
  now requested only after a user selects a location action.
- Fixed the iOS profile-photo rationale so `Not now` no longer opens the OS permission prompt.
- Kept Android broad media/storage, microphone, and overlay permissions blocked.
- Prevented offer notifications from becoming remote or local promotional OS alerts without a
  separate marketing opt-in. Offers remain available in the in-app inbox.
- Added report and Driver block/unblock controls to both Passenger chat surfaces. The backend now
  enforces user blocking and objectionable-content filtering.
- Updated Expo to the compatible SDK 54 patch and Axios to the current security release.
- Removed the obsolete local EAS CLI dependencies and changed build scripts to use `npx eas-cli`.
- Updated the shared full-page loader to render the approved GIF with `expo-image`.

Generated production configuration confirms:

- iOS bundle ID: `com.quickshuttle.passenger`
- Android package: `com.quickshuttle.passenger`
- iPad support: disabled
- iOS arbitrary HTTP loads: disabled
- Android permissions: fine/coarse foreground location, notifications, and vibration only
- No Passenger background location, camera, microphone, broad media, or storage permission
- Expo SDK 54 / React Native 0.81 resolves Android target and compile SDK 36 with NDK 27

### Driver Partner app

- Added the missing iOS bundle ID `com.quickshuttle.driver`. The previous generated value was the
  invalid placeholder `com.placeholder.appid`.
- Added iOS build number, production push entitlement, export-compliance flag, phone-only support,
  and production ATS protection.
- Removed the hardcoded Android target SDK 35 override. SDK 54 now resolves target/compile SDK 36.
- Added specific foreground/background location, camera, and photo purpose strings.
- Added the Secure Store config plugin and disabled Face ID text because Face ID is not used.
- Disabled microphone/audio recording and broad photo/storage permissions. Preserved Camera only
  for passenger QR scanning after resolving a plugin conflict that removed it.
- Changed the background-location flow so the prominent disclosure is shown before the first
  location runtime prompt. It identifies precise data, recipients, active-trip purpose, background
  behavior, and when tracking stops.
- Background tracking starts only when background permission is granted. Declining the disclosure
  leaves foreground tracking only.
- Changed the Android foreground-service notification to explain that active-trip location is being
  shared with booked passengers and dispatch.
- Removed the unused production iOS `fetch` background mode; `location` remains.
- Fixed iOS push-token registration so a raw APNs token is not incorrectly stored as an FCM token.
- Fixed profile-photo permission behavior: Android uses the system picker, while iOS shows a
  cancellable rationale before the OS prompt.
- Added signed-in Profile links for Privacy, Terms, public account-deletion instructions, and
  Contact Support; legal links also remain visible before login.
- Added report and Passenger block/unblock controls to direct chat.
- Updated Expo and Expo Updates to compatible SDK 54 patches and Axios to the security release.
- Removed the obsolete local EAS CLI dependency and updated the shared loading component.

Generated production configuration confirms:

- iOS bundle ID: `com.quickshuttle.driver`
- Android package: `com.quickshuttle.driver`
- iPad support: disabled
- iOS arbitrary HTTP loads: disabled
- iOS background mode: location only
- Android permissions: precise/approximate/background location, location foreground service,
  camera, notifications, and internet
- No microphone, audio, broad media/storage, or overlay permission
- Expo SDK 54 / React Native 0.81 resolves Android target and compile SDK 36 with NDK 27

### Backend and public legal pages

- Added `/account-deletion` with in-app steps, unauthenticated email-request instructions,
  verification notice, deleted-data categories, and retained-data categories.
- Added `/privacy` redirect to the canonical policy.
- Updated Privacy Policy to disclose actual Driver profile, licence, emergency-contact, blood-group,
  earnings, foreground/background location, sharing, permissions withdrawal, and deletion behavior.
- Updated Terms to cover Driver Partner duties, active-trip location, QR data restrictions, safe app
  use, prohibited chat content, reports, and user blocking.
- Added server-side direct-chat filtering, persistent message reports, support-email escalation, and
  passenger/driver blocking across bookings.
- Account deletion now also removes the deleting user's chat blocks and safety reports.
- Updated backend runtime packages with direct advisories and set the backend runtime to Node 22+.
- Updated public-web Axios and React Router. The current React Router audit finding concerns RSC
  mode; this project is a Vite client-side SPA and does not enable React Server Components.

## 3. Data declarations to enter in the consoles

The answers below must be reconciled against the final binaries and production backend before
submission. Select “used for tracking” only if data is combined across third-party apps/sites for
advertising or broker purposes; no such SDK or behavior was found in this audit.

### Passenger App Privacy / Data Safety

Declare, as applicable:

- Contact information: name, email, phone number
- Other personal information: age/date of birth, gender, city, saved passenger details
- User content: profile photo, support requests, passenger-driver messages, reviews
- Purchases: booking history, transaction/payment status, refund and wallet records
- Financial information: limited payment method category and provider transaction references;
  QuickShuttle does not collect UPI PIN, CVV, or full card number
- Location: foreground precise/approximate location when the user chooses a location feature;
  no continuous Passenger background location
- Identifiers: account/user ID, push token, and device/app identifiers used for service delivery
- App activity/diagnostics only if the final build or production service actually records them

Purposes include app functionality, account management, customer support, fraud prevention,
security, and essential communications. Passenger and booking data is linked to the account until
deletion or anonymization. Payment data is shared with PhonePe; mapping/geocoding data may be
processed by Apple/Google map services; push data is processed by FCM, APNs, and Expo.

### Driver Partner App Privacy / Data Safety

Declare, as applicable:

- Contact information: name, email, phone, address
- Identifiers and verification: driver/account ID, driving-licence number/expiry, verification data
- Other personal information: date of birth, emergency-contact details, experience, operator/vehicle
- Health information: blood group
- Financial information: trip earnings and related operational records
- User content: profile photo and passenger-driver messages
- Precise location: foreground and background during an active assigned trip
- App activity: duty acceptance, route/stop progress, QR boarding scans, trip history
- Device identifiers: FCM/Expo push tokens and operational device/app identifiers

Driver precise location is linked to the verified Driver account and is shared with booked
passengers and authorized dispatch/operations users during an active trip. It is not sold and is not
used for advertising tracking.

## 4. Required console declarations and reviewer notes

### Google Play — Driver background location

Use a declaration materially consistent with:

> During an active assigned shuttle trip, QuickShuttle Partner collects precise location in the
> foreground and background and shares the live shuttle position with booked passengers and
> authorized QuickShuttle dispatch. This enables live tracking, automated stop arrival, and route
> progress when the app is not open. Collection starts only after the driver starts the trip and
> stops when the trip ends. Without this access, the driver can use non-trip features but cannot
> provide required background live tracking.

Upload a real-device video showing, in order: approved Driver login, assigned duty, Start Trip,
prominent disclosure, foreground location prompt, background location prompt/settings flow,
Android ongoing foreground-service notification, Passenger live map receiving movement, and End
Trip stopping the notification/tracking. Complete both the Background Location and Foreground
Service `location` declarations.

### Apple — Driver review note

Explain that the app is restricted to verified QuickShuttle/operator drivers, location is core to
operating an active assigned trip, and passengers with bookings see the moving shuttle. Give exact
steps to start/end a review trip and state that the blue background-location indicator may appear on
iOS. Provide an active Driver demo account and a prepared review schedule.

### Reviewer access for both stores

- Provide one reusable Passenger phone/password account that does not require a reviewer-owned OTP.
- Provide one reusable Driver account with an assigned upcoming and active-test journey.
- Keep accounts, test booking, payment sandbox/live-safe route, backend, socket service, and test
  schedule working for the entire review period.
- If any verification step still requires OTP, give a documented permanent review bypass or fixed
  OTP in the console instructions. Do not ask reviewers to contact support.

## 5. External blockers before submission

These cannot be proven or completed from source code alone:

1. Deploy the backend and frontend together. Confirm these live URLs show the intended content, not
   the SPA fallback: `/privacy-policy`, `/terms`, `/refund-cancellation-policy`, `/contact`, and
   `/account-deletion`.
2. Create fresh EAS production builds for Passenger and Driver on both platforms. Confirm the iOS
   build log uses Xcode 26+ / iOS 26 SDK.
3. Inspect the final IPA privacy report and validate all embedded SDK privacy manifests. Passenger
   native iOS has privacy-manifest aggregation enabled; Driver uses managed prebuild and included SDK
   manifests, but the final archives remain authoritative.
4. Upload each AAB to Play internal testing and confirm target API 36, 16 KB page compatibility, no
   debug certificate, no unexpected permissions, and no pre-launch crashes/ANRs.
5. Verify EAS Android upload keystores, Apple distribution/provisioning profiles, APNs keys, Firebase
   service-account credentials, and release push delivery. EAS injects release signing into Gradle,
   but the final artifact certificate must still be checked.
6. Restrict Android Google Maps keys by package plus release SHA-1/SHA-256, the iOS key by bundle ID,
   and the web key by approved HTTPS referrers. Rotate any unrestricted key.
7. Test PhonePe production order, return/deep link, webhook authorization, payment verification,
   failed payment, full/partial cancellation, and refund on physical iPhone and Android devices.
8. Test permission decline, limited photo access, permanent denial/settings recovery, notification
   denial, foreground location, Driver background location, force-close/relaunch behavior, and trip
   end on a physical iPhone and Android device. Expo Go is not acceptable for push/background tests.
9. Complete App Store App Privacy, age rating, export compliance, content rights, review notes,
   availability, screenshots, support URL, privacy URL, and EU trader status if distributing in the
   EU.
10. Complete Play Data Safety, Data deletion, App access, Ads (`No`, unless ads are added), Content
    rating with user interaction/UGC, Background Location, Foreground Service, target audience,
    privacy URL, store listing, screenshots, and developer-account verification.
11. If the Play account is a new personal account, complete the 12-testers/14-days closed test and
    device verification. If QuickShuttle is being published as a business, confirm whether an
    Organization account and D-U-N-S verification is appropriate before creating the account.
12. Install or update CocoaPods 1.15.2+ for local iOS builds. EAS cloud builds supply their own
    tooling, but local archive validation currently cannot run on this machine.

## 6. Validation performed

- Passenger ESLint: passed
- Driver ESLint: passed
- Backend Node tests: passed, including chat-filter tests
- Public frontend production build: passed
- Expo dependency compatibility check: passed after SDK patch updates
- Passenger production Android and iOS exports: passed
- Driver production Android and iOS exports: passed
- Driver Expo project health checks: 18/18 passed
- Passenger Expo project health checks: 17/18 passed; the only failure is the local CocoaPods
  installation described in Section 5
- Passenger generated production config: inspected
- Driver generated production config: inspected
- Passenger/Driver icon source: 1024×1024 RGB with no alpha
- Backend changed-file syntax checks: passed
- Direct runtime dependency advisories addressed; remaining mobile findings are inside Expo SDK 54
  build tooling and require a future tested Expo SDK migration, while remaining backend findings are
  transitive Firebase dependencies without a newer compatible Firebase Admin release

## 7. Release decision

The source is materially safer and the confirmed code/configuration rejection risks have been
fixed. The apps are not yet “guaranteed ready” because store-console declarations, credentials,
deployed legal pages, fresh signed artifacts, reviewer accounts, background-location video, 16 KB
artifact validation, and physical-device tests are still pending. A store approval can never be
guaranteed, but submitting before completing Section 5 creates avoidable rejection risk.

For EAS signing behavior, see [Expo Android build process](https://docs.expo.dev/build-reference/android-builds/)
and [Expo app credentials](https://docs.expo.dev/app-signing/app-credentials/). For the current Indian
privacy framework and staged enforcement, review the official [Digital Personal Data Protection
Rules, 2025](https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa)
and the [Consumer Protection rules](https://consumeraffairs.nic.in/acts-and-rules/consumer-protection/consumer-protection)
with counsel.
