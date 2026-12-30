# QuickShuttle — Offers & Discount System: Complete Flow

> **Scope:** Backend (Express + MongoDB) · Admin Dashboard · Passenger Web App · Passenger Mobile App
> 
> **Last Updated:** May 2026

---

## 1. Offer Data Model (`backend/models/Offer.js`)

Every offer is stored as a single MongoDB document. Below are all fields:

| Field | Type | Required | Default | Description |
|---|---|---|---|---|
| `offerName` | String | ✅ | — | Display name, e.g. "Monsoon Flash Sale" |
| `promoCode` | String | ✅ | — | Unique uppercase code, e.g. `SAVE20`. Auto-uppercased on save. |
| `discountType` | `PERCENTAGE` \| `FLAT` | ✅ | — | How discount is calculated |
| `discountValue` | Number | ✅ | — | % value (for PERCENTAGE) or ₹ amount (for FLAT) |
| `maxDiscountAmount` | Number | ❌ | `null` | Cap on discount (only meaningful for PERCENTAGE) |
| `minJourneyValue` | Number | ❌ | `0` | Minimum booking amount to apply offer |
| `targetAudience` | `ALL` \| `SPECIFIC` | ❌ | `ALL` | Who can use this offer |
| `applicableUsers` | ObjectId[] → Passenger | ❌ | `[]` | Filled only when `targetAudience = SPECIFIC` |
| `usageLimitPerUser` | Number | ❌ | `1` | How many times a single passenger can use this offer |
| `validFrom` | Date | ✅ | — | Offer becomes active from this datetime |
| `validTo` | Date | ✅ | — | Offer expires after this datetime |
| `isActive` | Boolean | ❌ | `true` | Master toggle — admin can pause/resume anytime |
| `createdAt` / `updatedAt` | Date | — | auto | Mongoose timestamps |

### Model Rules (pre-save hooks & validators)
- `promoCode` is always trimmed + uppercased before save
- When `targetAudience !== SPECIFIC`, `applicableUsers` is forcefully cleared to `[]`
- `validTo` must be ≥ `validFrom` (Mongoose path validator)
- `promoCode` has a **unique index** — duplicate codes return HTTP 409

---

## 2. Admin Flow — Creating & Managing Offers

### Where: `frontend/src/pages/admin/OfferManagement.jsx`

### Step-by-step

```
Admin Panel
  └─ Offers Section
       ├─ View all offers  →  GET /api/offers/admin   (verifyAdmin)
       ├─ Create offer     →  POST /api/offers         (verifyAdmin)
       ├─ Edit offer       →  PUT /api/offers/:id      (verifyAdmin)
       ├─ Toggle on/off    →  PATCH /api/offers/:id/toggle (verifyAdmin)
       ├─ Delete offer     →  DELETE /api/offers/:id   (verifyAdmin)
       └─ Search users     →  GET /api/offers/users    (verifyAdmin, for SPECIFIC audience)
```

### Form Fields (what admin fills in)

1. **Offer Name** — free text display name
2. **Promo Code** — admin types it; auto-uppercased
3. **Discount Type** — dropdown: `PERCENTAGE` or `FLAT`
4. **Discount Value** — number (% or ₹)
5. **Max Discount Amount** — optional cap (only matters for PERCENTAGE type)
6. **Minimum Journey Value** — minimum booking total to allow applying the code
7. **Usage Limit Per User** — how many times each passenger can redeem
8. **Valid From / Valid To** — datetime pickers (ISO string stored in DB)
9. **Target Audience**:
   - `ALL` → any passenger can use it; `applicableUsers` is ignored
   - `SPECIFIC` → admin searches and picks individual passengers; only those passengers can apply it
10. **Active Toggle** — can be turned off at any time to pause the offer

### What happens on Create

```
POST /api/offers
  │
  ├─ buildOfferPayload(req.body)   ← sanitize + normalize all fields
  ├─ Offer.create(payload)          ← save to MongoDB
  └─ notifyPassengersForOffer(offer) ← send in-app notifications
        ├─ if ALL      → notify every active passenger
        └─ if SPECIFIC → notify only the selected passenger IDs
```

---

## 3. Notification Flow on Offer Creation

When a new offer is created (`isActive: true`), the backend automatically:

1. Builds a notification payload:
   ```
   title:   "New Offer Available"
   message: "<offerName> - use code <promoCode>"
   data:    { full offer snapshot as JSON }
   ```

2. Queries `Passenger` collection:
   - **ALL** → `Passenger.find({ isActive: true })`
   - **SPECIFIC** → `Passenger.find({ _id: { $in: applicableUsers } })`

3. Calls `createPassengerNotification()` for each passenger via `passengerNotificationHelper`

> The notification data carries the **full offer snapshot** so the mobile app can render offer details without an extra API call.

---

## 4. Public Offers Display (Homepage & Passenger App)

### 4a. Homepage (Web) — `GET /api/app/offers` (no auth)

**Used by:** `frontend/src/components/homepage/HomepageOffers.jsx`

Filter applied on the backend:

```js
Offer.find({
  isActive: true,
  validFrom: { $lte: now },   // offer has started
  validTo:   { $gte: now },   // offer has not expired
  targetAudience: 'ALL',      // only public offers
}).sort({ createdAt: -1 })    // newest first
```

> **Result:** Only ALL-audience, currently active, non-expired offers are shown.
> 
> Cards display: offer name, discount badge, promo code (with copy button), min booking, max savings, valid till date.
> Cards cycle through 5 offer-card colors defined in `globals.css`.

### 4b. Logged-in Passenger — `GET /api/app/offers/me` (requires passenger auth)

Returns both:
- ALL-audience offers (same filter as above)
- SPECIFIC offers where the passenger's ID is in `applicableUsers`

---

## 5. Discount Calculation Logic

Used in two places: `validateOffer` controller and `validateOfferForBooking` inside `createBooking`.

```
PERCENTAGE type:
  discountAmount = (bookingAmount × discountValue) / 100
  if maxDiscountAmount is set → discountAmount = min(discountAmount, maxDiscountAmount)

FLAT type:
  discountAmount = discountValue  (fixed ₹ amount)

Final clamp (always):
  discountAmount = max(0, min(discountAmount, bookingAmount))
  finalAmount    = bookingAmount - discountAmount
```

### Example Calculations

| Booking | Discount Type | Value | Max Cap | Result |
|---|---|---|---|---|
| ₹500 | PERCENTAGE 20% | 20 | ₹80 | discount=₹80, final=₹420 |
| ₹200 | PERCENTAGE 20% | 20 | ₹80 | discount=₹40, final=₹160 |
| ₹500 | FLAT | ₹50 | — | discount=₹50, final=₹450 |
| ₹30  | FLAT | ₹50 | — | discount=₹30, final=₹0 (clamped) |

---

## 6. Checkout Validation — Before Applying Code

**Endpoint:** `POST /api/offers/validate` (no auth required)

**Request body:**
```json
{
  "promoCode": "SAVE20",
  "bookingAmount": 500,
  "userId": "<passengerId>"   // optional but needed for SPECIFIC offers + usage check
}
```

**Validation sequence (in order):**

```
1. promoCode present?                   → 400 if missing
2. bookingAmount valid positive number? → 400 if not
3. Offer exists in DB?                  → 404 if not found
4. isActive === true?                   → 400 "offer inactive"
5. validFrom <= now?                    → 400 "not started yet"
6. validTo >= now?                      → 400 "expired"
7. targetAudience === SPECIFIC?
   └─ userId in applicableUsers?        → 403 "not applicable for you"
8. bookingAmount >= minJourneyValue?    → 400 "min booking ₹X required"
9. usageLimitPerUser check:
   └─ count Bookings where:
       customerId = userId
       appliedPromoCode = promoCode
       bookingStatus in [Confirmed, Boarded]
   └─ count >= limit?                   → 400 "usage limit reached"
10. calculateDiscount()
```

**Success Response:**
```json
{
  "success": true,
  "message": "Offer applied successfully.",
  "data": {
    "offerId": "...",
    "offerName": "Monsoon Flash Sale",
    "promoCode": "SAVE20",
    "discountType": "PERCENTAGE",
    "discountValue": 20,
    "bookingAmount": 500,
    "discountAmount": 80,
    "finalAmount": 420
  }
}
```

---

## 7. Booking Flow — Discount Applied at Payment

**Endpoint:** `POST /api/app/book-ticket` (requires passenger auth)

```
Passenger submits booking with optional promoCode
         │
         ▼
  validateOfferForBooking({ promoCode, userId, bookingAmount })
         │
    ┌────┴────────────────────────────────────────────────────────┐
    │ Same 9 validation steps as above (inline in booking flow)   │
    └────┬────────────────────────────────────────────────────────┘
         │
   offer valid?
    ├── NO  → return 400 error, booking rejected
    └── YES → 
         discountAmount = calculateDiscountForOffer(offer, baseAmount)
         payableAmount  = baseAmount - discountAmount
         │
         ├─ WALLET payment:
         │    deduct payableAmount from wallet
         │    create Booking {
         │      totalAmount:      payableAmount,
         │      discountAmount:   discountAmount,
         │      appliedOfferId:   offer._id,
         │      appliedPromoCode: offer.promoCode,
         │      paymentStatus:    'Completed',
         │      bookingStatus:    'Confirmed'
         │    }
         │
         └─ PHONEPE payment:
              create PhonePe hosted payment session for payableAmount (discounted)
              create Booking {
                totalAmount:      payableAmount,
                discountAmount:   discountAmount,
                appliedOfferId:   offer._id,
                appliedPromoCode: offer.promoCode,
                paymentStatus:    'Pending',
                bookingStatus:    'Pending'
              }
              → on payment verify: status → Confirmed
```

### Booking fields that store offer info

| Booking Field | Value |
|---|---|
| `totalAmount` | Final amount AFTER discount |
| `discountAmount` | Amount saved |
| `appliedOfferId` | Reference to Offer document |
| `appliedPromoCode` | Promo code string (for usage counting) |

---

## 8. Usage Limit Tracking

Usage is tracked by querying the `Booking` collection — **no separate counter field** exists:

```js
Booking.countDocuments({
  customerId:       userId,
  appliedPromoCode: offer.promoCode,
  bookingStatus:    { $in: ['Confirmed', 'Boarded'] }
})
```

If `count >= usageLimitPerUser` → code is rejected.

> **Note:** Pending/Cancelled bookings do NOT count toward the usage limit.

---

## 9. Complete API Reference

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `POST` | `/api/offers` | Admin | Create offer + notify passengers |
| `GET` | `/api/offers/admin` | Admin | Get all offers (with populated users) |
| `GET` | `/api/offers/users` | Admin | Search passenger list for SPECIFIC targeting |
| `PUT` | `/api/offers/:id` | Admin | Edit offer details |
| `PATCH` | `/api/offers/:id/toggle` | Admin | Toggle isActive on/off |
| `DELETE` | `/api/offers/:id` | Admin | Permanently delete offer |
| `POST` | `/api/offers/validate` | None | Validate + preview discount before booking |
| `GET` | `/api/app/offers` | None | Public ALL-audience homepage offers |
| `GET` | `/api/app/offers/me` | Passenger | Offers for logged-in passenger (ALL + SPECIFIC) |

---

## 10. Frontend Integration Summary

| Layer | File | What it does |
|---|---|---|
| Admin UI | `pages/admin/OfferManagement.jsx` | Full CRUD form for offers |
| API client | `lib/api.js` → `adminApi` | Wraps all `/api/offers/*` admin endpoints |
| API client | `lib/api.js` → `customerApi.getPublicOffers` | Calls `GET /api/app/offers` |
| Homepage | `components/homepage/HomepageOffers.jsx` | Fetches + displays public offer cards |
| Checkout | Booking flow | Sends `promoCode` in booking request; shows discountAmount + finalAmount |
| Colors (web) | `globals.css` `--offer-card-*` | 5 rotating background colors for cards |
| Colors (mobile) | `constants/theme.js` `theme.offerCards[]` | Same 5 colors for React Native |
| Rules | `AGENTS.md` Section 4a | Mandate: always use token, never brand/theme color for offer cards |

---

## 11. Quick Troubleshooting

| Symptom | Likely Cause |
|---|---|
| Offers not showing on homepage | No offers with `targetAudience=ALL`, `isActive=true`, and current valid dates in DB |
| "Invalid promo code" | Code doesn't exist or was typed wrong (case-insensitive check, auto-uppercased) |
| "Offer expired" | `validTo` is in the past — admin must extend or create a new offer |
| "Not applicable for this passenger" | Offer is `SPECIFIC` but passenger's ID is not in `applicableUsers` |
| "Usage limit reached" | Passenger has already used the code `usageLimitPerUser` times on Confirmed/Boarded bookings |
| "Minimum journey value required" | Booking total is below `minJourneyValue` — passenger must book a higher-value ticket |
