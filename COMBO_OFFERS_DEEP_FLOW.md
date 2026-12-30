# QuickShuttle Combo Offers Deep Flow

Date: 2026-06-12

This document explains the complete current combo/offers flow after reading the admin panel frontend, backend APIs/models/controllers, and the passenger app frontend/logic.

Important naming note: the admin UI uses wording like "Create combos, promo campaigns and smart discounts", but the codebase does not have a separate `Combo` model. A combo offer is currently represented by the `Offer` MongoDB model and promo-code based offer flow.

## Reviewed Files

### Admin Panel Frontend

| File | Role |
|---|---|
| `frontend/src/pages/admin/OfferManagement.jsx` | Admin offer CRUD screen, modal form, route selector, passenger selector, status toggle, pagination. |
| `frontend/src/lib/api.js` | Admin API wrapper for `/offers/*` endpoints and customer promo validation wrapper. |

### Backend

| File | Role |
|---|---|
| `backend/models/Offer.js` | Main offer schema and validations. |
| `backend/models/Booking.js` | Stores applied offer fields on bookings. |
| `backend/models/Passenger.js` | Stores passenger `fcmToken` used for push notifications. |
| `backend/models/PassengerNotification.js` | In-app notification/inbox document model. |
| `backend/routes/offerRoutes.js` | Admin offer routes and public validation route. |
| `backend/routes/customerRoutes.js` | Passenger/public offer listing routes under `/api/app/offers`. |
| `backend/controllers/offerController.js` | Offer CRUD, passenger notification fan-out, public/passenger offer listing, promo validation preview. |
| `backend/controllers/customerController.js` | Booking creation, booking-side promo validation, wallet/PhonePe discounted checkout creation. |
| `backend/controllers/paymentController.js` | PhonePe verify flow and offer usage increment after payment confirmation. |
| `backend/utils/passengerNotificationHelper.js` | Creates passenger inbox notification, emits sockets, sends FCM push. |
| `backend/utils/fcmService.js` | Firebase Admin FCM sender for passenger OS drawer notifications. |

### Passenger App

| File | Role |
|---|---|
| `services/api.js` | Passenger `offerApi`, notification API, booking/payment APIs. |
| `booking/BookingContext.jsx` | Stores selected booking state and selected `promoCode`; persists web draft in sessionStorage. |
| `booking/hooks/useBusTicketPayment.js` | Builds booking payload with `promoCode`; initializes PhonePe/wallet payment session. |
| `booking/screens/PaymentScreen.jsx` | Fetches offers, validates selected promo, applies/clears coupon, shows discounted session pricing. |
| `booking/screens/AllCouponsScreen.jsx` | Shows all coupons and writes selected promo into booking context. |
| `booking/components/PaymentOffersCarousel.jsx` | Horizontal coupon cards on payment page. |
| `booking/components/PromoInput.jsx` | Manual promo input/apply UI. |
| `offers/screens/OffersScreen.jsx` | Passenger offers list. |
| `offers/screens/OfferDetailScreen.jsx` | Dedicated offer detail route. |
| `offers/components/OfferDetailPanels.jsx` | Reusable offer detail/cards/terms/copy code UI. |
| `offers/utils/notificationOffer.js` | Converts notification offer snapshot into an offer-shaped object. |
| `home/hooks/useHomeTrips.js` | Lazy-loads offers for home page. |
| `home/components/HomeHero.jsx` | Renders home page `Offers & Deals` strip. |
| `notification/NotificationInboxContext.jsx` | Registers permissions, socket notification handling, local tray fallback on foreground/resume. |
| `notification/components/NotificationCard.jsx` | Notification list card; offer notifications get `View offer` action. |
| `notification/screens/NotificationsScreen.jsx` | Notification inbox list and action routing. |
| `notification/screens/NotificationDetailScreen.jsx` | Renders linked offer details from snapshot or fetch fallback. |
| `services/notificationService.js` | Android notification channel, device FCM token registration, local notification display, notification tap navigation. |
| `app/(passenger)/_layout.jsx` | Wraps passenger app with `BookingProvider` and `NotificationInboxProvider`. |

## End-To-End Flow Summary

```
Admin creates offer
  -> Admin frontend sends normalized payload to POST /api/offers
  -> Backend saves Offer document
  -> Backend creates passenger notifications for eligible target set
  -> Backend emits socket event and sends FCM push if passenger has fcmToken
  -> Passenger app shows offer in home strip / offers screen / notification detail
  -> Passenger selects or enters promo at payment
  -> Passenger app calls POST /api/offers/validate for preview
  -> Booking creation revalidates promo on backend
  -> Booking stores appliedOfferId, appliedPromoCode, discountAmount
  -> Wallet or PhonePe confirmation increments Offer.currentTotalUses
```

The backend validation during booking is authoritative. Passenger UI checks are only for early display/UX.

## Offer Data Model

Source: `backend/models/Offer.js`

| Field | Type | Default | Validation | Used By | Purpose |
|---|---|---|---|---|---|
| `_id` | ObjectId | auto | MongoDB document id | Backend, passenger app, notifications | Unique offer id. Used by offer detail route and notification snapshot as `offerId`. |
| `offerName` | String | none | Required, trimmed | Admin form, passenger cards, notifications | Human-readable campaign name like "Diwali Dhamaka". |
| `promoCode` | String | none | Required, unique, trimmed, uppercase | Admin form, validation, booking, passenger copy/apply UI | Actual coupon code passenger enters. Backend normalizes it to uppercase. |
| `discountType` | String enum | none | Required, `PERCENTAGE` or `FLAT` | Discount calculation, UI labels | Determines whether `discountValue` means percent or flat Rs. amount. |
| `discountValue` | Number | none | Required, min 0 | Discount calculation, cards | Percent value for `PERCENTAGE`, or fixed Rs. value for `FLAT`. |
| `maxDiscountAmount` | Number or null | `null` | Min 0 | Percentage cap, UI cap labels | Maximum discount cap for percentage offers. It is not needed for flat offers. |
| `minJourneyValue` | Number | `0` | Min 0 | Validation, coupon disabled labels | Minimum booking/base fare required before offer can apply. |
| `targetAudience` | String enum | `ALL` | `ALL`, `NEW_USERS`, `REGULAR_USERS`, `DORMANT_USERS`, `SPECIFIC` | Admin targeting, listing filters, validation | Controls who can see/use the offer. |
| `validRoutes` | Route ObjectId[] | `[]` | Array normalized | Admin route selector, validation, passenger route label | Empty means valid on all routes. Non-empty means promo only works for selected route ids. |
| `maxTotalUses` | Number or null | `null` | None beyond type conversion | Validation, admin cap display | Global redemption cap across all passengers. Null means unlimited. |
| `currentTotalUses` | Number | `0` | Default counter | Validation, admin cap display | Incremented after successful wallet booking or PhonePe payment confirmation. |
| `applicableUsers` | Passenger ObjectId[] | `[]` | Required non-empty only when `targetAudience=SPECIFIC` | Admin passenger selector, validation, notifications | Explicit passenger allow-list for specific-user offers. Cleared automatically for non-SPECIFIC audiences. |
| `usageLimitPerUser` | Number | `1` | Min 1 | Validation, passenger `isExhaustedForUser` flag | Max confirmed/boarded bookings one passenger can redeem with this promo. |
| `validFrom` | Date | none | Required | Listing filters, validation, UI | Start date/time. Offer is hidden/rejected before this time. |
| `validTo` | Date | none | Required, must be >= `validFrom` | Listing filters, validation, UI | Expiry date/time. Offer is hidden/rejected after this time. |
| `isActive` | Boolean | `true` | Boolean | Admin toggle, listing filters, validation, notifications | Master enable/disable switch. |
| `createdAt` | Date | auto | Timestamp | Sorting, notifications | Admin/passenger lists sort newest first. |
| `updatedAt` | Date | auto | Timestamp | Notifications, audit/debug | Last update timestamp. |

### Model Hooks And Rules

- `promoCode` is trimmed and uppercased before validation/save.
- If `targetAudience !== "SPECIFIC"`, `applicableUsers` is forcibly cleared to `[]`.
- If `validRoutes` is not an array, it is normalized to `[]`.
- `validTo` must be greater than or equal to `validFrom`.
- `SPECIFIC` offers must have at least one passenger in `applicableUsers`.

## Admin Panel Flow

Source: `frontend/src/pages/admin/OfferManagement.jsx`

### Initial Form State

The admin modal keeps these fields in local state:

| Form Field | Initial Value | Sent As | Notes |
|---|---|---|---|
| `offerName` | `""` | String | Required by UI and backend. |
| `promoCode` | `""` | Uppercase String | UI uppercases while typing and `createPayload` uppercases again. |
| `discountType` | `"PERCENTAGE"` | String | Select: `PERCENTAGE` or `FLAT`. |
| `discountValue` | `""` | Number | Required input. |
| `maxDiscountAmount` | `""` | Number or `null` | Blank becomes `null`. |
| `minJourneyValue` | `"0"` | Number | Blank/zero means no minimum. |
| `targetAudience` | `"ALL"` | String | Drives passenger selector visibility. |
| `applicableUsers` | `[]` | Passenger id array | Sent only when target is `SPECIFIC`; otherwise `[]`. |
| `validRoutes` | `[]` | Route id array | Empty means all routes. |
| `maxTotalUses` | `""` | Number or `null` | Blank means unlimited global cap. |
| `usageLimitPerUser` | `"1"` | Number | Minimum 1. |
| `validFrom` | `""` | ISO Date string | HTML `datetime-local` converted to ISO. |
| `validTo` | `""` | ISO Date string | HTML `datetime-local` converted to ISO. |
| `isActive` | `true` | Boolean | "Keep offer active after save" checkbox. |

### Admin API Calls

Source: `frontend/src/lib/api.js`

| Admin Action | API Wrapper | Backend Endpoint | Auth |
|---|---|---|---|
| Load all offers | `adminApi.getAllOffers()` | `GET /api/offers/admin` | Admin |
| Load passengers for SPECIFIC audience | `adminApi.getOfferPassengers()` | `GET /api/offers/users` | Admin |
| Load routes for valid route selector | `adminApi.getAllRoutes()` | Admin routes endpoint | Admin |
| Create offer | `adminApi.createOffer(payload)` | `POST /api/offers` | Admin |
| Update offer | `adminApi.updateOffer(id, payload)` | `PUT /api/offers/:id` | Admin |
| Delete offer | `adminApi.deleteOffer(id)` | `DELETE /api/offers/:id` | Admin |
| Toggle active/inactive | `adminApi.toggleOfferStatus(id)` | `PATCH /api/offers/:id/toggle` | Admin |

### Admin UI Behavior

- On page load, the screen fetches offers, passengers, and routes.
- The table shows promo code, offer name, discount type, discount value/cap, validity, target audience, route count, global cap usage, status toggle, edit, and delete.
- Edit modal maps populated `applicableUsers` and `validRoutes` back into id arrays.
- `Target Audience = SPECIFIC` shows passenger search/dropdown. Other target audiences hide it and clear `applicableUsers`.
- `Valid Routes` search/dropdown lets admin pick route ids. If no route is selected, UI labels the offer as "Valid on all routes".
- `Maximum Total Uses` is global cap. Admin table shows `currentTotalUses/maxTotalUses` when cap exists.

### Admin Client-Side Validation

Before saving, admin UI checks:

- Offer name is required.
- Promo code is required.
- Both validity dates are required.
- If target audience is `SPECIFIC`, at least one passenger must be selected.

Backend still performs final validation with the Mongoose schema.

## Backend Offer API Flow

### Route Map

Source: `backend/routes/offerRoutes.js` and `backend/routes/customerRoutes.js`

| Method | Endpoint | Handler | Auth | Purpose |
|---|---|---|---|---|
| `POST` | `/api/offers` | `createOffer` | Admin | Create offer and notify passengers. |
| `GET` | `/api/offers/admin` | `getAllOffersForAdmin` | Admin | Admin list with populated users/routes. |
| `GET` | `/api/offers/users` | `getCustomerUsers` | Admin | Active passenger list for SPECIFIC targeting. |
| `POST` | `/api/offers/validate` | `validateOffer` | None | Promo preview validation. |
| `PUT` | `/api/offers/:id` | `updateOffer` | Admin | Update offer fields. |
| `DELETE` | `/api/offers/:id` | `deleteOffer` | Admin | Permanently delete offer. |
| `PATCH` | `/api/offers/:id/toggle` | `toggleOfferStatus` | Admin | Flip `isActive`. |
| `GET` | `/api/app/offers` | `getPublicOffers` | None | Public active offers. |
| `GET` | `/api/app/offers/me` | `getPassengerOffers` | Passenger | Passenger-personalized active offers. |

### Create Offer

Source: `backend/controllers/offerController.js`

```
POST /api/offers
  -> buildOfferPayload(req.body)
  -> Offer.create(payload)
  -> notifyPassengersForOffer(offer)
  -> return saved offer
```

`buildOfferPayload`:

- Trims `offerName`.
- Uppercases `promoCode`.
- Converts numeric fields (`discountValue`, `maxDiscountAmount`, `minJourneyValue`, `usageLimitPerUser`, `maxTotalUses`).
- Converts blank optional numeric fields to `null`.
- Filters falsy ids from `applicableUsers` and `validRoutes`.
- Converts `isActive` to boolean.

Duplicate promo code returns HTTP 409. Validation/cast errors return HTTP 400.

### Update Offer

`PUT /api/offers/:id` uses the same payload builder and `runValidators: true`.

Current behavior:

- It updates fields and returns the updated offer.
- It does not automatically send new passenger notifications after edit.

### Toggle Offer

`PATCH /api/offers/:id/toggle` flips `isActive`.

Current behavior:

- It does not send notifications when an inactive offer is re-enabled.

### Delete Offer

`DELETE /api/offers/:id` permanently removes the offer.

Current behavior:

- Existing bookings still keep `appliedOfferId`, `appliedPromoCode`, and `discountAmount`.
- Offer detail pages may not find deleted offer by id later.

## Offer Listing Logic

### Public Listing

Endpoint: `GET /api/app/offers`

Used by passenger app when no token is available.

Backend filters:

```js
{
  isActive: true,
  validFrom: { $lte: now },
  validTo: { $gte: now },
  targetAudience: "ALL"
}
```

Then it removes offers where:

```js
maxTotalUses != null && currentTotalUses >= maxTotalUses
```

Public listing returns only `ALL` audience offers.

### Logged-In Passenger Listing

Endpoint: `GET /api/app/offers/me`

Used by passenger app when token exists.

Backend first fetches all active and currently valid offers, then filters by passenger:

| Target Audience | Passenger Eligibility |
|---|---|
| `ALL` | Always eligible. |
| `NEW_USERS` | Passenger has 0 confirmed/boarded bookings. |
| `REGULAR_USERS` | Passenger has at least 2 confirmed/boarded bookings in last 30 days. |
| `DORMANT_USERS` | Passenger has at least 1 historical confirmed/boarded booking and 0 confirmed/boarded bookings in last 30 days. |
| `SPECIFIC` | Passenger id exists in `applicableUsers`. |

It also removes globally exhausted offers and adds:

| Response Field | Meaning |
|---|---|
| `isExhaustedForUser` | `true` when passenger has already used `usageLimitPerUser` count for this promo. |

Per-user usage is counted from `Booking` documents with:

```js
{
  customerId: req.user._id,
  bookingStatus: { $in: ["Confirmed", "Boarded"] },
  appliedPromoCode: { $exists: true, $ne: null }
}
```

## Promo Validation Preview

Endpoint: `POST /api/offers/validate`

Used by passenger app payment screen before applying code visually.

### Request Body

| Field | Required | Purpose |
|---|---|---|
| `promoCode` | Yes | Coupon code to validate. Backend uppercases it. |
| `bookingAmount` | Yes | Current base fare before discount. Must be positive. |
| `userId` | Required for some checks | Used for SPECIFIC audience, behavioral audience, and per-user usage checks. |
| `routeId` | Required only if offer has route restrictions | Used to check `validRoutes`. |

### Validation Order

1. `promoCode` must be present.
2. `bookingAmount` must be valid and positive.
3. Offer must exist.
4. Offer must be active.
5. Current time must be after `validFrom`.
6. Current time must be before `validTo`.
7. Global cap must not be exhausted.
8. If `validRoutes` is non-empty, request must include matching `routeId`.
9. If target is behavioral (`NEW_USERS`, `REGULAR_USERS`, `DORMANT_USERS`), user booking history must match.
10. If target is `SPECIFIC`, `userId` must exist in `applicableUsers`.
11. `bookingAmount` must be at least `minJourneyValue`.
12. If `userId` exists, confirmed/boarded usage count must be less than `usageLimitPerUser`.
13. Discount is calculated and returned.

### Success Response Data

| Field | Meaning |
|---|---|
| `offerId` | Offer document id. |
| `offerName` | Display name. |
| `promoCode` | Normalized code. |
| `discountType` | `PERCENTAGE` or `FLAT`. |
| `discountValue` | Percent or flat amount. |
| `bookingAmount` | Input amount rounded to 2 decimals. |
| `discountAmount` | Calculated savings. |
| `finalAmount` | Amount after discount. |

Important: this endpoint is only a preview. It does not create a booking and does not increment usage.

## Discount Calculation

Source: `calculateDiscount` in `offerController.js` and `calculateDiscountForOffer` in `customerController.js`

### Percentage

```
discountAmount = bookingAmount * discountValue / 100
if maxDiscountAmount > 0:
  discountAmount = min(discountAmount, maxDiscountAmount)
```

### Flat

```
discountAmount = discountValue
```

### Final Clamp

```
discountAmount = max(0, min(discountAmount, bookingAmount))
finalAmount = max(0, bookingAmount - discountAmount)
```

Examples:

| Booking Amount | Type | Value | Cap | Discount | Final |
|---:|---|---:|---:|---:|---:|
| Rs. 500 | `PERCENTAGE` | 20 | 80 | Rs. 80 | Rs. 420 |
| Rs. 200 | `PERCENTAGE` | 20 | 80 | Rs. 40 | Rs. 160 |
| Rs. 500 | `FLAT` | 50 | none | Rs. 50 | Rs. 450 |
| Rs. 30 | `FLAT` | 50 | none | Rs. 30 | Rs. 0 |

## Booking And Payment Redemption Flow

### Passenger Booking Context

Source: `booking/BookingContext.jsx`

The booking context stores:

- `selectedSchedule`
- `layout`
- `selectedSeats`
- `passengerDetails`
- `boardingStop`
- `dropStop`
- `promoCode`
- `fareBreakdown`

On web, the booking draft is persisted to `sessionStorage` under `qs_booking_draft_v1`, including `promoCode`.

### Payment Payload

Source: `booking/hooks/useBusTicketPayment.js`

`buildBookingPayload()` sends:

| Payload Field | Purpose |
|---|---|
| `scheduleId` | Selected schedule id. |
| `journeyInstanceId` | Optional journey instance. |
| `tripDate` | Selected trip date/departure. |
| `seatNumbers` | Seat and passenger details. |
| `boardingStop` | Pickup stop. |
| `dropStop` | Drop stop. |
| `totalAmount` | Client base fare estimate. |
| `promoCode` | Trimmed selected promo code, or `undefined`. |
| `paymentMethod` | `PHONEPE` by default; wallet flow overrides to `WALLET`. |

### Backend Booking Validation

Source: `backend/controllers/customerController.js`

During `POST /api/app/book-ticket`, if `promoCode` exists:

```
validateOfferForBooking({
  promoCode,
  userId: req.user._id,
  bookingAmount: baseAmount,
  routeId: schedule.routeId._id
})
```

This repeats the authoritative backend checks:

- Exists
- Active
- Valid date window
- Global cap
- Route restrictions
- Behavioral audience
- Specific passenger audience
- Minimum journey value
- Per-user usage limit
- Discount calculation

If promo validation fails, booking creation returns HTTP 400 and no booking/payment session is created.

### Stored Booking Fields

Source: `backend/models/Booking.js`

| Booking Field | Value |
|---|---|
| `totalAmount` | Final payable amount after discount. |
| `amountPaid` | Wallet flow sets paid amount after wallet debit; gateway flow updates on confirmation. |
| `discountAmount` | Calculated discount amount. |
| `appliedOfferId` | Reference to `Offer._id`, or null. |
| `appliedPromoCode` | Uppercase promo code used for usage count. |

### Wallet Flow

When `paymentMethod === "WALLET"`:

1. Backend checks wallet balance against discounted `payableAmount`.
2. Wallet is debited.
3. Booking is created as `paymentStatus: "Completed"` and `bookingStatus: "Confirmed"`.
4. Schedule booked seats are updated.
5. Wallet transaction is created.
6. If offer was applied, `Offer.currentTotalUses` increments by 1.
7. Booking confirmation notification is created.
8. Response includes `pricing: { baseAmount, discountAmount, finalAmount, promoCode }`.

### PhonePe Flow

When payment method is PhonePe:

1. Backend creates PhonePe hosted payment URL for discounted `payableAmount`.
2. Pending booking is created with `discountAmount`, `appliedOfferId`, `appliedPromoCode`.
3. Passenger completes PhonePe checkout.
4. `POST /api/payments/verify` confirms payment.
5. `paymentController.js` increments `Offer.currentTotalUses` by 1 if `booking.appliedOfferId` exists.

Pending bookings do not increment global usage until payment is completed.

## Passenger App Offer Display Flow

### API Wrapper

Source: `services/api.js`

| Method | Behavior |
|---|---|
| `offerApi.getOffers(token)` | If token exists, calls `/api/app/offers/me`; otherwise calls `/api/app/offers`. |
| `offerApi.validateOffer(payload)` | Calls `POST /api/offers/validate`. |

### Home Page Offers Strip

Sources:

- `home/hooks/useHomeTrips.js`
- `home/components/HomeHero.jsx`

Flow:

1. Home page initially fetches trips.
2. After interactions, it lazy-loads route metadata, offers, and recent bookings.
3. Offers are fetched with `offerApi.getOffers(token)`.
4. `OffersStrip` displays up to first 5 offers.
5. Each card shows:
   - Discount type/value
   - Optional max discount cap
   - Offer name
   - Promo code with copy action
   - Valid till date
6. Card press opens `/(passenger)/offers/[id]` with `accentColor`.
7. `See all` opens the full offers screen.

### Offers List Screen

Source: `offers/screens/OffersScreen.jsx`

Flow:

1. Fetches offers using `offerApi.getOffers(token)`.
2. Shows loading via `LoadingSpinner`.
3. Empty state if no offers.
4. Renders offers in `FlatList`.
5. Each card shows:
   - Offer discount amount/percent
   - Offer name
   - Optional description if present
   - Max cap
   - Valid routes or "Valid on all routes"
   - Promo code copy button
   - Valid till date
6. Tapping card opens offer detail.

### Offer Detail Screen

Sources:

- `offers/screens/OfferDetailScreen.jsx`
- `offers/components/OfferDetailPanels.jsx`

Flow:

1. Reads `id` route param.
2. Fetches offers using `offerApi.getOffers(token)`.
3. Finds offer by `_id`/`id`.
4. If not found, shows "Offer not found".
5. If found, renders detail header and `OfferDetailPanels`.

`OfferDetailPanels` displays:

| UI Section | Fields Used |
|---|---|
| Hero/status | `offerName`, `isActive`, discount fields |
| Apply code | `promoCode` with copy action |
| Summary | `discountType`, `discountValue`, `maxDiscountAmount` |
| Minimum trip value | `minJourneyValue` |
| Maximum discount cap | `maxDiscountAmount` for percentage |
| Validity | `validFrom`, `validTo` |
| Account targeting note | Shows note when `targetAudience === "SPECIFIC"` |

### All Coupons Screen

Source: `booking/screens/AllCouponsScreen.jsx`

Flow:

1. Receives `baseAmount` param from payment flow.
2. Fetches offers via `offerApi.getOffers(token)` or public fallback.
3. Splits into locally valid and invalid offers using `checkValidity`.
4. Local checks:
   - Inactive
   - Not started
   - Expired
   - Minimum journey value
5. It does not fully check route/audience/usage by itself; backend validation later remains authoritative.
6. Tapping "Apply This Coupon" writes `promoCode` into `BookingContext` and goes back.

### Payment Screen Promo Flow

Source: `booking/screens/PaymentScreen.jsx`

Important behavior:

1. Reads `promoCode` and `setPromoCode` from `BookingContext`.
2. Initializes checkout session through `useBusTicketPayment`.
3. Fetches offers using `offerApi.getOffers(token)` and stores first 12 for carousel.
4. `PaymentOffersCarousel` displays offer choices and disables obvious invalid ones.
5. Manual `PromoInput` lets passenger enter a code.
6. Selecting/applying code calls:

```js
offerApi.validateOffer({
  promoCode,
  userId: passengerId,
  bookingAmount: baseEstimate,
  routeId,
})
```

7. On success:
   - Sets normalized promo code in context.
   - Marks promo as applied.
   - Reinitializes checkout session so backend creates booking/order with discount.
8. On failure:
   - Shows alert.
   - If usage limit reached, stores code in exhausted set so carousel disables it.
9. Payment summary displays backend session pricing:
   - `baseAmount`
   - `discountAmount`
   - `finalAmount`
   - `promoCode`

## Notification Flow For Offers

### Backend Notification Creation

Sources:

- `backend/controllers/offerController.js`
- `backend/utils/passengerNotificationHelper.js`
- `backend/utils/fcmService.js`

When `createOffer` saves an active offer, `notifyPassengersForOffer(offer)` runs.

Notification content:

| Field | Value |
|---|---|
| `type` | `offer` |
| `title` | `New Offer Available` |
| `message` | `<offerName> - use code <promoCode>` |
| `data` | Full offer snapshot |
| `deeplink` | Defaults to `/notifications/<notificationId>` after notification is saved |

Notification offer snapshot contains:

| Data Field | Meaning |
|---|---|
| `offerId` | Offer document id as string. |
| `promoCode` | Promo code. |
| `offerName` | Display name. |
| `discountType` | `PERCENTAGE` or `FLAT`. |
| `discountValue` | Percent or flat value. |
| `maxDiscountAmount` | Cap or null. |
| `minJourneyValue` | Minimum journey value. |
| `validFrom` | ISO start datetime or null. |
| `validTo` | ISO end datetime or null. |
| `usageLimitPerUser` | Per-user limit. |
| `targetAudience` | Audience enum. |
| `isActive` | Active flag. |
| `createdAt` | Offer creation ISO datetime. |
| `updatedAt` | Offer update ISO datetime. |

### Who Gets Offer Notifications

Current backend behavior:

| Offer Audience | Notification Recipients On Create |
|---|---|
| `ALL` | Every active passenger. |
| `SPECIFIC` | Selected active passengers from `applicableUsers`. |
| `NEW_USERS` | No automatic segment fan-out found unless ids are in `applicableUsers`, which the schema clears for non-SPECIFIC. |
| `REGULAR_USERS` | No automatic segment fan-out found unless ids are in `applicableUsers`, which the schema clears for non-SPECIFIC. |
| `DORMANT_USERS` | No automatic segment fan-out found unless ids are in `applicableUsers`, which the schema clears for non-SPECIFIC. |

This means behavioral offers can appear in `/offers/me` for matching passengers, but create-time push/inbox notification currently only broadcasts properly for `ALL` and `SPECIFIC`.

### Notification Storage + Socket + Push

`createPassengerNotification()` does all of this:

1. Creates `PassengerNotification` document.
2. Adds default deeplink if none was passed.
3. Counts unread notifications.
4. Emits socket events:
   - `notification`
   - `passenger:notification`
5. If push is enabled:
   - Loads passenger `fcmToken`.
   - Calls `sendPushToPassenger`.
   - Removes invalid token if FCM returns invalid/not-registered token error.

`sendPushToPassenger()` sends Firebase Admin payload:

| Platform | Behavior |
|---|---|
| Android | High priority, channel id `passenger-notifications`, default sound. |
| iOS/APNs | Default sound in APNs payload. |

Backend push requires either:

- `FIREBASE_SERVICE_ACCOUNT_JSON`
- `FIREBASE_SERVICE_ACCOUNT_BASE64`

If neither is set, backend logs that push notifications are disabled.

### Passenger App Notification Setup

Sources:

- `services/notificationService.js`
- `notification/NotificationInboxContext.jsx`
- `app/(passenger)/_layout.jsx`

Passenger app behavior:

1. Passenger layout wraps app in `NotificationInboxProvider`.
2. When logged in:
   - Requests notification permission.
   - Connects socket.
   - Refreshes unread count.
   - Listens to `notification` and `passenger:notification`.
3. `notificationService.registerDeviceToken(token)`:
   - Does not run in Expo Go or web.
   - Creates Android channel `passenger-notifications`.
   - Requests notification permission.
   - Reads native device push token using `getDevicePushTokenAsync`.
   - Registers token through `POST /api/app/fcm-token`.
4. Foreground socket notifications can trigger local tray notification.
5. On app resume, it can show up to 3 missed unread tray notifications from inbox.
6. Tapping notification routes to notification detail if `notificationId` exists.

### Passenger Notification Screens

`NotificationsScreen.jsx`:

- Fetches `/api/app/notifications`.
- Normalizes notification type.
- Offer notifications show action label `View offer` when `data.promoCode` exists.
- Action press for promo routes to offers list.
- Card press opens notification detail.

`NotificationDetailScreen.jsx`:

- Fetches notification by id.
- Marks it read.
- If `data.offerId` exists:
  - If notification contains complete offer snapshot, renders it directly.
  - Else fetches current offers and finds matching id.
  - Else falls back to partial snapshot.
- Renders `OfferDetailPanels`.
- Provides "Open dedicated offer page" button.

## Field Usage Map

| Field | Admin Create/Edit | Admin Table | Public/Passenger Offer Listing | Payment Validation | Booking Storage | Notifications |
|---|---|---|---|---|---|---|
| `offerName` | Input | Shown under promo code | Card/detail title | Returned in validation response | Not stored directly | Title/message/data |
| `promoCode` | Input uppercase | Primary code | Copy/apply UI | Required lookup key | `appliedPromoCode` | Message/data/action |
| `discountType` | Select | Shown | Discount label | Calculation | Not stored directly | Data/detail panels |
| `discountValue` | Input | Shown | Discount label | Calculation | Not stored directly | Data/detail panels |
| `maxDiscountAmount` | Optional input | Cap label | Cap label | Percentage cap | Not stored directly | Data/detail panels |
| `minJourneyValue` | Input | Not prominent except form | Local disabled reason/detail term | Required minimum | Not stored directly | Data/detail panels |
| `targetAudience` | Select | Audience label | `/offers/me` eligibility | Eligibility check | Not stored directly | Data/detail note |
| `validRoutes` | Route selector | Route count | Route label | Route eligibility | Not stored directly | Not included in notification snapshot |
| `maxTotalUses` | Optional input | Cap display | Exhausted offers hidden | Global cap check | Not stored | Not included in notification snapshot |
| `currentTotalUses` | Not editable | Cap progress | Exhausted offers hidden | Global cap check | Incremented after success | Not included in notification snapshot |
| `applicableUsers` | Passenger selector for SPECIFIC | Count | SPECIFIC filter | SPECIFIC eligibility | Not stored | Used to choose create-time recipients |
| `usageLimitPerUser` | Input | Not prominent except form | Adds `isExhaustedForUser` flag | Per-user usage check | Usage counted via bookings | Data/detail panels |
| `validFrom` | Date input | Validity display | Listing filter/detail | Start date check | Not stored | Data/detail panels |
| `validTo` | Date input | Validity display | Listing filter/detail | Expiry check | Not stored | Data/detail panels |
| `isActive` | Checkbox/status toggle | Toggle | Listing filter/detail status | Active check | Not stored | Create-time notification only if active |

## Important Current Behaviors And Edge Cases

1. There is no separate combo table/model. Combo offer means `Offer`.
2. Empty `validRoutes` means valid on all routes.
3. Empty `maxTotalUses` becomes unlimited.
4. `currentTotalUses` increments only after confirmed wallet booking or verified gateway payment.
5. Per-user usage is counted from confirmed/boarded bookings, not from pending/cancelled bookings.
6. Promo preview endpoint `/api/offers/validate` is unauthenticated and trusts `userId` from body for eligibility preview, but booking creation revalidates with authenticated `req.user._id`.
7. Admin update/toggle does not send new notifications.
8. Behavioral audience offers (`NEW_USERS`, `REGULAR_USERS`, `DORMANT_USERS`) are available through `/offers/me` if passenger matches, but they are not fan-out notified on create in the current code.
9. Notification snapshot does not include `validRoutes`, `maxTotalUses`, or `currentTotalUses`; dedicated offer page fetch can show latest data if offer still exists.
10. Passenger coupon screens do some local validity filtering, but route/audience/usage are finally enforced by backend validation and booking creation.
11. If Firebase service account env is missing on backend, inbox/socket still works but OS drawer push from killed/background state will not be delivered by FCM.
12. Passenger FCM token registration does not run in Expo Go. Real push drawer behavior needs EAS development/release build.

## Test Checklist For Combo/Offer Flow

### Admin CRUD

- Create `ALL` active offer with percentage discount and cap.
- Create `FLAT` offer.
- Create route-specific offer and verify `validRoutes` contains selected route id.
- Create `SPECIFIC` offer and verify one or more passengers are required.
- Toggle active off and confirm it disappears from passenger listing/validation fails.
- Edit valid dates and verify updated values in admin list.
- Delete offer and verify it no longer appears in admin/passenger list.

### Passenger Listing

- Logged-out passenger/public listing shows only active, valid, `ALL` offers.
- Logged-in new user sees `ALL` and matching `NEW_USERS`.
- Regular user with 2 recent confirmed/boarded bookings sees `REGULAR_USERS`.
- Dormant user with old bookings but no recent booking sees `DORMANT_USERS`.
- Specific user sees SPECIFIC offers assigned to that passenger only.
- Exhausted global cap offers do not appear.

### Payment Validation

- Valid promo applies and reduces checkout final amount.
- Wrong promo returns invalid code.
- Expired promo returns expired error.
- Inactive promo returns inactive error.
- Below minimum fare returns minimum journey error.
- Route-restricted promo fails on wrong route and passes on selected route.
- Per-user limit blocks second/extra use after confirmed/boarded booking count reaches limit.
- Booking creation still rejects invalid promo even if frontend preview was bypassed.

### Notification

- Creating active `ALL` offer creates inbox notification for active passengers.
- Creating active `SPECIFIC` offer creates inbox notification only for selected active passengers.
- Foreground passenger app receives socket/local notification.
- Killed/background OS drawer notification works only when:
  - Passenger app registered native FCM token.
  - Backend Firebase service account env is configured.
  - Android channel id remains `passenger-notifications`.
- Notification detail opens and renders offer snapshot.
- "Open dedicated offer page" works when the offer still exists in `/offers/me`.

## Quick Debug Map

| Problem | First Places To Check |
|---|---|
| Offer not visible in passenger app | `isActive`, `validFrom`, `validTo`, `targetAudience`, `maxTotalUses/currentTotalUses`, `/api/app/offers/me` response. |
| Promo visible but cannot apply | `POST /api/offers/validate` response, `routeId`, `minJourneyValue`, `usageLimitPerUser`, authenticated user id. |
| Discount preview works but booking fails | `validateOfferForBooking` in `customerController.js`, schedule route id, base fare, authenticated `req.user._id`. |
| All passengers do not get phone notification bar alert | Passenger `fcmToken`, backend `FIREBASE_SERVICE_ACCOUNT_JSON`/`BASE64`, Android channel id, EAS build vs Expo Go. |
| Notification opens but offer details missing | `PassengerNotification.data.offerId`, snapshot completeness, offer still returned by `/api/app/offers/me`. |
| Global cap wrong | Confirm `currentTotalUses` increments after wallet booking or payment verification, and check duplicate verification/idempotency behavior. |
| Specific passenger cannot use offer | Confirm `targetAudience=SPECIFIC`, `applicableUsers` contains passenger `_id`, and passenger is active. |
