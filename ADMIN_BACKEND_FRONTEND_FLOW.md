# QuickShuttle Full Admin + Backend + Frontend Flow

This document explains QuickShuttle end-to-end from admin panel click actions to backend controllers, models, API endpoints, and runtime behavior.

## 1) Scope of this document

- Backend architecture and route wiring.
- Frontend (web) page routing and API usage.
- All backend model fields/keys and relationships.
- API endpoint inventory with purpose.
- Click-to-action flow (what happens after each major UI action).
- Static API call frequency (code reference count) and runtime trigger notes.

## 2) Project structure (QuickShuttle)

```text
QuickShuttle/
  README.md
  backend/
    package.json
    server.js
    config/
      db.js
    controllers/
      adminController.js
      authController.js
      customerController.js
      driverController.js
      paymentController.js
      settingController.js
    middlewares/
      authMiddleware.js
      roleMiddleware.js
    models/
      Booking.js
      Bus.js
      Route.js
      Schedule.js
      SystemSetting.js
      Transaction.js
      User.js
    routes/
      adminRoutes.js
      authRoutes.js
      customerRoutes.js
      driverRoutes.js
      paymentRoutes.js
      settingRoutes.js
    utils/
      cronJobs.js
      cryptoUtils.js
      emailService.js
      geoCalculator.js
      smsService.js
      socket.js
      ticketHelpers.js
      msg91Helper.js
  frontend/
    package.json
    vite.config.js
    src/
      App.jsx
      main.jsx
      globals.css
      components/
        dashboard/
        homepage/
        ui/
        LegalLayout.jsx
        ScrollToTop.jsx
      layouts/
        DashboardLayout.jsx
      lib/
        api.js
      pages/
        admin/
        admin/routes/
        auth/
        booking/
        common/
        driver/
        legal/
        marketing/
        settings/
        tracking/
      hooks/
      utils/
```

## 3) Runtime architecture

### 3.1 Backend boot sequence

1. `backend/server.js` loads env and DB.
2. Express app + HTTP server created.
3. `initSocket(server)` starts Socket.IO server.
4. `initCronJobs()` starts scheduler (every minute).
5. Route mounts:
   - `/api/auth`
   - `/api/admin`
   - `/api/driver`
   - `/api/app`
   - `/api/settings`
   - `/api/payments`

### 3.2 Auth and authorization chain

- `verifyToken`:
  - Reads Bearer token.
  - Verifies JWT.
  - Loads user from DB.
  - Rejects inactive users.
- `isAdmin`:
  - Allows `role === ADMIN`.
- `isSuperAdmin`:
  - Allows `role === ADMIN && adminRole === superadmin`.

### 3.3 Web frontend route guard

- `frontend/src/App.jsx` uses `ProtectedRoute` based on `localStorage.token`.
- If token missing: redirect to `/login`.

## 4) Data model keys/fields

## 4.1 `User` model

- `name` (String, required)
- `phone` (String, required, unique)
- `email` (String)
- `password` (String, required)
- `role` (Enum: `ADMIN|DRIVER|CUSTOMER`, default `CUSTOMER`)
- `adminRole` (Enum: `superadmin|staff`, default `staff`)
- `walletBalance` (Number, default `0`)
- `driverDetails`:
  - `licenseNumber` (String)
  - `isAvailable` (Boolean, default `false`)
  - `currentLocation.lat` (Number)
  - `currentLocation.lng` (Number)
- `isActive` (Boolean, default `true`)
- `isOnline` (Boolean, default `false`)
- `resetOTP` (String)
- `resetOTPExpires` (Date)
- timestamps

## 4.2 `Bus` model

- `busName` (String, required)
- `busNumber` (String, required, unique)
- `busType` (Enum: `AC Seater|Non-AC Seater|AC Sleeper|Volvo Multi-Axle`)
- `totalCapacity` (Number, required)
- `seatLayout[]`:
  - `seatNumber` (String, required)
  - `type` (Enum: `Seater|Sleeper|No-Seat`, default `Seater`)
  - `deck` (Enum: `Lower|Upper`, default `Lower`)
  - `priceMultiplier` (Number, default `1`)
- `amenities[]` (String array)
- `status` (Enum: `active|inactive|maintenance`, default `active`)
- `isActive` (Boolean, default `true`)
- `owner_id` (ObjectId ref `User`)
- timestamps

## 4.3 `Route` model

- `routeName` (String, required)
- `source`:
  - `name`, `lat`, `lng`
- `destination`:
  - `name`, `lat`, `lng`
- `baseFare` (Number, default `0`)
- `stops[]`:
  - `stopName` (String)
  - `lat`, `lng` (Number)
  - `distance_from_start` (Number)
  - `time_from_start_mins` (Number)
  - `price_from_start` (Number)
- `polylineData` (String)
- `reverseRouteId` (ObjectId ref `Route`)
- `isActive` (Boolean, default `true`)
- timestamps

## 4.4 `Schedule` model

- `routeId` (ObjectId ref `Route`, required)
- `busId` (ObjectId ref `Bus`, required)
- `driverId` (ObjectId ref `User`, required)
- `departureDate` (Date, required)
- `arrivalDate` (Date, required)
- `bookedSeats[]` (String array)
- `status` (Enum: `Scheduled|Ongoing|Completed|Cancelled`, default `Scheduled`)
- `current_location.lat/lng` (Number)
- `current_speed` (Number, default `0`)
- `current_heading` (Number, default `0`)
- `last_location_updated_at` (Date)
- `current_stop_index` (Number, default `0`)
- `actualStartTime` (Date)
- `actualEndTime` (Date)
- `crossedStops[]`:
  - `stop_index` (Number)
  - `crossed_at` (Date)
- timestamps

## 4.5 `Booking` model

- `customerId` (ObjectId ref `User`, required)
- `scheduleId` (ObjectId ref `Schedule`, required)
- `pnrNumber` (String, unique, required)
- `seatNumbers[]`:
  - `seatNumber` (String)
  - `passengerName` (String)
  - `passengerAge` (Number)
  - `passengerGender` (Enum: `Male|Female|Other`)
- `qrCodeHash` (String)
- `boardingStop`:
  - `name`, `lat`, `lng`
- `dropStop`:
  - `name`, `lat`, `lng`
- `driverDetailsShared` (Boolean, default `false`)
- `boardingStatus` (Enum: `Pending|Boarded|No-Show`, default `Pending`)
- `totalAmount` (Number, required)
- `paymentStatus` (Enum: `Pending|Completed|Failed|Refunded`, default `Pending`)
- `bookingStatus` (Enum: `Confirmed|Cancelled|Boarded`, default `Confirmed`)
- `phonePeMerchantTransactionId` (String)
- `phonePeTransactionId` (String)
- timestamps

## 4.6 `Transaction` model

- `userId` (ObjectId ref `User`, required)
- `bookingId` (ObjectId ref `Booking`, required)
- `paymentId` (String)
- `signature` (String)
- `orderId` (String, required, unique)
- `amount` (Number, required)
- `currency` (String, default `INR`)
- `status` (Enum: `pending|success|failed|refunded`, default `pending`)
- `method` (String)
- `refundId` (String)
- `errorDescription` (String)
- timestamps

## 4.7 `SystemSetting` model

- `appName` (String, default `QuickShuttle`)
- `supportEmail` (String)
- `supportPhone` (String)
- `taxPercentage` (Number)
- `convenienceFee` (Number)
- `isMaintenanceMode` (Boolean)
- `enableSmsNotifications` (Boolean)
- `enableEmailNotifications` (Boolean)
- `enableStaffAdminLogin` (Boolean)
- `updatedBy` (ObjectId ref `User`)
- timestamps

## 5) Model relationships

```mermaid
erDiagram
  USER ||--o{ SCHEDULE : drives
  USER ||--o{ BOOKING : books
  USER ||--o{ BUS : owns
  USER ||--o{ TRANSACTION : pays
  USER ||--o{ SYSTEMSETTING : updates

  ROUTE ||--o{ SCHEDULE : planned_on
  BUS ||--o{ SCHEDULE : assigned_to
  SCHEDULE ||--o{ BOOKING : contains
  BOOKING ||--o{ TRANSACTION : payment_log
  ROUTE o|--o| ROUTE : reverseRouteId
```

Practical relationship notes:

- One `Schedule` is the operational center for journey, live location, stop progression, and bookings.
- `Booking` stores seat-level passenger details. Boarding is updated by driver QR scan.
- `Transaction` is linked to booking/payment lifecycle and admin refund workflows.

## 6) Complete backend endpoint inventory

## 6.1 Auth routes (`/api/auth`)

- `POST /register-admin` -> register admin user
- `POST /admin-login` -> admin login
- `POST /forgot-password` -> admin password OTP/email flow start
- `POST /verify-reset-otp` -> verify reset OTP
- `POST /reset-password` -> reset admin password
- `POST /send-otp` -> customer OTP send
- `POST /verify-otp` -> customer OTP verify/login
- `POST /driver-login` -> driver login (phone+password)
- `POST /driver/forgot-password/send-otp`
- `POST /driver/forgot-password/verify-otp`
- `POST /driver/forgot-password/reset`

## 6.2 Admin routes (`/api/admin`) [requires `verifyToken + isAdmin`]

Profile/settings:
- `GET /profile`
- `PUT /profile`
- `PUT /change-password`

Staff (superadmin only):
- `POST /staff`
- `GET /staff`
- `GET /staff/:id`
- `PUT /staff/:id`
- `DELETE /staff/:id`

Bus:
- `POST /buses`
- `GET /buses`
- `PUT /buses/:id`
- `DELETE /buses/:id`

Route:
- `POST /routes`
- `GET /routes`
- `GET /routes/:id`
- `PUT /routes/:id`
- `DELETE /routes/:id`
- `POST /maps/directions`
- `GET /places/autocomplete`
- `GET /places/details`

Schedule:
- `POST /schedules`
- `GET /schedules`
- `PUT /schedules/:id`
- `DELETE /schedules/:id`

Driver:
- `POST /drivers`
- `GET /drivers`
- `PUT /drivers/:id`
- `DELETE /drivers/:id`

Booking/dashboard/transactions:
- `GET /bookings`
- `GET /dashboard`
- `GET /transactions`
- `PUT /refund/:id`
- `DELETE /transaction/:id`

## 6.3 Customer/App routes (`/api/app`)

Public:
- `GET /search`
- `GET /layout/:id`
- `GET /routes`

Protected (`verifyToken`):
- `POST /book-ticket`
- `POST /verify-payment`
- `GET /my-bookings`
- `POST /cancel-ticket`

Other exposed routes:
- `GET /ticket/:pnr`
- `POST /payments/webhook`
- `GET /track/:journey_id`
- `GET /trips/:tripId/route-data`

## 6.4 Driver routes (`/api/driver`) [all use `verifyToken`]

- `GET /journeys` (supports `?scope=upcoming|past`)
- `GET /today-journey`
- `GET /history`
- `GET /journey/:journey_id/details`
- `GET /manifest/:scheduleId`
- `POST /scan-qr`
- `PUT /toggle-status`
- `PUT /journey/:journey_id/start`
- `PUT /journey/:id/cross-stop`
- `PUT /journey/:journey_id/location`
- `PUT /journey/:journey_id/end`

## 6.5 Settings routes (`/api/settings`) [requires `verifyToken + isSuperAdmin`]

- `GET /`
- `PUT /`

## 6.6 Payment routes (`/api/payments`)

- `POST /create-order` (verifyToken)
- `POST /verify` (verifyToken)
- `POST /fail` (verifyToken)
- `POST /webhook` (raw body)
- `POST /refund/:bookingId` (verifyToken)
- `GET /history` (verifyToken)
- `PUT /:transactionId/status` (verifyToken)
- `DELETE /:transactionId` (verifyToken)

## 7) Web frontend route map (click path)

From `frontend/src/App.jsx`:

Public routes:
- `/` home
- `/search`
- `/contact`
- `/ticket/:pnr`
- `/track/:journeyId`
- legal pages
- `/login`

Protected routes:
- `/dashboard` (admin layout)
  - index dashboard
  - `buses`
  - `routes`, `routes/new`, `routes/:id/edit`
  - `schedules`
  - `live-radar`
  - `bookings`
  - `drivers`
  - `payments`
  - `settings/profile`
  - `settings/system`
  - `settings/staff`
- `/booking` (customer booking confirmation)
- `/driver/dashboard/:scheduleId` (web driver mode)

## 8) Frontend API usage map (static reference count)

Count means: number of direct call sites in source code (not runtime request volume).

## 8.1 `authApi`

- `authApi.login` -> count `1` -> `src/pages/auth/Login.jsx`
- `authApi.forgotPassword` -> count `1` -> `src/pages/auth/Login.jsx`
- `authApi.verifyResetOTP` -> count `1` -> `src/pages/auth/Login.jsx`
- `authApi.resetPassword` -> count `1` -> `src/pages/auth/Login.jsx`
- `authApi.registerAdmin` -> count `0` (declared, not used)
- `authApi.sendOtp` -> count `0` (declared, not used)
- `authApi.verifyOtp` -> count `0` (declared, not used)
- `authApi.driverLogin` -> count `0` (declared, not used)

## 8.2 `adminApi`

- `getDashboardStats` -> `1` -> `src/pages/admin/Dashboard.jsx`
- `getAllBuses` -> `2` -> `src/pages/admin/Buses.jsx`, `src/pages/admin/Schedules.jsx`
- `addBus` -> `1` -> `src/pages/admin/Buses.jsx`
- `updateBus` -> `1` -> `src/pages/admin/Buses.jsx`
- `deleteBus` -> `1` -> `src/pages/admin/Buses.jsx`
- `getAllRoutes` -> `2` -> `src/pages/admin/Schedules.jsx`, `src/pages/admin/routes/RouteList.jsx`
- `getRouteById` -> `1` -> `src/pages/admin/routes/RouteForm.jsx`
- `createRoute` -> `1` -> `src/pages/admin/routes/RouteForm.jsx`
- `updateRoute` -> `1` -> `src/pages/admin/routes/RouteForm.jsx`
- `deleteRoute` -> `1` -> `src/pages/admin/routes/RouteList.jsx`
- `getDirectionsRoute` -> `2` -> `src/pages/admin/routes/RouteForm.jsx`, `src/pages/admin/routes/RouteMapPreviewDialog.jsx`
- `searchPlacesAutocomplete` -> `1` -> `src/pages/admin/routes/RouteForm.jsx`
- `getPlaceDetails` -> `1` -> `src/pages/admin/routes/RouteForm.jsx`
- `getAllSchedules` -> `2` -> `src/pages/admin/Schedules.jsx`, `src/pages/admin/ScheduleLiveRadar.jsx`
- `createSchedule` -> `1` -> `src/pages/admin/Schedules.jsx`
- `updateSchedule` -> `1` -> `src/pages/admin/Schedules.jsx`
- `deleteSchedule` -> `1` -> `src/pages/admin/Schedules.jsx`
- `getAllDrivers` -> `2` -> `src/pages/admin/Drivers.jsx`, `src/pages/admin/Schedules.jsx`
- `addDriver` -> `1` -> `src/pages/admin/Drivers.jsx`
- `updateDriver` -> `1` -> `src/pages/admin/Drivers.jsx`
- `deleteDriver` -> `1` -> `src/pages/admin/Drivers.jsx`
- `getAllBookings` -> `2` -> `src/components/dashboard/RecentBookings.jsx`, `src/pages/admin/Bookings.jsx`
- `fetchAdminProfile` -> `1` -> `src/pages/settings/ProfileSettings.jsx`
- `updateAdminProfile` -> `1` -> `src/pages/settings/ProfileSettings.jsx`
- `changeAdminPassword` -> `1` -> `src/pages/settings/ProfileSettings.jsx`
- `fetchStaffList` -> `1` -> `src/pages/settings/StaffManagement.jsx`
- `createStaff` -> `1` -> `src/pages/settings/StaffManagement.jsx`
- `updateStaff` -> `2` -> `src/pages/settings/StaffManagement.jsx`
- `deleteStaff` -> `1` -> `src/pages/settings/StaffManagement.jsx`
- `fetchTransactions` -> `0` (wrapper declared, feature currently uses direct axios in `PaymentManagement.jsx`)
- `processRefund` -> `0` (wrapper declared, feature currently uses direct axios in `PaymentManagement.jsx`)
- `deleteTransaction` -> `0` (wrapper declared, feature currently uses direct axios in `PaymentManagement.jsx`)

## 8.3 `systemApi`

- `fetchSystemSettings` -> `1` -> `src/pages/settings/SystemSettings.jsx`
- `updateSystemSettings` -> `1` -> `src/pages/settings/SystemSettings.jsx`

## 8.4 `customerApi`

- `searchBuses` -> `1` -> `src/pages/marketing/Search.jsx`
- `getAvailableRoutes` -> `1` -> `src/components/homepage/Hero.jsx`
- `getBusLayout` -> `1` -> `src/pages/booking/BookingConfirmation.jsx`
- `bookTicket` -> `1` -> `src/pages/booking/BookingConfirmation.jsx`
- `verifyPayment` -> `1` -> `src/pages/booking/BookingConfirmation.jsx`
- `getTicketByPNR` -> `1` -> `src/pages/booking/TicketView.jsx`
- `trackJourney` -> `1` -> `src/pages/tracking/LiveTracking.jsx`
- `getTripRouteData` -> `1` -> `src/pages/tracking/LiveTracking.jsx`
- `getMyBookings` -> `0` (declared, not used)
- `cancelBooking` -> `0` (declared, not used)
- `getScheduleById` -> `0` (declared, not used)

## 8.5 `driverApi` (web frontend)

- `getTodaySchedule` -> `1` -> `src/pages/driver/DriverDashboard.jsx`
- `toggleStatus` -> `1` -> `src/pages/driver/DriverDashboard.jsx`
- `fetchManifest` -> `1` -> `src/pages/driver/DriverDashboard.jsx`
- `scanQR` -> `2` -> `src/pages/driver/DriverDashboard.jsx`
- `startJourney` -> `1` -> `src/pages/driver/DriverDashboard.jsx`
- `endJourney` -> `1` -> `src/pages/driver/DriverDashboard.jsx`
- `crossStop` -> `0` (declared, not used)
- `updateTripStatus` -> `0` (declared, not used)
- `getPassengerList` -> `0` (declared, not used)
- `markPassengerBoarded` -> `0` (declared, not used)

## 8.6 Direct endpoint usage outside `lib/api.js`

`src/pages/admin/PaymentManagement.jsx` uses direct axios calls (not wrapper methods):

- `GET ${VITE_API_URL}/api/admin/transactions`
- `PUT ${VITE_API_URL}/api/admin/refund/:id`
- `DELETE ${VITE_API_URL}/api/admin/transaction/:id`

## 9) Click-to-API flow (point to point)

## 9.1 Admin core flow

1. Login page -> `authApi.login` -> `POST /api/auth/admin-login`.
2. Dashboard load -> `adminApi.getDashboardStats` -> `GET /api/admin/dashboard`.
3. Buses page:
   - load list -> `GET /api/admin/buses`
   - add -> `POST /api/admin/buses`
   - edit -> `PUT /api/admin/buses/:id`
   - delete -> `DELETE /api/admin/buses/:id`
4. Route page:
   - list -> `GET /api/admin/routes`
   - create/edit -> `POST|PUT /api/admin/routes`
   - map helpers -> `POST /api/admin/maps/directions`, `GET /api/admin/places/*`
5. Schedule page:
   - load buses + routes + drivers + schedules
   - create/update/delete schedule via `/api/admin/schedules`
6. Drivers page:
   - CRUD through `/api/admin/drivers`
7. Bookings page:
   - list via `GET /api/admin/bookings`
8. Settings:
   - profile/password via `/api/admin/profile`, `/api/admin/change-password`
   - system settings via `/api/settings` (superadmin)
   - staff management via `/api/admin/staff/*` (superadmin)

## 9.2 Customer booking flow

1. Search bus route -> `GET /api/app/search`.
2. Select bus layout -> `GET /api/app/layout/:id`.
3. Confirm booking -> `POST /api/app/book-ticket`.
4. Payment verify -> `POST /api/app/verify-payment`.
5. Ticket fetch -> `GET /api/app/ticket/:pnr`.
6. Live tracking page -> `GET /api/app/track/:journey_id` + `GET /api/app/trips/:tripId/route-data`.

## 9.3 Driver web flow (driver dashboard page)

1. Load schedule/manifest.
2. Toggle online status.
3. Start journey / end journey.
4. Scan QR and mark boarded.

## 10) Socket + cron + live operations

## 10.1 Socket events

Server-side (`backend/utils/socket.js`):

- Rooms:
  - `driver_<driverId>`
  - `trip_<tripId>`
  - `journey_<tripId>`
- Inbound events:
  - `driver:join`
  - `join_trip_room`
  - `leave_trip_room`
  - `driver_location_update` (alias: `driver_update_location`)
  - `duty:accepted`
  - `duty:missed`
- Outbound events:
  - `bus_location_moved`
  - `bus_location_updated` (backward compatibility)
  - `duty:alert`
  - `duty:driver_accepted` (to admin room)

Location persistence:
- Live location DB snapshot throttled (`~60 sec interval per trip`) while socket events can broadcast more frequently.

## 10.2 Cron jobs (`backend/utils/cronJobs.js`)

Runs every minute:

- 30-min pre-journey window:
  - if driver online -> socket `duty:alert`
  - if driver offline -> MSG91 admin voice call
- 15-min offline check -> MSG91 admin voice call
- Missed-start check (departure passed but status still `Scheduled`) -> MSG91 admin voice call

## 11) API/route mismatches and stale wrappers (important)

These are present in code and should be reviewed:

1. `frontend/src/lib/api.js` uses `driverApi.getTodaySchedule` with endpoint `/driver/schedule`.
   - Backend route list exposes `/api/driver/today-journey` (not `/schedule`).
2. Declared but unused web wrapper methods:
  - `adminApi.fetchTransactions`, `adminApi.processRefund`, `adminApi.deleteTransaction`
    - Note: transactions feature is active, but implemented directly via axios in `src/pages/admin/PaymentManagement.jsx` instead of these wrapper methods.
   - `customerApi.getMyBookings`, `customerApi.cancelBooking`, `customerApi.getScheduleById`
   - `driverApi.crossStop`, `driverApi.updateTripStatus`, `driverApi.getPassengerList`, `driverApi.markPassengerBoarded`

## 12) Fast trace guide (UI click -> backend function)

If any feature breaks, trace in this order:

1. Start from page under `frontend/src/pages/...`.
2. Find API call in `frontend/src/lib/api.js`.
3. Map endpoint to backend route file in `backend/routes/...`.
4. Open matching controller function in `backend/controllers/...`.
5. Verify model reads/writes in `backend/models/...`.
6. If live feature: also inspect `backend/utils/socket.js` and `backend/utils/cronJobs.js`.

This gives full point-to-point debugging path from click action to DB/socket behavior.
