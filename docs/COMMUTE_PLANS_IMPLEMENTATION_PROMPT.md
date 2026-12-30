# FULL IMPLEMENTATION PROMPT (v1 — SUPERSEDED)
# QuickShuttle — Daily Commute Plans (One-Side / Up & Down / Monthly Pass)

> **⚠️ SUPERSEDED (Sep 2026)**  
> Schedule-level flat `commuteFares` is the wrong model. Use the new prompt instead:  
> **[`docs/COMMUTE_PLANS_ROUTE_STOP_FARES_PROMPT.md`](./COMMUTE_PLANS_ROUTE_STOP_FARES_PROMPT.md)**  
> That v2 prompt moves the commute toggle + One Side / Return / Monthly prices onto **Route stops**, so passenger fare depends on boarding→drop (e.g. P1→P5 ≠ P1→P3). Keep this file only as history of what was already built.

> **How to use this document (legacy)**  
> Paste this entire file into a new AI coding agent chat. Attach or open these three repos:  
> 1. `/Users/montythakur/Desktop/QuickShuttle` (Admin frontend + Backend)  
> 2. `/Users/montythakur/Desktop/PassengerApp` (Passenger mobile app)  
> 3. `/Users/montythakur/Desktop/DriverQuickShuttle` (Driver mobile app)  
>  
> Ask the AI to: (1) confirm understanding, (2) propose schema, (3) implement without breaking existing flows.

---

## 0. Role & non-negotiable rules

You are a senior full-stack engineer implementing a **new commute / office-shuttle product** on top of an existing working booking system.

### Hard rules
1. **Do NOT remove, rewrite, or break** any existing functionality for:
   - Normal seater / sleeper seat-map booking
   - Existing single-trip payment (PhonePe / wallet)
   - Existing one-time QR boarding for normal tickets
   - Shuttle open-seating ticket quantity flow (`isShuttle`)
   - Recurring schedule generation (`isRecurring` + `recurringDays`)
   - Trip-cancel deferred refunds, offers, notifications, admin CRUD
2. **Additive only.** Commute plans are an optional layer enabled per schedule/route.
3. **Both iOS and Android** for passenger and driver apps. Use `Platform.OS` only where required.
4. **Passenger / Driver:** JavaScript/JSX only (no TypeScript). NativeWind + theme tokens from `constants/theme.js` / `tailwind.config.js`. No hardcoded hex except approved gradients already in theme.
5. **APIs only through central API modules** — never hardcode URLs in screens.
6. **Strict scope:** Only implement what this prompt asks. No unrelated refactors, no “cleanup” of other files.
7. **Premium UI:** Clear hierarchy, safe areas, LoadingSpinner for full-screen loads, consistent back navigation (`router.canGoBack() ? router.back() : …`).
8. After each vertical slice, keep the app runnable. Prefer small commits / clear steps.

---

## 1. Business problem (read carefully)

Today QuickShuttle works like a **classic bus ticket app**:
- Passenger searches a trip → selects seats (or shuttle ticket count) → pays → gets a ticket QR  
- Driver scans QR **once** → passenger boarded → ticket expires  

Now the same platform will also serve **daily office / commute shuttles**:
- Same bus, same route, runs on selected weekdays (already configured via **Recurring Schedule**)
- Office goers may want:
  - **One Side** — only going OR only coming (single trip)
  - **Up & Down** — both directions in one purchase (return / round trip)
  - **Monthly Plan** — pay once for the month; **same ticket QR works every running day** until expiry; no need to buy daily tickets

Admin decides fares for these plans. Passenger chooses plan while booking. Driver must be able to scan the **same monthly QR again and again** until it expires (with sensible same-day anti-fraud).

---

## 2. Current architecture (truth — reuse this)

### Admin + Backend (`QuickShuttle`)
| Area | Path / behavior |
|------|-----------------|
| Recurring schedules UI | `frontend/src/pages/admin/Schedules.jsx` — `isRecurring`, day chips `Mon`–`Sun` |
| Schedule model | `backend/models/Schedule.js` — `isRecurring`, `recurringDays`, `validFrom`, `validUntil` |
| Instance generation | `backend/utils/generateInstancesForSchedule.js` + cron |
| Journey instances | `backend/models/JourneyInstance.js` |
| Route fares (canonical today) | `backend/models/Route.js` — `baseFare`, stop `price_from_prev`; UI: `frontend/src/pages/admin/routes/RouteForm.jsx` |
| Reverse route link | `Route.reverseRouteId` (link only — no return booking yet) |
| Shuttle layout | `SeatLayoutTemplate.isShuttle` → copied to `Bus.isShuttle` → booking |
| Seat templates UI | `frontend/src/pages/admin/SeatLayoutTemplates.jsx` |
| Buses UI | `frontend/src/pages/admin/Buses.jsx` |
| Booking model | `backend/models/Booking.js` — single trip, seats/tickets, QR hashes, `ticketStatus` Active/Expired |
| Create booking / fare calc | `backend/controllers/customerController.js` |
| Driver scan API | `backend/controllers/driverController.js` → `scanQRCode` — **one-time** |

### Passenger (`PassengerApp`)
| Step | File |
|------|------|
| Search results | `search/screens/SearchResultsScreen.jsx` |
| Seats / shuttle qty | `booking/screens/SeatSelectionScreen.jsx`, `booking/components/ShuttleTicketPicker.jsx` |
| Stops | `booking/screens/StopPointSelectionScreen.jsx` |
| Passenger details | `booking/screens/PassengerDetailsScreen.jsx` |
| Payment | `booking/screens/PaymentScreen.jsx`, `booking/hooks/useBusTicketPayment.js` |
| Payload | `booking/utils/buildBookingPaymentPayload.js` |
| Context | `booking/BookingContext.jsx` |
| Ticket + QR | `bookings/screens/TicketScreen.jsx` |
| Cards | `bookings/components/BookingCard.jsx` |
| API | `services/api.js` |

### Driver (`DriverQuickShuttle/quickshuttle-driver-app`)
| Piece | File |
|-------|------|
| Scanner | `journey/screens/TicketScannerScreen.jsx` |
| Offline one-shot | `journey/utils/offlineTicketManifest.js` |
| API | `services/api.js` → `POST /api/driver/scan-qr` |

**Important:** Marketing web “Service Plans” are NOT real products. Do not use them as backend. Build real models + APIs.

---

## 3. Product definition (exact behavior)

### 3.1 Plan types
| Code | Passenger label | Meaning |
|------|-----------------|--------|
| `ONE_WAY` | One Side | Single direction, single trip (or single day ride). Existing single-trip semantics + plan label. |
| `RETURN` | Up & Down | Outbound + return in one purchase. |
| `MONTHLY` | Monthly Plan | Pass valid from `validFrom` to `validUntil`. Same QR reusable on every **running day** until expiry. |

Legacy bookings without `planType` = treat as `ONE_WAY` (backward compatible).

### 3.2 Running days / off days
- Source of truth: Schedule `recurringDays` (e.g. `["Mon","Tue","Wed","Thu","Fri"]`).
- Days not in the list = **off** (e.g. Sat, Sun).
- Passenger UI must show clearly:
  - **Runs:** Mon–Fri  
  - **Off:** Sat–Sun  
- Monthly pass scans on **off days must be rejected** with a clear message (“Bus does not run today”).

### 3.3 Monthly pass QR rules
- One payment → one (or per-passenger) pass ticket with QR.
- QR remains valid until `validUntil` end of day (define timezone `Asia/Kolkata`).
- Driver may scan the same QR on **many different running days**.
- Optional anti-fraud (recommended): allow **at most one successful scan per direction per calendar day** for that pass (e.g. one OUTBOUND + one RETURN if plan is BOTH; or one scan per day if ONE_WAY monthly on a single route). Document the chosen rule in code comments and ticket UI.
- Do **NOT** set `ticketStatus: Expired` on first monthly scan. Expire only when `validUntil` passes or booking is cancelled/refunded.

### 3.4 One Side
- Behaves like today’s single trip.
- Ticket shows badge **One Side**.
- QR remains **one-time** (existing scan behavior).

### 3.5 Up & Down (Return)
- Passenger enables a toggle/card: “Also book return (Up & Down)”.
- System must create entitlement for both directions (preferred approaches — pick the cleanest that fits current data):
  - **Preferred:** one booking with `planType: RETURN`, `commuteDirection: BOTH`, and clear outbound/return ride rights for the selected date(s), OR
  - Two linked bookings (`pairedBookingId`) paid in one checkout using return fare.
- Use `Route.reverseRouteId` and/or opposite-direction recurring instance on the same day when available.
- If reverse trip cannot be resolved, show a clear error — do not silently charge return fare.

### 3.6 Who sees commute plans?
Show plan selector **only when** the selected schedule/route has `commutePlansEnabled === true` (and typically when it is a recurring commute line).  
If disabled → existing booking UI unchanged (no plan selector).

---

## 4. Admin Panel requirements

### 4.1 Commute plans toggle + fares
Add a clear premium UI section (card), preferably on **Schedule create/edit** (because recurring days already live there). Alternative acceptable: Route form — but then schedule must inherit/expose it to apps. **Recommend Schedule-level** with optional copy-from-route later.

When **“Enable commute plans (office shuttle)”** is ON:
- Show INR inputs:
  - One Side fare
  - Up & Down (Return) fare
  - Monthly Plan fare
- Validate: all enabled plan fares > 0 when toggle ON.
- Show read-only summary of running days from `recurringDays` (“Passengers will see these run/off days”).

When OFF:
- Hide commute fare inputs.
- Apps must not show plan selector for that trip.

### 4.2 Suggested schema (adapt if needed, keep migration-safe)

On `Schedule` (recommended):
```js
commutePlansEnabled: { type: Boolean, default: false },
commuteFares: {
  oneWay: { type: Number, default: null },
  returnTrip: { type: Number, default: null }, // Up & Down
  monthly: { type: Number, default: null },
},
```

Expose these on:
- Admin get/create/update schedule APIs
- Passenger search / scheduled-trips / layout APIs
- Driver journey detail if useful for display

### 4.3 UI quality (Admin)
- Match existing Schedules.jsx patterns (cards, toggles, validation toasts).
- Disable save button + loader while saving (prevent duplicate submits — same pattern as Buses / SeatLayoutTemplates).
- Do not break recurring day chips or instance generation.

**Files:**  
`frontend/src/pages/admin/Schedules.jsx`, related admin API client, `backend/models/Schedule.js`, `backend/controllers/adminController.js`.

---

## 5. Backend requirements

### 5.1 Booking / Pass fields (additive on Booking)
```js
planType: {
  type: String,
  enum: ['ONE_WAY', 'RETURN', 'MONTHLY'],
  default: 'ONE_WAY',
  index: true,
},
validFrom: { type: Date, default: null },
validUntil: { type: Date, default: null },
commuteDirection: {
  type: String,
  enum: ['OUTBOUND', 'RETURN', 'BOTH', null],
  default: null,
},
pairedBookingId: {
  type: mongoose.Schema.Types.ObjectId,
  ref: 'Booking',
  default: null,
},
runningDaysSnapshot: {
  type: [String],
  default: [],
},
// For monthly reusable scans — do NOT expire ticket on first scan
boardingLogs: [{
  date: String,              // YYYY-MM-DD Asia/Kolkata
  journeyInstanceId: { type: mongoose.Schema.Types.ObjectId, ref: 'JourneyInstance' },
  scheduleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Schedule' },
  direction: { type: String, enum: ['OUTBOUND', 'RETURN', 'UNKNOWN'], default: 'UNKNOWN' },
  scannedAt: { type: Date, default: Date.now },
  scannedByDriverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}],
```

### 5.2 Pricing on createBooking
When `planType` is sent and schedule has `commutePlansEnabled`:
- `ONE_WAY` → use `commuteFares.oneWay` × ticket/seat count (or document if segment fare still applies — prefer explicit commute flat fare for commute-enabled lines to avoid confusion)
- `RETURN` → use `commuteFares.returnTrip` × count
- `MONTHLY` → use `commuteFares.monthly` × count (usually 1 pass per passenger)
- Reject unknown plan or missing fare with clear 400 message

When commute disabled → ignore plan fields; keep existing route segment fare logic.

### 5.3 Monthly validity window (define once and stick to it)
**Recommended default:**  
- `validFrom` = start of selected month (or purchase day 00:00 Asia/Kolkata — choose **calendar month of selected travel month**)  
- `validUntil` = end of that calendar month 23:59:59.999 Asia/Kolkata  

State the chosen rule in API docs/comments and show the dates on ticket.

### 5.4 Driver `scanQRCode` changes
Branch by `planType`:

**ONE_WAY / legacy:** existing one-time logic unchanged.

**MONTHLY (and RETURN if multi-ride):**
1. Resolve booking by QR/PNR as today  
2. Ensure payment completed, not cancelled  
3. Ensure `now <= validUntil`  
4. Ensure today ∈ `runningDaysSnapshot` (or live schedule `recurringDays`)  
5. Ensure QR is for this journey’s schedule line / route (same validation family as today)  
6. Check same-day duplicate scan rule  
7. Append `boardingLogs` entry; **do not** mark whole ticket Expired  
8. Response includes `planType`, `validUntil`, `alreadyScannedToday` false, success message  

Offline driver manifest must support reusable monthly passes (store pass validity + last scan day), not only one-shot.

### 5.5 APIs to extend
- Search / scheduled-trips / layout: return `commutePlansEnabled`, `commuteFares`, `recurringDays`, `isRecurring`, `isShuttle`
- `POST /api/app/book-ticket`: accept `planType`, return/pair fields
- Ticket by PNR: return plan + validity + running/off days
- `POST /api/driver/scan-qr`: reusable pass logic

---

## 6. Passenger App UI/UX (premium, clear)

### 6.1 Where to put plan selector
Best placement: **after trip is chosen / seats or ticket count chosen**, before or on passenger-details / a dedicated compact step — a single clear card:

**“Choose your plan”**
- Segmented control or 3 selectable cards (not cluttered):
  1. One Side — show price  
  2. Up & Down — show price + short subtitle “Go & return”  
  3. Monthly Plan — show price + “Valid until {date} · No daily booking”
- Helper text under cards: running days / off days from `recurringDays`
- For Up & Down: if not using 3 cards, One Side + toggle **“Also book return (Up & Down)”** that switches pricing to return fare — either pattern is OK if UI stays clean.

### 6.2 Ticket screen
Must show:
- Plan badge (One Side / Up & Down / Monthly)
- **Expires on:** date (monthly mandatory; hide for one-way if N/A)
- Runs / Off days chip row
- QR large and scannable
- For monthly: copy like “Show this same QR every running day until expiry”

### 6.3 My Bookings cards
Show plan type + expiry for monthly so users don’t think they need a new ticket daily.

### 6.4 Loading / errors
- Full-screen: `LoadingSpinner` only  
- Friendly toasts on fare/plan validation errors  
- Never silent fail  

### 6.5 Do not change
- Existing seat map for non-shuttle  
- Existing shuttle quantity picker behavior (only add plan layer around it)  
- Auth, offers inbox, etc.

---

## 7. Driver App UI/UX

- On successful monthly scan: show **Monthly Pass · Valid until DATE** and passenger name  
- On reject: specific reasons — Expired / Off day / Wrong bus / Already scanned today  
- Keep offline queue working for monthly rules  
- Shuttle journeys already hide seat layout — keep that  

---

## 8. Implementation order (mandatory)

1. **Backend models + admin schedule API** (`commutePlansEnabled`, `commuteFares`)  
2. **Admin Schedules.jsx UI** toggle + fare inputs + validation + save loader  
3. **Passenger APIs** expose commute fields on search/layout  
4. **Passenger plan selector UI** + booking payload + pricing  
5. **Ticket / booking card UI** plan + expiry + run/off days  
6. **Driver scan backend** reusable monthly logic + boardingLogs  
7. **Driver scanner UI + offline manifest**  
8. **Regression pass:** normal seater one-time QR still works; commute-off trips unchanged  

Do not start with driver UI before backend pass validity exists.

---

## 9. Acceptance checklist

### Admin
- [ ] Toggle enables/disables commute fare section  
- [ ] Can save oneWay / returnTrip / monthly fares  
- [ ] Recurring days still work; passengers can derive run/off days  
- [ ] Save button has loader; no duplicate creates  

### Passenger
- [ ] Plan selector only if `commutePlansEnabled`  
- [ ] Correct fare charged per plan  
- [ ] Monthly pass shows expire date; same ticket usable all month conceptually  
- [ ] Up & Down books both directions or fails clearly  
- [ ] One Side unchanged vs old single trip aside from label  
- [ ] iOS + Android OK  

### Driver
- [ ] Monthly QR re-scannable on later running days until expiry  
- [ ] Rejected after expiry and on off days  
- [ ] Normal tickets still one-time  
- [ ] Offline path consistent  

### Safety
- [ ] No existing feature removed  
- [ ] No TypeScript introduced in RN apps  
- [ ] No hardcoded API URLs in screens  
- [ ] Theme/safe-area/loading rules respected  

---

## 10. Edge cases (must handle)

1. Commute enabled but a fare is 0/missing → block booking that plan with message  
2. Monthly purchase when fewer than N days left in month — still valid until month end (or document pro-rate; **default: full monthly fare, validity to month end**)  
3. Trip cancelled while monthly pass active — follow existing cancel/refund product rules; do not invent conflicting refund unless necessary; at least stop scans for cancelled journey instances  
4. Schedule `recurringDays` changed after purchase — scans use `runningDaysSnapshot` from purchase time (stable for customer)  
5. Return selected but no reverse route/instance → error, no charge  
6. Dual notifications / double payment — keep idempotent booking+payment patterns  

---

## 11. First reply required from implementing AI

Before writing lots of code, reply with:

1. **Understanding** (8–10 bullets)  
2. **Schema decision:** Schedule vs Route for `commuteFares` + why  
3. **Return pairing approach** (single booking BOTH vs paired bookings)  
4. **Monthly validity rule** (calendar month) confirmation  
5. **Same-day re-scan anti-fraud rule**  
6. **File list** you will edit in all 3 repos  
7. Then start implementation from step 1 (backend + admin)  

If anything in this prompt conflicts with live code, **prefer not breaking production behavior** and ask one short clarifying question — otherwise proceed with the recommendations above.

---

## 12. Out of scope (do not build now)

- New separate “Pass” microservice  
- Changing PhonePe onboarding / KYC  
- Redesigning entire homepage  
- Removing seater/sleeper maps  
- Using website marketing ServicePlans as real billing  
- Automatic GST invoices beyond existing payment flow  

---

**End of prompt. Implement carefully, preserve all existing flows, ship premium UI.**
