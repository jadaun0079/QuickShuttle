# Google Maps API Keys: Kahan Se Nikale Aur Kahan Paste Kare

Ye file sirf Google Maps API keys ke setup ke liye hai. Isme bataya gaya hai:

- Kaunsi API key banani hai
- Google Cloud me kaunsi API enable karni hai
- Restriction kya rakhna hai
- Key ko kis file me kis variable me paste karna hai

## 1. Google Cloud Project

Google Cloud Console open karo:

```text
https://console.cloud.google.com/
```

Project select karo:

```text
QuickShuttle / quickshutle
```

Phir:

```text
APIs & Services -> Library
```

Yahan required APIs enable karo.

## 2. Required Keys Summary

| Key | Use | Restriction | Paste location |
|---|---|---|---|
| Android Native Maps Key | Passenger APK + Driver APK map tiles | Android apps | Passenger + Driver env |
| iOS Native Maps Key | Passenger iOS map tiles | iOS apps | Passenger env |
| Backend Maps Key | Route distance, directions, places | Server IP | Backend env |
| Admin Web Maps Key | Admin panel map UI | Website | Frontend env |

## 3. Android Native Maps Key

Is key ka use Android APK me map show karne ke liye hota hai.

### API Enable Karo

Google Cloud:

```text
APIs & Services -> Library
```

Enable:

```text
Maps SDK for Android
```

### Key Create Karo

```text
APIs & Services -> Credentials -> Create credentials -> API key
```

Key ka naam rakho:

```text
QuickShuttle Android Native Maps Key
```

### Restriction Set Karo

Application restrictions:

```text
Android apps
```

Android restrictions me rows add karo.

Passenger app:

```text
Package name:
com.quickshuttle.passenger

SHA-1:
Passenger EAS SHA-1
```

Driver app:

```text
Package name:
com.montythakur.quickshuttledriverapp

SHA-1:
48:8F:18:C7:68:FA:C2:E3:01:7A:57:B0:91:7F:13:64:0C:E9:17:5E
```

API restrictions:

```text
Restrict key -> Maps SDK for Android
```

Click:

```text
Save
```

### Passenger SHA-1 Kaise Nikale

Terminal:

```powershell
cd C:\Users\Lenovo\Desktop\gitrepos\PassengerApp
eas credentials -p android
```

Select:

```text
Android
preview / production
Keystore: Manage everything needed to build your project
View credentials
```

Copy:

```text
SHA1 Fingerprint
```

### Driver SHA-1 Kaise Nikale

Terminal:

```powershell
cd C:\Users\Lenovo\Documents\GitHub\DriverQuickShuttle\quickshuttle-driver-app
eas credentials -p android
```

Same menu me `SHA1 Fingerprint` milega.

### Android Key Kahan Paste Karni Hai

Passenger app:

```text
C:\Users\Lenovo\Desktop\gitrepos\PassengerApp\.env
```

Paste:

```env
EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY=YOUR_ANDROID_NATIVE_MAPS_KEY
```

Passenger EAS build env:

```text
C:\Users\Lenovo\Desktop\gitrepos\PassengerApp\eas.json
```

Key banne ke baad `development`, `preview`, aur `production` env me paste:

```json
"EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY": "YOUR_ANDROID_NATIVE_MAPS_KEY"
```

Important:

```text
eas.json me blank value "" mat rakho. EAS blank env value ko invalid maan leta hai.
Jab tak key nahi bani, line ko eas.json se hata kar rakho.
```

Driver app:

```text
C:\Users\Lenovo\Documents\GitHub\DriverQuickShuttle\quickshuttle-driver-app\.env
```

Paste:

```env
EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY=YOUR_ANDROID_NATIVE_MAPS_KEY
```

Driver EAS build env:

```text
C:\Users\Lenovo\Documents\GitHub\DriverQuickShuttle\quickshuttle-driver-app\eas.json
```

Key banne ke baad `development`, `preview`, aur `production` env me paste:

```json
"EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY": "YOUR_ANDROID_NATIVE_MAPS_KEY"
```

Important:

```text
Blank value "" mat rakho. Key paste karo ya line remove rakho.
```

## 4. Passenger iOS Native Maps Key

Ye key Passenger iOS app ke liye hai.

### API Enable Karo

Enable:

```text
Maps SDK for iOS
```

### Key Create Karo

```text
APIs & Services -> Credentials -> Create credentials -> API key
```

Name:

```text
QuickShuttle Passenger iOS Maps Key
```

### Restriction Set Karo

Application restrictions:

```text
iOS apps
```

Bundle ID:

```text
com.quickshuttle.passenger
```

API restrictions:

```text
Restrict key -> Maps SDK for iOS
```

Click:

```text
Save
```

### iOS Key Kahan Paste Karni Hai

Passenger app:

```text
C:\Users\Lenovo\Desktop\gitrepos\PassengerApp\.env
```

Paste:

```env
EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY=YOUR_IOS_NATIVE_MAPS_KEY
```

Passenger `eas.json`:

```json
"EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY": "YOUR_IOS_NATIVE_MAPS_KEY"
```

Blank value mat rakho. Key ready na ho to line remove rakho.

## 5. Backend Maps Key

Backend key ka use admin route creation, route distance, directions, places search ke liye hota hai.

### APIs Enable Karo

Enable:

```text
Routes API
Directions API
Places API
```

Optional agar geocoding backend se karni ho:

```text
Geocoding API
```

### Key Create Karo

Name:

```text
QuickShuttle Backend Maps Key
```

### Restriction Set Karo

Application restrictions:

```text
IP addresses
```

Add:

```text
Your backend server public IP
```

API restrictions:

```text
Routes API
Directions API
Places API
Geocoding API, only if used
```

### Backend Key Kahan Paste Karni Hai

Backend file:

```text
c:\Users\Lenovo\Documents\GitHub\QuickShuttle\backend\.env
```

Paste:

```env
GOOGLE_MAPS_ROUTES_API_KEY=YOUR_BACKEND_MAPS_KEY
GOOGLE_MAPS_DIRECTIONS_API_KEY=YOUR_BACKEND_MAPS_KEY
GOOGLE_MAPS_PLACES_API_KEY=YOUR_BACKEND_MAPS_KEY
```

Backend server par bhi same env update karo, phir restart:

```powershell
pm2 restart quickshuttle
```

## 6. Admin Web Maps Key

Admin panel ke browser map ke liye ye key chahiye.

### APIs Enable Karo

Enable:

```text
Maps JavaScript API
Places API
```

### Key Create Karo

Name:

```text
QuickShuttle Admin Web Maps Key
```

### Restriction Set Karo

Application restrictions:

```text
Websites
```

Website restrictions:

```text
https://quickshuttle.in/*
https://www.quickshuttle.in/*
http://localhost:5173/*
http://localhost:5174/*
```

API restrictions:

```text
Maps JavaScript API
Places API
```

### Admin Web Key Kahan Paste Karni Hai

Frontend file:

```text
c:\Users\Lenovo\Documents\GitHub\QuickShuttle\frontend\.env
```

Paste:

```env
VITE_GOOGLE_MAPS_JS_API_KEY=YOUR_ADMIN_WEB_MAPS_KEY
VITE_GOOGLE_MAPS_PLACES_API_KEY=YOUR_ADMIN_WEB_MAPS_KEY
```

## 7. Passenger Mobile Geocoding Key

Passenger app home screen agar current location se city detect karta hai, to mobile se Geocoding API call ho sakti hai.

Recommended production setup:

```text
Use backend endpoint for geocoding instead of mobile key.
```

Simple current setup ke liye agar mobile geocoding key lagani ho:

### API Enable Karo

```text
Geocoding API
```

### Restriction

Best: separate key banao.

For Android only:

```text
Application restrictions -> Android apps
Package -> com.quickshuttle.passenger
SHA-1 -> Passenger EAS SHA-1
API restrictions -> Geocoding API
```

### Paste

Passenger `.env`:

```env
EXPO_PUBLIC_GOOGLE_GEOCODING_API_KEY=YOUR_GEOCODING_KEY
```

Passenger `eas.json`:

```json
"EXPO_PUBLIC_GOOGLE_GEOCODING_API_KEY": "YOUR_GEOCODING_KEY"
```

Blank value mat rakho. Key use nahi karni ho to line remove rakho.

## 8. Final Build Commands

Passenger APK:

```powershell
cd C:\Users\Lenovo\Desktop\gitrepos\PassengerApp
npx expo config --json
eas build -p android --profile preview --clear-cache
```

Driver APK:

```powershell
cd C:\Users\Lenovo\Documents\GitHub\DriverQuickShuttle\quickshuttle-driver-app
npx expo config --json
eas build -p android --profile preview --clear-cache
```

## 9. Before Testing

Check these:

- Google Cloud me key save ho chuki ho.
- Save button pending na ho.
- Maps SDK for Android enabled ho.
- Android native key me passenger package + SHA-1 added ho.
- Android native key me driver package + SHA-1 added ho.
- Passenger `eas.json` me key paste ho.
- Driver `eas.json` me key paste ho.
- Fresh APK install ho, old APK nahi.

## 10. Quick Troubleshooting

| Problem | Reason |
|---|---|
| Expo Go me map dikh raha, APK me blank | APK package/SHA-1 key restriction wrong |
| Passenger blank, driver works | Passenger package/SHA-1 missing or passenger env/eas key wrong |
| Driver blank, passenger works | Driver package/SHA-1 missing or driver env/eas key wrong |
| Dono blank | Maps SDK for Android disabled, billing issue, key not saved, or old APK |
| Map tiles dikh rahe, route line nahi | Backend Routes/Directions key issue |
