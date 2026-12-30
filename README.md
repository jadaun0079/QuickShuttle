# QuickShuttle

## Users filters and manual refund totals

Users defaults to most bookings first. Sorting also covers wallet/unused plan
value, highest paid plan price, recent plan purchase, external payments and join
date. Combine search, account status, city, booking activity, wallet balance,
current plan type/name, past purchases, review status and numeric balance ranges.
Filtering and sorting apply before pagination. Purchase price/date sorts use
fulfilled paid purchases (including subsequently closed/refunded plans); current
plan ownership/type filters only include non-expired current plans.

The payment period selector controls manual wallet/plan payment filters and the
three manual refund cards. These cards total the currently filtered users, split
into wallet cleared and unused plan value settled. All time is also available.
Zero-value plan closures count as closures, not money refunded. Existing table
payment histories and the Paid externally column remain lifetime totals. Wallet
and unused plan balance cards show current balances, regardless of report month;
unverifiable plan values are excluded and counted for review.

`GET /api/admin/passengers` adds `planPurchaseSummary`; current plan details add
`purchasedAt`. Admin-authenticated `GET /api/admin/passengers/settlement-report`
accepts `month=YYYY-MM` (default current month in Asia/Kolkata) or `month=all`.
It returns compact per-passenger wallet/plan amounts in integer paise and record
counts, using inclusive/exclusive Indian calendar month boundaries and the
recording timestamp. Only successful `ADMIN_SETTLEMENT` wallet debits and
`AdminPlanSettlement` records count. Ordinary wallet spends, automated refunds
and their duplicate accounting records are excluded. Queries are batched; no
individual payment references or audit notes are exposed by this report.

Reports refresh after recording a payment or pressing Refresh balances. Failed
reports show an explicit retry state rather than zero totals. No balances,
settlement behavior or refund policies change. Deploy backend/admin frontend
together; passenger Android/iOS apps need no update. No new package or data
migration is required.

Validate with `cd backend && node --test users/reporting.test.js users/planBalances.test.js`,
`cd frontend && node --test tests/userFilters.test.js`, and `npm run build`.
The optional real-ledger test accepts only
`USER_REPORT_TEST_MONGO_URI=mongodb://127.0.0.1:27188/user_report_test_<suffix>`.
It verifies currency, month boundaries, unpaid-purchase exclusion and read-only
behavior, then drops only that isolated test database.

## Recording external wallet payments

Users has **Record payment** beside a nonzero wallet balance and a **Paid
externally** total/history column. After making a payment outside QuickShuttle,
enter its amount, UPI/bank/cash method and UTR/receipt reference. Confirmation
deducts exactly that amount and records the before/after balances, administrator,
timestamp, reference and optional internal note. Partial payments leave the rest
available; a full payment takes the wallet to zero. This records completed
external payments; it does not send money or initiate a PhonePe refund. Ride packs,
bookings and existing refund rules are unchanged.

`GET/POST /api/admin/passengers/:id/wallet-settlements` require an authenticated
superadmin or the existing `ride_finance_refund` permission. POST accepts positive
integer `amountPaise`, `method` (`UPI`, `BANK_TRANSFER`, `CASH`), `paymentReference`
(4–100 letters/digits or `/_.:-`), optional `note` (max 500), and a stable
`idempotencyKey`. GET provides the current balance, totals and ten records per
page. The passenger list adds `walletSettlementSummary` and the server-authorized
`permissions.walletSettlement` flag. Financial responses use `no-store`.

Every debit and audit row commits atomically with majority/snapshot MongoDB
replica-set transactions. Requests cannot overdraw a concurrently used wallet.
Retries reuse their original operation ID and return the live balance; normalized
payment references are unique across users and administrators. The ledger adds
the `ADMIN_SETTLEMENT` debit reason and an automatically created partial unique
reference index. Internal audit names/notes/IDs are excluded from normal passenger
wallet queries; the payment method/reference remain visible to that passenger.
No existing records are rewritten or paid automatically during deployment.

Deploy the backend/admin frontend together and restart the backend to initialize
the ledger indexes. Publish the matching passenger JS update for clear settlement
labels in Wallet and Payment History. No new dependency is needed.
Validate with `node --test backend/wallet/settlements.test.js`,
`cd frontend && node --test tests/walletSettlement.test.js`, and `npm run build`.
The opt-in `backend/wallet/settlements.integration.test.js` accepts only
`WALLET_SETTLEMENT_TEST_MONGO_URI=mongodb://127.0.0.1:27184/wallet_settlement_test_<suffix>?replicaSet=walletSettlementTest`;
it tests rollback, idempotency, cross-user references, exact paise, concurrent
booking/debits, private fields and pagination, then drops only that test database.

## Admin passenger wallet and unused plan balances

`GET /api/admin/passengers` retains its existing users and booking counts and
adds `walletBalance` (rupees) and `ridePlanSummary` (monetary fields in integer
paise). The Users table shows wallet, unused plan value and their combined value;
**View plans** shows each purchase's paid price, included/used/remaining rides,
reserved rides and existing refunds. **Refresh balances** reloads live records.

Ride Packs use the captured purchase price divided by the purchased ride cap,
multiplied by unused rides, rounded to paise. For example, ₹2,000 / 40 × 30 is
₹1,500. Held/reserved rides remain unused; used, forfeited and expired credits
are excluded. Flexi passes use unused dated reservations' original paid
allocations, since their amounts can differ by journey. Separate reschedule
supplements and free compensation credits are not counted as plan purchase value.
Completed and outstanding refunds cannot be counted again as available value.

Current active, queued, pending-activation and suspended paid plans are included.
Expired/cancelled/closed/exhausted plans do not contribute to current value.
Legacy monthly passes without a reliable ride cap, missing purchase records,
manual credit adjustments or inconsistent balances show **Review required**
instead of an estimated total. The display is a manual-review reference, not an
automatic refund quote: purchased cancellation/refund rules are unchanged.

The endpoint remains admin-authenticated and uses owner-scoped batch reads,
without per-user queries, financial writes, migrations or new dependencies.
Deploy the backend and rebuild the admin frontend together. Passenger app builds
are unaffected. Validate with `node --test backend/users/planBalances.test.js`,
`cd frontend && node --test tests/userBalances.test.js`, and `npm run build`.

## Wallet transaction references

`GET /api/app/wallet` adds an optional `context` object to each of its existing
twenty recent transactions. Owner-scoped batch reads resolve legacy bookings,
V2 purchases, reservations and refund operations into plan, trip, PNR, journey
date, booking status and refund reason. Completed V2 ride refunds include the
total refunded for that ride and current retained cancellation fee. Operator
fee reversals and incomplete-checkout wallet releases have distinct labels.
Unknown references return `context: null`; equal amounts are never used to match
payments. Multi-ride orders without a specific reservation do not guess a PNR.

Deploy the backend and passenger app updates together to display these details
in Wallet, Payment History and refund receipts, including historical rows.
No migration, new package, balance mutation or refund-policy change is involved.
Verify with `cd backend && node --test wallet/transactionContext.test.js`.

## Admin trip list order

Trip Scheduling shows Trip On entries first, then Trip Off entries. Within each
group, newly created schedules appear first using `createdAt`, with the MongoDB
ID timestamp as a fallback for older records. Ordering updates after an On/Off
change and is applied before search/status filtering and pagination. It does not
change trip times, duty status, visibility rules or the API response order.

## Editing booked series timings

The existing admin schedule PUT accepts time-only edits when V2 bookings exist.
It checks the future dated journeys in one replica-set transaction, updates the
master and all affected existing future occurrences (including Flexi dates beyond
the normal 14-day generation window), and synchronizes reserved pickup/drop times.
Running/completed/cancelled journeys and explicit Daily Status time overrides are
preserved. An occurrence whose proposed departure has already passed keeps its
existing time as a dated override. Future accepted duties retain their acceptance.

The operation requires `ride_operations`. It retains seat/PNR/QR identity, paid
amounts, credits, purchased validity and accepted purchase snapshots. Existing
material-time-change remedies still apply. It rejects newly introduced travel
overlaps or changes outside purchased validity. Route, bus, driver, running-day
and status changes keep the existing dated impact-review requirement.

Timing versions prevent a stale template-generation pass from undoing a committed
edit. Notifications are queued transactionally once per affected passenger using
the existing durable inbox and FCM/APNs delivery. The driver's existing schedule
notification and live data-refresh events are retained. A toast reports the
number of updated existing journeys; subsequent occurrences use the new template.
No migration or new package is required. Deploy the backend with the admin update.
Restart an already running `node server.js` process to load the change. Time-only
comparison treats missing stored service defaults (`enabled`, `timezone`) the
same as the defaults included by the schedule GET response on older records;
actual eligibility, shift, city or timezone changes retain dated review.

Validation: `cd backend && npm test`, `cd frontend && node --test tests/scheduleTiming.test.js`
and `npm run build`. The opt-in `backend/tests/scheduleTimingUpdate.integration.test.js`
uses `SCHEDULE_TIMING_TEST_MONGO_URI` and accepts only a local test replica set at
`mongodb://127.0.0.1:27173/rideplans_test_timing_<suffix>?replicaSet=rideplansTest`.
It creates and drops that isolated test database. It covers atomic rollback,
linked returns, purchased validity, pending holds, stale quotes/generators,
ticket identity, financial preservation and deduplicated notification delivery.
Push transport is mocked in these tests; physical Android/iPhone background and
killed-app notification delivery still requires release-build device verification.

## Ride Pack / Flexi Pass sales controls

The **Users** table also supports **Unused plan value → Record payment** for
externally paid admin plan refunds. Select a passenger's Ride Pack or Flexi
Pass, review its current unused paid value, make the payment outside
QuickShuttle, then record its UTR/method and audit reason. This finance-only
override can close partially used plans; passenger cancellation rules stay
unchanged. The full remaining amount is recorded, not a partial payout.
Remaining confirmed tickets and their seat/shift claims are cancelled atomically;
used/boarded rides remain in history. Credits cannot be spent again. Wallets
are not debited or credited, and no gateway payment/refund is initiated.
History retains the plan, usage, amount, reference, cancelled-ticket count and
administrator. **Paid externally** includes wallet and plan payments with
separate histories, including after the plan is closed.

The finance-permission-protected endpoints are
`GET/POST /api/admin/passengers/:id/plan-settlements` and
`POST /api/admin/passengers/:id/plan-settlements/preview`. Confirmation requires
the fresh preview fingerprint and stable idempotency key. Duplicate plan/UTR
settlements, stale usage, unresolved refunds, pending trip-payment holds,
separately paid trip supplements and unverifiable legacy records are rejected
for review. Zero-value current plans can be closed without claiming a payment.
The cancellation/payment record, credit ledger, purchase refund accounting,
audit and notification outbox commit in one database transaction. Existing
background notification delivery handles the plan-closure notice on both
platforms. Deploy the backend and admin frontend together; no passenger
binary update is required.

`AdminPlanSettlement` preserves the payment/closure history and
`ExternalPaymentReference` reserves UTRs atomically across wallet and plan
payments. Existing wallet records are checked too; no balance migration is
performed. Validation: `node --test frontend/tests/planSettlement.test.js`,
`node --test backend/users/planSettlements.test.js`. Transaction tests require
an isolated `PLAN_SETTLEMENT_TEST_MONGO_URI` with localhost port 27186, replica
set `planSettlementTest` and database name `plan_settlement_test_*`; the test
suite creates and drops only that database. Physical iOS/Android push testing
still belongs to release verification; transport delivery is mocked in tests.

The admin plan catalogue has **New sales On/Off** and **Delete** for both product
families. On-sale versions use `PUBLISHED`; Off uses `PAUSED` and can be resumed
after the same configuration checks as publication. Drafts must be published
first. Sales controls require the existing `ride_catalogue_publish` permission,
an audit reason and an idempotency key.

`POST /api/admin/ride-products/:id/resume` turns a paused version on. The existing
`pause` endpoint turns it off. `DELETE /api/admin/ride-products/:id` archives it
and records `deletedAt`, removing it from the admin/passenger catalogues without
deleting purchases, entitlements, policies, ledgers or reservations. Deleted
versions cannot be resumed or edited. Existing version numbers remain reserved.
Passenger catalogue/detail responses use `Cache-Control: no-store`.

Published and paused versions also have a **Sale expiry** action in the plan
table. Set a future **Sale ends (IST)** or choose **No expiry** to extend or
remove the current version's sales deadline without duplicating the plan.
`PUT /api/admin/ride-products/:id/sale-expiry` changes only `saleUntil`; it requires
publication permission, `saleUntil` (ISO timestamp or `null`), the previously
loaded `expectedSaleUntil`, an audit reason and an idempotency key. Stale edits,
invalid dates and archived/deleted versions are rejected. The existing sales
On/Off state, purchase snapshots, owned-pack expiry and ride balances are unchanged.

Both quote flows and purchase creation reject products that are off/deleted.
Purchase creation writes a version lock inside its existing MongoDB transaction
so concurrent Off/Delete cannot race a new checkout. Already-created payment
orders still settle from their accepted snapshots. Existing Ride Packs and
scheduled Flexi reservations continue under their purchased terms, including
remaining credits, validity, cancellation and refund rules.

Deploy the backend and rebuild the admin frontend together. No migration, new
package or passenger binary update is required; legacy products without
`deletedAt` remain compatible. Passenger catalogues refresh when their screen
regains focus. Validation: `node --test backend/ridePlans/tests/productSales.test.js`
and `node --test frontend/tests/productSales.test.js`, plus the existing plan and
payment regression suites.

Sale-expiry validation: `node --test frontend/tests/saleExpiry.test.js` and
`node --test backend/ridePlans/tests/saleExpiry.test.js`. Real transaction tests
run only when `SALE_EXPIRY_TEST_MONGO_URI` points to an isolated localhost
`sale_expiry_test_*` database on port 27185 with replica set `saleExpiryTest`;
the suite creates fixtures and drops that test database afterward.

`backend/ridePlans/tests/productSales.integration.test.js` exercises real MongoDB
transactions, accepted payment settlement, owned-pack redemption and Flexi
reservations. It requires `RIDE_PLANS_TEST_MONGO_URI` pointing to the dedicated
local `rideplansTest` replica set on port 27173 with a `rideplans_test_*` database;
the test rejects other URIs and drops only that isolated test database afterward.

## Direction-independent stop search

Passenger search groups opposite-road points by optional `stopGroupId`, falling
back to their existing shared `stopKey`. Exact-coordinate duplicates are also
combined and keep every member ID. Physical coordinates, route-specific stop
keys and fare pairs remain separate. Equal names alone never link locations.
The catalogue still contains only routes with eligible active services.

`GET /api/app/scheduled-trips` additionally accepts `sourceGroupIds` and
`destGroupIds`, each a JSON array of 1–100 non-empty strings (128 characters
maximum per ID). A group selector takes precedence over that endpoint's
coordinates/name; matching still requires pickup before drop on the same route.
Coordinate-only and text-only clients retain their existing behavior.

In the admin route editor, use **Passenger search location → Link / change** to
link independently created roadside stops to the same search location. Existing
reverse stops that share keys work immediately without a data migration. Choose
**Create a separate search location** to unlink a reused identity. The editor
saves `stopGroupId`; copied/generated reverse routes preserve it. This control
does not move map pins or change physical keys, fares or driver progress.

Deploy the backend before the admin/passenger updates. No database migration or
new package is required. Passenger results resolve each selected location to
the chosen dated trip's exact roadside points; payment/refund/availability and
crossed-stop validation continue to use those physical points.

Validation: `node --test backend/tests/stopGroups.test.js
backend/tests/passengerStopSearch.test.js backend/tests/scheduleTrip.test.js
backend/tests/adminRouteCopy.test.js` and
`node --test frontend/tests/stopSearchGroups.test.js`.

Passenger signup now requires `email` in both `/api/auth/send-otp` and
`/api/auth/verify-otp`. It validates and normalizes the address, rejects an email
already assigned to another passenger, and saves it only after successful
mobile OTP verification. Existing passenger login, password reset and stored
accounts without email are unchanged. Deploy with the PassengerApp update;
older signup clients must supply email. Validation:
`node --test backend/tests/passengerSignup.test.js backend/tests/otpSendThrottle.test.js`.

Passenger stop search uses `GET /api/app/routes?activeTripsOnly=true` to read
display stop names and coordinates only from active routes attached to enabled
future/recurring/running services, including dated route overrides. The default
route endpoint scope is unchanged for other clients. Active-only responses include
`data.activeTripsOnly: true` and bypass server/browser/CDN route caches so Trip
On/Off changes are reflected on the next request. An enabled recurring service
remains eligible when today's duty is completed but future service is active.

`GET /api/app/scheduled-trips` accepts optional `sourceLat`, `sourceLng`,
`destLat`, `destLng` to match the selected physical stops in route order even
when routes use different display labels. Omit coordinates for existing name/city
search. `allTimings=true` includes one-off schedules alongside journey instances
and retains all dated timings for grouped route cards. Existing payment, fare,
pack eligibility and refund checks remain authoritative. Deploy this backend
before releasing the updated passenger app.

Passenger trip results include the selected dated journey's `crossedStops`,
`current_stop_index` and `scheduleStatus`. Driver progress blocks crossed points
and earlier stops, while future recurring occurrences start with fresh progress.
Running services remain bookable from uncrossed pickup/drop pairs after their
timetable. Ride Plan quote, reservation and fulfilment checks recompute that
availability on the server; client flags cannot override it. Existing fare,
validity, cancellation and refund calculations are unchanged.

Validation: `node --test backend/tests/ongoingPassengerBooking.test.js backend/tests/passengerStopSearch.test.js backend/tests/recurringDayApi.test.js backend/tests/scheduleVisibility.test.js backend/ridePlans/tests/domain.test.js`.

Admin Routes and Trip Scheduling now expose Ride Packs switches (requires
`ride_catalogue_edit`). Route On enables that route and its existing enabled
upcoming/recurring schedules, excluding cancelled services. Route Off pauses new
pack eligibility without erasing individual service settings. Trip On enables
only that service and its route; Trip Off leaves other services alone. Linked
return services have their own switch. New schedules still have their own switch.
These controls do not change trip visibility, purchased plan scopes, existing
tickets, published product prices, legacy monthly plans or release feature flags.

Missing settings use the origin city (lowercase), COMMUTE category and
Asia/Kolkata timezone. Departure-time defaults are MORNING 06:00–12:00 and
EVENING 16:00–23:00 IST (endpoints included). Departures outside these windows
require an explicit shift in Edit trip. Existing manual settings are retained.
Route tax defaults to 18% only when absent; saved rates, including 0%, remain.
Tax is not automatically verified: missing invoice code/rate must be reviewed
in Edit route. A default rate does not establish a route's tax applicability.

The admin-only PUT `/api/admin/routes/:id/ride-pack-eligibility` and
`/api/admin/schedules/:id/ride-pack-eligibility` accept `{ "enabled": true/false }`.
Multi-record changes use MongoDB transactions; an invalid trip prevents partial
route-wide activation. Responses contain affected route/service fields so lists
update without fetching all buses/drivers/routes again. Edit route/trip retains
manual configuration. Deploy backend and admin frontend together.

Linked outbound and return services support separate journey timing, tracking and passenger start alerts.

Admin Trip Scheduling has an On/Off switch in each schedule's Actions. Off hides
the service from passenger trip discovery and driver duty/upcoming lists, blocks
new checkout for cached links, and pauses its scheduled duty reminders/cleanup.
Recurring occurrences follow their master schedule; linked outbound/return
schedules switch together. Existing records without `isEnabled` remain On.
Booked tickets, history, live tracking and existing payment settlement remain
available; the toggle does not cancel, refund or reset journey/stop progress.
On restores visibility according to the original dates and journey status.
The admin-only `PATCH /api/admin/schedules/:id/visibility` accepts a boolean
`isEnabled`, invalidates public trip-list cache and emits `schedule:data_updated`.
Existing mobile lists consume the filtered APIs on refresh; driver socket refresh
also uses the existing event. Deploy backend and admin frontend for this feature.
The schedule page uses responsive cards with the existing search, status filter,
pagination, create/edit, copy/delete, daily overrides, duty and cancellation controls.

Driver live-location updates automatically mark the current target stop crossed
within 300 metres while the journey is in transit, then return and broadcast the
next stop index to the driver and passenger journey rooms. Manual Arrived retains
its 1 km geofence for the current target only and existing halt/resume flow;
already halted stops cannot be marked twice. Live recurring-instance details
preserve stop progress instead of projecting a new preview. Final-stop End stays unchanged.

Driver GPS broadcasts and uploads are restricted to active journeys. The location
API acknowledges an inactive trip with `data.trackingStopped: true` so native
background tracking can stop. A current GPS sample already persisted through the
socket can still trigger the REST path's 300-metre automatic arrival; delayed or
stale samples cannot do so. Socket GPS errors are caught and reported without
creating an unhandled asynchronous rejection.

Passenger bookings use the authenticated account profile, and confirmed payment
responses provide the assigned journey reference needed for live trip tracking.
The passenger tracking response includes the GPS update timestamp so ticket maps
can keep newer socket locations when an older API snapshot arrives.
Location heartbeats retain the GPS update timestamp instead of making a repeated
position appear newer than a fresh API location.
Driver GPS snapshots preserve the device capture timestamp, accuracy and GPS source.
Mocked, invalid and fixes with reported accuracy worse than 100 metres are rejected.
GPS source, known accuracy and device capture time are required; unverified legacy
snapshots are unavailable instead of becoming a fallback bus location.
Both passenger tracking endpoints return the latest accepted snapshot for the dated
journey, including GPS freshness metadata. Each journey instance stores its own GPS;
the master mirror identifies its instance so another service date cannot inherit it.
Authorized socket subscribers receive a cached snapshot on joining. Heartbeats retain
capture time, while atomic timestamp guards prevent delayed REST/socket writes from
replacing newer coordinates. Each accepted GPS sample broadcasts immediately;
approach alerts retain their existing throttle. Driver disconnect broadcasts an
offline status, preserves the verified GPS pin and persists the final sample
without waiting for the normal database write interval. An additional active driver
socket keeps tracking live. Offline passengers see the last verified position or
wait for driver GPS; stale heartbeats cannot reactivate the same captured sample.

Passenger trip discovery supports page-based loading so mobile clients can fetch
15 journeys at a time and enrich seat availability only for the visible page.

QuickShuttle is a bus booking platform with a React admin dashboard and a Node.js/Express backend. The project covers booking operations, payments, route management, driver workflows, support requests, and internal admin tools.

## Project structure

- `frontend/` - Vite + React admin dashboard
- `backend/` - Express + MongoDB API

## Local development

### Frontend

```bash
cd frontend
npm install
npm run dev
```

### Backend

```bash
cd backend
npm install
npm run dev
```

The backend requires Node.js 22 or newer.

## Admin dashboard notes

- Routes and trip schedules have a Copy action. Route copies get incrementing names; schedule copies retain configuration and linked return timings with fresh bookings and duty status.
- Admins can manage duty status for individual daily trips.
- Recurring trips support per-day departure and arrival changes in driver and passenger trip views.
- Trip scheduling auto-fills arrival dates and times from the selected route duration, including return journeys and overnight trips.
- Driver trip lists keep separate daily occurrences when schedules are edited.
- Bookings page includes responsive booking cards and a booking details modal for desktop and mobile.
- Admin notifications are available from the header bell icon.
- Contact enquiries and payment help requests appear inside the notification drawer.
- Recurring schedules show booked and available counts for the current IST
  service date by default, so previous service-day bookings are not accumulated
  in the master schedule row. Selecting a specific day shows that occurrence.
- The Users page lists all registered passenger accounts, profile photos (with
  initials fallback), active/inactive totals, contact details, city, join date,
  and booking count through `GET /api/admin/passengers`.
- Notification items can be opened to view details and can also route admins to the related management screens.
- System settings updates are restricted to `superadmin` accounts only.

## Public website and compliance

- The public website provides service information, route discovery, and mandatory compliance pages.
- Passenger sign-in, seat selection, PhonePe checkout, tickets, cancellation, and My Bookings remain
  in the QuickShuttle Passenger App. The website login is only for the admin dashboard.
- The footer exposes Contact Us, About Us, Privacy Policy, Terms & Conditions, Refund &
  Cancellation Policy, and Service Fulfilment/Ticket Delivery Policy on every public page.
- `/account-deletion` provides public Passenger and Driver Partner deletion instructions and a
  support request path; `/privacy` redirects to the canonical `/privacy-policy` URL.
- A superadmin manages the registered business name/address, support email, support phone,
  WhatsApp number, operating hours, and grievance officer from System Settings.
- `GET /api/settings/public` is an unauthenticated, read-only whitelist consumed by the public
  website and Passenger App. Internal, financial, maintenance, and authentication settings are
  never included in this response.
- Public clients retain verified `quickshuttle.in` contact defaults during a temporary API outage
  and refresh remote business details when they return to the foreground.

## Tech stack

- Frontend: React, Vite, Tailwind, Radix UI, Socket.IO client
- Backend: Node.js, Express, MongoDB, Mongoose, Socket.IO
- Payments and messaging: PhonePe Payment Gateway, Nodemailer, MSG91, Firebase Admin

PhonePe uses the official Standard Checkout v2 Node SDK. Passenger ticket and
wallet payments use SDK order tokens so the PhonePe pay page opens inside the
native Android/iOS app; share-payment links remain hosted URLs by design.
Configure each backend profile with `MERCHANT_ID`, `CLIENT_ID`, `CLIENT_SECRET`,
`CLIENT_VERSION`, callback credentials, public API URL, and app return URL.
Switch `PHONEPE_MODE` between `test` and `live`, then restart the backend; no
Passenger App environment or code change is required. `PHONEPE_MODE` is the
only PhonePe environment selector: `test` uses the test credential profile and
SDK sandbox even when `NODE_ENV=production`, while `live` uses the live profile
and production SDK even when `NODE_ENV=development`. Production deployments
still require a valid selected profile and an HTTPS public callback base URL.

<<<<<<< Updated upstream
Phone OTP generation/validation and duty escalation calls use MSG91 REST APIs.
=======
Phone OTP generation/validation and duty escalation delivery use MSG91 REST APIs.
The superadmin can select either an MSG91 voice call or an approved MSG91
WhatsApp template from System Preferences. Online and offline drivers receive
three reminders; an unaccepted duty is escalated after its 15-minute window. WhatsApp
alerts include driver, bus, scheduled time, route, and failure reason details.
>>>>>>> Stashed changes
Configure `MSG91_REGISTRATION_OTP_TEMPLATE_ID` for passenger signup/mobile
verification and `MSG91_PASSWORD_RESET_OTP_TEMPLATE_ID` for passenger, driver,
and admin phone password resets. OTP sends are protected by a persistent,
per-phone rolling limit of 10 sends in 24 hours, a 60-second resend cooldown,
and a secondary per-IP API limiter.
Booking, cancellation, bus status/delay, and SOS notifications use Nodemailer
SMTP email. See [MSG91 OTP, Voice, and WhatsApp setup](./MSG91_OTP_VOICE_FLOW.md).

Passenger booking and ticket responses include `ticketIssued`. It is `true` only
after payment is completed and the booking is `Confirmed` or `Boarded`.
Cancelled, failed, pending, and individually cancelled seats never expose ticket
QR credentials through the passenger API.
`GET /api/app/scheduled-trips?date=YYYY-MM-DD` returns only that service date and
creates the matching active recurring instance on demand when required.
Passenger notification list/detail responses re-check the linked booking's current
payment and booking state before exposing `ticketIssued` or `qrCodeHash`, including
for older stored notifications. `GET /api/app/tickets/:pnr` returns `404` when the
booking was not successfully paid and confirmed, so cancelled/failed bookings
cannot be rendered as tickets by any client.

Passenger-driver direct chat is server-filtered for prohibited content. Both apps expose separate
message reporting and user blocking controls. Reports are stored for review and forwarded to the
configured support email; a block prevents the same passenger and driver from exchanging new
messages across bookings until the blocker removes it. Promotional offers remain available in the
in-app notification centre for eligible passengers. OS push for offers is sent only after the
passenger explicitly enables Offer notifications in Profile, and the preference can be disabled
there at any time. Creating an offer reports whether its push was accepted, skipped because alerts
are disabled, skipped because no device token is registered, or failed, so delivery setup is visible
to the admin instead of failing silently.

## Current focus areas

- Admin booking operations
- Live admin notifications
- Support and enquiry management
- Role-based admin access control
<<<<<<< Updated upstream
=======

## Production scaling and resilience

- `GET /health/live` confirms that the Node process is running. `GET /health/ready`
  is the load-balancer health check and returns success only after MongoDB is ready.
- Login password checks run in a bounded worker pool so bcrypt work cannot block
  unrelated API requests. Tune `AUTH_HASH_WORKERS`, `AUTH_HASH_QUEUE_LIMIT`, and
  `AUTH_HASH_QUEUE_TIMEOUT_MS` only after load testing on the production server size.
- Each API process has a bounded in-flight request capacity. Excess traffic receives
  a controlled `503 SERVER_BUSY` instead of consuming memory until the process dies.
- Frequently requested public route, trip, and offer reads are briefly cached and
  identical concurrent reads are coalesced to reduce burst load on MongoDB.
- Multiple API instances must share `REDIS_URL` so Socket.IO events reach clients
  connected to any instance. Set `REDIS_REQUIRED=true` when Redis is mandatory.
- Run scheduled jobs on exactly one instance with `RUN_BACKGROUND_JOBS=true`; set it
  to `false` on every other API instance to prevent duplicate cron and repair work.
- Configure the load balancer to drain instances gracefully and use `/health/ready`.
  Keep the combined MongoDB pool sizes of all instances within the database plan's
  connection limit.
- Existing per-IP and per-account security rate limits remain authoritative. These
  resilience controls protect the event loop and fail safely during bursts, but
  finite servers still require horizontal scaling and measured load testing for a
  guaranteed production concurrency target.

# Payment cancellation safety

- Passenger guest checkout allows trip, seat and pickup/drop selection before sign-in, then continues to payment after authentication without a separate contact form. `POST /api/app/book-ticket` remains protected by `verifyPassenger`; booking contact details are normalized from the authenticated passenger's database profile and saved once per booking. Every selected ticket uses that same profile, including multi-ticket shuttle bookings. Email is optional. Client-supplied contacts/names cannot replace the account's details; payment ownership, server-calculated fares, and availability checks are unchanged.

- Operator trip cancellation cancels pending tickets and refunds paid confirmed or boarded tickets.
- A PhonePe payment captured after its trip becomes unavailable is cancelled and automatically refunded.
- Refund operations are idempotent per booking seat set and expose initiated, processed, or final-failure notifications.
- Admin Payments refunds are bound to the selected original transaction and its remaining paid amount. PhonePe refunds use the original merchant order so card, UPI, and net banking payments return through the original payment method; wallet payments return to the QuickShuttle wallet.
- Payments shows separate Processing, Failed, Completed, and partial-refund states, amounts, references, and failure reasons. Open refunds refresh every 10 seconds while the page is visible. Confirmation submits immediately; completion is shown only after PhonePe confirms it.
- Refund requests reserve the remaining amount inside a MongoDB transaction in production, and gateway processing uses a database lease to prevent concurrent retries. Unknown/timeout outcomes reuse the same merchant refund ID; a new ID is used only after PhonePe confirms the previous attempt failed. Pending refunds continue status checks after the initiation retry limit.
- Operator trip cancellation retains its existing 24-hour restart hold. Payments displays the scheduled refund time; an admin can initiate the refund immediately from the original payment row, including tickets already cancelled. This does not introduce per-day monthly-pass refunds.
- Schedules with booking history cannot be hard-deleted; cancel the trip to preserve tickets and refund records.
- Driver QR validation is trip-scoped rather than stop-scoped, so a valid paid ticket may be scanned at any stop on its assigned journey.

# Driver duty-alert timing

- Duty reminders run at T-30, T-25 and T-20. All share one fixed 15-minute acceptance window ending at T-15; legacy `DUTY_ALERT_RESPONSE_WINDOW_SECS` values no longer shorten it.
- Socket reconnect and assigned-journey polling replay an alert only while that exact window is active; opening or resuming the Driver App after expiry does not restart the countdown.
- Duty acceptance is rejected by both the API and socket path after the response window closes.
- The API and socket share an atomic, driver-authorized acceptance operation. A recurring master reference resolves to its dated instance; acceptance never unlocks other service dates.
- Journey details expose `dutyAlertWindow` and support manual acceptance throughout the window. Accepted duties suppress subsequent reminders. Actual trip start remains available from departure time.

# Driver journey navigation

- Journey details use the recurring day's populated `JourneyInstance.routeId`
  when an instance-specific route is assigned, instead of falling back to the
  master schedule route.
- `POST /api/driver/journey/:journey_id/navigation-route` returns the
  Google-recommended driving path and maneuver steps from the driver's current
  location to the active stop. Route generation uses the standard
  traffic-aware route and avoids experimental distance-only routing.

## Daily commute plans

- A route can enable `ONE_WAY`, `RETURN`, and `MONTHLY` commute products. The
  Route create/edit form stores independently administered fares for every valid
  earlier boarding stop → later drop stop pair.
- Commute pricing is an exact `commuteFaresByPair` lookup. It never sums
  `price_from_prev` legs and never falls back to the deprecated flat Schedule
  fares. Missing or zero plan fares reject booking with a clear error.
- Commute products are offered when the Route toggle is enabled and the selected
  Schedule is recurring. Schedule `recurringDays` remains the source for run/off
  days, while classic non-commute route pricing is unchanged.
- Commute-plan fares stay independent from normal stop fares. Passenger commute
  cards show the configured total as an 82% base-fare and 18% GST display
  breakdown without changing the amount charged.
- `RETURN` uses one paid booking with outbound and explicit reverse-journey
  entitlements. Booking fails before payment when no later reverse-route instance
  exists on the selected service date.
- `MONTHLY` uses the selected travel month's calendar boundaries in
  `Asia/Kolkata`. Its QR remains reusable on the schedule's snapshotted running
  days and is limited to one successful scan per passenger seat and direction per
  IST calendar date.
- Search and layout responses expose the Route toggle and OD fare rows so the
  passenger app displays the same exact pair price enforced by `createBooking`.
  Ticket, manifest, and scan responses retain the existing plan metadata and QR
  rules. Trips without commute plans keep existing pricing and one-time QR behavior.
- A cancelled recurring instance blocks scanning on that date. Single-instance
  cancellation does not cancel an otherwise active monthly pass; cancelling its
  master schedule continues through the existing trip-cancellation flow.

## Mobile store update reminders

- System Preferences exposes separate latest versions, soft-update toggles,
  store URLs, titles, and messages for the Passenger and Driver apps.
- `GET /api/settings/public` publishes only these safe update fields alongside
  the existing public business details. Database values take priority over the
  matching backend environment defaults.
- Both apps compare the server version with their installed native `x.y.z`
  version once per launch session. Older builds show `Update now` and `Later`;
  equal/newer builds and failed settings requests continue without a popup.
- Set the relevant latest version only after that Android/iOS store release is
  live. Passenger and Driver configuration is isolated, so one app's version
  change cannot prompt the other app.

## Route editor map and fare modes

- The new/edit route workspace uses numbered stop cards, grouped location and
  travel/fare fields, a saved-stop library, section links, a desktop journey
  overview and a sticky save/time bar. Stop filters match names, addresses,
  cities or stop numbers, with Start/Intermediate/End options. Filtering only
  changes visibility; saving or required-field validation reveals all stops.
  Map, pricing, search links and the existing save payload remain unchanged.
- The route editor keeps manual map pan/zoom position until stop coordinates
  change, then fits the updated ordered stops once.
- New and edit route forms reorder stops using **From stop number**, **To stop
  number** and **Replace**. Numbers are 1-based, including Start and End. Moving
  Stop 4 to position 19 shifts the former Stops 5–19 up one position; it does not
  swap two stops. Existing stop keys and manual times/fares are retained, the
  first stop remains zero, and map distances recalculate for the new sequence.
- **Add existing stops** searches saved routes and supports multiple selections
  in selection order. An untouched empty route uses the selected stops as its
  initial chain; an existing route inserts them before End. Each stop card also
  offers **Enter manually** or **Use an existing stop**, including Start and End.
  Reuse fills the saved address, display name, city and coordinates. Added stops
  get fresh physical keys and retain the saved passenger search-location link;
  filling a current row preserves its physical key and manual time/fare values.
  Route-specific travel times and fares are not copied from another route.
  This reuses the existing admin routes API; no backend deployment or migration
  is required. Validate with `cd frontend && node --test tests/routeStopEditing.test.js tests/routeZoneFares.test.js tests/stopSearchGroups.test.js` and `npm run build`.
  Labels (Start / Stop N / End) update from the new order, and per-leg distances
  recalculate from Google directions for the new sequence.
- `Fetch travel times` fills each stop’s **Time from previous stop (min)** from
  Google Maps driving ETA for that leg (same directions key as distance snap).
  Start stays `0`; review values before saving.
- Step 2 (**Fare & ride plans**) starts with **Manual stop-to-stop fare**. Enable
  commute fares, select **From stop** and **To stop**, and enter One Side,
  Up & Down or Monthly amounts directly. The selected pair uses the same saved
  values as the expandable all-pairs matrix. Standard route fare rows also show
  their origin → destination labels; pricing calculations and save APIs are unchanged.
  The all-pairs matrix remains collapsed by default. With commute plans enabled,
  route list Total fare and saved `baseFare`
  use the One Side amount for Start → End. Passenger layout/search APIs also
  present that same total on `route.baseFare` (computed on read), so the
  published passenger app shows admin Total fare without an app update.
- Numbered stops are connected by the stored Google driving polyline, with a
  direct ordered-stop line shown while road directions are being calculated.
- Normal route fares can be entered as cumulative fares from the route start or
  as per-leg fares from the previous stop. The saved Route mode is used by
  search, booking, and passenger fare displays.
- `Copy first fare to all stops` copies the first active normal fare across the
  route, while `Copy first pair to all` independently copies the first commute
  pair's One Side, Up & Down, and Monthly values to every stop pair.
- Enabling commute plans disables normal stop-fare inputs and their copy action;
  booking continues to use the exact commute stop-pair prices.
- The two-zone commute auto-fill splits an ordered route after a chosen stop and
  applies separate Zone 1, Zone 2, and cross-zone One Side, Up & Down, and
  Monthly fares to every exact boarding-to-drop pair before the route is saved.

## Linked return services

- Admin schedule create/edit records independent outbound departure and arrival
  dates and times. Arrival must be after departure, including overnight trips;
  recurring daily instance edits retain their own arrival date and duration.
- Admin schedule create/edit can publish a service as One-sided or Two-sided.
  A Two-sided service requires a return driver, return departure, and return
  arrival. Each direction can use its own bus and driver.
- The return route is generated from the outbound route automatically: its last
  stop becomes the first return stop, every intermediate stop is retained in
  reverse order, and the original first stop becomes the return destination.
  Admins cannot select an unrelated return route.
- The backend stores outbound and return as separate linked schedules and dated
  journey instances. Each leg therefore keeps independent duty alerts,
  navigation, passenger manifests, capacity, and operational status.
- Passenger search exposes only the outbound service and includes its linked
  return date, times, route, and availability. Direct booking of the internal
  return schedule is rejected.
- Up & Down reserves the same seats on both linked journeys. A Monthly plan is
  outbound-only for a One-sided service and covers both directions for a
  Two-sided service, including separate return running-day validation when the
  return departs the following day. A passenger booked from Stop 4 to Stop 9 is
  therefore entitled to Stop 9 to Stop 4 on the return journey.
- Driver journey APIs label each leg as Outbound or Return, expose the paired
  journey summary, and reverse passenger boarding/drop points on the return
  manifest.
- Passenger tracking accepts either a dated journey-instance ID or a master
  schedule ID. Monthly passes resolve the current IST service instance and live
  location events are mirrored to both IDs, so each recurring leg keeps updating.
- Cancelling a passenger's whole ticket releases seats from both directions.
  Operator cancellation or restart applies only to the selected dated direction.
  The existing 24-hour restart window remains in place. For an Up & Down
  direction refund, retain the standalone fare for the remaining direction:
  Rs 250 paid minus Rs 150 outbound fare refunds Rs 100 for a cancelled return.
  The retained ticket and QR remain valid. Unverifiable historical fare amounts
  stay pending for manual review rather than receiving an estimated refund.
- New Monthly purchases run from the selected IST service day to the day before
  the same date next month (2 July through 1 August). Existing saved validity
  dates, ticket identities and payment records remain unchanged. Boarding is
  atomic: once per ticket/seat, direction and service day for Monthly; once per
  direction for Up & Down. Offline synchronization uses the dated service day.
- Admin Daily status selects an exact date and outbound/return direction.
  Saved route, bus, driver and clock overrides survive recurring regeneration.
  Reassignment validates paid capacity, numbered seats and passenger stops.
- Successful bookings credit the whole paid amount once to the driver assigned
  when the booking was created, including Monthly purchases. Trip completion
  does not credit it again. Processed refunds reduce that booking's earnings;
  daily driver changes do not transfer a new booking's earning attribution.
- Release backend before the admin and app builds. These changes require no
  ticket reissue or automatic database rewrite. Older cached driver manifests
  must be refreshed online before offline scanning resumes. Validate duty push,
  offline QR synchronization and payment/refund callbacks on signed iOS/Android
  builds and a payment sandbox before production rollout.
>>>>>>> Stashed changes

### Driver arrival and overdue journeys

- `PUT /api/driver/journey/:journey_id/stop/arrived` accepts an optional `stopIndex` for idempotent manual/offline arrivals. It does not require GPS. Arrivals atomically record the crossed stop and advance the next target without requiring Resume; final manual arrival completes the trip. Booking validation continues to reject crossed pickup stops.
- Automatic arrival remains at 300 metres and uses the freshest verified GPS snapshot even when a socket update arrives before its REST request.
- Ongoing dated journeys and active legacy journeys automatically complete ten hours after their scheduled arrival time. Cleanup runs at startup, every minute, and for the assigned driver/bus immediately before starting another journey. Scheduled trips and newer ongoing trips remain protected.

## Passenger feedback

Passengers submit suggestions/app issues from **Profile → Suggestions & Feedback**.
The new **Feedback** sidebar item (`/dashboard/feedback`) shows a paginated table
with the authenticated passenger's name, phone, email, city/account identifier in
the detail panel, category, optional rating, message, received time and status.
Search/filter, private screenshot viewing, status updates and personal replies
are available. Contact details are captured from the authenticated account at
submission; the form discloses this. Call/email links appear when the passenger
allows direct follow-up. Replies and passenger follow-up messages remain in a
private chat. Resolved chats reject new passenger messages; admins may reopen
them by setting an active status.

API (existing bearer-token authentication):

- Passenger: `POST /api/feedback` (JSON or multipart, optional `screenshot`),
  `GET /api/feedback`, `GET /api/feedback/:id`,
  `POST /api/feedback/:id/messages`.
- Admin: `GET /api/feedback/admin`, `GET /api/feedback/admin/:id`,
  `POST /api/feedback/admin/:id/replies`, `PATCH /api/feedback/admin/:id/status`.
- Private image: `GET /api/feedback/:id/attachment`, owner/admin only. Images are
  stored as MongoDB binary data, excluded from lists/details, and returned only on
  request with `Cache-Control: no-store`; there is no public upload URL.

Submissions require a category, subject (3–120 characters), message (10–3000) and
`submissionKey`; rating (1–5) and `allowContact` are optional. Screenshots accept
JPG/PNG/WebP signatures up to 4 MB. Replies require `message` (2–3000 characters)
and `clientId`; admin may also choose `NEW`, `IN_PROGRESS` or `RESOLVED` status.
There are at most 50 follow-up messages per conversation, 10 submissions/account/
hour and 20 messages/account/minute. Retries reuse stable request identifiers;
unique submission indexes and atomic reply updates prevent duplicate records.
Lists default to 20 rows (maximum 50), with page/status/category filters; admin
search also matches passenger name, phone and email.

Each saved admin reply queues a `FEEDBACK_REPLY` in the existing passenger inbox
and FCM/Expo/APNs push path. The background-job leader retries pending inbox
creation every minute and on startup; ensure background jobs are enabled on one
server. Notification dedupe keys prevent repeated inbox entries. Drawer delivery
uses existing platform credentials, registered tokens and the
`passenger-notifications` channel. No real passenger messages are sent by tests.
Deploy/restart backend and admin and reload/rebuild the passenger app to expose
the feature; no new npm dependencies or manual schema migration are needed.

Validation: admin production build; passenger Android/iOS bundle export and
feedback/navigation tests. Backend integration tests use only an isolated local
MongoDB database named `quickshuttle_feedback_test`:

```sh
FEEDBACK_TEST_MONGO_URI='mongodb://127.0.0.1:27197/quickshuttle_feedback_test' node --test backend/feedback/tests/feedback.integration.test.js
node --test backend/feedback/tests/notifications.test.js
```

The integration suite clears only this explicitly named local test database.
Physical Android/iOS permission, safe-area, keyboard and killed/background OS
notification delivery remain release-device checks; Expo Go cannot establish
production push behaviour.


### Feedback live chat and unread replies

The admin reply dialog now shows a chat transcript with the original feedback
message first; account/form metadata stays in the admin sidebar. Passenger chat
shows messages and the screenshot attachment, with a fixed composer while active.
Resolving a chat hides that composer and shows Chat ended. This is enforced by the
passenger message API as well as the UI; an admin can explicitly reopen the chat.
Authenticated `feedback:updated` events go only to admins and that passenger.

Additional passenger endpoints:

- `GET /api/feedback/unread-count`: unread admin-message count for the signed-in
  passenger, including replies in existing conversations.
- `POST /api/feedback/:id/read` with `messageIds`: acknowledges only the displayed
  admin messages, owner only, and marks their linked inbox notifications read.
  Older read requests cannot clear newer messages. Original form messages and
  passenger follow-ups never contribute to the unread reply badge.

The passenger app's SDK 58 notification imports were corrected from default to
named exports for channels, scheduling and token acquisition. Android registers
native FCM tokens immediately; iOS registers Expo/APNs transport tokens rather
than incorrectly storing APNs device tokens in the FCM field. New Android token
registration also removes an old paired Expo token. The API remains compatible
with legacy Expo-token requests. Expo Go's unsupported Android remote-push path is
skipped; use an installed native development/store app for background delivery.

For local admin development, sockets follow an explicit localhost API origin,
preventing the local API from being paired with a stale production socket host.
Production socket configuration is unchanged. Client/server credentials must still
refer to the same Firebase project, and the phone must grant notification access.

# Passenger signup email verification

Passenger signup now requires email OTP verification before the existing SMS
verification can send or create an account. The app calls
`POST /api/auth/passenger/signup/email/send-otp` with `phone` and `email`, then
`POST /api/auth/passenger/signup/email/verify-otp` with those contacts,
`challengeId` and the six-digit `otp`. The returned `emailVerificationToken` is
required by `/api/auth/send-otp` and `/api/auth/verify-otp`. Codes expire in five
minutes, allow five attempts, and use the existing 60-second/10-per-day throttle
independently for signup email and phone. Only keyed code digests and proof
digests are stored; the proof is contact-bound, expires in 20 minutes and is
consumed at signup. New accounts record `emailVerifiedAt`; existing accounts,
login and password recovery are unchanged. Deploy PassengerApp with the backend.

Signup email uses `utils/emailService.js`, independently of campaign sender
connections. For HTTPS delivery configure `EMAIL_PROVIDER=resend`,
`RESEND_API_KEY`, `FROM_EMAIL` (a verified sender) and `FROM_NAME` in the backend
environment, or use its existing approved SMTP/Brevo configuration. Never put
provider keys in the passenger app. Test without sending real email using
`node --test tests/passengerSignup.test.js` from `backend`; the isolated email
verification suite uses `SIGNUP_TEST_MONGO_URI=mongodb://127.0.0.1:27175/signup_test_email`
and `node --test auth/tests/signupEmailVerification.test.js`. It refuses other
database locations and mocks all email/SMS delivery.

# Admin email campaigns

The admin **Campaigns** area provides saved passenger segments, searchable recipient previews, individual selection/exclusions, a Quill rich-text editor, draft/scheduled campaigns, sender settings and recipient-level reports. Campaigns use their own MongoDB collections and background worker; booking, payment, OTP and operational email senders are unchanged.

Set `CAMPAIGN_ENCRYPTION_KEY` in the backend environment to a persistent 64-character hex key (generate once with `openssl rand -hex 32`). Keep this key backed up and unchanged across server moves; sender credentials are AES-256-GCM encrypted and never returned by the API. Configure a sender in Campaigns → Sender settings, enter the externally reachable **API origin** (for example `https://api.example.com`, without `/api`), verify the connection, and send yourself a test. Settings changes and connection tests require a superadmin.

Resend HTTPS API and TLS SMTP (465/587) are supported. Resend requires a verified sender domain and a key permitted to read domains and send email. For delivery/bounce/complaint events, create a Resend webhook pointing to the sender-specific URL displayed in settings, select email events, and save its signing secret. SMTP acceptance is reported as **Sent**, never assumed delivered. Opens are estimates (image blocking, mail privacy proxies and scanners affect tracking); SMTP has no provider delivery webhook in this integration. Normal Zoho Mail prohibits bulk/automated campaigns; use an approved bulk provider or Zoho Campaigns. DigitalOcean blocks common SMTP ports by default; HTTPS delivery does not require moving the application server.

Sender verification reads the saved connection, so its POST body is intentionally
empty. Verification distinguishes unreadable encrypted credentials, missing
encryption configuration, Resend authentication errors, DNS/TLS/timeouts and
provider outages; a Resend connection error no longer suggests SMTP settings.
For PM2 deployments, keep the same encryption key on every backend instance and
restart the backend application after changing its environment. If the key was
replaced, restore the original key or re-enter the sender credential through
Sender settings. Never log or share API keys, encryption keys or `pm2 env` output.
From the live backend server, an unauthenticated GET to
`https://api.resend.com/domains` should return an HTTP authentication error; a
timeout or DNS/TLS failure indicates a server connectivity problem. Use Node.js
22 or newer, as required by the backend's `package.json`.

The worker runs with existing `RUN_BACKGROUND_JOBS` settings and uses MongoDB leases, unique campaign/email recipients, persistent quotas and bounded cursor batches. Audiences are prepared once after scheduling, deduplicated by normalized email and rechecked for unsubscribe/inactive/changed email before sending. Confirmed/boarded tickets count as successful bookings; inactivity means no successful **booking created** during the specified period. Trip filters include return legs and optionally restrict a journey date. Accounts without valid email, inactive accounts and suppressed recipients are excluded. Use promotional messages only for passengers who have consented to them; an account email is not marketing consent.

The worker backs off when idle, and settings expose per-minute and daily (UTC) caps. The trip selector supports route/bus search and retains an older selected trip outside the first result page. Recipient search never narrows the actual selection. Rich-editor code is loaded only when opening the compose form. Sender identities and public URLs are snapshotted on scheduling, so retries keep the same payload. Signed, replay-safe provider events can arrive before the sending response; campaign tags correlate them without treating unrelated operational emails as campaigns.

Provider rate limits retry with backoff. Resend retries reuse an idempotency key; SMTP delivery interrupted after transmission is marked **Needs review**, rather than automatically sending a possible duplicate. Pause/cancel stops future sends; an email already in flight may complete. A server move requires the database, encryption key, background jobs and reachable public API URL to be preserved. This feature does not run a mail server and never places campaign recipients in CC/BCC.

Campaign verification: `cd backend && node --test campaigns/tests/domain.test.js`. For the isolated MongoDB/HTTP suite, start a temporary local MongoDB on port **27175**, then run `CAMPAIGN_TEST_MONGO_URI=mongodb://127.0.0.1:27175/campaigns_test_full node --test campaigns/tests/integration.test.js` from `backend`. The integration test refuses other hosts/ports/database prefixes, drops only its test database, and mocks all outbound delivery. It covers 10,050-recipient preparation/restart, audience filters, return/one-off dates, privacy, concurrent workers, quotas, suppression, post-acceptance database failure, delivery webhooks and worker shutdown. Production credentials and real delivery still need verification through Sender settings.

Provider references: [Zoho Mail usage policy](https://www.zoho.com/mail/help/usage-policy.html), [Resend idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys), [Resend webhook verification](https://resend.com/docs/webhooks/verify-webhooks-requests), [DigitalOcean SMTP policy](https://docs.digitalocean.com/support/why-is-smtp-blocked/).
