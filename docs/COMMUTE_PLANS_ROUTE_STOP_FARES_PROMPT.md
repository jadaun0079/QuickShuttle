# FULL IMPLEMENTATION PROMPT (v2 — REPLACE / MIGRATE)
# Commute Plans: Route-level toggle + per-stop One Side / Return / Monthly fares

> **How to use**  
> Paste this entire file into a new AI coding agent chat. Attach:  
> 1. `/Users/montythakur/Desktop/QuickShuttle` (Admin + Backend)  
> 2. `/Users/montythakur/Desktop/PassengerApp`  
> 3. `/Users/montythakur/Desktop/DriverQuickShuttle/quickshuttle-driver-app` (only if scan/ticket display needs fare-label tweaks — boarding rules from v1 stay)  
>  
> Say: *“We already implemented schedule-level commute plans from `docs/COMMUTE_PLANS_IMPLEMENTATION_PROMPT.md`. Now follow THIS v2 prompt. Move plans + fares from Schedule to Route, with per-stop One Side / Return / Monthly prices. Do not break existing seater/sleeper or non-commute flows.”*

---

## 0. Context — what was done before (v1) vs what we need now (v2)

### Already done (v1 — keep useful parts, change pricing source)
Per original file `QuickShuttle/docs/COMMUTE_PLANS_IMPLEMENTATION_PROMPT.md` we already added roughly:
- `planType`: `ONE_WAY` | `RETURN` | `MONTHLY` on bookings
- Passenger UI: **Choose your plan** (One Side / Up & Down / Monthly) — see passenger screenshot
- Schedule fields: `commutePlansEnabled` + flat `commuteFares: { oneWay, returnTrip, monthly }`
- Admin schedule UI for commute toggle/fares
- Monthly QR reusable scan rules, ticket badges, running/off days from `recurringDays`

### Problem with v1 (why this prompt exists)
Flat schedule fares are **wrong for real routes**.

Example route stops: Point1 → Point2 → Point3 → Point4 → Point5

| Passenger trip | One Side | Return (Up & Down) | Monthly |
|----------------|----------|--------------------|---------|
| Point1 → Point5 | ₹200 (admin typed) | ₹350 (admin typed) | ₹7000 (admin typed) |
| Point1 → Point3 | whatever admin typed for **this pair** | same | same |
| Point2 → Point5 | whatever admin typed for **this pair** | same | same |

**Critical:** Nothing is system-fixed, formula-locked, or auto-derived from distance. Admin decides **any** amount for **each** boarding→drop pair (One Side / Return / Monthly independently). P1→P5 does **not** have to equal sum of P1→P2 + P2→P3 + … — admin can put ₹200, ₹999, or ₹50 for that pair alone.

Passenger can board **any stop** and drop **any later stop**. Shown fare = exactly the OD pair amounts admin saved for those two stops.

### v2 goal (this prompt)
1. **Remove / stop using** schedule-level `commuteFares` as the pricing source.  
2. Put **toggle + admin-free OD-pair commute prices on Route create/edit** (`RouteForm.jsx`).  
3. Passenger sees One Side / Return / Monthly amounts based on **selected boarding + drop** — exact values admin entered for that pair (any amount; nothing fixed by the system).  
4. Recurring schedule still defines **which days bus runs** (`recurringDays`) — that stays on Schedule. Commute **pricing** lives on Route.

---

## 1. Non-negotiable rules

1. **Do not break** normal seater/sleeper booking, `price_from_prev` non-commute pricing, shuttle ticket qty, PhonePe, one-time QR for `ONE_WAY`, monthly re-scan for `MONTHLY`.
2. **Migrate cleanly** from Schedule commute fares → Route stop commute fares. Prefer backward-compatible reads during migration, then stop writing schedule fares.
3. JS/JSX only in mobile apps; theme/NativeWind rules unchanged.
4. APIs only via central service modules.
5. Strict scope — only this pricing/location move + passenger fare display fix. No unrelated refactors.
6. Admin save buttons: loader + disable while saving.
7. iOS + Android for passenger changes.

---

## 2. Product rules (exact)

### 2.1 Admin — Route form (`Edit route` / Create route)
**File:** `frontend/src/pages/admin/routes/RouteForm.jsx` (+ `routeUtils.js`)  
**Screenshot reference:** Admin “Edit route” with Basics + map stops.

Add in **Basics** (or a clear “Commute / office plans” card):

- Toggle: **Enable commute plans (office / recurring route)**  
  - Field: `route.commutePlansEnabled` (Boolean, default `false`)

When toggle **ON**:
- Show a **Commute fare matrix** (or equivalent clear UI) for **every valid boarding → drop pair** on the ordered stop list (boarding index &lt; drop index).
- For **each pair**, admin enters three free INR amounts (no auto-calc, no defaults that lock pricing):
  - **One Side** (`oneWay`)
  - **Up & Down / Return** (`returnTrip`)
  - **Monthly** (`monthly`)
- Example: for pair Point1 → Point5 admin can set `200 / 350 / 7000`; for Point1 → Point3 a **completely different** `100 / 180 / 4000` — both are independent.
- Admin may leave a pair empty / 0 only if product allows; booking that OD with that plan must then fail with a clear message (“Fare not configured for these stops”). Prefer requiring &gt; 0 for pairs you expect to sell.
- Keep existing `distance_from_prev` / `time_from_prev_mins` / classic `price_from_prev` for non-commute as today (map/time/distance unchanged).
- Helper text: “Fares are per stop-to-stop pair. Passenger sees exactly what you enter for their boarding and drop. No automatic summing.”

**UX tip for many stops:** group by boarding stop (“From Point 1”) with rows for each later drop; or a compact table. Must stay usable on desktop admin.

When toggle **OFF**:
- Hide the commute fare matrix.
- Keep classic `price_from_prev` behavior for normal single-trip pricing (unchanged).

**Do NOT** put commute plan fare editors on Schedule anymore (remove or deprecate schedule commute fare UI from v1).  
Schedule keeps **recurring days** only for run/off display.

### 2.2 Fare lookup (admin-defined OD pairs — NOT sum-of-legs)

**Do NOT** compute commute fare by summing `*_from_prev` legs. That would force P1→P5 to equal P1→P2+…+P4→P5 and remove admin freedom.

Correct rule:

```
fare = route.commuteFaresByPair[boardingStopKey][dropStopKey][planKey]
// planKey: oneWay | returnTrip | monthly
// If missing / ≤ 0 → reject booking (or show “not available”) — never invent a price
```

Multiply by ticket/seat count as today.

| Plan | Field on that OD pair |
|------|------------------------|
| ONE_WAY (One Side) | `oneWay` |
| RETURN (Up & Down) | `returnTrip` |
| MONTHLY | `monthly` |

Examples (all admin-typed, independent):
- P1→P5 One Side = **₹200** because admin saved 200 for that pair — not because of any formula
- P1→P3 One Side = **whatever admin saved for P1→P3** — may be higher or lower than a “partial” of P1→P5
- Same independence for Return and Monthly on every pair

Stop keys: use stable stop ids if present; else ordered index / name+coords consistently on save and lookup.

### 2.3 Passenger UX (screenshot-driven)

Current seat/ticket screen shows plan cards with prices **before** stops, and bottom says “Fare calculated after stop selection” — that is confusing.

**Required UX change:**

**Preferred flow (recommended):**
1. Shuttle/seat qty (as now)
2. **Select boarding & drop first**
3. Then **Choose your plan** cards showing **live** One Side / Up & Down / Monthly amounts for that OD pair
4. Continue to passenger details → payment

**Acceptable alternative:** keep plan selector on seat screen but:
- Until boarding+drop known → show “Select stops to see fare” / `—` instead of fake whole-route schedule fares
- After stops selected (or when returning from stop screen) → refresh plan card prices from segment API/helper

Bottom bar must show the **selected plan’s segment total**, not a misleading pre-stop amount.

Still show:
- Runs / Off days from schedule `recurringDays` (unchanged)
- Monthly subtitle with valid-until date

### 2.4 Backend booking
On `createBooking`:
- Resolve route from schedule
- If `route.commutePlansEnabled`:
  - **Look up** OD pair fares on the route for boarding+drop + `planType` (ignore schedule flat `commuteFares`; **do not** sum legs)
- Else:
  - Existing `price_from_prev` / non-commute logic

Expose on search/layout/trip payloads:
```js
route.commutePlansEnabled
route.commuteFaresByPair // or normalized list of { fromStopKey, toStopKey, oneWay, returnTrip, monthly }
```

Client helper (Passenger): `getCommuteOdFare(route, boardingStop, dropStop, planType)` → exact admin value (or 0 / null if unset).

### 2.5 Migration from v1 Schedule fares
1. Stop writing `schedule.commuteFares` in admin Schedules UI (remove inputs).  
2. Keep `schedule.commutePlansEnabled` **optional**: either  
   - **A (preferred):** enable plans solely via `route.commutePlansEnabled`, OR  
   - **B:** plans show only when `route.commutePlansEnabled && schedule.isRecurring`  
3. Reading: if route has OD commute fares, use them. Do not fall back to flat schedule fares for new bookings (avoid wrong whole-route display).  
4. Old bookings already paid keep historical `totalAmount` — no rewrite.

### 2.6 What stays from v1 (do not rip out)
- `planType` on booking  
- Monthly `validFrom` / `validUntil` / `boardingLogs` / driver re-scan rules  
- `CommutePlanSelector` concept (update fare source only)  
- Ticket badges One Side / Up & Down / Monthly  
- Running/off days UI from `recurringDays`  

---

## 3. Suggested schema changes

### Route (`backend/models/Route.js`)
```js
commutePlansEnabled: { type: Boolean, default: false },

// Admin-defined fares per boarding → drop pair (NOT auto-summed legs)
// Suggested shape — implementer may use Map/array as long as lookup is exact:
commuteFaresByPair: [
  {
    fromStopKey: String, // stable id or ordered key of boarding stop
    toStopKey: String,   // stable id or ordered key of drop stop
    oneWay: Number,      // One Side — any amount admin enters
    returnTrip: Number,  // Up & Down — any amount admin enters
    monthly: Number,     // Monthly — any amount admin enters
  },
  // …one row per valid OD pair admin configured
]
// keep existing stops[].price_from_prev for non-commute / legacy only
```

When stops are reordered/renamed, rematch fare rows carefully (by stop id preferred) so admin prices are not silently dropped.

### Schedule
- Deprecate UI for flat `commuteFares`  
- Optionally keep field unused, or leave for backward compat but unused in pricing

---

## 4. Files likely to touch

### Admin + Backend
- `frontend/src/pages/admin/routes/RouteForm.jsx` — toggle + OD fare matrix (3 free inputs per pair)  
- `frontend/src/pages/admin/routes/routeUtils.js` — normalize/validate OD fare rows (no auto-sum)  
- `frontend/src/pages/admin/Schedules.jsx` — remove/hide schedule commute fare editors from v1  
- `backend/models/Route.js`  
- `backend/controllers` route create/update (admin)  
- `backend/controllers/customerController.js` — OD pair fare lookup by boarding/drop + planType  
- `backend/constants/commutePlans.js` — helpers for OD commute fare lookup  
- Layout/search serializers — include `commutePlansEnabled` + `commuteFaresByPair`  

### Passenger
- `booking/components/CommutePlanSelector.jsx` — prices from OD pair lookup, not schedule flat fares  
- `constants/commutePlans.js` — `getCommuteOdFare(route, boarding, drop, planType)`  
- `booking/screens/SeatSelectionScreen.jsx` / stop flow order  
- `booking/screens/StopPointSelectionScreen.jsx`  
- `booking/BookingContext.jsx`  
- `booking/utils/buildBookingPaymentPayload.js`  
- Payment estimate hooks  

### Driver
- Usually no fare change; only ensure ticket still shows plan labels from booking  

---

## 5. Implementation order

1. Route model + admin RouteForm toggle + OD fare matrix (3 free amounts per pair) + save validation  
2. Backend: `getCommuteOdAmount({ route, boarding, drop, planType, seatCount })` — **lookup only**, no leg sum  
3. Wire `createBooking` + layout/search to use route OD commute fares  
4. Passenger: fix plan UI to show looked-up OD fares after stops (reorder or live update)  
5. Remove/hide Schedule flat commute fare UI  
6. Regression: commute OFF → classic `price_from_prev` still works; seater map unchanged  

---

## 6. Acceptance criteria

### Admin
- [ ] Route edit has commute toggle  
- [ ] Admin can set **any** One Side / Return / Monthly amount for **each** boarding→drop pair (including P1→P5 independently)  
- [ ] No auto-sum / formula overwrites admin values  
- [ ] Save persists and reloads correctly  
- [ ] Schedule no longer the place to edit flat commute fares  

### Passenger
- [ ] Can book any boarding→drop on the route  
- [ ] Plan cards show **exact admin OD fares** (e.g. P1→P5 can differ freely from P1→P3)  
- [ ] One Side / Up & Down / Monthly all selectable with those amounts  
- [ ] Charged amount matches displayed OD fare × tickets  
- [ ] Runs/Off days still from recurring schedule  
- [ ] No misleading whole-route price before stops  

### Safety
- [ ] Non-commute routes unchanged  
- [ ] Existing monthly scan / ONE_WAY one-time QR behavior intact  
- [ ] No unrelated feature removals  

---

## 7. Test examples (must pass)

Admin saves (independent — **not** derived from each other):
- P1→P5: oneWay 200, returnTrip 350, monthly 7000  
- P1→P3: oneWay 90, returnTrip 160, monthly 3500  
- P2→P5: oneWay 150, returnTrip 280, monthly 5000  

Passenger books P1→P5 One Side → charge **200** (not sum of anything).  
Passenger books P1→P3 Monthly → charge **3500**.  
Change admin P1→P5 oneWay to 999 → next booking shows/charges **999**.

---

## 8. First reply required from AI

1. Confirm: **v1 was schedule flat fares; v2 moves to route OD-pair fares set freely by admin**  
2. Confirm: **no auto-sum of legs** — lookup exact pair amounts  
3. Confirm passenger UX: stops-before-plans OR live update after stops  
4. File list  
5. Then implement starting with Route model + RouteForm fare matrix  

---

## 9. Out of scope

- Soft update popup (separate prompt)  
- Changing recurring day chips themselves  
- Full rewrite of map stop picker  
- Removing shuttle open seating  

---

**End of v2 prompt. Migrate commute pricing to Route OD-pair One Side / Return / Monthly (admin-typed, any amount, no formula); passenger pays exactly the fare saved for their boarding→drop.**
