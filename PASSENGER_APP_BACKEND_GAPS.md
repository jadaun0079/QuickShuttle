# QuickShuttle Passenger App — Backend Gaps

> Everything listed here **does not exist yet** in the backend.  
> Build modules in Phase order. Each module lists the exact models, endpoints, and files to touch.  
> Mark each checklist item `[x]` when done.

---

## Backend Engineering Rules

> Apply to every controller, route, model, and utility file.

- **Error handling:** Every controller function wrapped in `try-catch`. Return consistent `{ success, message, data? }` JSON.
- **No silent failures:** Log errors to console in dev; never swallow exceptions silently.
- **No hardcoded values:** Reward amounts, OTP expiry, radii — all from `process.env` or `SystemSetting` model.
- **Auth middleware:** Use `verifyPassenger` from existing middleware. Never duplicate auth logic.
- **Async patterns:** Use `async/await` throughout. No `.then()` chains in new code.
- **File size:** No controller file over ~400 lines. Extract to helper modules when it grows.
- **Documentation:** Update `README.md` and `PASSENGER_APP_BACKEND_GAPS.md` (mark done) after each module.

---

## Table of Contents

| Module | Feature | Phase | Priority |
|---|---|---|---|
| [Backend Module 1](#backend-module-1-auth--phone--password) | Auth — Phone + Password | 1 | 🔴 HIGH |
| [Backend Module 2](#backend-module-2-passenger-profile-crud) | Passenger Profile CRUD | 1 | 🔴 HIGH |
| [Backend Module 3](#backend-module-3-public-offers-endpoint) | Public Offers Endpoint | 1 | 🔴 HIGH |
| [Backend Module 4](#backend-module-4-fcm-push-notifications) | FCM Push Notifications | 2 | 🟠 MEDIUM |
| [Backend Module 5](#backend-module-5-wallet-system) | Wallet System | 3 | 🟠 MEDIUM |
| [Backend Module 6](#backend-module-6-driver--trip-rating) | Driver & Trip Rating | 3 | 🟠 MEDIUM |
| [Backend Module 7](#backend-module-7-route-subscriptions) | Route Subscriptions | 3 | 🟡 LOW |
| [Backend Module 8](#backend-module-8-quick-rebook--recent-trips) | Quick Rebook | 2 | 🟡 LOW |
| [Backend Module 9](#backend-module-9-smart-geospatial-stop-search) | Smart Geospatial Search | 3 | 🟠 MEDIUM |
| [Backend Module 10](#backend-module-10-eta-alert-at-boarding-stop) | ETA Alert at Boarding Stop | 3 | 🟠 MEDIUM |
| [Backend Module 11](#backend-module-11-trip-history-analytics) | Trip History Analytics | 3 | 🟡 LOW |
| [Backend Module 12](#backend-module-12-sos--emergency-contact--trip-share) | SOS / Emergency + Trip Share | 3 | 🟡 LOW |
| [Backend Module 13](#backend-module-13-referral-system) | Referral System | 3 | 🟠 MEDIUM |
| [Backend Module 14](#backend-module-14-in-app-chat-with-driver) | In-App Chat with Driver | 3 | 🟡 LOW |

---

---

## Backend Module 1: Auth — Phone + Password

**Phase:** 1 — must be done before any passenger app screen can ship  
**Priority:** 🔴 HIGH  
**Touches:** `models/Passenger.js`, `controllers/passengerAuthController.js`, `routes/authRoutes.js`

**Completion Checklist:**
- [x] Add `password`, `resetOTP`, `resetOTPExpires` fields to `Passenger` model
- [x] Implement `passengerLogin` (phone + bcrypt.compare + JWT)
- [x] Implement `passengerLogout` (bump `sessionVersion`)
- [x] Implement `passengerForgotPasswordSendOtp`
- [x] Implement `passengerForgotPasswordVerifyOtp`
- [x] Implement `passengerForgotPasswordReset`
- [x] Register all 5 routes in `authRoutes.js`
- [ ] Test with Postman: login wrong password (401), correct password (200 + JWT), forgot flow end-to-end
- [ ] Update `README.md`

> **Current state:** OTP-only login for passengers. No password field on `Passenger`.

### 1a. Model Change — `backend/models/Passenger.js`

Add these fields to `passengerSchema`:

```js
password: {
  type: String,
  minlength: 6,
  select: false,
  default: null,       // null means account created pre-password feature
},
resetOTP: {
  type: String,
  select: false,
},
resetOTPExpires: {
  type: Date,
  select: false,
},
```

### 1b. New Controller — `backend/controllers/passengerAuthController.js`

Add the following functions (pattern identical to `driverAuthController.js`):

| Function | Description |
|---|---|
| `passengerLogin` | Phone + password login. Find by phone, `bcrypt.compare`, issue JWT |
| `passengerLogout` | Bump `sessionVersion`, set offline |
| `passengerForgotPasswordSendOtp` | Generate OTP, save to `resetOTP`/`resetOTPExpires`, send SMS |
| `passengerForgotPasswordVerifyOtp` | Query by phone + OTP + expiry |
| `passengerForgotPasswordReset` | Hash new password, clear OTP, bump `sessionVersion` |

The existing `sendOtp` / `verifyOtp` functions remain for **signup** (first-time user). After `verifyOtp` succeeds, a follow-up call can set the password via a new `setPassword` endpoint, OR `verifyOtp` can accept `password` in body and hash+save it on account creation.

### 1c. New Routes — `backend/routes/authRoutes.js`

```js
// Passenger auth
router.post('/passenger-login', loginLimiter, asyncHandler(passengerLogin));
router.post('/passenger-logout', verifyPassenger, asyncHandler(passengerLogout));
router.post('/passenger/forgot-password/send-otp', otpSendLimiter, asyncHandler(passengerForgotPasswordSendOtp));
router.post('/passenger/forgot-password/verify-otp', otpVerifyLimiter, asyncHandler(passengerForgotPasswordVerifyOtp));
router.post('/passenger/forgot-password/reset', passwordResetLimiter, asyncHandler(passengerForgotPasswordReset));
```

### 1d. Dependencies
- `bcryptjs` — already in `package.json` ✓
- `smsService.js` — already exists ✓

---

## Backend Module 2: Passenger Profile CRUD

**Phase:** 1  
**Priority:** 🔴 HIGH  
**Touches:** `controllers/customerController.js`, `routes/customerRoutes.js`

**Completion Checklist:**
- [x] Implement `getPassengerProfile` → `GET /api/app/profile`
- [x] Implement `updatePassengerProfile` → `PUT /api/app/profile`
- [x] Implement `uploadPassengerProfilePhoto` → `PUT /api/app/profile-photo` (reuse existing multer config)
- [x] Implement `changePassengerPassword` → `PUT /api/app/change-password`
- [x] Register all 4 routes with `verifyPassenger` middleware
- [ ] Test: update name+email, upload photo, change password with wrong current password (401)
- [ ] Update `README.md`

> **Section A12 gap** — no profile GET/UPDATE endpoints exist for passengers under `/api/app/`.

### 2a. New Controller Functions — `backend/controllers/customerController.js`

| Function | Endpoint | Description |
|---|---|---|
| `getPassengerProfile` | `GET /api/app/profile` | Return `name, phone, email, profilePhoto, walletBalance, savedRoutes` |
| `updatePassengerProfile` | `PUT /api/app/profile` | Update `name`, `email` |
| `uploadPassengerProfilePhoto` | `PUT /api/app/profile-photo` | Multer upload, save path to `profilePhoto` |
| `changePassengerPassword` | `PUT /api/app/change-password` | Verify current password, hash + save new |

### 2b. New Routes — `backend/routes/customerRoutes.js`

```js
router.get('/profile', verifyPassenger, asyncHandler(getPassengerProfile));
router.put('/profile', verifyPassenger, asyncHandler(updatePassengerProfile));
router.put('/profile-photo', verifyPassenger, upload.single('photo'), asyncHandler(uploadPassengerProfilePhoto));
router.put('/change-password', verifyPassenger, asyncHandler(changePassengerPassword));
```

### 2c. Notes
- Reuse the same `multer` config already used in `driverController.js`
- `toPublicAssetUrl()` helper already exists in `driverController.js` — import for photo URL formatting

---

## Backend Module 3: Public Offers Endpoint

**Phase:** 1  
**Priority:** 🔴 HIGH  
**Touches:** `controllers/offerController.js`, `routes/customerRoutes.js`

**Completion Checklist:**
- [x] Implement `getPublicOffers` → `GET /api/app/offers` (no auth, filter `isActive + targetAudience:'ALL'`)
- [x] Register route in `customerRoutes.js` (before any auth-required routes)
- [ ] Test: returns only active, non-expired, public offers
- [ ] Update `README.md`

> **Section A10 gap** — `/api/offers/admin` requires admin auth. Passengers have no way to browse active offers. Only `/api/offers/validate` (POST) is public but doesn't list offers.

### 3a. New Controller Function — `backend/controllers/offerController.js`

```js
const getPublicOffers = async (req, res) => {
  const now = new Date();
  const offers = await Offer.find({
    isActive: true,
    validFrom: { $lte: now },
    validTo: { $gte: now },
    targetAudience: 'ALL',   // only show public offers; SPECIFIC ones are applied silently
  }).select('offerName promoCode discountType discountValue maxDiscountAmount minJourneyValue validTo');
  return res.status(200).json({ success: true, data: offers });
};
```

### 3b. New Route — `backend/routes/customerRoutes.js`

```js
router.get('/offers', asyncHandler(getPublicOffers));   // public, no auth
```

---

## Backend Module 4: FCM Push Notifications

**Phase:** 2  
**Priority:** 🟠 MEDIUM  
**Depends on:** Backend Module 1 (need logged-in passengers to register tokens)  
**Touches:** `models/Passenger.js`, `utils/fcmService.js` (new), `controllers/customerController.js`, `routes/customerRoutes.js`, `controllers/paymentController.js`, `utils/socketService.js`

**Completion Checklist:**
- [x] Add `fcmToken` field to `Passenger` model
- [x] Create `utils/fcmService.js` with `sendPushToPassenger(fcmToken, {title, body, data})`
- [ ] Add `FIREBASE_SERVICE_ACCOUNT_JSON` to `.env` and `.env.example`
- [ ] Install `firebase-admin` (`npm install firebase-admin`)
- [x] Implement `registerFcmToken` → `POST /api/app/fcm-token` (verifyPassenger)
- [x] Trigger push in `customerController.verifyPayment` → booking confirmed
- [ ] Trigger push in `paymentController.refundPayment` → refund processed
- [ ] Trigger push in `driverController.startJourney` → trip started (to all booked passengers)
- [ ] Test on real device (FCM does not work on simulators for iOS)
- [ ] Update `README.md` with `firebase-admin` entry

> **Section B1** — no push notification infrastructure for passengers.

### 4a. Model Change — `backend/models/Passenger.js`

```js
fcmToken: {
  type: String,
  default: null,
  select: false,
},
```

### 4b. New Utility — `backend/utils/fcmService.js`

```js
const admin = require('firebase-admin');

// Initialize once using service account key from env
if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)),
  });
}

const sendPushToPassenger = async (fcmToken, { title, body, data = {} }) => {
  if (!fcmToken) return;
  try {
    await admin.messaging().send({ token: fcmToken, notification: { title, body }, data });
  } catch (err) {
    console.warn('[FCM] Push failed:', err.message);
  }
};

module.exports = { sendPushToPassenger };
```

### 4c. New Endpoint — `backend/controllers/customerController.js`

```js
// POST /api/app/fcm-token
const registerFcmToken = async (req, res) => {
  const { fcmToken } = req.body;
  if (!fcmToken) return res.status(400).json({ success: false, message: 'fcmToken required.' });
  await Passenger.findByIdAndUpdate(req.user._id, { fcmToken });
  return res.status(200).json({ success: true, message: 'FCM token registered.' });
};
```

### 4d. New Route — `backend/routes/customerRoutes.js`

```js
router.post('/fcm-token', verifyPassenger, asyncHandler(registerFcmToken));
```

### 4e. Trigger Push On Key Events

| File | Trigger Point | Notification |
|---|---|---|
| `customerController.js` `verifyPayment` | After booking `paymentStatus = 'Completed'` | "Booking Confirmed! PNR: XXXXXX" |
| `paymentController.js` `refundPayment` | After refund processed | "Refund of ₹X initiated" |
| `driverController.js` `startJourney` | After journey starts | "Your bus has departed from [stop]" |
| Socket service or cron | Bus within 1.5km of boarding stop | "Your bus arrives in ~5 mins!" (see §10) |

### 4f. Environment Variable

Add to `.env` and `.env.example`:
```
FIREBASE_SERVICE_ACCOUNT_JSON={"type":"service_account",...}
```

### 4g. New Dependency

```
npm install firebase-admin
```

---

## Backend Module 5: Wallet System

**Phase:** 3  
**Priority:** 🟠 MEDIUM  
**Depends on:** Backend Module 1  
**Touches:** `models/WalletTransaction.js` (new), `models/Booking.js`, `controllers/customerController.js`, `routes/customerRoutes.js`

**Completion Checklist:**
- [x] Create `models/WalletTransaction.js` (userId, amount, type, reason, referenceId, balanceBefore, balanceAfter, status, phonePeMerchantTransactionId)
- [x] Add `paymentMethod` field to `Booking` model (`'PHONEPE' | 'WALLET'`)
- [x] Implement `getWallet` → `GET /api/app/wallet`
- [x] Implement `createWalletTopupOrder` → `POST /api/app/wallet/topup`
- [x] Implement `verifyWalletTopup` → `POST /api/app/wallet/topup/verify`
- [x] Update `createBooking` to handle `paymentMethod === 'WALLET'` (check balance, deduct, log transaction)
- [x] Update `refundPayment` to credit wallet when original method was wallet
- [x] Register all wallet routes with `verifyPassenger`
- [ ] Test: top-up flow, wallet pay booking, insufficient balance (400), refund to wallet
- [ ] Update `README.md`

> **Section B3** — `walletBalance` field exists on `Passenger` but there is no top-up flow, ledger, or wallet payment option on bookings.

### 5a. New Model — `backend/models/WalletTransaction.js`

```js
const walletTransactionSchema = new mongoose.Schema({
  userId:        { type: mongoose.Schema.Types.ObjectId, ref: 'Passenger', required: true, index: true },
  amount:        { type: Number, required: true },
  type:          { type: String, enum: ['CREDIT', 'DEBIT'], required: true },
  reason:        { type: String, enum: ['TOPUP', 'BOOKING', 'REFUND', 'REFERRAL_REWARD', 'ADMIN_CREDIT'], required: true },
  referenceId:   { type: String, default: null },    // orderId, bookingId, or referralCode
  balanceBefore: { type: Number, required: true },
  balanceAfter:  { type: Number, required: true },
  status:        { type: String, enum: ['SUCCESS', 'FAILED'], default: 'SUCCESS' },
  phonePeMerchantTransactionId: { type: String, default: null },
}, { timestamps: true });

module.exports = mongoose.model('WalletTransaction', walletTransactionSchema);
```

### 5b. Model Change — `backend/models/Booking.js`

```js
paymentMethod: {
  type: String,
  enum: ['PHONEPE', 'WALLET'],
  default: 'PHONEPE',
},
```

### 5c. New Controller Functions — `backend/controllers/customerController.js`

| Function | Endpoint | Description |
|---|---|---|
| `getWallet` | `GET /api/app/wallet` | Return balance + last 20 `WalletTransaction` records |
| `createWalletTopupOrder` | `POST /api/app/wallet/topup` | Create PhonePe payment URL for top-up amount |
| `verifyWalletTopup` | `POST /api/app/wallet/topup/verify` | Verify PhonePe status → credit `walletBalance` → log `WalletTransaction` |

### 5d. Update `createBooking` — `backend/controllers/customerController.js`

When `req.body.paymentMethod === 'WALLET'`:
- Check `passenger.walletBalance >= finalAmount`
- Deduct balance atomically using `$inc: { walletBalance: -finalAmount }`
- Log `WalletTransaction` (DEBIT / BOOKING)
- Set `booking.paymentStatus = 'Completed'`, `booking.bookingStatus = 'Confirmed'` immediately (skip PhonePe)

### 5e. Update `refundPayment` — `backend/controllers/paymentController.js`

Add option to credit refund back to `walletBalance` instead of original payment method.

### 5f. New Routes — `backend/routes/customerRoutes.js`

```js
router.get('/wallet', verifyPassenger, asyncHandler(getWallet));
router.post('/wallet/topup', verifyPassenger, asyncHandler(createWalletTopupOrder));
router.post('/wallet/topup/verify', verifyPassenger, asyncHandler(verifyWalletTopup));
```

---

## Backend Module 6: Driver & Trip Rating

**Phase:** 3  
**Priority:** 🟠 MEDIUM  
**Depends on:** Backend Module 1  
**Touches:** `models/Review.js` (new), `models/Driver.js`, `controllers/customerController.js`, `routes/customerRoutes.js`

**Completion Checklist:**
- [x] Create `models/Review.js` (bookingId unique index, passengerId, driverId, scheduleId, rating 1-5, comment)
- [x] Add `averageRating` and `totalRatings` fields to `Driver` model
- [x] Implement `submitReview` → `POST /api/app/booking/:id/review` (verifyPassenger, booking must be Completed/Boarded)
- [x] Recalculate `Driver.averageRating` as weighted average after each new review
- [x] Implement `getDriverRating` → `GET /api/app/driver/:driverId/rating` (public)
- [x] Register routes
- [ ] Test: submit review on non-owned booking (403), duplicate review on same booking (409)
- [ ] Update `README.md`

> **Section B4** — no review/rating system exists.

### 6a. New Model — `backend/models/Review.js`

```js
const reviewSchema = new mongoose.Schema({
  bookingId:          { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, unique: true },
  passengerId:        { type: mongoose.Schema.Types.ObjectId, ref: 'Passenger', required: true, index: true },
  driverId:           { type: mongoose.Schema.Types.ObjectId, ref: 'Driver', required: true, index: true },
  scheduleId:         { type: mongoose.Schema.Types.ObjectId, ref: 'Schedule', required: true },
  journeyInstanceId:  { type: mongoose.Schema.Types.ObjectId, ref: 'JourneyInstance', default: null },
  rating:             { type: Number, required: true, min: 1, max: 5 },
  comment:            { type: String, trim: true, maxlength: 500, default: '' },
}, { timestamps: true });

module.exports = mongoose.model('Review', reviewSchema);
```

### 6b. Model Change — `backend/models/Driver.js`

```js
averageRating: { type: Number, default: 5.0, min: 1, max: 5 },
totalRatings:  { type: Number, default: 0, min: 0 },
```

### 6c. New Controller Functions — `backend/controllers/customerController.js`

| Function | Endpoint | Auth | Description |
|---|---|---|---|
| `submitReview` | `POST /api/app/booking/:id/review` | verifyPassenger | Validate booking is Boarded/Completed + belongs to passenger. Insert `Review`. Recalculate `Driver.averageRating` via weighted average |
| `getDriverRating` | `GET /api/app/driver/:driverId/rating` | public | Return `{ averageRating, totalRatings, recentReviews[] }` |

### 6d. New Routes — `backend/routes/customerRoutes.js`

```js
router.post('/booking/:id/review', verifyPassenger, asyncHandler(submitReview));
router.get('/driver/:driverId/rating', asyncHandler(getDriverRating));
```

---

## Backend Module 7: Route Subscriptions

**Phase:** 3  
**Priority:** 🟡 LOW  
**Depends on:** Backend Module 1  
**Touches:** `controllers/customerController.js`, `routes/customerRoutes.js`

**Completion Checklist:**
- [x] Implement `subscribeRoute` → `POST /api/app/subscribe/:routeId` (`$addToSet` on `savedRoutes`)
- [x] Implement `unsubscribeRoute` → `DELETE /api/app/subscribe/:routeId` (`$pull` from `savedRoutes`)
- [x] Implement `getSubscribedRoutes` → `GET /api/app/subscribed-routes` (populate Route + next JourneyInstance per route)
- [x] Register all 3 routes with `verifyPassenger`
- [ ] Test: subscribe twice doesn’t duplicate, unsubscribe non-subscribed route (graceful 200)
- [ ] Update `README.md`

> **Section B5** — `Passenger.savedRoutes` field exists but there are no endpoints to manage it.

### 7a. New Controller Functions — `backend/controllers/customerController.js`

| Function | Endpoint | Description |
|---|---|---|
| `subscribeRoute` | `POST /api/app/subscribe/:routeId` | Push `routeId` to `savedRoutes` (use `$addToSet` to prevent duplicates) |
| `unsubscribeRoute` | `DELETE /api/app/subscribe/:routeId` | Pull `routeId` from `savedRoutes` |
| `getSubscribedRoutes` | `GET /api/app/subscribed-routes` | Populate Route details + find the next upcoming `JourneyInstance` per route |

### 7b. New Routes — `backend/routes/customerRoutes.js`

```js
router.post('/subscribe/:routeId', verifyPassenger, asyncHandler(subscribeRoute));
router.delete('/subscribe/:routeId', verifyPassenger, asyncHandler(unsubscribeRoute));
router.get('/subscribed-routes', verifyPassenger, asyncHandler(getSubscribedRoutes));
```

---

## Backend Module 8: Quick Rebook — Recent Trips

**Phase:** 2  
**Priority:** 🟡 LOW  
**Depends on:** Backend Module 1  
**Touches:** `controllers/customerController.js`, `routes/customerRoutes.js`

**Completion Checklist:**
- [x] Implement `getRecentBookings` → `GET /api/app/my-bookings/recent` (last 3 distinct routes, most recent per route)
- [x] Register route with `verifyPassenger` **above** the existing `/my-bookings` route (order matters)
- [ ] Test: passenger with 0 bookings returns `[]`, duplicates on same route return only 1 per route
- [ ] Update `README.md`

> **Section B7** — no "recent trips" endpoint for the home screen quick-rebook widget.

### 8a. New Controller Function — `backend/controllers/customerController.js`

```js
// GET /api/app/my-bookings/recent
// Returns last 3 bookings with distinct routeId (via schedule → route)
const getRecentBookings = async (req, res) => {
  const bookings = await Booking.find({
    customerId: req.user._id,
    bookingStatus: { $in: ['Confirmed', 'Boarded'] },
  })
    .sort({ createdAt: -1 })
    .limit(20)
    .populate({ path: 'scheduleId', select: 'routeId departureDate', populate: { path: 'routeId', select: 'routeName source destination baseFare' } });

  // Deduplicate by routeId — keep most recent per route, max 3
  const seen = new Set();
  const recent = [];
  for (const b of bookings) {
    const rid = String(b.scheduleId?.routeId?._id || '');
    if (rid && !seen.has(rid)) { seen.add(rid); recent.push(b); }
    if (recent.length >= 3) break;
  }
  return res.status(200).json({ success: true, data: recent });
};
```

### 8b. New Route — `backend/routes/customerRoutes.js`

```js
router.get('/my-bookings/recent', verifyPassenger, asyncHandler(getRecentBookings));
```

> ⚠️ Add this **before** the existing `/my-bookings` route so Express doesn't interpret `recent` as a booking ID.

---

## Backend Module 9: Smart Geospatial Stop Search

**Phase:** 3  
**Priority:** 🟠 MEDIUM  
**Touches:** `utils/geoUtils.js` (new), `controllers/customerController.js`

**Completion Checklist:**
- [x] Create `utils/geoUtils.js` with `haversineKm(lat1, lng1, lat2, lng2)` function
- [x] Replace flat 0.01° tolerance in `searchBuses` with `haversineKm(...) <= STOP_MATCH_RADIUS_KM`
- [x] Read `STOP_MATCH_RADIUS_KM` from `process.env` (default `0.3` km)
- [x] Support optional `radius_km` query param to override default
- [ ] Test: search with lat/lng on boundary, stops exactly at 300m vs 350m
- [ ] Update `README.md`

> **Section B2** — current stop search uses 0.01° flat tolerance (~1.1km) which is too coarse for city bus stops.

### 9a. Model Change — `backend/models/Route.js`

Convert stop coordinates to GeoJSON so MongoDB can index them with `2dsphere`. OR keep flat schema but add a haversine distance utility:

**Option A (recommended — no schema break):** Add a server-side haversine function in the search controller and use a configurable radius (default 300m for stop matching):

```js
// backend/utils/geoUtils.js
const haversineKm = (lat1, lng1, lat2, lng2) => {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};
module.exports = { haversineKm };
```

**Update `searchBuses`** — replace the 0.01° tolerance check with `haversineKm(...) <= STOP_MATCH_RADIUS_KM` (set `STOP_MATCH_RADIUS_KM = 0.3`).

### 9b. New Query Param Support in `searchBuses`

Add `radius_km` query param so the frontend can pass a custom search radius:
```
GET /api/app/search?from_lat=X&from_lng=Y&to_lat=Z&to_lng=W&date=D&radius_km=0.5
```

---

## Backend Module 10: ETA Alert at Boarding Stop

**Phase:** 3  
**Priority:** 🟠 MEDIUM  
**Depends on:** Backend Module 4 (FCM), Backend Module 9 (haversine utility)  
**Touches:** `utils/socketService.js`, `utils/fcmService.js`, `utils/geoUtils.js`

**Completion Checklist:**
- [x] Add `checkEtaAlerts(scheduleId, busLat, busLng)` function in `socketService.js`
- [x] Call `checkEtaAlerts` inside the `bus_location_moved` broadcast handler
- [x] Use module-level `Set` (`etaAlertSentSet`) to prevent repeat notifications per booking per trip
- [x] Clear `etaAlertSentSet` entries when `journey:status_changed` fires with `COMPLETED`
- [x] Threshold: push FCM when bus is within **1.5km** of `Booking.boardingStop`
- [ ] Test: simulate bus moving toward stop, verify push fires once and not again on next location update
- [ ] Update `README.md`

> **Note:** Module 10 ETA alerts depend on Module 4 (FCM) infrastructure being active. The `checkEtaAlerts` logic should be added to `socketService.js` once FCM is configured with a real Firebase service account.

> **Section B9** — requires §4 (FCM) to be done first.

### 10a. Socket Service Update — `backend/utils/socketService.js`

In the `bus_location_moved` emit handler (or the live location broadcast function), after updating bus position, add a check:

```js
const checkEtaAlerts = async (scheduleId, busLat, busLng) => {
  const confirmed = await Booking.find({
    scheduleId,
    bookingStatus: { $in: ['Confirmed', 'Boarded'] },
    boardingStatus: 'Pending',
  }).populate('customerId', 'fcmToken');

  for (const booking of confirmed) {
    const bLat = booking.boardingStop?.lat;
    const bLng = booking.boardingStop?.lng;
    if (!bLat || !bLng) continue;
    const dist = haversineKm(busLat, busLng, bLat, bLng);
    if (dist <= 1.5 && !etaAlertSentSet.has(String(booking._id))) {
      etaAlertSentSet.add(String(booking._id));
      sendPushToPassenger(booking.customerId?.fcmToken, {
        title: 'Bus is almost here!',
        body: `Your bus is ${(dist * 1000).toFixed(0)}m away from your boarding stop.`,
        data: { scheduleId: String(scheduleId), type: 'ETA_ALERT' },
      });
    }
  }
};
```

- `etaAlertSentSet` = module-level `Set` (or use `Map` with TTL for cleanup after trip ends)
- Clear entries on `journey:status_changed` with status `COMPLETED`

---

## Backend Module 11: Trip History Analytics

**Phase:** 3  
**Priority:** 🟡 LOW  
**Depends on:** Backend Module 1  
**Touches:** `controllers/customerController.js`, `routes/customerRoutes.js`

**Completion Checklist:**
- [x] Implement `getPassengerStats` → `GET /api/app/stats` using MongoDB aggregation
- [x] Fields: `totalTrips`, `totalSpend`, `avgFare`, `mostUsedRoute` (populate route name)
- [x] Register route with `verifyPassenger`
- [ ] Test: new passenger returns all zeros, passenger with mixed Confirmed/Cancelled bookings excludes Cancelled
- [ ] Update `README.md`

> **Section B10** — no analytics aggregation endpoint exists.

### 11a. New Controller Function — `backend/controllers/customerController.js`

```js
// GET /api/app/stats
const getPassengerStats = async (req, res) => {
  const passengerId = req.user._id;

  const [totals] = await Booking.aggregate([
    { $match: { customerId: passengerId, bookingStatus: { $in: ['Confirmed', 'Boarded'] } } },
    { $group: {
      _id: null,
      totalTrips:  { $sum: 1 },
      totalSpend:  { $sum: '$totalAmount' },
      avgFare:     { $avg: '$totalAmount' },
    }},
  ]);

  const [topRoute] = await Booking.aggregate([
    { $match: { customerId: passengerId, bookingStatus: { $in: ['Confirmed', 'Boarded'] } } },
    { $group: { _id: '$scheduleId', count: { $sum: 1 } } },
    { $sort: { count: -1 } },
    { $limit: 1 },
    { $lookup: { from: 'schedules', localField: '_id', foreignField: '_id', as: 'schedule' } },
    { $unwind: '$schedule' },
    { $lookup: { from: 'routes', localField: 'schedule.routeId', foreignField: '_id', as: 'route' } },
    { $unwind: '$route' },
    { $project: { routeName: '$route.routeName', count: 1 } },
  ]);

  return res.status(200).json({
    success: true,
    data: {
      totalTrips:    totals?.totalTrips  || 0,
      totalSpend:    totals?.totalSpend  || 0,
      avgFare:       Number((totals?.avgFare || 0).toFixed(2)),
      mostUsedRoute: topRoute?.routeName || null,
    },
  });
};
```

### 11b. New Route — `backend/routes/customerRoutes.js`

```js
router.get('/stats', verifyPassenger, asyncHandler(getPassengerStats));
```

---

## Backend Module 12: SOS / Emergency Contact + Trip Share

**Phase:** 3  
**Priority:** 🟡 LOW  
**Depends on:** Backend Module 1  
**Touches:** `models/Passenger.js`, `models/TripShareToken.js` (new), `controllers/customerController.js`, `routes/customerRoutes.js`

**Completion Checklist:**
- [x] Add `emergencyContact: { name, phone }` sub-document to `Passenger` model
- [x] Create `models/TripShareToken.js` (token, journeyId, passengerId, expiresAt with TTL index)
- [x] Implement `updateEmergencyContact` → `PUT /api/app/emergency-contact` (verifyPassenger)
- [x] Implement `createTripShareLink` → `POST /api/app/trip-share` (verifyPassenger, token = `crypto.randomBytes(16).toString('hex')`, TTL 12h)
- [x] Implement `getSharedTripView` → `GET /api/app/share/:token` (public — no auth)
- [x] Register all 3 routes
- [ ] Test: expired token returns 404, valid token returns live bus data, unauthenticated request allowed
- [ ] Update `README.md`

> **Section B11** — no emergency contact storage or shareable live tracking links.

### 12a. Model Change — `backend/models/Passenger.js`

```js
emergencyContact: {
  name:  { type: String, trim: true, default: '' },
  phone: { type: String, trim: true, default: '' },
},
```

### 12b. New Model — `backend/models/TripShareToken.js`

```js
const tripShareTokenSchema = new mongoose.Schema({
  token:       { type: String, required: true, unique: true, index: true },
  journeyId:   { type: String, required: true },   // scheduleId or journeyInstanceId
  passengerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Passenger', required: true },
  expiresAt:   { type: Date, required: true, index: { expireAfterSeconds: 0 } },  // MongoDB TTL index
}, { timestamps: true });

module.exports = mongoose.model('TripShareToken', tripShareTokenSchema);
```

### 12c. New Controller Functions — `backend/controllers/customerController.js`

| Function | Endpoint | Auth | Description |
|---|---|---|---|
| `updateEmergencyContact` | `PUT /api/app/emergency-contact` | verifyPassenger | Save `emergencyContact.name` and `emergencyContact.phone` |
| `createTripShareLink` | `POST /api/app/trip-share` | verifyPassenger | Generate `crypto.randomBytes(16).toString('hex')` token, save `TripShareToken` (expires in 12h), return URL |
| `getSharedTripView` | `GET /api/app/share/:token` | public | Resolve token → fetch live bus location + route data, return for public tracking page |

### 12d. New Routes — `backend/routes/customerRoutes.js`

```js
router.put('/emergency-contact', verifyPassenger, asyncHandler(updateEmergencyContact));
router.post('/trip-share', verifyPassenger, asyncHandler(createTripShareLink));
router.get('/share/:token', asyncHandler(getSharedTripView));   // public
```

---

## Backend Module 13: Referral System

**Phase:** 3  
**Priority:** 🟠 MEDIUM  
**Depends on:** Backend Module 1, Backend Module 5 (wallet for rewards)  
**Touches:** `models/Passenger.js`, `controllers/passengerAuthController.js`, `controllers/customerController.js`, `routes/customerRoutes.js`

**Completion Checklist:**
- [x] Add `referralCode` (unique sparse), `referredBy` (ObjectId), `referralCount` (Number) to `Passenger` model
- [x] Add pre-save hook to auto-generate `referralCode` (`QS` + 6 random alphanumeric chars)
- [x] Accept `referralCode` in `verifyOtp` body → set `referredBy` on new passenger
- [x] In `createBooking`: on first confirmed booking with `referredBy` set, credit both referrer and referee wallets + log `WalletTransaction` (reason: `REFERRAL_REWARD`), increment `referralCount`
- [x] Read reward amounts from `process.env.REFERRAL_REWARD_REFERRER` and `process.env.REFERRAL_REWARD_REFEREE`
- [x] Implement `getReferralInfo` → `GET /api/app/referral` (verifyPassenger)
- [x] Register route
- [ ] Test: referral code invalid (no credit), second booking by same referee (no double credit)
- [ ] Update `README.md`

> **Section B12** — no referral code or referral reward logic exists.

### 13a. Model Change — `backend/models/Passenger.js`

```js
referralCode: {
  type: String,
  unique: true,
  sparse: true,         // allow nulls without breaking unique index
  uppercase: true,
  trim: true,
  default: null,
},
referredBy: {
  type: mongoose.Schema.Types.ObjectId,
  ref: 'Passenger',
  default: null,
},
referralCount: {
  type: Number,
  default: 0,
},
```

**Add pre-save hook** to auto-generate `referralCode` on first save if not set:

```js
passengerSchema.pre('save', function (next) {
  if (!this.referralCode) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    this.referralCode = 'QS' + Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  }
  next();
});
```

### 13b. Update `verifyOtp` — `backend/controllers/passengerAuthController.js`

Accept optional `referralCode` in request body. On **new passenger creation**, if a valid `referralCode` is provided, set `referredBy` to the referrer's `_id`.

```js
if (referralCode) {
  const referrer = await Passenger.findOne({ referralCode: referralCode.toUpperCase().trim() });
  if (referrer && String(referrer._id) !== String(passenger._id)) {
    passenger.referredBy = referrer._id;
  }
}
```

### 13c. Update `createBooking` — `backend/controllers/customerController.js`

After first successful confirmed booking, if passenger has `referredBy` and no prior confirmed bookings:
1. Credit referral reward to **referrer** wallet (`$inc: { walletBalance: REFERRAL_REWARD }`)
2. Credit first-ride bonus to **referee** wallet
3. `$inc` referrer's `referralCount`
4. Log `WalletTransaction` records for both (reason: `REFERRAL_REWARD`)
5. Read reward amounts from `SystemSetting` (e.g., keys `referralRewardReferrer`, `referralRewardReferee`)

### 13d. New Controller Function — `backend/controllers/customerController.js`

```js
// GET /api/app/referral
const getReferralInfo = async (req, res) => {
  const passenger = await Passenger.findById(req.user._id).select('referralCode referralCount');
  const totalCredited = await WalletTransaction.aggregate([
    { $match: { userId: req.user._id, reason: 'REFERRAL_REWARD' } },
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ]);
  return res.status(200).json({
    success: true,
    data: {
      referralCode:   passenger.referralCode,
      referralCount:  passenger.referralCount,
      totalCredited:  totalCredited[0]?.total || 0,
    },
  });
};
```

### 13e. New Route — `backend/routes/customerRoutes.js`

```js
router.get('/referral', verifyPassenger, asyncHandler(getReferralInfo));
```

---

## Backend Module 14: In-App Chat with Driver

**Phase:** 3  
**Priority:** 🟡 LOW  
**Depends on:** Backend Module 1  
**Touches:** `models/Message.js` (new), `utils/socketService.js`, `controllers/customerController.js`, `routes/customerRoutes.js`

**Completion Checklist:**
- [x] Create `models/Message.js` (bookingId, senderId, senderType passenger/driver, text, readAt)
- [x] Add `join_chat_room` socket handler: verify token → confirm passenger/driver is a participant → `socket.join('chat_<bookingId>')`
- [x] Add `send_message` socket handler: save `Message` to DB → `io.to('chat_<bookingId>').emit('message:new', savedMessage)`
- [x] Implement `getChatMessages` → `GET /api/app/booking/:id/messages` (verifyPassenger, last 100 messages)
- [x] Register REST route
- [ ] Restrict chat to bookings where trip window is active (30 min before departure to arrival)
- [ ] Test: non-participant cannot join room, messages persist across reconnects
- [ ] Update `README.md`

> **Note:** Socket handlers for `join_chat_room` and `send_message` require modifications to `socketService.js` and should be implemented alongside the socket infrastructure review.

> **Section B13** — no messaging model or socket chat room exists.

### 14a. New Model — `backend/models/Message.js`

```js
const messageSchema = new mongoose.Schema({
  bookingId:   { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, index: true },
  senderId:    { type: mongoose.Schema.Types.ObjectId, required: true },
  senderType:  { type: String, enum: ['passenger', 'driver'], required: true },
  text:        { type: String, required: true, trim: true, maxlength: 1000 },
  readAt:      { type: Date, default: null },
}, { timestamps: true });

module.exports = mongoose.model('Message', messageSchema);
```

### 14b. New Controller Function — `backend/controllers/customerController.js`

```js
// GET /api/app/booking/:id/messages
const getChatMessages = async (req, res) => {
  const booking = await Booking.findOne({ _id: req.params.id, customerId: req.user._id });
  if (!booking) return res.status(404).json({ success: false, message: 'Booking not found.' });
  const messages = await Message.find({ bookingId: booking._id }).sort({ createdAt: 1 }).limit(100);
  return res.status(200).json({ success: true, data: messages });
};
```

### 14c. New Route — `backend/routes/customerRoutes.js`

```js
router.get('/booking/:id/messages', verifyPassenger, asyncHandler(getChatMessages));
```

### 14d. Socket Service Update — `backend/utils/socketService.js`

Add two new socket event handlers inside `io.on('connection', ...)`:

```js
// Passenger or driver joins chat room for a booking
socket.on('join_chat_room', async ({ bookingId, token }) => {
  // Verify token → find booking → check passenger or driver is participant
  // socket.join(`chat_${bookingId}`)
});

// Send a message
socket.on('send_message', async ({ bookingId, text }) => {
  // Validate principal, save Message to DB
  // io.to(`chat_${bookingId}`).emit('message:new', { ...savedMessage })
});
```

---

## Summary: All Model Changes

| Model | Changes |
|---|---|
| `Passenger.js` | Add: `password`, `resetOTP`, `resetOTPExpires`, `fcmToken`, `emergencyContact`, `referralCode`, `referredBy`, `referralCount` |
| `Booking.js` | Add: `paymentMethod` |
| `Driver.js` | Add: `averageRating`, `totalRatings` |
| `WalletTransaction.js` | **New model** |
| `Review.js` | **New model** |
| `TripShareToken.js` | **New model** |
| `Message.js` | **New model** |

## Summary: All New Endpoints

| Method | Endpoint | Auth | Section |
|---|---|---|---|
| POST | `/api/auth/passenger-login` | ❌ | §1 |
| POST | `/api/auth/passenger-logout` | ✅ Passenger | §1 |
| POST | `/api/auth/passenger/forgot-password/send-otp` | ❌ | §1 |
| POST | `/api/auth/passenger/forgot-password/verify-otp` | ❌ | §1 |
| POST | `/api/auth/passenger/forgot-password/reset` | ❌ | §1 |
| GET | `/api/app/profile` | ✅ Passenger | §2 |
| PUT | `/api/app/profile` | ✅ Passenger | §2 |
| PUT | `/api/app/profile-photo` | ✅ Passenger | §2 |
| PUT | `/api/app/change-password` | ✅ Passenger | §2 |
| GET | `/api/app/offers` | ❌ | §3 |
| POST | `/api/app/fcm-token` | ✅ Passenger | §4 |
| GET | `/api/app/wallet` | ✅ Passenger | §5 |
| POST | `/api/app/wallet/topup` | ✅ Passenger | §5 |
| POST | `/api/app/wallet/topup/verify` | ✅ Passenger | §5 |
| POST | `/api/app/booking/:id/review` | ✅ Passenger | §6 |
| GET | `/api/app/driver/:driverId/rating` | ❌ | §6 |
| POST | `/api/app/subscribe/:routeId` | ✅ Passenger | §7 |
| DELETE | `/api/app/subscribe/:routeId` | ✅ Passenger | §7 |
| GET | `/api/app/subscribed-routes` | ✅ Passenger | §7 |
| GET | `/api/app/my-bookings/recent` | ✅ Passenger | §8 |
| GET | `/api/app/stats` | ✅ Passenger | §11 |
| PUT | `/api/app/emergency-contact` | ✅ Passenger | §12 |
| POST | `/api/app/trip-share` | ✅ Passenger | §12 |
| GET | `/api/app/share/:token` | ❌ | §12 |
| GET | `/api/app/referral` | ✅ Passenger | §13 |
| GET | `/api/app/booking/:id/messages` | ✅ Passenger | §14 |

## Summary: New npm Packages

| Package | Purpose |
|---|---|
| `firebase-admin` | FCM push notifications (§4) |

*All other features use existing packages already in `backend/package.json`.*

---

*Build priority follows `PASSENGER_APP_STRUCTURE.md` Phase 1 → Phase 2 → Phase 3 order. Start with §1 (auth) and §2 (profile) as they block the Phase 1 MVP.*
