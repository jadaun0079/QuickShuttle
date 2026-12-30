# Project: QuickShuttle Admin Panel - Settings Module (Full Stack MERN)

## Objective
Create a comprehensive "Settings" module for the QuickShuttle Admin Panel. This includes both the Backend (Node.js/Express/MongoDB) and Frontend (React.js/Vite). 

## Strict Developer Rules (CRITICAL)
1. **Styling:** Use INLINE CSS ONLY. DO NOT use Tailwind CSS, Bootstrap, or external CSS files for these components.
2. **Code Modifications:** Only apply the exact changes requested in the provided code without modifying, removing, refactoring, or affecting any other functionality, UI, structure, or logic.
3. **Comments:** Keep code comments to an absolute minimum. Write self-explanatory code.
4. **Output:** Return the full updated code for the files modified.

---

## Part 1: Backend Setup (Node.js + Express + Mongoose)

### 1.1 Mongoose Models

**File: `models/SystemSetting.js`**
(Note: Use the "Single Document Pattern" where only one row exists for global settings).
Fields required:
* `appName` (String, default: "QuickShuttle")
* `supportEmail` (String)
* `supportPhone` (String)
* `taxPercentage` (Number, default: 0)
* `convenienceFee` (Number, default: 0)
* `isMaintenanceMode` (Boolean, default: false)
* `enableSmsNotifications` (Boolean, default: true)
* `enableEmailNotifications` (Boolean, default: true)
* `updatedBy` (ObjectId, ref: 'Admin')
* `timestamps` (true)

**File: `models/Admin.js`**
Fields required:
* `name` (String, required)
* `email` (String, required, unique)
* `password` (String, required) // Must be bcrypt hashed
* `phone` (String)
* `role` (String, enum: ['superadmin', 'staff'], default: 'staff')
* `isActive` (Boolean, default: true)
* `timestamps` (true)

### 1.2 Controllers (Full CRUD)

**File: `controllers/settingController.js`**
* `getSettings`: GET api/settings (Fetch the single settings document. If it doesn't exist, create a default one and return it).
* `updateSettings`: PUT api/settings (Update the single settings document).

**File: `controllers/adminController.js`**
* `getProfile`: GET api/admin/profile (Get logged-in admin details excluding password).
* `updateProfile`: PUT api/admin/profile (Update name, phone of logged-in admin).
* `changePassword`: PUT api/admin/change-password (Verify old password, hash and save new password).
* `createStaff`: POST api/admin/staff (Create a new staff member - Hash password before saving).
* `getAllStaff`: GET api/admin/staff (List all admins/staff).
* `getStaffById`: GET api/admin/staff/:id (Get specific staff details).
* `updateStaff`: PUT api/admin/staff/:id (Update staff details/role).
* `deleteStaff`: DELETE api/admin/staff/:id (Remove a staff member).

### 1.3 Routes

**File: `routes/settingRoutes.js`**
* Map `settingController` functions to routes. Apply authentication middleware.

**File: `routes/adminRoutes.js`**
* Map `adminController` functions to routes. Apply authentication middleware. Ensure staff management routes are protected by a 'superadmin' role check.

---

## Part 2: Frontend Setup (React.js + Vite)

### 2.1 Folder Structure
Create the following structure inside `src/`:
`/pages/Settings/`
  ├── `SettingsLayout.jsx` (Sidebar/Tabs to switch between setting pages)
  ├── `ProfileSettings.jsx` (Form to update own profile & password)
  ├── `SystemSettings.jsx` (Form to update taxes, fees, maintenance mode)
  ├── `StaffManagement.jsx` (Table to list staff, modal to add/edit/delete)

### 2.2 API Service Services
**File: `src/services/api.js`** (or relevant api file)
Add the following axios calls:
* `fetchSystemSettings()`, `updateSystemSettings(data)`
* `fetchAdminProfile()`, `updateAdminProfile(data)`, `changeAdminPassword(data)`
* `fetchStaffList()`, `createStaff(data)`, `updateStaff(id, data)`, `deleteStaff(id)`

### 2.3 UI Components (Using Inline CSS exclusively)

**Component: `SettingsLayout.jsx`**
* Create a layout with a left sidebar (or top tabs) containing links: "My Profile", "System Preferences", "Staff Management".
* Render `{children}` or use `Outlet` on the right side.
* Use inline styles for layout: `display: 'flex'`, `minHeight: '100vh'`, etc.

**Component: `ProfileSettings.jsx`**
* A clean form with inputs for Name, Email, Phone.
* A separate section for "Change Password" (Old Password, New Password, Confirm Password).
* Submit buttons to trigger respective API calls.

**Component: `SystemSettings.jsx`**
* Input fields for App Name, Support Email, Support Phone, Tax (%), Convenience Fee (₹).
* Toggle switches (or checkboxes) for Maintenance Mode, SMS, and Email Notifications.
* Submit button to save global configuration.

**Component: `StaffManagement.jsx`**
* A data table mapping over the staff list. Columns: Name, Email, Role, Status, Actions (Edit/Delete).
* An "Add New Staff" button that opens a simple inline-styled Modal.
* The Modal should have a form for Name, Email, Password, and Role dropdown.

Please generate the exact, complete code for these files following the strict rules mentioned above.


<!-- payment ticket booking setup -->


Read these exact requirements carefully and generate the complete Backend (Node/Express/Mongoose) and Frontend (React/Vite/Tailwind) code. Do not miss any minor detail.

### 1. THE LOGIC FLOW (Strict Adherence Required)
- PAYMENT SUCCESS -> WEBHOOK VERIFIES -> SYSTEM GENERATES PNR & QR HASH -> SYSTEM UPDATES BOOKING STATUS -> SYSTEM SENDS TICKET INFO (with Driver Details) TO USER -> DRIVER OPENS APP -> SEES PASSENGER MANIFEST -> SCANS QR -> UPDATES BOARDING STATUS.

### 2. BACKEND: MODELS & HELPERS (Node.js)
1. **Update Booking Model:** Ensure it has:
   - `pnrNumber` (String, e.g., 'QS-839210')
   - `qrCodeHash` (String, a secure hash of PNR + Secret)
   - `driverDetailsShared` (Boolean)
   - `boardingStatus` (Enum: 'Pending', 'Boarded', 'No-Show')
2. **QR Hash Generator Helper:** Create a utility function using `crypto` to generate a secure string for the QR code so users cannot fake it.
3. **Notification Simulation (Helper):** Create a function `sendTicketNotification(bookingId)` that fetches the linked Schedule -> Bus & Driver. It should return a formatted message object containing:
   - To User: "Your ticket PNR is [PNR]. Bus [BusNo]. Driver: [DriverName], Ph: [DriverPhone]."
   - To Driver: "New booking! [PassengerName] (+91-[Phone]) boarding at [Location], Seats: [A1, A2]."

### 3. BACKEND: APIS (Controllers & Routes)
Create the following highly detailed APIs with try/catch and error handling:
1. **POST /api/payments/webhook:** - Verify PhonePe callback checksum.
   - If success: Update Transaction, generate PNR & `qrCodeHash`, push booked seats to `Schedule.bookedSeats`, change Booking status to 'Confirmed', and call `sendTicketNotification`.
2. **GET /api/tickets/:pnr:**
   - Fetch full booking details populated with Schedule (Departure time, Route), Bus (Bus Number, Type), and Driver (Name, Phone). This is for the User's M-Ticket page.
3. **GET /api/driver/manifest/:scheduleId:**
   - Fetch all 'Confirmed' bookings for a specific trip.
   - Return an array of passengers: `{ seatNo, passengerName, age, gender, phone, boardingPoint, boardingStatus }`.
4. **POST /api/driver/scan-qr:**
   - Accepts `qrCodeHash` and `scheduleId`.
   - Validates the hash. If valid and belongs to the schedule -> update `Booking.boardingStatus` to 'Boarded'. Return success message with passenger seat numbers.

### 4. FRONTEND: USER M-TICKET UI (React.js)
Create `TicketView.jsx` (Mobile-first, responsive):
- Use `qrcode.react` package to render the `qrCodeHash` visually.
- **Header:** "Ticket Confirmed" with Green Checkmark.
- **Trip Details Card:** Source to Destination, Date, Time, Boarding Point.
- **QR Section:** Large, scannable QR code centered on screen. "Show this to the driver".
- **Driver Info Card (Crucial):** Display Driver Name, Contact Number, and Bus Registration Number. Add a "Call Driver" `<a href="tel:...">` button.
- **Passenger List:** Table/List showing Seats, Names, and Ages.
- **Action Buttons:** "Download PDF" and "Cancel Ticket".

### 5. FRONTEND: DRIVER BOARDING APP UI (React.js)
Create a specific Driver layout `DriverDashboard.jsx`:
- **Passenger Manifest Tab:** A detailed list of all booked passengers. Show colored badges for status (Red: Pending, Green: Boarded). Add a manual toggle switch to mark 'Boarded' without scanning (fallback).
- **QR Scanner Tab:** - Use `html5-qrcode` or `react-qr-reader` to access the mobile camera.
  - Scan logic: On successful scan, hit `POST /api/driver/scan-qr`.
  - On API success -> Play a success beep sound (optional via Audio API), show a large success toast using `react-hot-toast` ("Boarding Confirmed: Seats A1, A2"), and auto-switch back to Manifest tab.

### 6. QUALITY & RULES
- Only Inline CSS or Tailwind classes.
- Use Axios for API requests. Provide the complete code for both Backend Controllers and Frontend Components.
- Do not remove existing MERN logic; append this flow securely.



<!-- Live tracking flow -->

**Project Architecture & Context:**
I am building a comprehensive platform named "QuickShuttle". 
1. **Current Repository (quickshuttle):** Contains the Backend (Node.js, Express, MongoDB, Socket.io) and the Admin Panel (React/Vite).
2. **Future Repositories:** I will soon build separate applications for the "Driver" and the "Passenger" (likely React Native/Expo or separate React PWA web apps).

**Objective:**
I need to architect and write the complete Backend logic and Frontend client-side logic for "Live Location Tracking". The Backend will act as the central hub. The future Driver and Passenger apps will connect to this backend via Socket.io. I need you to write the backend implementation now, and provide the exact Client-Side logic (API calls, Socket events, Math formulas) that I will plug into the Driver and Passenger apps later.

**Crucial Cost-Saving Strategy (Hybrid Approach - VERY IMPORTANT):**
Google Maps APIs are expensive. We will NOT ping the Directions API or Distance Matrix API continuously for live ETAs.
- **Rule 1:** Call the Directions API **only once** when a trip starts to fetch the static route path (`polylineData`).
- **Rule 2:** Use a custom mathematical utility (`geoCalculator.js` using the Haversine formula) on the client side to calculate real-time distance and ETA between the bus's current GPS coordinates and the passenger's boarding stop.

Please provide a complete blueprint and the corresponding code structured as follows:

### Step 1: The Backend Hub (Node.js / Socket.io) - [To be implemented in current repo]
- Write the Express route `GET /api/trips/:tripId/route-data` to serve the pre-saved `polylineData` and stops to the clients so they don't have to call Google API themselves.
- Write the complete `socket.js` setup.
- **Events to handle:**
  - `join_trip_room`: Put the connected user (driver/passenger) into a room named after the `tripId`.
  - `driver_location_update`: Receive `{ tripId, lat, lng, speed, heading }` from the driver app.
  - **Action:** Instantly broadcast this data using `socket.to(tripId).emit('bus_location_moved', data)` to all passengers in that room.
- **DB Optimization:** Do not save every socket emission to MongoDB. Write logic to save the driver's location to the DB only once every 1 minute for history/admin tracking, while broadcasting via socket instantly.

### Step 2: The Math Utility (To be used in Client Apps)
- Create `geoCalculator.js`. 
- Include functions using the Haversine formula to calculate the distance between two coordinates (`lat1, lng1` to `lat2, lng2`).
- Include logic to estimate Time (ETA) based on the remaining distance and an average bus speed (e.g., 40 km/h) or dynamic speed passed from the device.

### Step 3: Driver App Logic (Blueprint & Client Code)
Provide the React/JS logic structure for the Driver App:
- How to initialize `socket.io-client` and connect to the backend URL.
- How to use `navigator.geolocation.watchPosition({ enableHighAccuracy: true })`.
- How to emit the `driver_location_update` inside the `watchPosition` callback.
- How to locally calculate ETA to the next stop using `geoCalculator.js` and show it on the driver's screen.

### Step 4: Passenger App Logic (Blueprint & Client Code)
Provide the React/JS logic structure for the Passenger App:
- How to connect via `socket.io-client` and emit `join_trip_room`.
- How to listen to `bus_location_moved`.
- How to smoothly update the Bus Marker's position on the map when new coordinates arrive.
- How to dynamically recalculate the distance and ETA from the *newly received bus coordinates* to the *Passenger's specific pickup point* using `geoCalculator.js`.

**Deliverables:**
Generate the code module by module. Ensure the backend code is ready to be integrated into my current `quickshuttle` Express server, and the client-side code is clean and modular so I can copy-paste it into my future Driver/Passenger apps. Make sure to handle error states (e.g., GPS permission denied, socket disconnection).
