# QuickShuttle MSG91 OTP, Voice, and WhatsApp Flow

## Overview

Phone OTPs and duty-escalation calls or WhatsApp messages are sent by the backend through MSG91.
Booking, cancellation, bus status/delay, and SOS messages are sent to user email
addresses through Nodemailer SMTP. Passenger and Driver apps continue using the
same API routes and payloads. No provider secret belongs in an Expo or Vite environment.

## Backend environment

```dotenv
MSG91_AUTH_KEY=
MSG91_SENDER_ID=
MSG91_OTP_TEMPLATE_ID=
MSG91_VOICE_FLOW_ID=
MSG91_VOICE_CALLER_ID=
MSG91_VOICE_CALLBACK_URL=
MSG91_WHATSAPP_INTEGRATED_NUMBER=
MSG91_WHATSAPP_TEMPLATE_NAME=
MSG91_WHATSAPP_TEMPLATE_NAMESPACE=
MSG91_WHATSAPP_TEMPLATE_LANGUAGE=en
ADMIN_PHONE_NUMBER=+91xxxxxxxxxx
ADMIN_WHATSAPP_NUMBER=+91xxxxxxxxxx

SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
FROM_NAME=QuickShuttle
FROM_EMAIL=
```

`MSG91_VOICE_CALLBACK_URL` is optional. The compatibility key
`MSG91_VOICE_FLOW_ID` must contain the Voice template name shown in the MSG91
dashboard.

## Credential reference

| Environment variable | Backend use | Dashboard source |
| --- | --- | --- |
| `MSG91_AUTH_KEY` | Authenticates every MSG91 OTP and Voice API request. This is a secret. | MSG91 Dashboard -> Authkey -> Create New |
| `MSG91_SENDER_ID` | Records the approved OTP SMS sender/header required by backend configuration validation. The sender is mapped to the OTP template in MSG91. | MSG91 Dashboard -> SMS -> Sender ID |
| `MSG91_OTP_TEMPLATE_ID` | Selects the approved template used by Send OTP. MSG91 generates and inserts the OTP. | MSG91 Dashboard -> OTP -> Templates |
| `MSG91_VOICE_FLOW_ID` | Supplies the exact Voice template name sent in the API `template` field for the duty escalation call. It is not an OTP/SMS template ID or IVR Flow ID. | MSG91 Dashboard -> Voice -> Templates |
| `MSG91_VOICE_CALLER_ID` | Dedicated MSG91 caller ID/number displayed when the admin escalation call is placed. | MSG91 Dashboard -> Voice/Numbers -> Caller IDs |
| `MSG91_VOICE_CALLBACK_URL` | Optional MSG91 delivery-report callback URL for Voice calls. The backend also checks Voice logs using the returned UUID. | Public HTTPS backend callback, if configured |
| `ADMIN_PHONE_NUMBER` | Owner/admin destination called after three unanswered duty alerts. This is a QuickShuttle setting, not an MSG91 credential. | Owner/admin phone in `+91XXXXXXXXXX` format |
| `MSG91_WHATSAPP_INTEGRATED_NUMBER` | WhatsApp Business number integrated with MSG91 and used as the sender. | MSG91 Dashboard -> WhatsApp -> Numbers |
| `MSG91_WHATSAPP_TEMPLATE_NAME` | Exact approved Utility template name used for duty escalation. | MSG91 Dashboard -> WhatsApp -> Templates |
| `MSG91_WHATSAPP_TEMPLATE_NAMESPACE` | Namespace assigned to the approved WhatsApp template. | MSG91 WhatsApp template/API details |
| `MSG91_WHATSAPP_TEMPLATE_LANGUAGE` | Approved template language code, such as `en`. | MSG91 WhatsApp template language |
| `ADMIN_WHATSAPP_NUMBER` | Admin destination for WhatsApp escalation. It falls back to `ADMIN_PHONE_NUMBER` when blank. | Admin WhatsApp number in `+91XXXXXXXXXX` format |

Keep all MSG91 credentials in the backend environment only. Never put the auth
key in Passenger App, Driver App, Vite/Expo environment variables, GitHub, or
screenshots.

## Credential setup

### 1. Create `MSG91_AUTH_KEY`

1. Sign in at <https://control.msg91.com/signin>.
2. Open **Authkey** from the dashboard top row, username menu, or service
   dashboard bottom-left.
3. Verify the registered account mobile number when MSG91 asks for OTP.
4. Select **Create New** and name it `QuickShuttle Backend`.
5. Select or create a rule that permits both OTP and Voice APIs.
6. Keep IP security enabled and whitelist the production backend public IP.
7. Copy the generated key into `MSG91_AUTH_KEY`.

Official guide: <https://msg91.com/help/api/where-can-i-find-my-authentication-ke>

### 2. Create `MSG91_SENDER_ID`

1. Complete the India DLT entity/header approval required for branded OTP SMS.
2. In MSG91, open **SMS -> Sender ID -> Create Sender ID**.
3. Select India, enter the approved DLT Entity/PE ID and add the approved header.
4. Copy the exact approved sender/header into `MSG91_SENDER_ID`.
5. Select the same sender while creating the OTP template.

The current Send OTP request uses `template_id`; it does not send the sender ID
as a separate request parameter. MSG91 associates the sender with the approved
OTP template, while the backend checks `MSG91_SENDER_ID` as required setup.

Official guide: <https://msg91.com/help/sender-id/how-to-add-sender-id-in-msg91>

### 3. Create `MSG91_OTP_TEMPLATE_ID`

1. Open **OTP -> Templates -> Add Template**.
2. Create the approved OTP content and include the `##OTP##` placeholder.
3. Select the approved sender/DLT details and save the template.
4. Copy the generated Template ID shown in the OTP template list.
5. Paste that ID into `MSG91_OTP_TEMPLATE_ID`.

Example OTP content:

```text
Your QuickShuttle verification code is ##OTP##. Do not share it with anyone.
```

Official guides:

- <https://msg91.com/help/sendotp/where-to-find-the-sendotp-api-how-to-get-template-id>
- <https://docs.msg91.com/otp/sendotp>

### 4. Create `MSG91_VOICE_FLOW_ID`

Despite the compatibility variable name, the current backend uses a **Voice
template**, not an IVR Flow. Do not paste a Flow ID or OTP template ID here.

1. Open the MSG91 **Voice** service.
2. In **Files**, create the required text-to-speech file or upload the approved
   WAV playback.
3. Open **Voice -> Templates -> Create Template**.
4. Name the template, for example `QuickShuttle Duty Escalation`.
5. Add the exact case-sensitive text variables shown below and save it.
6. Paste the exact template name into `MSG91_VOICE_FLOW_ID`.

Required Voice template variables:

```text
DRIVER_NAME
BUS_NUMBER
ROUTE_NAME
REASON
```

Official guides:

- <https://msg91.com/help/voice/what-is-flow-and-its-creation>
- <https://docs.msg91.com/voice/create-template>
- <https://docs.msg91.com/voice/send-voice-sms>

### 5. Get `MSG91_VOICE_CALLER_ID`

1. Activate the MSG91 Voice service and add sufficient Voice wallet balance.
2. Open **Numbers** or **Voice -> Caller IDs**.
3. Subscribe to an available dedicated number/caller ID. MSG91 Voice caller IDs
   are paid and MSG91 does not provide a trial calling number.
4. Copy the caller ID exactly as shown for the Voice API, with country code and
   no spaces, into `MSG91_VOICE_CALLER_ID`.
5. Test the caller ID from **Voice -> Support -> API Documentation** before
   testing the automatic duty escalation.

Official guides:

- <https://msg91.com/help/voice/number-subscription>
- <https://msg91.com/help/voice/call-masking-or-two-way-call>

### 6. Configure the WhatsApp escalation template

1. Integrate the WhatsApp Business sender number in MSG91.
2. Create and obtain approval for a Utility template named, for example,
   `quickshuttle_duty_escalation`.
3. Use exactly seven body variables in this order: driver name, driver phone,
   bus name, bus number, scheduled duty time, route name, and failure reason.
4. Add the integrated number, exact template name, namespace, and language to
   the backend environment variables shown above.

Example template body:

```text
Duty escalation: Driver {{1}} ({{2}}) did not accept duty for bus {{3}} ({{4}}), scheduled at {{5}} on route {{6}}. Reason: {{7}}. Please take immediate action.
```

Official guides:

- <https://docs.msg91.com/whatsapp/template-bulk>
- <https://msg91.com/help/whatsapp/how-to-create-a-template-for-whatsapp>

### 7. Set the admin destination

`ADMIN_PHONE_NUMBER` is the actual owner/admin number that receives the duty
escalation call. Store it in E.164 format:

```dotenv
ADMIN_PHONE_NUMBER=+919XXXXXXXXX
ADMIN_WHATSAPP_NUMBER=+919XXXXXXXXX
```

### Completed example

```dotenv
MSG91_AUTH_KEY=your_generated_auth_key
MSG91_SENDER_ID=QSHUTL
MSG91_OTP_TEMPLATE_ID=your_otp_template_id
MSG91_VOICE_FLOW_ID=QuickShuttle Duty Escalation
MSG91_VOICE_CALLER_ID=9173169XXXXX
MSG91_VOICE_CALLBACK_URL=
MSG91_WHATSAPP_INTEGRATED_NUMBER=919XXXXXXXXX
MSG91_WHATSAPP_TEMPLATE_NAME=quickshuttle_duty_escalation
MSG91_WHATSAPP_TEMPLATE_NAMESPACE=your_template_namespace
MSG91_WHATSAPP_TEMPLATE_LANGUAGE=en
ADMIN_PHONE_NUMBER=+919XXXXXXXXX
ADMIN_WHATSAPP_NUMBER=+919XXXXXXXXX
```

## Runtime flow

- `sendOTP(phone)` calls `POST /api/v5/otp` and preserves the existing
  `{ success, verificationSid, status }` service response.
- `verifyOTP(phone, code)` calls `GET /api/v5/otp/verify` and preserves the
  existing boolean result.
- `resendOTP(phone, retryType)` calls `GET /api/v5/otp/retry`; `retryType` can
  be `text` or `voice`.
- Booking confirmation, cancellation, bus status/delay, and SOS messages use
  Nodemailer with the configured SMTP account and the email stored on the user profile.
- System Preferences lets the superadmin select one duty escalation channel:
  `CALL` or `WHATSAPP`. Existing installations default to `CALL`.
- When `CALL` is selected, the backend executes the configured Voice template
  for `ADMIN_PHONE_NUMBER`.
- When `WHATSAPP` is selected, the backend sends the approved Utility template
  to `ADMIN_WHATSAPP_NUMBER` with driver, bus, timing, route, and reason details.
- A unique `CRQID` and the returned UUID prevent duplicate call creation while
  the duty engine checks `GET /api/v5/voice/call-logs/{UUID}`.

MSG91 owns OTP generation, expiry, retry controls, and verification state. The
backend does not store plaintext SMS OTP values and has no fixed development OTP.

## Deployment order

1. Create and test the MSG91 OTP/Voice templates, Voice caller ID, and WhatsApp Utility template.
2. Add every required MSG91 variable to the production backend secret manager.
3. Add the SMTP credentials to the production backend environment.
4. Deploy the updated code and dependencies with `npm ci --omit=dev`.
5. Reload the PM2 process with updated environment variables.
6. Test signup OTP, password-reset OTP, phone change, operational emails, and both admin escalation channels on real Indian numbers.
7. Confirm OTP, Voice, and WhatsApp logs in MSG91 and email delivery in the SMTP provider logs.

Official API references:

- <https://docs.msg91.com/otp/sendotp>
- <https://docs.msg91.com/otp/verify-otp>
- <https://docs.msg91.com/otp/resend-otp>
- <https://docs.msg91.com/voice/send-voice-sms>
- <https://docs.msg91.com/voice/voice-logs>
- <https://docs.msg91.com/whatsapp/template-bulk>


{#var#} is your verification code to log in to QuickShuttle. Valid for 5 minutes. Do not share this OTP with anyone.

{#var#} is your OTP to reset your QuickShuttle account password. Valid for 5 minutes. Do not share this code with anyone.

================================================================================
          QUICKSHUTTLE: COMPLETE SMS OTP INTEGRATION MASTER BLUEPRINT
================================================================================

--------------------------------------------------------------------------------
1. FINANCIAL BREAKDOWN & COSTS (KHARCHA KITNA LAGEGA?)
--------------------------------------------------------------------------------
• DLT Registration Fee     : ₹5,900 (Approx ₹5,000 + GST) — One-Time Yearly Fee.
• DLT Sender ID / Header   : FREE (₹0)
• DLT Content Templates    : FREE (₹0) — Chahe 2 templates banao ya 10, charge ₹0 hai.
• MSG91 Account / Setup    : FREE (₹0) — Pay-as-you-go credit system.
• Per SMS Cost             : ₹0.18 se ₹0.25 per SMS + GST (Twilio ke ₹5.50/SMS se 95% sasta).

--------------------------------------------------------------------------------
2. PHASE 1: JIO DLT REGISTRATION (LEGAL VERIFICATION)
--------------------------------------------------------------------------------
Portal: https://trueconnect.jio.com

Step 1.1: Entity Registration
  • Client ka PAN Card, GST Certificate, Govt ID aur Aadhaar OTP se KYC complete karein.
  • Approve hone par **Entity ID (PE ID)** milegi.

Step 1.2: Sender ID / Header Setup
  • Category Select Karein : Service Implicit
  • Header Name           : QKSHUT (6 Letters)
  • Note                  : Commercial SMS ke liye Service Implicit zaroori hai.

Step 1.3: DLT Templates Registration
  DLT Rules: Brand name (QuickShuttle) hona mandatory hai aur Variable exact `{#var#}` hoga.

  • Template 1 (Passenger Mobile Verification)
    - Name     : QuickShuttle Mobile Verification
    - Type     : Service Implicit
    - Content  : {#var#} is your verification code to log in to QuickShuttle. Valid for 5 minutes. Do not share this OTP with anyone.

  • Template 2 (Forgot Password - Passenger, Driver & Admin)
    - Name     : QuickShuttle Password Reset
    - Type     : Service Implicit
    - Content  : {#var#} is your OTP to reset your QuickShuttle account password. Valid for 5 minutes. Do not share this code with anyone.

  (Submit karne ke 12-24 ghante me 19-Digit DLT Template ID mil jayegi).

--------------------------------------------------------------------------------
3. PHASE 2: MSG91 DASHBOARD CONFIGURATION
--------------------------------------------------------------------------------
Portal: https://control.msg91.com

Step 2.1: Entity ID & Header Link Karein
  • Path : Channels ➔ SMS ➔ Sender ID
  • Input: Jio DLT ki **PE ID** aur approved Header (`QKSHUT`) add karein.

Step 2.2: Approved Template Sync Karein
  • Path       : Channels ➔ SMS ➔ Templates ➔ Click "+ Create Template"
  • Category   : Service Implicit
  • Sender ID  : QKSHUT
  • DLT TE ID  : 19-digit Template ID (Jio DLT se mili hui)
  • Content    : Exact Jio DLT approved text paste karein.

Step 2.3: OTP Flow Create Karein
  • Path            : Applications ➔ OTP ➔ Create Flow
  • Flow Name       : QuickShuttle Login OTP
  • Select Template : Step 2.2 me add kiya hua template select karein.
  • Output          : Yahan se aapko **Flow ID / Widget ID** milegi.

Step 2.4: AuthKey Fetch Karein
  • Path : Top Right Profile ➔ AuthKey
  • Note : Is **AuthKey** aur **Flow ID** ka use backend API me hoga.
 
--------------------------------------------------------------------------------
4. PHASE 3: REMOTE TEAM ACCESS (CLIENT KE PAAS JAAYE BINA SETUP)
--------------------------------------------------------------------------------
Client ko unke MSG91 Dashboard par ye karne ko bolen:
  • Path           : Settings ➔ Manage Members ➔ Invite User
  • Email          : Aapka Email ID
  • Select Rule    : Admin (ya Developer)
  • Select Inboxes : KHALI (BLANK) CHHOD DEIN
  • Checkboxes     : ☑ Enable Tech Alerts par tick karein
  • Action         : Click "Invite"
  • Result         : Aapko email aayega, accept karte hi client ka account aapke login se switch ho jayega.

--------------------------------------------------------------------------------
5. PHASE 4: WALLET & AUTOPAY SETUP (SMS RUKNE SE BACHANE KE LIYE)
--------------------------------------------------------------------------------
  • Path              : Settings ➔ Billing ➔ Wallet
  • Auto Recharge     : Enable (Toggle ON)
  • Threshold Amount  : ₹100 ya ₹200 (Minimum balance limit)
  • Recharge Amount   : ₹500 ya ₹1000
  • Payment Method    : Credit Card (RBI Recurring E-Mandate ke liye Credit Card best hai)

--------------------------------------------------------------------------------
6. PHASE 5: OTP ABUSE & SPAM PROTECTION (PAISA BACHANE KA LOGIC)
--------------------------------------------------------------------------------
Problem: Koi spammer/bot bar-bar Send OTP dabakar ₹100s ka nuksan kar sakta hai.
Solution (3-Layer Security):

  1. Frontend Layer:
     - "Send OTP" button click hote hi 60-second timer start hoga aur button disable ho jayega.

  2. Backend Layer (Node.js Express / Redis) — CORE SECURITY:
     - Rule A (Cooldown)  : Ek number par 60 sec se pehle agla OTP request direct reject karein.
     - Rule B (Daily Cap) : Ek number par 24 ghante me MAX 3 se 5 OTPs allow karein.
     - Rule C (IP Limit)  : Ek IP address se 1 hr me MAX 10 OTP requests allow karein.

  3. MSG91 Dashboard Layer:
     - Path: Settings ➔ Limit Communication
     - Per-number daily hard limit set karein (Hard Safety Net).
================================================================================
