# QuickShuttle PhonePe Payment and Refund: Remaining Go-Live Work

Last updated: July 29, 2026

## Current Status

PhonePe hosted checkout, backend status verification, signed callback handling,
refund initiation/status reconciliation, and wallet top-up verification are wired.
Keep `PAYMENTS_ENABLED=false` in production until live credentials and signed-device
tests are complete.

## Production Environment

```env
NODE_ENV=production
PAYMENTS_ENABLED=true
PHONEPE_MODE=live
PHONEPE_TEST_CLIENT_ID=
PHONEPE_TEST_CLIENT_SECRET=
PHONEPE_TEST_CLIENT_VERSION=1
PHONEPE_TEST_CALLBACK_USERNAME=
PHONEPE_TEST_CALLBACK_PASSWORD=
PHONEPE_TEST_PUBLIC_BASE_URL=https://api.quickshuttle.in
PHONEPE_TEST_APP_RETURN_URL=passengerapp://payment-return
PHONEPE_LIVE_CLIENT_ID=
PHONEPE_LIVE_CLIENT_SECRET=
PHONEPE_LIVE_CLIENT_VERSION=1
PHONEPE_LIVE_CALLBACK_USERNAME=
PHONEPE_LIVE_CALLBACK_PASSWORD=
PHONEPE_LIVE_PUBLIC_BASE_URL=https://api.quickshuttle.in
PHONEPE_LIVE_APP_RETURN_URL=passengerapp://payment-return
PAYMENT_HOLD_MINUTES=15
DISABLE_MONGO_TRANSACTIONS=false
WALLET_FEATURE_ENABLED=false
```

Client secrets and callback passwords must remain only on the backend. Keep both
profiles configured, change only `PHONEPE_MODE` between `test` and `live`, and
restart the backend after switching. Each `*_PUBLIC_BASE_URL` must be a public
HTTPS origin reachable by PhonePe and registered in its matching dashboard.

## PhonePe Dashboard

- Register for PhonePe Payment Gateway at
  `https://www.phonepe.com/business-solutions/payment-gateway/register/`, then
  complete business KYC, bank/settlement verification, and app/website review.
- After PhonePe activates Standard Checkout v2, get the client id, client secret,
  and client version from the PhonePe Business Dashboard/integration team. These
  replace the merchant-id/salt-key credentials used by the retired `/pg/v1` flow.
- If the dashboard only shows legacy salt credentials, use Dashboard > Help >
  Contact Us > Need integration support and ask for Standard Checkout v2 OAuth
  credentials.
- Register `https://api.quickshuttle.in/api/payments/webhook` as the callback URL
  with the same callback username and password stored in the backend environment.
- Allow the backend redirect endpoint and confirm the app scheme
  `passengerapp://payment-return` works in signed Android and iOS builds.
- Confirm UPI, cards, and net banking are enabled for the merchant account.
- Confirm refunds are enabled and the settlement account is active.

## Staging Tests

- Test UPI/card success, failure, cancellation, timeout, and duplicate callbacks.
- Close or kill the app after payment and confirm the callback still finalizes the booking.
- Test manipulated amount, booking ownership, and transaction identifiers.
- Test full and partial multi-seat refunds and automatic refund reconciliation.
- Test concurrent payment for the same seats and paid seat-conflict compensation.
- Test shared payment links and wallet top-up only when the wallet feature is enabled.

## Signed Devices

- Android EAS development and production-signed builds.
- iPhone EAS development and TestFlight/production-signed builds.
- Deep-link return, background return, app restart, slow network, and offline recovery.

## Live Pilot

Run a minimum-value live booking, verify the PhonePe merchant and provider transaction
ids against local `Booking` and `Transaction` records, cancel an eligible booking,
track the refund to completion, and reconcile the final settlement. Never record client
secrets, callback passwords, UPI PINs, or customer payment credentials in test evidence.



Webhook URL:
https://api.quickshuttle.in/api/payments/webhook

Authentication Type:
SHA / Username and Password

Username:
same value as PHONEPE_LIVE_CALLBACK_USERNAME

Password:
same value as PHONEPE_LIVE_CALLBACK_PASSWORD

Active Events:
checkout.order.completed
checkout.order.failed
pg.refund.completed
pg.refund.failed