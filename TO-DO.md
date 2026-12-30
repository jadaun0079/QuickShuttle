# QuickShuttle - Final Launch Blockers (To-Do List)

## 🔴 PASSENGER APP (App Store & Play Store)

### 1. Implement "Delete Account" Flow (Critical for Apple)
*   **Backend:** Create a protected route (e.g., `DELETE /api/app/profile`) to delete user profile, FCM tokens, and personal data (retain/anonymize financial records as per law).
*   **Frontend:** Add a prominent "Delete Account" button in `ProfileScreen` with a warning popup. Log out user and redirect to onboarding after successful deletion.

### 2. Add Firebase Service Files (Critical for Push Notifications)
*   Download `google-services.json` (Android) and `GoogleService-Info.plist` (iOS) from Firebase Console.
*   Place them in the project root.
*   Ensure both files are added to `.gitignore` and `.easignore` (or handled securely) so they don't leak publicly.

### 3. Configure PhonePe Production Credentials
*   Configure both backend profiles (`PHONEPE_TEST_*` and `PHONEPE_LIVE_*`), validate signed-device payments in `PHONEPE_MODE=test`, then switch only `PHONEPE_MODE=live` and restart the backend for production.

### 4. Final Binary Inspection
*   Ensure `EXPO_PUBLIC_APP_ENV` is strictly set to `"production"`.
*   After running `eas build --profile production`, verify the final Android AAB manifest (ensure unused permissions are removed) and iOS `Info.plist` (ensure purpose strings are present and arbitrary loads are disabled).

---

## 🟡 DRIVER APP (Play Store Only)

### 1. Background Location Play Console Declaration
*   Complete the App Content declaration for Background Location in Google Play Console.
*   Record and upload a short video demonstrating: Duty Accept -> Start Trip -> Background Location Prominent Disclosure -> System Permission Prompt -> App Minimized with Persistent Notification visible -> End Trip (tracking stops).

### 2. Restrict Google Maps API Key
*   Go to Google Cloud Console.
*   Restrict the key to "Android Apps" using the Driver app's Package Name (`com.montythakur.quickshuttledriverapp`) and the Production EAS SHA-1 fingerprint.
*   Restrict API usage specifically to "Maps SDK for Android".

### 3. Verify Target SDK (Android 15+)
*   After generating the final AAB via `eas build --platform android --profile production`, inspect it to ensure `targetSdkVersion >= 35` (Google's latest requirement).

### 4. Confirm Production Release Signing
*   Ignore the local `build.gradle` debug signing. Ensure EAS is configured to use your actual production upload keystore for the final build, not a debug key.

### 5. Final Manifest Check
*   Verify the final AAB does NOT contain `RECORD_AUDIO`, `SYSTEM_ALERT_WINDOW`, or old external storage permissions (even from dev-clients).




1. Apple Developer Account Setup (Sabse Zaroori aur Lamba Kaam)
Apple mein account do tarah ke hote hain: Individual aur Company/Organization. Agar ye app kisi company ke naam par aayegi (jaise "QuickShuttle Pvt Ltd"), toh owner ko ye cheezein arrange karni padengi:

$99/Year ki Fees: Owner ko apne credit card se Apple ko har saal $99 (approx ₹8,200) pay karne honge.

D-U-N-S Number (For Company Account): Agar owner company ke naam se account bana raha hai, toh use ek D-U-N-S number chahiye hota hai (ye ek global company identifier hai). Ye free mein mil jata hai par aane mein 5 se 15 din lagte hain. Owner ko ye apply karna padega.

Legal Entity Name & Website: Company ka exact legal naam aur official website (jaise quickshuttle.in).

2. App Branding & Listing Assets (Jo user ko App Store par dikhega)
Jab aap app upload karoge App Store Connect par, toh ye details form mein bharni hoti hain:

App Name: Max 30 characters (e.g., QuickShuttle - Bus Tickets).

Subtitle: Max 30 characters (e.g., Book daily premium shuttle rides).

Description: App kya karti hai, uski poori detail.

Keywords: 100 characters ki limit hoti hai (e.g., bus, travel, shuttle, ticket, gurugram).

App Icon: 1024x1024 pixels ka ekdum clean logo (bina kisi transparent background ke).

Screenshots: Owner se exact screens confirm kar lo. Apple ko alag-alag iPhone sizes (iPhone 6.5" aur 5.5") ke liye 3 se 5 high-quality screenshots chahiye hote hain (jaise Home, Booking, Live Tracking).

3. Legal aur Support URLs (Mandatory for Apple)
Apple privacy ko lekar bohot strict hai. Aapko owner se ye 3 live links (website URLs) mangne honge:

Privacy Policy URL: Ek proper webpage jahan likha ho ki aap user ka data (location, phone number) kaise use karte ho. (Apple check karega ki link sach mein chal raha hai ya nahi).

Terms and Conditions URL: Booking aur cancellation ke rules.

Support URL: Ek contact page jahan user madad ke liye pahunch sake (email ID ya phone number ke sath).

4. Apple Review Team Ke Liye "Demo Account"
Jab aap app review ke liye bhejoge, toh Apple ka ek asli insaan app ko download karke test karega.

Kyunki aapki app mein Login/Signup hai, aapko Apple ko ek Test Account (ID aur Password) dena padega.

E.g., ID: applereview@quickshuttle.in, Password: TestPassword@123.

Note: Is account ke wallet mein thode dummy paise add kar dena ya backend se iski booking free kar dena, taaki Apple wala bina asli payment kiye booking flow test kar sake.

5. Financial & Business Compliance
Kyunki app mein physical rides book ho rahi hain (PhonePe ke through):

PhonePe Live Credentials: Owner ka PhonePe PG account fully KYC verified aur live mode mein hona chahiye.

Tax Details: Jab owner Apple Developer account banayega, toh usme bank account details aur Tax forms (India ke liye W-8BEN form) fill karna padega (ye owner khud apne Apple dashboard mein karega).

Aapka Action Plan:
Owner ko bas ye bol do ki "Sabse pehle aap D-U-N-S number apply karke Apple Developer Account ($99) kharid lo, kyunki usme approval aane mein 1 se 2 hafte lag sakte hain." Baaki screenshots aur URLs ka kaam aap development ke sath-sath final kar sakte ho.

payment flow full booking, cancel, refund
combo offer flow 
notifications for both passenger and driver app
live tracking
one point to second point redirection flow on driver app
duty alert 
history 
earning
full testing
chatting
mail for help and support

---

## MSG91 LIVE PRODUCTION SETUP - OTP AND DUTY OWNER CALL

- [ ] Create a backend-only MSG91 auth key with OTP and Voice access.
- [ ] Complete India DLT registration and approve the QuickShuttle sender/header.
- [ ] Create the OTP template and set `MSG91_OTP_TEMPLATE_ID`.
- [ ] Provision `MSG91_VOICE_CALLER_ID` and create the duty escalation Voice template.
- [ ] Put the dashboard Voice template name in `MSG91_VOICE_FLOW_ID`.
- [ ] Set one canonical `ADMIN_PHONE_NUMBER` in `+91XXXXXXXXXX` format.
- [ ] Keep every MSG91 credential only in backend environment/secrets.
- [ ] Test passenger signup/reset/contact OTP and driver/admin reset OTP.
- [ ] Test invalid, expired, retry, and rate-limit OTP cases.
- [ ] Configure Nodemailer SMTP and test booking, cancellation, trip-status/delay, and SOS emails.
- [ ] Confirm Alert 1/2/3 remain single-delivery and acceptance stops escalation.
- [ ] Confirm no-accept triggers exactly one audible owner call after alert 3.
- [ ] Verify the stored call UUID/CRQID and final status against MSG91 Voice logs.
- [ ] Configure balance alerts and monitor OTP and Voice delivery failures.
- [ ] Validate Passenger and Driver flows on physical iOS and Android builds.

Full setup and deployment order: [MSG91 OTP and Voice Flow](./MSG91_OTP_VOICE_FLOW.md).
