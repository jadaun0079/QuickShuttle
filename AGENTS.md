---
description: 
alwaysApply: true
---

# ⚡ QuickShuttle Passenger App - Ultimate Engineering Rules

### 1. Stack & Architecture
Use ES6+ JavaScript/JSX ONLY. Strictly NO TypeScript.

**Domain Folder Structure (Mandatory)**
Organize by **feature / domain** at the repo root (or inside `components/`). **Do not** dump new features into a flat `screens/` or `components/` root.

| Area | Folder | Contents |
|------|--------|----------|
| Routing only | `app/` | Expo Router route files; keep thin (import from domain `screens`). |
| Auth & Session | `components/auth/` | `AuthContext.jsx`, `auth/screens/*` (Login, OTP verification). |
| Search & Discovery | `components/search/` | `search/screens/*`, `search/components/*` (Route selection, Date pickers). |
| Booking & Seats | `components/booking/` | `BookingContext.jsx`, `booking/screens/*` (Seat layout, Passenger details). |
| Payments | `components/payment/` | `payment/screens/*` (Checkout, Success/Fail screens). |
| Tickets & Tracking | `components/ticket/` | `ticket/screens/*` (PNR status, Active trip tracking, Boarding pass). |
| Profile & History | `components/profile/` | `profile/screens/*`, `profile/components/*` (Edit profile, Past bookings). |
| Shared UI & Shell | `components/common/` | `common/components/*` (e.g., `GlassTabBar`, `HeroHeader`), `common/theme.js`. |
| Cross-cutting | `constants/`, `services/`, `utils/`, `hooks/` | No feature UI here. |

**File Size Limit:** NEVER let a single component/screen exceed 250 lines of code. If it gets larger, break the UI into smaller, reusable child components inside that domain’s `components/`.

### 2. The "Strict Scope" Rule (AI Modification Rule)
**ONLY apply the exact changes requested.** Do NOT modify, remove, refactor, or affect any other functionality, UI, structure, or logic outside the scope of the prompt. 
* Do not "clean up" unrelated code.
* After updating, return the full updated code, unless explicitly asked to return only the modified section.

### 3. API Standards & Security (Strict)
* **Centralized API:** NEVER hardcode API URLs/endpoints in UI screens or random files. All API calls MUST be wrapped and consumed ONLY via `services/api.js`. Import them from there.
* **Secure Storage:** NEVER store sensitive data (like JWT tokens) in plain `AsyncStorage`. You MUST use `expo-secure-store` for authentication tokens.

### 4. Styling & UI (Premium App Focus)
* **Framework:** Use NativeWind (Tailwind CSS) exclusively. No inline styles unless absolutely necessary for dynamic animations. Design must be modern, premium, and use Glassmorphism/modern UI trends where appropriate.
* **Strict Theme Usage:** * Always use theme colors defined in `tailwind.config.js` and `constants/theme.js` (e.g., `primary`, `secondary`, `shuttle-dark`). 
    * **Strictly avoid hardcoded hex colors** in JSX files. UI must always reflect the exact brand theme.
    * **Approved Gradients (Homepage Hero & Primary CTA):** `["#003152", "#0c5a77", "#2aa6cf"]` — start `{x:0, y:0}` end `{x:1, y:1}`. When used for horizontal buttons use start `{x:0, y:0.5}` end `{x:1, y:0.5}`. Store these in `constants/theme.js` under `theme.gradients.hero` rather than hardcoding in JSX.
* **Safe Area & Clickable Elements:** * Use `react-native-safe-area-context` (`SafeAreaView`, `useSafeAreaInsets`).
    * **Crucial:** Keep all clickable elements (Buttons, Tabs, Back Icons) strictly AWAY from the absolute edges of the screen (notches, status bars, and iPhone bottom home indicator). NEVER place a touchable item where the OS safe area will block the click.

### 4a. Offer / Discount Card Colors (Mandatory)
**NEVER use brand/theme colors (`--shuttle-dark`, `--shuttle-mid`, `--shuttle-light`, etc.) as the background of offer, coupon, or promo cards.** These cards MUST use only the dedicated offer-card color tokens defined in `globals.css` (web) or `constants/theme.js` (mobile).

| Token (web CSS var) | Mobile key | Color |
|---|---|---|
| `--offer-card-coral` | `THEME_COLORS.offerCardCoral` | `#FF5A5F` — Coral Red |
| `--offer-card-green` | `THEME_COLORS.offerCardGreen` | `#059669` — Emerald |
| `--offer-card-violet` | `THEME_COLORS.offerCardViolet` | `#6D28D9` — Deep Violet |
| `--offer-card-amber` | `THEME_COLORS.offerCardAmber` | `#D97706` — Amber |
| `--offer-card-rose` | `THEME_COLORS.offerCardRose` | `#BE185D` — Rose |

- **Web JSX:** `bg-[var(--offer-card-coral)]` etc. — never `bg-[#FF5A5F]`.
- **Mobile RN:** `theme.offerCards[index % theme.offerCards.length]` for cycling.
- To change a colour globally, edit ONLY the token in `globals.css` / `constants/theme.js`.

### 5. Performance & State (The Re-render Rule)
* **Prevent Re-renders:** When rendering lists (like seat layouts or bus search results), you MUST use `useMemo` for heavy calculations and `useCallback` for functions. 
* **No Magic Strings:** Never hardcode status values like "Confirmed", "Pending", or "Cancelled". Create a central `constants.js` file and use Enums.

### 6. Error Handling & Cleanup
* All async operations MUST be wrapped in `try-catch` blocks.
* Show user-friendly toast/alert messages on the frontend for network or validation errors. No silent failures.
* **Memory Leaks:** Always clean up intervals (timers for OTP/booking holds) inside `useEffect` return functions.
* **No Console Logs:** DO NOT leave `console.log()` in production-ready components.

### 7. Documentation
After any new feature, API change, or adding an NPM package (e.g., for payments or haptics), update `README.md` immediately.

### 8. Loading State — Always Use `LoadingSpinner` (Mandatory)
**NEVER use `<ActivityIndicator />` for full-screen / page-level loading states.** Always use the shared `<LoadingSpinner />` from `@/common/components/LoadingSpinner`. It renders `assets/loader.gif` via `expo-image` and is the single consistent loader across the entire app.
* Import: `import { LoadingSpinner } from "@/common/components/LoadingSpinner";`
* Full-screen usage: `if (loading) return <LoadingSpinner />;`
* `ActivityIndicator` is only acceptable for inline micro-spinners inside buttons (e.g., submit button while processing).

### 9. Back Navigation (Mandatory Rule)
**ALWAYS use `router.back()` for back button presses and hardware back gestures.** Never use `router.replace(previousScreen)` for navigating backwards — this destroys the navigation stack and sends users to the home screen instead of the previous page.
* **Pattern:** `onPress={() => router.canGoBack() ? router.back() : router.replace("/(passenger)")}` — always guard with `canGoBack()`.
* This applies to ALL back icons, FlowBackButton presses, and Android hardware back button handlers.
* `router.replace` is ONLY valid for intentional one-way navigation (e.g., post-login redirect, post-payment success/fail redirect).

### 10. Notifications — production OS drawer & parity (mandatory)
* **Production behaviour:** Any passenger-facing notification (offers, bookings, trip alerts, payments, etc.) MUST be implemented so **release / store builds** show alerts in the **system notification shade / heads-up** like other apps: backend **FCM (Android)** + **APNs (iOS)**, **device token registration**, Android **notification channels** (correct importance and channel IDs), and iOS **permissions / categories** as required. **Do not** treat **in-app list + Socket.IO only** as complete for production — that does not cover **killed or background** delivery.
* **Foreground / resume:** You may use **Socket.IO** and **local notifications** (`expo-notifications`) for instant UI and resume catch-up; keep logic **AppState-aware** and avoid duplicate spam across platforms.
* **Expo Go:** Treat as **dev-only**; real drawer delivery when the app is not running must be verified on **EAS development or production builds** on **both Android and iOS** (Expo Go on Android has remote push limitations from SDK 53+).
* **Dual platform (strict):** Notification code paths, permissions, and UX MUST be validated on **iOS and Android** before the feature is considered done — never ship Android-only or iOS-only notification behaviour for shared flows without an equivalent on the other OS.

### 11. iOS + Android — implementation discipline (mandatory)
* The passenger app ships on **both platforms**. For **every** change (not only UI), confirm it runs correctly on **iPhone and Android** (safe areas, back behaviour, permissions, notifications). Use `Platform.OS` or platform-specific files only where the platform requires it; do not merge code that only works on one OS unless the other is explicitly handled or out of scope.
