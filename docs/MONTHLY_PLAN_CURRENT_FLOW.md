# QuickShuttle Monthly Plan — Current End-to-End Flow

Verified from local source code on **2 November 2026 (Asia/Kolkata)**.

## 1. Purpose and how to use this document

This document describes the monthly-plan implementation that currently exists across the Passenger App, Driver App, backend and admin frontend. It is intended to be copied into another AI conversation to compare QuickShuttle with Cityflo and prepare a future implementation prompt.

Read the sections labelled **Current implementation**, **Current limitation**, and **Requested future behavior** separately. A previous feature request or an idea in a conversation is not evidence that the feature exists in the code.

This is a local-source review, supported by existing automated tests. It is not an inspection of production database records, a real payment/refund, or a physical-device GPS test. Exact fares, enabled services, driver assignments and running days are admin-configured data.

Reviewed repositories:

| Repository | Responsibility | Reviewed revision/state |
|---|---|---|
| `PassengerApp` | Passenger mobile app, booking, tickets and tracking | `b025630` plus existing local changes |
| `DriverQuickShuttle/quickshuttle-driver-app` | Driver duties, journeys, passenger manifests, scanning and GPS | `bdd4e49` |
| `QuickShuttle/backend` | Shared API, MongoDB models, payments, entitlements and operations | Repository revision `0f50a67` |
| `QuickShuttle/frontend` | Admin frontend, routes, schedules, bookings and payments | Same repository revision `0f50a67` |

The passenger working tree contains existing booking-modal, guest-checkout, home-date, navigation and SDK changes. This document includes that current working-tree behavior, not only the last committed version.

## 2. Current model in one paragraph

A monthly plan is **one paid `Booking` containing a reusable travel entitlement for a validity period**. It references an outbound master `Schedule` and, for a linked round-trip service, a separate return master `Schedule`. Each running day's actual bus operation is a `JourneyInstance`. The same booking and issued ticket identities are reused across eligible dates. Boarding is recorded separately by dated journey, direction and seat/ticket. The system does not create a new paid passenger booking for every monthly ride and does not maintain a purchased ride-credit balance for this plan.

## 3. Existing plan types and important terminology

| Concept | Current value | Meaning |
|---|---|---|
| Booking plan | `ONE_WAY` | One selected journey direction/occurrence |
| Booking plan | `RETURN` | Ordinary Up & Down booking covering the linked outbound and return journeys |
| Booking plan | `MONTHLY` | Reusable monthly entitlement on the selected recurring service |
| Schedule trip type | `ONE_WAY` | Service has no linked return schedule |
| Schedule trip type | `ROUND_TRIP` | Outbound and return master schedules are linked |
| Schedule direction | `OUTBOUND` / `RETURN` | Which direction this master service operates |
| Booking entitlement direction | `OUTBOUND` / `RETURN` / `BOTH` | Which linked directions the booking permits |

**`RETURN` as a booking plan means a two-way purchase. `RETURN` as a schedule direction means only the reverse leg. These values must not be confused when designing future packs or return-only booking.**

Although the booking schema can represent a return-direction entitlement, the current passenger discovery/layout/create-booking flow does not expose standalone purchases on the generated return service.

Source: `backend/constants/commutePlans.js`, `backend/constants/scheduleTrip.js`, `backend/models/Booking.js`.

## 4. Main data entities and links

```text
Route A → B
  └─ OUTBOUND master Schedule
       ├─ JourneyInstance: 2 July, bus/driver/time for that day
       ├─ JourneyInstance: 3 July, bus/driver/time for that day
       └─ ...eligible running days

Route B → A
  └─ RETURN master Schedule
       ├─ JourneyInstance: 2 July, independently assigned bus/driver/time
       ├─ JourneyInstance: 3 July, independently assigned bus/driver/time
       └─ ...eligible running days

Master schedules link to each other through pairedScheduleId.

One MONTHLY Booking
  ├─ scheduleId → outbound master
  ├─ returnScheduleId → return master, if included
  ├─ journeyInstanceId / returnJourneyInstanceId → original selected occurrences
  ├─ validFrom / validUntil / running-day snapshots
  ├─ seatNumbers[] → booked seats or open-seating ticket tokens
  ├─ booking PNR + per-seat PNR/QR identities
  └─ boardingLogs[] → date + direction + seat + dated journey
```

The original `journeyInstanceId` fields are not rewritten to a new day every morning. The backend resolves current monthly journey summaries separately and returns them as `journeyLegs`.

### Important stored fields

| Entity | Relevant fields | Purpose |
|---|---|---|
| `Route` | `commutePlansEnabled`, `commuteFaresByPair`, stops and reverse-route reference | Exact stop-pair plan fares and route structure |
| `Schedule` | `routeId`, `busId`, `driverId`, `isRecurring`, `recurringDays`, departure/arrival, `tripType`, `tripDirection`, `pairedScheduleId`, validity, visibility | Master operating template |
| `JourneyInstance` | `scheduleId`, `date`, `serviceDateKey`, `recurrenceDateKey`, actual assigned route/bus/driver, planned/actual times, status, duty fields, GPS | One dated operation |
| `Booking` | `planType`, directions, master/instance links, validity, running-day snapshots, seats, PNRs/QRs, payment/refund state, `boardingLogs`, fare/earning snapshots | Passenger's purchased entitlement |
| `Transaction` | Booking/payment linkage, amount, provider references and status | Payment record |
| `Refund` | Booking/transaction linkage, operation identity, amount, provider status/attempts | Refund processing record |

`pairedBookingId` exists in the schema, but the monthly purchase described here uses one booking with outbound/return schedule links. It does not require two separate monthly payments.

## 5. Admin setup: routes and fares

Current implementation:

1. Admin creates a route with an ordered stop chain and unique `stopKey` values.
2. Admin enables commute/office plans on the **route**.
3. For each supported boarding → drop pair, admin can configure `oneWay`, `returnTrip` and `monthly` amounts.
4. The backend looks up the exact selected pair. It does not calculate the monthly price by multiplying a daily price by 30, and does not sum intermediate stop fares for commute-plan pricing.
5. Missing, zero or unavailable fares are not treated as a free monthly plan. The corresponding plan/stop selection is unavailable.
6. Commute-plan booking requires both route commute configuration and a recurring schedule. Non-commute/non-recurring booking uses the normal one-way path.

`Schedule.commutePlansEnabled` and `Schedule.commuteFares` fields also exist, but the reviewed passenger create/layout logic derives commute availability from `route.commutePlansEnabled && schedule.isRecurring` and prices from the route's stop-pair matrix.

Example only, not production pricing:

```text
A → B:
  oneWay = ₹150
  returnTrip = ₹250
  monthly = ₹3,000

One monthly seat/ticket = ₹3,000 before any applicable offer.
Two monthly seats/tickets = ₹6,000 before any applicable offer.
```

There is one `monthly` fare per stop pair in this structure. There are not separate configurable monthly-one-way and monthly-round-trip product records on the same service. The service's linkage determines what its `MONTHLY` plan includes.

Sources: `frontend/src/pages/admin/routes/CommuteFareMatrix.jsx`, `backend/models/Route.js`, `backend/constants/commutePlans.js`.

## 6. Admin setup: linked outbound and return services

1. Admin creates the outbound schedule, assigns bus/driver/times, and selects recurring days.
2. If return service is enabled, the backend creates/uses a reverse route and creates a separate return schedule.
3. Both schedules reference each other through `pairedScheduleId`.
4. Return bus can differ from outbound bus; return driver and departure/arrival are configured separately.
5. The return departure must be after outbound arrival, and its initial departure date must be the same day or next day.
6. For next-day return, recurrence weekdays are shifted to the corresponding return day.
7. Reverse-route construction reverses the stop order and fare-pair direction. A later implementation must explicitly decide whether reverse fares should remain copied or become independently configured.
8. Each master generates its own daily `JourneyInstance` records. Driver assignment, duty acceptance, start/end status and GPS are therefore independent per direction and date.

Recurring instance generation normally provisions a forward window; the helper defaults to 14 days, recurring background sync requests 21 days, and a monthly purchase also requests instances across its purchased validity window. Existing dated records are reused rather than creating one duplicate record per passenger.

Sources: `backend/controllers/adminController.js` (`createSchedule`), `backend/constants/scheduleTrip.js`, `backend/utils/generateInstancesForSchedule.js`, `backend/utils/cronJobs.js`.

## 7. Passenger discovery and current return-only restriction

Current Home behavior:

- The selected date controls trips shown below the search form.
- Today/Tomorrow and selected points update the home listing; the Search buses action opens search results.
- The selected-date list excludes completed/cancelled trips and ordinarily sorts by departure time. An explicitly chosen low-fare sort is a separate option.
- Browsing and selecting points/seats are available in guest mode; purchasing requires a passenger account.

Current limitation:

- Generated schedules marked `tripDirection: RETURN` are excluded from the reviewed passenger discovery/search path.
- The layout endpoint rejects opening that generated return service for standalone booking.
- Create booking also rejects a standalone booking on that return schedule.
- A round-trip service can be advertised as two-sided, but that label does not mean two independently bookable passenger listing cards currently exist.
- The current supported purchase entry is the linked outbound service.

The requested behavior “show both directions as independent bookable cards, and sell return-only at one-way fare” is a future change, not a current capability of this passenger booking flow.

Sources: `PassengerApp/home/utils/homeTripDisplay.js`, `PassengerApp/home/hooks/useHomeTrips.js`, `backend/controllers/customerController.js` (`searchBuses`, `getScheduledTrips`, `getBusLayoutAndAvailability`, `createBooking`).

## 8. Passenger monthly purchase: current screen sequence

```text
Home / Search
  → choose dated trip
  → select one or more seats, or shuttle ticket quantity
  → press bottom Select
  → Choose your plan modal
  → choose One way / Two way / Monthly plan
  → Continue with this plan
  → select pickup and drop
  → review exact selected-plan fare
  → Confirm & Continue to Payment
  → guest: Login, then Payment
  → signed-in user: Payment
  → gateway checkout and server verification
  → confirmed booking / ticket
```

Important details:

- Selecting each individual seat does not immediately open the plan modal. The bottom Select button opens it after seat selection.
- The modal previews available plan types. Before stops are chosen it does not invent an exact fare.
- Monthly/two-way availability depends on commute configuration and linked-return availability where required.
- The points page has a Change plan action that reopens the modal while preserving selected points.
- The final fare recalculates from the chosen plan, exact stops and selected quantity.
- Payment is blocked for missing stops, no seats/tickets, an unavailable plan or an unavailable fare.
- Guest confirmation explicitly routes to Login with a payment return destination; the booking context retains the selection through that login transition.
- The payload preserves `journeyInstanceId` and selected trip date as well as master schedule ID, stops, seats/quantity and plan type.

Sources: `PassengerApp/booking/screens/SeatSelectionScreen.jsx`, `booking/components/CommutePlanModal.jsx`, `booking/components/stop-points/StopPointSelectionContent.jsx`, `booking/hooks/useStopPointSelection.js`, `booking/BookingContext.jsx`, `booking/utils/buildBookingPaymentPayload.js`.

## 9. Backend booking validation and authoritative pricing

The authenticated create-booking flow:

1. Resolves the selected master schedule and dated occurrence.
2. Checks service availability and applicable passenger/account requirements.
3. Normalizes and validates selected seats or shuttle ticket count.
4. Derives commute-plan availability from route and recurring schedule.
5. Validates `planType` against `ONE_WAY`, `RETURN`, `MONTHLY`.
6. Calculates the selected stop-pair price on the server; the client's submitted amount is not the fare authority.
7. Resolves the linked return occurrence for an ordinary two-way purchase, or for a monthly purchase on a linked round-trip service.
8. Rejects a required return selection when no matching active linked return exists.
9. Checks stop ordering and crossed/unavailable stops.
10. Checks relevant seat conflicts/capacity across the monthly period and included directions.
11. Applies a valid server-side offer, where supplied.
12. Creates payment/booking state and starts checkout.

Tax display currently comes from the passenger app's existing commute-tax helper. It presents the configured total as an amount split into displayed base/GST; the reviewed create-booking code charges the server fare after an accepted offer. A Cityflo comparison should not assume a new tax surcharge or a new daily-price calculation has already been implemented.

Sources: `backend/controllers/customerController.js` (`createBooking`), `backend/constants/commutePlans.js`, `PassengerApp/booking/utils/commuteTax.js`.

## 10. Monthly validity and running-day rules

### Start and expiry

- New monthly purchases call `getRollingMonthValidity`.
- The starting date is the **selected journey's departure date in India time**, not necessarily the payment date.
- `validFrom` is midnight at the start of that selected IST date.
- `validUntil` is one millisecond before the corresponding date in the next month. If that date does not exist, the anniversary date is clamped to the next month's last date before subtracting one millisecond.
- This is a rolling calendar-month calculation, not a fixed 30-day duration and not automatically the end of the purchase calendar month.

Verified examples:

| Selected first journey | `validFrom` in IST | `validUntil` in IST |
|---|---|---|
| 2 July 2026 | 2 July 2026, 00:00:00 | 1 August 2026, 23:59:59.999 |
| 31 January 2027 | 31 January 2027, 00:00:00 | 27 February 2027, 23:59:59.999 |

The second row records the existing helper's actual month-end behavior. Do not silently reinterpret it as “30 days” or change old customers' expiry dates during a packs migration.

The codebase still contains a calendar-month helper, but the new monthly create-booking path reviewed here uses the rolling helper. Existing stored `validFrom`/`validUntil` remain the entitlement's authority.

### Running days

- `runningDaysSnapshot` stores outbound recurring weekdays at purchase.
- `returnRunningDaysSnapshot` stores return recurring weekdays where available.
- Older records without a return-day snapshot fall back to the outbound snapshot.
- Eligibility is based on the dated journey's planned departure, including overnight service dates.
- Off days do not grant an additional ride or automatically extend expiry.
- Users do not currently select their own hybrid-work weekdays independently of the service schedule.
- No automatic monthly renewal, pause, carry-forward balance or missed-day extension is present in this monthly purchase flow.

Sources: `backend/constants/commutePlans.js`, `backend/controllers/customerController.js`, `backend/utils/bookingJourneyEligibility.js`.

## 11. What one-way versus round-trip monthly includes

| Selected service | Current monthly entitlement |
|---|---|
| One-sided recurring service with monthly fare | Outbound only, once per eligible service date per seat/ticket |
| Linked round-trip recurring service with matching return and monthly fare | Both linked directions, once per eligible service date/direction per seat/ticket |
| Required linked return unavailable | Two-sided monthly selection/create request is rejected |

On a linked round-trip schedule, `MONTHLY` automatically resolves and includes the return. There is no separate direction checkbox or distinct monthly-one-way product selector on that same service in the reviewed UI.

Buying multiple seats creates multiple ticket entries within the booking. “One monthly QR” should be understood as reusing each issued passenger/seat ticket identity, not forcing all passengers to share one physical QR. The backend also retains a whole-booking QR identity.

## 12. Monthly seat reservation and capacity

The system uses entitlement queries rather than creating daily passenger bookings:

1. Monthly booking generates/loads applicable dated instances for the validity window.
2. Booking checks consider overlapping paid monthly entitlements and existing ordinary bookings on those dates/directions.
3. Existing unexpired pending bookings participate in the hold/conflict logic where applicable.
4. Shuttle capacity checks count tickets against the assigned bus's capacity.
5. Seated bookings reuse the booking's selected seat identifiers. The booking has one `seatNumbers` list; there is no separate passenger-selected return-seat list or day-by-day seat-change interface.
6. Payment confirmation rechecks conflicting seated entitlements before confirming.
7. `Schedule.bookedSeats` is also synchronized, but date-sensitive layout/count logic uses booking/entitlement queries because a master seat list alone cannot describe monthly availability correctly.

An unused monthly day is still part of the purchased entitlement. There is no passenger “skip today and release my reserved ride back into the pack” ledger.

Current limitation: do not assume a seat number can always be translated automatically between different outbound/return buses or different daily seat layouts. Admin assignment validation checks capacity and booked-seat compatibility; a future pack/day-specific reservation model must also define seat fallback and purchase-time compatibility explicitly.

The existence of these guards is not a claim that every possible simultaneous multi-bus purchase has been load-tested in production.

Sources: `backend/utils/bookingEntitlementScope.js`, `backend/controllers/customerController.js`, `backend/utils/completeBookingPayment.js`, `backend/utils/journeyAssignment.js`.

## 13. Payment, pending holds and ticket issuance

### PhonePe path used by the passenger app

1. Passenger app sends the authenticated create-booking request.
2. Backend creates a Pending booking and Pending transaction with a configured `lockedUntil` payment hold.
3. Backend creates a PhonePe hosted or native-SDK checkout session according to the checkout mode.
4. App opens checkout and asks the backend to verify the result. Gateway-side verification/callback processing is authoritative for payment success.
5. Successful completion sets payment Completed, booking Confirmed, records amount paid, clears the hold and issues QR/seat PNR identities.
6. Repeated successful confirmation of an already-paid confirmed monthly booking does not create another purchase or refresh its QR just because the original dated journey has ended.
7. If payment is captured but confirmation detects an unavailable trip or conflicting seats, the failure/compensation flow cancels the entitlement and requests the applicable refund rather than treating it as a usable ticket.
8. Gateway initialization failure marks the booking/payment attempt failed/cancelled and removes its hold.

The backend also has a wallet booking path: when enabled and explicitly used, it deducts wallet balance and creates a confirmed booking within its transaction flow. The reviewed mobile payload defaults to PhonePe; backend wallet support does not mean every screen automatically offers it.

Monthly payment is collected once for the configured plan amount × ticket count, less any valid offer. Boarding and daily trip completion do not charge the monthly user again.

`presentPassengerBooking` hides usable ticket QR/seat ticket identities until payment and booking status permit issuance, and presents expired monthly tickets as expired.

Sources: `PassengerApp/booking/hooks/useBusTicketPayment.js`, `booking/utils/buildBookingPaymentPayload.js`, `backend/controllers/customerController.js`, `backend/utils/completeBookingPayment.js`, `backend/utils/passengerBookingPresenter.js`.

## 14. Passenger My Bookings and ticket UI

Current implementation:

- My Bookings renders one main `BookingCard` per booking.
- A monthly booking has a monthly badge and expiry information.
- Outbound/return summaries can appear as separate leg sections inside that booking card/details.
- Active monthly bookings remain accessible after a day/outbound ride has finished; expiry moves them to the past category.
- Opening the booking loads the same PNR ticket screen.
- The ticket screen has Live Map and Ticket QR views.
- Ticket QR view renders each issued seat/ticket QR, with the existing common ticket styling.
- Backend-selected `journeyLegs` provide the current/next dated outbound/return bus, driver, times and status.
- My Bookings refreshes on focus/manual refresh. The shared journey-update hook also refreshes on relevant status/start notifications, reconnect/resume and an IST service-day change check.

Current limitations:

- There is no fully separate monthly-pass home/dashboard with a ride-credit balance.
- There are not two independent top-level My Bookings items/payment records for the same monthly purchase.
- Monthly styling is currently badge/details based; a completely distinct monthly QR/pass-card design is still a requested enhancement.
- There is no passenger date picker in the reviewed ticket screen to choose any day of the pass.
- The original booking instance is still used by some generic ticket details, such as the original selected scheduled start. Current-leg metadata is supplied separately, so a future UI must deliberately use the correct source in every section.

Sources: `PassengerApp/bookings/screens/MyBookingsScreen.jsx`, `screens/TicketScreen.jsx`, `components/BookingCard.jsx`, `components/CommutePlanDetails.jsx`, `components/BookingJourneyLegs.jsx`, `components/TicketQrPanel.jsx`, `hooks/useJourneyUpdates.js`, `utils/bookingCategories.js`.

## 15. How the backend chooses today's/current monthly journeys

`attachPassengerJourneySummaries` batches monthly schedule IDs from the returned bookings, queries a bounded instance window, and constructs `journeyLegs`.

Current lookup window: from the start of today minus 2 days, up to the start of today plus 16 days. It is a current/nearby summary, not the full pass calendar.

Selection broadly prioritizes:

1. A linked pair with a live/ongoing leg.
2. Today's upcoming return leg.
3. Today's outbound occurrence.
4. A future eligible pair.

The resolver applies entitlement validity, running days and directions. Pairing uses recurrence identity and the configured outbound/return date offset, so changing one day's actual time should not arbitrarily attach it to a different return occurrence.

Each leg includes its dated journey ID where found and the actual instance's bus/driver/route assignment. The response's schedule display objects are also enriched with the selected assignment; this is response construction, not a rewrite of the master schedule.

If there is no eligible dated instance, the monthly summary does not pretend that the purchase-day instance is today's ride. Tracking action code can still fall back to a schedule ID, whose tracking endpoint has its own current-day resolution described below.

This selection is automatic; it is not a user-selected historical date lookup.

Sources: `backend/utils/passengerJourneySummary.js`, `backend/utils/pairedJourney.js`, `PassengerApp/bookings/utils/journeyLegs.js`, `bookings/components/TrackingActions.jsx`.

## 16. Reusable QR and daily boarding rules

The driver selects a dated journey, then scans a booking QR, seat QR or supported PNR identity.

Backend validation checks:

1. The requesting driver has access to that journey.
2. The ticket belongs to the selected schedule/direction and, for ordinary bookings, the selected dated occurrence.
3. Payment is Completed and booking is Confirmed/Boarded with an active seat/ticket.
4. The journey is not cancelled/completed for a new online scan and is an eligible service date. Ongoing overnight journeys retain their dated-occurrence identity.
5. For monthly: that journey's planned departure lies inside `validFrom`/`validUntil`.
6. The corresponding outbound/return running-day snapshot allows that service day.
7. The booking includes that direction and it has not been cancelled.
8. The relevant seat/ticket has not already been consumed for the same monthly day and direction, or the same dated occurrence.

An accepted scan appends a `boardingLogs` entry containing date, direction, journey instance, schedule, seat/PNR, scan time and driver.

The duplicate check is enforced again inside an atomic MongoDB `findOneAndUpdate`. It is not based only on the driver app disabling a scan button.

Example for one seat on a two-sided monthly pass:

| Attempt | Result |
|---|---|
| 2 July outbound, first scan | Allowed |
| 2 July outbound, repeat scan | Rejected |
| 2 July return, first scan | Allowed |
| 2 July return, repeat scan | Rejected |
| Next eligible running day's outbound | Allowed with the same issued QR |
| Off day, unrelated bus service, cancelled direction or out-of-validity journey | Rejected |

A per-seat QR consumes that seat. A whole-booking scan consumes the booking's applicable active seats together, and later individual scans cannot bypass the group scan.

Monthly scans do **not** globally expire the whole monthly ticket after the first ride. Ordinary `RETURN` bookings follow a different completion rule: after their permitted directions/seats are consumed, the ordinary ticket can become fully boarded/expired.

Daily allowance follows the journey's service date; it is not a rolling 24-hour counter from the previous scan. Future pack design must specify whether consumption happens on reservation, boarding or no-show; the current monthly model records boarding without a remaining-credits balance.

Sources: `backend/controllers/driverController.js` (`scanQRCode`, `getMonthlyPassError`, `hasBoardingLog`), `backend/utils/ticketBoarding.js`, `backend/utils/bookingJourneyEligibility.js`.

## 17. Driver offline scanning

1. Driver downloads a manifest for the specific dated journey while online.
2. Manifest contains ticket identities, monthly validity, directions, running-day snapshots, existing boarding logs and dated journey status/identity.
3. If a scan fails due to connectivity and a manifest is available, the driver app validates it locally against that manifest.
4. Local checks include service date, journey availability, validity, running days, cancelled seats/directions and duplicate use.
5. Accepted offline scans update the local manifest and enter an offline-sync queue.
6. On sync, backend validation and the atomic boarding claim remain authoritative.

Old manifests without sufficient dated-journey context require an online refresh. Offline acceptance is provisional: two disconnected devices cannot see each other's new local scans until synchronization, so local success alone must not be described as globally conflict-free.

Sources: `quickshuttle-driver-app/journey/screens/TicketScannerScreen.jsx`, `journey/utils/offlineTicketManifest.js`, `backend/controllers/driverController.js`.

## 18. Driver duties, journeys and passenger lists

Current implementation:

- Driver journey cards distinguish outbound and return for linked round-trip schedules.
- Each dated direction has its own actual assigned driver, bus, departure, duty state and journey state.
- Accepting outbound duty does not automatically accept the return duty.
- Ending outbound does not complete the return instance.
- Driver manifests count only bookings entitled to that dated direction, including monthly passes.
- Return manifests swap the booking's original pickup/drop: original drop becomes return pickup and original pickup becomes return drop.
- Boarded/waiting counts for reusable monthly tickets are computed for the current date/direction from boarding logs, not from a permanently boarded global flag.

Current duty engine configuration:

| Event | Timing relative to that direction's departure |
|---|---|
| First duty alert | T−30 minutes |
| Second alert if unaccepted | T−28 minutes |
| Third alert if unaccepted | T−26 minutes |
| Acceptance window | Starts T−30, ends T−15 minutes |
| Escalation after third unanswered alert | After the configured 20-second escalation delay |
| Unaccepted scheduled instance | Auto-cancel at T−15 minutes |

An offline driver can trigger escalation at the first alert. Escalation delivery depends on the configured channel/provider. Duty processing currently runs on a one-second interval; recurring sync runs every five minutes.

The actual T−15 condition checks that duty is not accepted. A nearby “never started” comment in the code should not be used to reinterpret the condition as requiring cancellation of an already-accepted duty at that moment. Start/end actions have their own server-side checks, and stale scheduled instances have a separate cleanup path.

Monthly passengers do not create separate driver duties for each passenger. All eligible passengers for the same dated direction share that operational journey.

Sources: `quickshuttle-driver-app/journey/components/JourneyCard.jsx`, `JourneyDutyAcceptance.jsx`, `duty/DutyContext.jsx`, `backend/utils/cronJobs.js`, `dutyAlertWindow.js`, `acceptJourneyDuty.js`, `journeyPassengers.js`, `backend/controllers/driverController.js`.

## 19. Driver earnings: existing agreed business rule

The current implementation follows the owner's explicit instruction:

> Credit the full monthly booking amount to the driver assigned when the booking is made; recognize it once on the payment day.

Implementation details:

- `earningDriverId` snapshots the selected outbound instance's driver, falling back to the schedule driver.
- `earningRecognizedAt` is set when payment completes, or when the wallet purchase is confirmed.
- Earnings are grouped using the payment/recognition day in India time, with a transaction/booking timestamp fallback for legacy records.
- The whole paid booking amount is attributed once; it is not divided by running days, number of scans, or completed journeys.
- The return driver's daily operation does not automatically receive a share of the same monthly payment.
- Changing tomorrow's driver does not move an already-attributed monthly payment to the new driver.
- Processed refunds reduce that original booking's attributed earnings; pending/failed refund requests are not treated as completed refunds.
- Ending a journey does not add the monthly amount again.
- Legacy attribution is frozen where relevant before reassignment.

This is an earnings attribution/reporting rule in the reviewed implementation. It must not be represented as proof of an external bank payout to that driver.

If future packs introduce daily revenue allocation or return-driver revenue sharing, that is a deliberate business-rule change requiring explicit approval, not a side effect of splitting cards.

Sources: `backend/controllers/customerController.js` (`bookingPlanFields`), `backend/utils/completeBookingPayment.js`, `backend/utils/driverEarnings.js`.

## 20. Admin daily changes and effects on monthly users

Admin can edit a selected dated journey's route, bus, driver, date, departure/arrival and status through the daily-trip editor. The return service has its own dated instances and can therefore be edited separately.

Current safeguards include:

- `assignmentOverrides` remembers day-specific route/bus/driver changes.
- `hasCustomScheduleTime` preserves day-specific timing against normal template regeneration.
- Recurrence identity is retained for pairing even when actual service timing changes.
- Ongoing assignment changes are rejected by the reviewed instance-edit path.
- Bus changes are checked against passenger capacity and compatible booked seats.
- Route changes are checked for existing passengers' pickup/drop stops.
- Driver/departure changes on a scheduled instance can reset its duty-alert state unless an explicit applicable duty override is supplied.
- Existing accepted/operational/customized instances are not blindly replaced by ordinary master regeneration.
- Removing recurring days while active paid monthly passes cover the service is blocked by the reviewed master-update path.
- Disabling a linked return is blocked when that return service already has booking records.

Passenger/driver journey responses prefer the day's actual assignment where available. The monthly booking and QR remain the same; the dated operation's assignment changes.

There is no passenger self-service screen to independently reschedule one monthly day to a different bus/time/route while leaving all other pass days untouched. Admin daily operations support is not the same feature as passenger Flexi Pass ride modification.

Sources: `frontend/src/pages/admin/schedules/ScheduleDailyTripEditor.jsx`, `ScheduleReturnTripFields.jsx`, `schedules/useSchedules.js`, `backend/controllers/adminController.js`, `backend/utils/journeyAssignment.js`, `generateInstancesForSchedule.js`.

## 21. Live tracking: what monthly and two-way tickets do now

### Selecting a tracking target

- Tracking actions require a paid confirmed/boarded booking that is not monthly-expired.
- When `journeyLegs` is supplied, actions prefer its dated journey IDs and offer outbound/return choices.
- Monthly fallback can use the master schedule ID.
- If the backend receives an exact journey-instance ID, it loads that occurrence.
- If it receives a recurring master schedule ID, it first resolves an ongoing occurrence, otherwise a scheduled occurrence for today in IST.
- The endpoint does not currently accept a user-selected historical-date parameter to resolve an arbitrary pass day.
- The backend checks the passenger owns an entitled booking for the requested schedule, date and direction. Knowing a bus/journey ID alone does not grant tracking access.

### Map updates

- Driver app attaches tracking to its active journey ID and its foreground/background permission/session lifecycle.
- Passenger tracking initially fetches journey/GPS and separately fetches route metadata, so a slower route response need not block the first usable GPS.
- Socket updates provide live location/status; a five-second foreground polling fallback and an explicit Locate driver action refresh the position.
- Polling pauses in the background and resumes on return.
- Switching directions clears the old location and discards stale in-flight responses/listeners.
- Each direction's own GPS can be tracked; outbound completion does not make the linked return journey inherently untrackable.
- No valid driver fix means “Waiting for driver GPS”; a future journey should not display invented current coordinates.

Current limitations:

- There is no passenger date-selection UI for arbitrary monthly days.
- Automatic summary selection can point to the next eligible pair when there is no appropriate current ride; a future ride legitimately has no live fix.
- A historical full route replay is unavailable because there is no stored breadcrumb trail in this GPS flow.
- Current runtime behavior still depends on correct driver permissions, an active journey, device connectivity and the deployed server configuration.

Sources: `PassengerApp/bookings/components/TrackingActions.jsx`, `TicketLiveTracker.jsx`, `hooks/useTicketLiveTracking.js`, `backend/controllers/customerController.js` (`loadTrackingJourneyContext`, `trackJourney`, `getTripRouteData`), `backend/utils/passengerTrackingAccess.js`, `quickshuttle-driver-app/journey/hooks/useDriverLiveTracking.js`.

## 22. GPS storage, dates and database growth

The driver phone supplies the bus position. The reviewed flow stores:

| Storage | Content |
|---|---|
| MongoDB `journeyinstances` | Latest verified `current_location`, capture/update timestamp, accuracy and source for that particular dated journey |
| MongoDB `schedules` | Latest mirrored fix plus `last_location_journey_id` identifying which instance produced it |
| Backend process memory | Short-lived latest-fix snapshots to serve fresh location updates |

Relevant fields are `current_location.lat/lng`, `last_location_updated_at`, `last_location_accuracy`, `last_location_source`, and the schedule mirror's `last_location_journey_id`.

New GPS fixes replace the previous coordinates in that record. They do not append a new historical point row for every update. An atomic capture-time guard prevents an older update replacing a newer saved fix. The passenger response prefers the exact dated instance and only accepts the schedule mirror for that instance when identities match.

The current live indicator requires a verified `driver_gps` fix, acceptable accuracy (up to 100 metres) and a capture timestamp within the 30-second freshness window. Old verified coordinates can be shown as last-known rather than falsely marked live.

Storage grows with dated journey records and booking boarding logs, not with a full GPS point history. A monthly two-way seat can generate roughly two successful boarding-log entries per operating day; actual count depends on use, running days and whether scans were per-seat or grouped. GPS update frequency still creates write load even though it does not create an unbounded location array.

There is no complete historical location trail in this implementation. A past dated journey can retain its last saved fix if it sent one, but showing a full past-day driven route would require a new history/retention design. An arbitrary-date ticket UI/API is also still needed to expose such selected-day information cleanly.

Stop progress is a separate concern: the reviewed passenger progress helper uses live schedule progress for an ongoing recurring instance and clears crossed-stop progress for non-ongoing recurring instances. A retained historical GPS point does not imply a retained historical stop-by-stop timeline.

Sources: `backend/models/JourneyInstance.js`, `backend/models/Schedule.js`, `backend/utils/journeyLocation.js`, `backend/controllers/customerController.js` (`getPassengerJourneyProgress`).

## 23. Cancellation and refunds: three different cases

### A. Passenger cancels a booking or selected seats

- The current cancellation request identifies `bookingId` and optionally `seatsToCancel`.
- The reviewed passenger path permits Pending/Confirmed booking states, checks the schedule's cancellation setting and requires at least 24 hours before the booked scheduled start for paid passenger cancellation/refund.
- That start is resolved from the booking's original selected journey occurrence where present.
- An eligible cancellation concerns the selected booking seats/tickets, not “only next Tuesday's monthly ride”.
- There is no monthly per-day skip/cancel feature that returns one ride credit or calculates a daily prorated wallet credit.
- Consequently, after a monthly plan has started, the original-start cutoff does not become a fresh cancellation window every morning.

### B. Operator cancels one monthly occurrence

- The monthly cancellation-notification path finds entitled monthly passengers for the cancelled dated direction.
- It notifies them that this occurrence was cancelled and their pass remains valid for other available journeys.
- Monthly bookings are excluded from the ordinary trip-cancellation automatic refund loop.
- This path does not cancel/refund the entire monthly purchase and does not automatically add a daily refund, a replacement ride credit or an expiry extension.
- Cancelling every remaining service is not addressed by a separate monthly compensation product in this path; that policy must be defined before introducing flexible packs.

### C. Operator cancels one side of an ordinary `RETURN` booking

- This is not the monthly rule.
- The system tracks the cancelled leg and ordinarily allows a 24-hour operational hold for restart/reschedule before the deferred refund path processes it.
- Historical `fareSnapshot` values are used rather than current edited route prices.
- For an undiscounted ₹250 Up & Down booking whose retained outbound one-way fare is ₹150, cancelling return means a ₹100 refund.
- It is not automatically 50%.
- Missing historical fare snapshots require manual review instead of a guessed refund.
- The surviving direction/QR remains valid subject to its entitlement.

### Gateway versus application refund state

Refund records track request, processing, completed and failure outcomes. Creating a refund request or showing Processing is not proof that money reached the passenger. Admin `PaymentManagement.jsx` displays the gateway-backed refund information and supports the existing refund workflow. Provider authorization/configuration can still cause failure; adding monthly packs does not itself resolve provider access issues.

Sources: `backend/controllers/customerController.js` (`cancelTicket`), `backend/constants/refundPolicy.js`, `backend/utils/refundEligibility.js`, `tripCancellationRefunds.js`, `directionRefund.js`, `refundService.js`, `frontend/src/pages/admin/PaymentManagement.jsx`.

## 24. Notifications and refresh behavior

Relevant existing flows include booking/payment confirmation, driver trip assignment, per-instance duty alerts, trip-start/status updates, pickup approach/arrival alerts, cancellation and refund notifications.

For linked travel, direction-aware passenger selection and pickup handling matter: return pickup is the original outbound drop. Dated direction identities are used for applicable notification deduplication so an outbound alert should not consume the return's alert allowance.

Passenger screens listen for relevant journey status/start notifications, reconnect and resume events. The shared refresh hook also checks for an IST date change every minute while focused so current monthly summaries can roll to another service day.

These are implemented delivery/refresh paths. Successful OS push, SMS/email or escalation calls on a deployed device still depend on configured provider credentials, tokens, permissions and connectivity. No production delivery was exercised for this document.

Sources: `backend/utils/notifyJourneyStarted.js`, `passengerTripAlertService.js`, `bookingPaymentSuccessSideEffects.js`, `cronJobs.js`, `tripCancellationRefunds.js`, `PassengerApp/bookings/hooks/useJourneyUpdates.js`.

## 25. Monthly end-to-end example

Assume admin configures:

```text
Outbound: A → B, 08:00, Driver A, Bus A
Return:   B → A, 18:00, Driver B, Bus B
Running days: Monday–Saturday
Monthly OD fare: ₹3,000 for one seat
Selected first journey: 2 July 2026
```

Expected current flow:

1. Passenger chooses that dated outbound service and a seat/ticket quantity.
2. Presses Select, chooses Monthly, selects A/B pickup/drop and pays the server-computed amount.
3. Backend creates one monthly Booking, links both master schedules and selected original instances, stores running-day/fare/earning snapshots, and sets validity to 2 July–1 August inclusive in IST.
4. Payment confirmation issues booking/seat identities. The full paid amount is attributed once to the booking-time outbound driver on payment day.
5. On 2 July outbound, Driver A accepts that journey's duty and scans the ticket. Another outbound scan for the same seat/service day is rejected.
6. On 2 July return, Driver B separately accepts return duty. The same seat's issued QR works for return; the reverse pickup/drop is used.
7. On the next eligible running day, the same QR works again, once per permitted direction.
8. On a non-running Sunday, the pass does not gain an extra usable service or automatic expiry extension.
9. If admin changes 10 July return's bus/driver/time through that return instance, only that operation's assignment/time changes. The monthly booking identity and original earnings attribution remain.
10. If admin cancels that return occurrence, affected monthly passengers are notified; the rest of the pass remains usable. No automatic daily monthly refund is created by this cancellation path.
11. My Bookings continues to show the monthly booking with its badge/expiry and current/next journey-leg summaries. Tracking can switch between included outbound/return targets.
12. After the stored validity ends, monthly eligibility rejects further journeys and the passenger presentation treats the pass as expired.

This example assumes both buses are compatible with the booking, all required dated services exist and payment/driver operations succeed. It is an explanation of the implemented rules, not a real booking transaction.

## 26. Current gaps to use in a Cityflo comparison

| Capability | Current QuickShuttle state |
|---|---|
| Rolling monthly pass | Implemented |
| Same issued QR across permitted monthly days/directions | Implemented |
| Duplicate boarding guard by day/direction/seat | Implemented, including an atomic backend claim |
| Linked outbound/return operational journeys and independent driver duties | Implemented |
| Date-specific admin driver/bus/time overrides | Implemented with assignment safeguards |
| Monthly badge, expiry and outbound/return sections | Implemented |
| Separate bookable outbound and generated-return discovery cards | Not implemented in the reviewed passenger flow |
| Return-only purchase on the generated linked return service | Explicitly rejected in current layout/create paths |
| A distinct monthly QR/pass-card design | Only existing common ticket UI plus monthly badge/details; requested redesign pending |
| Passenger chooses a monthly date and sees that day's assignment/location | No date-selection UI/arbitrary-date resolver flow yet |
| Full historical GPS route playback | No GPS trail storage in this flow |
| 5/10/15/40-ride products | No such pack entitlement/credit ledger in this monthly implementation |
| Weekly pass product | No dedicated plan type in the reviewed flow |
| User-selectable hybrid-work weekdays | Not present; uses service running-day snapshots |
| Per-day passenger seat/time/stop modification | Not present for monthly entitlements |
| Skip a monthly day and restore a ride credit | Not present |
| Monthly daily cancellation refund/proration | No dedicated policy/ledger implemented |
| Unused ride carry-forward / pass pause / auto-renewal | Not present in this monthly flow |
| Separate monthly-one-way and monthly-round-trip products on one linked service | Not separately modelled; current service linkage determines monthly direction |
| Monthly revenue divided per completed ride or split between drivers | Not present; current approved attribution is full amount once to booking-time driver |

Do not infer Cityflo's private database, QR implementation, driver payout model or exact production architecture from its passenger UI. A comparison should use current official public policies or supplied app observations for Cityflo and this source-verified description for QuickShuttle.

## 27. Previously requested enhancements: not all implemented yet

The owner has requested the following future experience:

1. Show outbound and return as clearly separate passenger bus cards while keeping them connected.
2. Let a passenger buy only the generated return leg at that direction's one-way fare.
3. Let a purchase initiated from the return card include both directions using deliberate future-journey pairing and the configured two-way fare.
4. Make monthly tickets visually distinct, preserving the reusable QR and existing paid users.
5. Show today's actual assigned outbound/return bus/driver, with an explicit date selector for the pass.
6. Track each direction independently even after the other direction completes.
7. Add additional ride-pack products after defining booking, consumption, expiry, cancellation and pricing rules.

Some foundations, such as independent driver journeys, monthly QR validation, assignment overrides and two tracking targets, already exist. The gaps in section 26 must not be assumed complete merely because these enhancements were discussed earlier.

## 28. Business decisions required before implementing new packs

These are questions for the next design, not current implemented behavior:

1. Product catalogue: weekly, monthly, a fixed number of rides, or a mix?
2. Is each pack route-specific, stop-pair-specific, direction-specific or usable across eligible routes?
3. Is a return trip two credits, one round-trip unit, or a separate fare product?
4. Does a pack auto-reserve selected days/seats, or require daily reservation against capacity?
5. Are credits consumed when reserving, boarding, departure/no-show, or through an explicit settlement step?
6. How are pending reservations, payment holds and repeated requests prevented from consuming credits twice?
7. What happens if a user cancels, skips, changes timing or misses a ride?
8. Are changes free, fare-difference based, limited by cutoff, or limited in count?
9. Does unused credit expire, carry forward or extend for operator cancellations/holidays?
10. How are seats handled when buses/layouts differ between days or directions?
11. How does a grouped/multiple-seat purchase consume credits and present QR identities?
12. How should an existing monthly user be migrated without losing paid validity, seats, original PNR/QR, refunds or earnings attribution?
13. Should the current full-payment driver earning rule remain? If it changes, what exact approved allocation rule replaces it?
14. What information is available for a past date: scheduled trip, actual assignment, last GPS fix, or a newly implemented historical trail?

Prices, route availability and existing Cityflo pack names/terms should be verified at comparison time. Do not reuse a historical promotional offer as a universal current policy.

## 29. Copy-ready prompt for another AI

Copy this document together with the following prompt:

```text
I own QuickShuttle, consisting of a Passenger mobile app, Driver mobile app,
a shared Node.js/MongoDB backend and an admin web frontend.

Read the attached MONTHLY_PLAN_CURRENT_FLOW.md as the verified description of
my CURRENT implementation. Keep its implemented behavior, limitations and
requested future behavior separate.

I want to compare it with Cityflo's current publicly documented Flexi Pass
and ride-pack products, then prepare a precise implementation prompt for my
developer/AI coding agent. Verify Cityflo's current official policies and cite
their URLs. Clearly identify observations, assumptions and unavailable details.
Do not invent Cityflo's private QR, backend or driver-payment architecture.

Deliver:
1. A capability/rule comparison: QuickShuttle current vs verified Cityflo vs
   proposed QuickShuttle behavior.
2. A small proposed catalogue of monthly/weekly/ride packs, with explicit
   validity, directions, ride counts, reservations, daily limits and price rules.
3. Exact purchase → reservation → boarding → cancellation/refund → expiry flows.
4. A migration plan preserving all existing paid monthly bookings, stored
   validity, tickets/QRs, seat entitlements, payment/refund records and earnings.
5. Separate required changes for Passenger App, Driver App, backend and admin.
6. A staged implementation order, affected modules, API/data-model contracts,
   meaningful regression tests and acceptance criteria.
7. A copy-ready development prompt that identifies exact agreed changes and
   unresolved business questions. Do not silently decide unresolved policies.

Existing owner-approved rules to preserve unless I explicitly change them:
- A monthly ticket identity works across eligible service days, once per
  direction per seat/ticket; outbound and return are linked but operationally
  separate.
- The full monthly payment belongs once to the booking-time assigned driver
  on payment day. Do not introduce per-ride allocation as an incidental change.
- For an ordinary ₹250 Up & Down booking retaining a ₹150 outbound one-way
  fare, operator cancellation of return refunds ₹100, not automatically 50%.
  This example is not a newly defined monthly daily-refund policy.
- Preserve existing users and unrelated functionality. Do not reset old pass
  dates or regenerate their original QR/PNR as a migration shortcut.
- Treat QuickShuttle passenger/driver clients as mobile apps with both Android
  and iOS behavior accounted for.

Prepare the design and implementation prompt first. Do not write application
code until the business choices and scope are explicit.
```

## 30. Source map for a developer/AI coding agent

Paths below are relative to the named repositories. The document is stored in `QuickShuttle/docs`.

### Backend

| Area | Files / main entry points |
|---|---|
| Plan types, OD fares, validity | `QuickShuttle/backend/constants/commutePlans.js` |
| Linked direction/reverse route setup | `backend/constants/scheduleTrip.js`, `backend/utils/pairedJourney.js` |
| Stored data | `backend/models/Route.js`, `Schedule.js`, `JourneyInstance.js`, `Booking.js`, `Transaction.js`, `Refund.js` |
| Passenger discovery/layout/create/payment/bookings/ticket/tracking | `backend/controllers/customerController.js` |
| Passenger endpoints | `backend/routes/customerRoutes.js`; mounted as `/api/app` |
| Payment confirmation | `backend/utils/completeBookingPayment.js`, `paymentVerification.js`, `bookingPaymentSuccessSideEffects.js` |
| Passenger-safe ticket presentation | `backend/utils/passengerBookingPresenter.js` |
| Monthly/ordinary entitlement queries | `backend/utils/bookingEntitlementScope.js`, `bookingJourneyEligibility.js` |
| Booking-time trip availability | `backend/utils/bookingTripAvailability.js` |
| Current monthly pair and assignments | `backend/utils/passengerJourneySummary.js` |
| Driver passenger selection | `backend/utils/journeyPassengers.js` |
| Driver journeys, manifest, scanning, start/end, GPS API | `backend/controllers/driverController.js`, `backend/routes/driverRoutes.js` |
| Atomic reusable scan claim | `backend/utils/ticketBoarding.js` |
| QR/PNR generation | `backend/utils/ticketHelpers.js` |
| Earnings attribution/reporting | `backend/utils/driverEarnings.js` |
| Admin schedules/instances/bookings/refunds | `backend/controllers/adminController.js`, `backend/routes/adminRoutes.js` |
| Assignment compatibility | `backend/utils/journeyAssignment.js` |
| Dated instance generation | `backend/utils/generateInstancesForSchedule.js`, `serviceDate.js` |
| Duty alerts and acceptance | `backend/utils/cronJobs.js`, `dutyAlertWindow.js`, `acceptJourneyDuty.js` |
| GPS persistence/freshness | `backend/utils/journeyLocation.js` |
| Passenger tracking authorization | `backend/utils/passengerTrackingAccess.js` |
| Operator cancellation and ordinary direction refund | `backend/utils/tripCancellationRefunds.js`, `directionRefund.js` |
| Refund execution and passenger cutoff | `backend/utils/refundService.js`, `refundEligibility.js`, `backend/constants/refundPolicy.js` |
| Trip-start/pickup notifications | `backend/utils/notifyJourneyStarted.js`, `passengerTripAlertService.js` |

### Passenger App

| Area | Files |
|---|---|
| Home date/point listing | `PassengerApp/home/screens/HomeScreen.jsx`, `home/hooks/useHomeTrips.js`, `home/utils/homeTripDisplay.js` |
| Discovery trip card | `home/components/TripCard.jsx` |
| Booking state | `booking/BookingContext.jsx` |
| Seat/quantity selection | `booking/screens/SeatSelectionScreen.jsx` |
| Plan modal / availability | `booking/components/CommutePlanModal.jsx`, `booking/utils/planSelection.js` |
| Stop selection and guest redirect | `booking/components/stop-points/StopPointSelectionContent.jsx`, `booking/hooks/useStopPointSelection.js` |
| Plan pricing/payload | `constants/commutePlans.js`, `booking/utils/commutePlanPricing.js`, `buildBookingPaymentPayload.js`, `commuteTax.js` |
| Checkout | `booking/screens/PaymentScreen.jsx`, `booking/hooks/useBusTicketPayment.js` |
| My Bookings / pass display | `bookings/screens/MyBookingsScreen.jsx`, `bookings/components/BookingCard.jsx`, `CommutePlanDetails.jsx`, `BookingJourneyLegs.jsx` |
| Ticket and QR | `bookings/screens/TicketScreen.jsx`, `bookings/components/TicketQrPanel.jsx`, `TicketJourneyTabs.jsx` |
| Tracking selection/map | `bookings/components/TrackingActions.jsx`, `TicketLiveTracker.jsx`, `bookings/hooks/useTicketLiveTracking.js` |
| Day/status refresh | `bookings/hooks/useJourneyUpdates.js` |
| Booking classification/leg fallback | `bookings/utils/bookingCategories.js`, `journeyLegs.js`, `ticketEligibility.js` |
| Cancellation UI | `bookings/components/CancelSheet.jsx`, `constants/refundPolicy.js` |
| Central API wrappers | `services/api.js` |

### Driver App

Paths relative to `DriverQuickShuttle/quickshuttle-driver-app`:

| Area | Files |
|---|---|
| Dashboard and independent journey cards | `dashboard/screens/DashboardScreen.jsx`, `journey/components/JourneyCard.jsx` |
| Journey state/lifecycle | `journey/JourneyContext.jsx`, `hooks/useJourneyManager.js` |
| Duty UI/state | `duty/DutyContext.jsx`, `journey/components/JourneyDutyAcceptance.jsx` |
| Journey details and operations | `journey/screens/JourneyDetailsScreen.jsx`, `ActiveJourneyScreen.jsx`, `JourneyServiceScreen.jsx` |
| QR and offline consumption | `journey/screens/TicketScannerScreen.jsx`, `journey/utils/offlineTicketManifest.js` |
| Driver GPS/session | `journey/hooks/useDriverLiveTracking.js`, `hooks/useLiveLocation.js`, `services/backgroundLocationSession.js`, `services/locationService.js` |
| Earnings screen | `earnings/screens/EarningsScreen.jsx` |

### Admin frontend

Paths relative to `QuickShuttle/frontend/src/pages/admin`:

| Area | Files |
|---|---|
| OD fare configuration | `routes/CommuteFareMatrix.jsx`, `routes/CommuteZoneFareAutofill.jsx` |
| Schedule page and orchestration | `Schedules.jsx`, `schedules/useSchedules.js` |
| Return service fields | `ScheduleReturnTripFields.jsx` |
| Daily overrides | `schedules/ScheduleDailyTripEditor.jsx`, `schedules/ScheduleEditDialog.jsx` |
| Booking records/details | `Bookings.jsx`, `bookings/BookingDetailsDialog.jsx` |
| Payment/refund operations | `PaymentManagement.jsx` |

## 31. Relevant API routes

| Actor | Method and path | Purpose |
|---|---|---|
| Passenger/guest | `GET /api/app/search` | Search services |
| Passenger/guest | `GET /api/app/scheduled-trips`, `GET /api/app/routes` | Home/date discovery and available routes |
| Passenger/guest | `GET /api/app/layout/:id` | Dated layout, availability, plan metadata and monthly preview |
| Passenger | `POST /api/app/book-ticket` | Create plan booking/payment session |
| Passenger | `POST /api/app/verify-payment` | Verify/complete booking payment |
| Passenger | `GET /api/app/my-bookings` | Owned bookings with monthly journey summaries |
| Passenger | `GET /api/app/ticket/:pnr` or `/api/app/tickets/:pnr` | Owned ticket details |
| Passenger | `GET /api/app/track/:journey_id?bookingId=...` | Authorized location for a dated instance or resolved schedule |
| Passenger | `GET /api/app/trips/:tripId/route-data?bookingId=...` | Authorized route data |
| Passenger | `POST /api/app/cancel-ticket` | Booking/seat cancellation under existing policy |
| Driver | `GET /api/driver/journeys`, `GET /api/driver/today-journey` | Assigned journeys |
| Driver | `GET /api/driver/journey/:journey_id/details` | Dated operation and passenger detail |
| Driver | `GET /api/driver/manifest/:scheduleId` | Manifest; resolver accepts the applicable journey reference |
| Driver | `POST /api/driver/scan-qr` | Authoritative ticket validation |
| Driver | `PUT /api/driver/journey/:id/accept-duty` | Accept this instance's duty |
| Driver | `PUT /api/driver/journey/:journey_id/start` and `/end` | Independent journey lifecycle |
| Driver | `PUT /api/driver/journey/:journey_id/location` | GPS update |
| Driver | `GET /api/driver/earnings` and `/earnings/history` | Booking-attributed earnings |
| Admin | `POST /api/admin/schedules`, `PUT /api/admin/schedules/:id` | Master/linked schedule setup and changes |
| Admin | `GET /api/admin/schedules/:id/instances` | Dated operations |
| Admin | `PUT /api/admin/schedules/:id/instances/:instanceId` | Day assignment/time/duty changes |
| Admin | `PATCH /api/admin/schedules/:id/instances/:instanceId/status` | Day status change |
| Admin | `GET /api/admin/bookings`, `GET /api/admin/transactions` | Booking/payment records |
| Admin | `PUT /api/admin/refund/:id` | Existing transaction refund workflow |

These are existing flow routes, not proposed ride-pack APIs. There is currently no dedicated pack-credit reservation/consume/restore API in this monthly implementation.

## 32. Verification performed for this document

Existing focused automated tests were run during this review:

- Backend: **55 passed** covering commute pricing/entitlements, monthly validity, reusable boarding, linked direction refunds, earnings, tracking authorization/GPS and recurring-day isolation.
- Passenger App: **50 passed** covering plan selection, guest payment redirect, separate tracking targets, booking accessibility and GPS updates/stale-response handling.
- Driver App: **17 passed** covering journey visibility, independent directions, tracking ownership and offline reusable-ticket validation.
- Total: **122 passed, 0 failed**.

The rolling-month helper was also executed directly to verify both validity examples in section 10.

These checks use the existing tests and their mocks; they do not establish production payment success, a completed refund, real notification delivery, device GPS performance or a capacity/concurrency load-test result. Application code, database records, production configuration and existing customer passes were not changed to create this document.
