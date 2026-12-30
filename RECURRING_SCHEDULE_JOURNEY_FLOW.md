# Recurring Schedule, Daily Journey, and Duty Alert Flow

## Purpose

A recurring schedule is a reusable template. Every service date is an independent
`JourneyInstance`, with its own duty state, journey state, tickets, seats, manifest,
QR boarding, cancellation, refunds, and earnings.

Accepting or completing one date must never change a future recurring date.

## Data Ownership

### Schedule

The master `Schedule` stores configuration shared by all occurrences:

- Route, default bus, and default driver
- Departure and arrival clock time
- Recurring weekdays and validity range
- Active/inactive template state

For recurring schedules, the master duty status is not an operational source of
truth and is never copied into future instances.

### JourneyInstance

Each generated service date stores:

- Unique schedule and local service-date pair
- Planned departure and arrival timestamps
- Per-day route, bus, and driver assignment
- Journey status: `SCHEDULED`, `ONGOING`, `COMPLETED`, or `CANCELLED`
- Duty status and alert attempt count
- Last alert timestamp
- Escalation call attempts, call SID, provider status, provider errors, and successful call timestamp
- Actual departure, arrival, and per-trip earnings

### Booking

Every recurring booking stores both:

- `scheduleId`: recurring template ID
- `journeyInstanceId`: selected daily occurrence ID

Seat availability, passenger counts, manifests, QR scans, cancellation refunds,
and earnings use both IDs. Tickets from another recurring date are excluded.

## Instance Generation

1. The recurring engine runs every five minutes and maintains the next 21 days.
2. Only configured weekdays inside the schedule validity range are generated.
3. A timezone-stable `Asia/Kolkata` service-date key and unique database index
   allow only one instance per schedule and service date.
4. Existing operational state is preserved when generation runs again.
5. Master route, bus, driver, or clock edits refresh only non-operational
   `SCHEDULED` instances and restart their duty ladder from `PENDING`.
6. Accepted, completed, cancelled, alerted, or booked dates are protected from
   unsafe deletion when recurring weekdays change.
7. A startup repair merges legacy duplicate-day rows and moves linked bookings to
   the strongest surviving instance.
8. Future recurring instances that inherited an old master `ACCEPTED` state are
   reset to `PENDING`.

## Duty Alert Timeline

For each daily `JourneyInstance`:

| Time | State | Action |
| --- | --- | --- |
| T-30 minutes | `ALERT_1` | Socket alert and persistent driver notification |
| T-28 minutes | `ALERT_2` | Second independent alert |
| T-26 minutes | `ALERT_3` | Third independent alert |
| 20 seconds after alert 3 | `ESCALATED` | MSG91 voice call to `ADMIN_PHONE_NUMBER` |
| 20 seconds after transient provider failure | `ESCALATED` | Controlled MSG91 retry until a call is routed or the trip is cancelled |
| 5 minutes after provider configuration failure | `ESCALATED` | Backoff retry without flooding MSG91 |
| T-15 minutes | `CANCELLED_BY_SYSTEM` | Unaccepted journey is auto-cancelled |

The alert engine runs every second. Database transition guards make each alert
idempotent when multiple ticks or server processes observe the same instance.
Notification dedupe keys prevent duplicate persistent notifications per attempt.
An atomic database claim permits only one backend worker to create or re-check an
escalation call for an occurrence at a time.

## Driver Acceptance and Start

1. The driver can accept only `ALERT_1`, `ALERT_2`, or `ALERT_3`.
2. `PENDING`, `ESCALATED`, completed, and cancelled duty cannot be accepted.
3. Acceptance updates only the selected daily instance for recurring trips.
4. The backend is the source of truth; local app cache cannot unlock Start.
5. Start requires the same instance to be `SCHEDULED` and `ACCEPTED`.
6. Start is locked until its planned departure timestamp.
7. Starting changes the instance to `ONGOING`; future instances remain unchanged.
8. Completing changes only that instance to `COMPLETED` and records its earnings.

Admin cannot directly set recurring duty to `ACCEPTED`. Admin status updates also
cannot move a daily trip to `ONGOING` until the driver has accepted that instance.

## Daily Admin Flow

1. `Daily` opens and force-loads current instances from the backend.
2. The recurring day selector loads an editable draft for that occurrence.
3. Saving route, bus, driver, date, time, or status updates only that occurrence.
4. The socket refresh reloads the instance bucket instead of deleting it, so the
   open modal does not become blank after an update.
5. Duty status is read-only in recurring list and Daily Status views.
6. Duplicate local dates are blocked by the API and hidden defensively by the UI.

## Ticket and Passenger Flow

1. Passenger search returns the daily instance ID.
2. Layout and booking resolve that instance for recurring trips.
3. A recurring booking is rejected if no valid occurrence can be resolved.
4. Seat conflict checks use the selected instance scope.
5. Driver counts, manifest download, and QR scans use the same instance scope.
6. End-journey earnings include only paid confirmed/boarded bookings for that date.

## Cancellation and Refund Scope

- Cancelling one recurring instance refunds only bookings linked to that instance.
- Other recurring dates and their tickets remain active.
- Passenger cancellation keeps the separate 24-hour refund cutoff policy.
- Admin/operator trip cancellation continues through the operator cancellation
  refund flow for the affected daily instance.

## Production Configuration

The following backend values are required for admin escalation calls:

```env
MSG91_AUTH_KEY=...
MSG91_VOICE_FLOW_ID=QuickShuttle Duty Escalation
MSG91_VOICE_CALLER_ID=91...
ADMIN_PHONE_NUMBER=+...
```

The Voice caller ID and template must be active in the same MSG91 account. The
template contains the audible owner-alert message and the `DRIVER_NAME`,
`BUS_NUMBER`, `ROUTE_NAME`, and `REASON` variables. FCM/APNs credentials and
registered driver device tokens are required for background/killed-app alerts; Socket.IO
alone covers only connected app sessions. The backend stores the MSG91 UUID or
CRQID and final routing status and does not mark a failed call as placed.
Permanent account/configuration failures use a five-minute retry backoff;
ordinary transient failures use the 20-second window.

## Verification Performed

- Backend automated suite: recurring state, duplicate repair, alert timeline,
  payment safety, and refund cutoff tests
- Admin Vite production build
- Driver Expo lint
- MSG91 API authentication, active Voice caller/Flow configuration, destination
  reachability, and failed-call status inspection

## Production Smoke Test

1. Create a short recurring schedule with one enabled weekday.
2. Confirm exactly one daily row and `PENDING` duty.
3. Book different seats on two dates and confirm each date has an independent seat map.
4. Observe alerts at T-30, T-28, and T-26 without accepting.
5. Confirm the admin call starts about 20 seconds after alert 3.
6. Repeat and accept alert 1; confirm later alerts and call do not occur.
7. Confirm Start remains locked before departure and unlocks at departure.
8. Complete the trip and confirm the next recurring date remains `PENDING`.
9. Update a Daily row and confirm the modal list stays visible after refresh.
10. Cancel one date and confirm only that date's bookings enter refund processing.
