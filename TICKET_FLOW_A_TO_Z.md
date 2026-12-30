# QuickShuttle Ticket Flow (A to Z)

This document explains the complete ticket lifecycle in one place:

- Passenger trip selection and booking
- Payment (PhonePe + dev bypass)
- Ticket generation and retrieval
- Driver-side QR scan verification and boarding confirmation
- Main APIs used at each step

---

## 1) Core Data Model (Ticket State)

Main model: `backend/models/Booking.js`

Important fields:

- `scheduleId`, `customerId`
- `seatNumbers[]` (seat + passenger name/age/gender)
- `boardingStop`, `dropStop`
- `pnrNumber`, `qrCodeHash`
- `paymentStatus`: `Pending | Completed | Failed | Refunded`
- `bookingStatus`: `Pending | Confirmed | Cancelled | Boarded`
- `boardingStatus`: `Pending | Boarded | No-Show`
- `ticketStatus`: `Active | Expired`
- `scannedAt`

---

## 2) Passenger Booking Flow (App)

### A. Search and trip selection

Passenger app APIs (`PassengerApp/services/api.js`):

- `GET /api/app/search`
- `GET /api/app/scheduled-trips`
- `GET /api/app/layout/:id` (seat layout + schedule context)
- `GET /api/app/routes`

### B. Create booking session (before payment)

When user reaches payment and taps pay, app hook `useBusTicketPayment` calls:

- `POST /api/app/book-ticket`

Request payload includes:

- `scheduleId`
- `seatNumbers[]` with passenger details
- `boardingStop`, `dropStop`
- `promoCode` (optional)
- `paymentMethod` (`PHONEPE` / `WALLET`)

Backend controller:

- `backend/controllers/customerController.js` → `createBooking`

What backend does:

1. Validates schedule, seats, stop data
2. Calculates fare (with fallback and promo handling)
3. Creates PhonePe hosted payment session for payable amount
4. Creates `Booking` with `Pending` statuses
5. Creates `Transaction`
6. Returns:
   - `booking`
   - `pricing`
   - `phonePePayment` (`merchantTransactionId`, `amount`, `currency`, `paymentUrl`)
   - `transactionId`
   - hold timer fields

### C. Payment execution (PhonePe hosted checkout)

Passenger app opens PhonePe via:

- `openPhonePeCheckout(...)` in `booking/utils/phonePeOpen.js`

If checkout is cancelled, fails, or returns an unknown result, the passenger app
does not force the booking to fail. It asks the backend to verify the PhonePe
order so a delayed successful payment is not cancelled incorrectly.

### D. Payment verify and booking confirm

On successful PhonePe redirect/callback:

- `POST /api/app/verify-payment`

Payload:

- `merchantTransactionId`
- `bookingId`
- `transactionId`

Backend (`verifyPayment` in `customerController.js`) does:

1. Ownership + booking/order checks
2. Authenticated PhonePe order-status and paid-amount verification
3. On success:
   - `paymentStatus = Completed`
   - `bookingStatus = Confirmed`
   - generate/finalize `pnrNumber`
   - generate/finalize `qrCodeHash`
   - transaction `status = success`
4. Returns booking confirmation data

### E. Ticket view

Ticket retrieval APIs:

- `GET /api/app/ticket/:pnr`
- `GET /api/app/my-bookings`
- `GET /api/app/my-bookings/recent`

Tracking:

- `GET /api/app/track/:journey_id`

---

## 3) Optional Payment Routes Also Present

From `backend/routes/paymentRoutes.js`:

- `POST /api/payments/create-order`
- `POST /api/payments/verify`
- `POST /api/payments/webhook`
- `GET|POST /api/payments/redirect`
- `POST /api/payments/refund/:bookingId`
- `GET /api/payments/refunds/booking/:bookingId`
- `GET /api/payments/history`
- `PUT /api/payments/:transactionId/status`
- `DELETE /api/payments/:transactionId`

Note:

- Main passenger booking flow currently confirms via `/api/app/verify-payment` path.
- Payment routes exist for gateway-level operations and authorized admin paths.

---

## 4) Driver-Side Ticket Verification Flow

Driver app scanner screen:

- `quickshuttle-driver-app/journey/screens/TicketScannerScreen.jsx`

### A. Driver opens journey + scanner

Driver journey APIs:

- `GET /api/driver/journey/:journey_id/details`
- `GET /api/driver/manifest/:scheduleId`

### B. QR scan request

On camera scan:

- `POST /api/driver/scan-qr`

Payload sent by app:

- `qrData` (raw scanned text)
- `scheduleId` (journey id reference)

### C. Backend scan validation logic

Controller:

- `backend/controllers/driverController.js` → `scanQRCode`

What it does:

1. Parses ticket payload (`qrData`) from multiple formats:
   - JSON
   - URL query
   - deep link/url-like payload
   - raw PNR
   - raw hash
2. Resolves driver journey context (must belong to logged-in driver)
3. Finds matching booking by:
   - `scheduleId`
   - and `qrCodeHash` or `pnrNumber`
4. Rejects invalid/already-scanned tickets
5. Stop proximity rule validation (previous/current/next stop window)
6. On success:
   - `boardingStatus = Boarded`
   - `bookingStatus = Boarded`
   - `ticketStatus = Expired`
   - set `scannedAt`
7. Emits socket event `ticket:validated`
8. Returns success with passenger/seat/PNR info

### D. Driver app after successful scan

Driver app shows success toast and refreshes journey:

- Calls `fetchJourneyDetails(..., { force: true, silent: true })`

Offline behavior:

- If network error, scan is queued via `syncService.enqueueTicketScan(...)`
- Later auto-syncs when network is back.

---

## 5) End-to-End API Sequence (Happy Path)

1. Passenger search/layout
   - `GET /api/app/search`
   - `GET /api/app/layout/:id`
2. Passenger creates booking session
   - `POST /api/app/book-ticket`
3. PhonePe hosted checkout in app
4. Passenger verifies payment
   - `POST /api/app/verify-payment`
5. Passenger views ticket
   - `GET /api/app/ticket/:pnr`
6. Driver opens journey
   - `GET /api/driver/journey/:journey_id/details`
7. Driver scans QR
   - `POST /api/driver/scan-qr`
8. Booking becomes boarded and ticket expires for re-scan prevention

---

## 6) Common Failure Cases

- Trip context missing in app → booking creation blocked before payment
- Stop data malformed (`boardingStop/dropStop`) → backend validation fail
- PhonePe declined/cancelled → backend status verification returns failure
- Invalid QR / wrong journey QR / already boarded ticket → `/api/driver/scan-qr` rejects
- Offline driver scan → queued and synced later

---

## 7) Quick Reference (Most Important APIs)

Passenger:

- `POST /api/app/book-ticket`
- `POST /api/app/verify-payment`
- `GET /api/app/ticket/:pnr`
- `GET /api/app/my-bookings`

Driver:

- `GET /api/driver/journey/:journey_id/details`
- `GET /api/driver/manifest/:scheduleId`
- `POST /api/driver/scan-qr`

Payment Ops:

- `POST /api/payments/webhook`
- `GET|POST /api/payments/redirect`
- `POST /api/payments/refund/:bookingId`
- `GET /api/payments/refunds/booking/:bookingId`

PhonePe server credentials:

```env
PHONEPE_MODE=test

PHONEPE_TEST_CLIENT_ID=YOUR_TEST_CLIENT_ID
PHONEPE_TEST_CLIENT_SECRET=YOUR_TEST_CLIENT_SECRET
PHONEPE_TEST_CLIENT_VERSION=1
PHONEPE_TEST_CALLBACK_USERNAME=YOUR_TEST_CALLBACK_USERNAME
PHONEPE_TEST_CALLBACK_PASSWORD=YOUR_TEST_CALLBACK_PASSWORD
PHONEPE_TEST_PUBLIC_BASE_URL=https://api.quickshuttle.in
PHONEPE_TEST_APP_RETURN_URL=passengerapp://payment-return

PHONEPE_LIVE_CLIENT_ID=YOUR_LIVE_CLIENT_ID
PHONEPE_LIVE_CLIENT_SECRET=YOUR_LIVE_CLIENT_SECRET
PHONEPE_LIVE_CLIENT_VERSION=1
PHONEPE_LIVE_CALLBACK_USERNAME=YOUR_LIVE_CALLBACK_USERNAME
PHONEPE_LIVE_CALLBACK_PASSWORD=YOUR_LIVE_CALLBACK_PASSWORD
PHONEPE_LIVE_PUBLIC_BASE_URL=https://api.quickshuttle.in
PHONEPE_LIVE_APP_RETURN_URL=passengerapp://payment-return
```

Change only `PHONEPE_MODE` to `test` or `live` and restart the backend. The
selected mode never falls back to credentials from the other profile.
