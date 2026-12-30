# Ride plans verification

Executed in isolated staging copies on 3 November 2026. No original customer database, real PhonePe payment/refund or public policy publication was used.

## Backend checks actually executed

| Check | Result | Evidence |
| --- | --- | --- |
| Existing/full backend suite with local TCP allowed | 310 passed, 0 failed, 13 opt-in integration tests skipped in the final recorded run (323 tests) | `/private/tmp/rideplans-backend-complete-final.log` |
| Focused legacy booking, dated operations, scans, earnings and presentation checks | 38 passed, 0 failed | `node --test tests/driverEarnings.test.js tests/journeyAssignment.test.js tests/ticketBoarding.test.js tests/recurringDayApi.test.js tests/profileBookingFlow.test.js tests/passengerBookingPresenter.test.js tests/completeBookingPayment.test.js` |
| Shared inventory and operations on an actual isolated MongoDB replica set | 11 passed, 0 failed | `tests/ridePlanBridge.integration.test.js`, `/private/tmp/rideplans-operations-integration.log` |
| Canonical domain on an actual isolated MongoDB replica set | **18 passed, 0 failed**, including parent suite, in the final combined run | `ridePlans/tests/integration.test.js`, `/private/tmp/rideplans-all-real-final.log` |
| Combined canonical domain, pure financial/date rules, shared operations/Flexi and notification outbox | **43 passed, 0 failed, 0 skipped** | `/private/tmp/rideplans-all-real-final.log` |

Replica-set database tests used a real local `mongod` replica set. Provider responses inside payment tests were controlled stubs; those tests establish database behavior, not real gateway settlement or bank receipt.

### Shared inventory/operation scenarios verified against MongoDB

1. Simultaneous legacy and V2 exclusive-seat claims: exactly one succeeds.
2. Existing paid legacy monthly seat blocks a new reservation; old QR/expiry remain unchanged.
3. An unexpired V2 hold blocks legacy checkout; expired hold does not.
4. Projection retries produce one inventory owner; V2 amount is not assigned to driver earnings.
5. Open capacity of two accepts two concurrent tokens and rejects overselling.
6. Failed replacement leaves original seat and QR intact.
7. Metadata migration rerun is idempotent and preserves dates, identity and earning snapshots.
8. Versioned daily edit writes its durable event; incompatible bus replacement leaves original assignment intact.
9. Turning sale flags off preserves shared inventory protection for already sold tickets.
10. A five-date hybrid Flexi calendar uses the explicitly selected alternate reverse service, preserves overnight next-day pairing, shows actual unequal seat layouts and requires explicit per-date seat acceptance before a payable quote.
11. A legacy one-off Booking without a dated instance reference still blocks the same seat in V2.

Authenticated callback dispatch, unsigned callback rejection, canonical refund routing, legacy refund-bypass prevention and V2 unallocated earnings also have six focused regression tests in `tests/ridePlanPaymentDispatch.test.js`; the combined finance regression run passed 64 tests.

### Repeat isolated replica checks

Only disposable test databases matching the guards in these tests may be used:

```sh
RIDE_PLANS_OPERATIONS_TEST_URI='mongodb://127.0.0.1:27173/rideplans_operations_test?replicaSet=rideplansTest' node --test tests/ridePlanBridge.integration.test.js
RIDE_PLANS_TEST_MONGO_URI='mongodb://127.0.0.1:27173/rideplans_test_domain?replicaSet=rideplansTest' node --test ridePlans/tests/integration.test.js
```

Tests create and drop only their named isolated database. Local TCP permission is required in a restricted tool environment. No `.env` is loaded by these test files.

## Client and environment limits

### Admin frontend checks actually executed

Run from `frontend` in the isolated staging repository:

| Check | Result | Evidence |
| --- | --- | --- |
| Full admin tests | **33 passed, 0 failed** | `node --test tests/*.test.js tests/*.test.mjs` |
| Ride Plans adapter/action tests within that suite | **6 passed** | Paise/tax/scope validation, fail-closed permissions, legacy refund exclusion, authoritative publish preview, exact dated return/assignment-version impact review |
| Production admin build | **Passed** | `npm run build`; `/private/tmp/quickshuttle-ride-plans.fAzgvX8n/admin-final-build.log` |
| Whitespace checks | **Passed** | `git diff --check -- frontend` from the server repository root |

The admin action tests load the actual components/adapters with controlled API callbacks. They do not call live payment, notification or admin services.

### Driver checks actually executed

Run from the isolated `DriverApp` repository:

| Check | Result | Evidence |
| --- | --- | --- |
| Full driver tests | **117 passed, 0 failed** | `node --test tests/*.test.cjs` |
| Ride Plans-specific checks within that suite | **6 passed** | `tests/v2Manifest.test.cjs`, `tests/ridePlanScanSync.test.cjs`: dated paid reservation validation, expiry/revocation, no extra credit debit, stable operation keys, session ownership, visible rejection and concurrent queue retention |
| Scoped ESLint | **Passed** | `journey/utils/v2Manifest.js`, `journey/utils/offlineTicketManifest.js`, `services/syncService.js`, `journey/components/OfflineScanNotice.jsx`, `earnings/components/EarningsAttributionNotice.jsx`, `journey/screens/StopDetailsScreen.jsx` |
| Android, iOS and web JavaScript export | **Passed** | `EXPO_NO_TELEMETRY=1 CI=1 node ./node_modules/expo/bin/cli export --platform all --output-dir /private/tmp/quickshuttle-ride-plans.fAzgvX8n/driver-export-final`; `/private/tmp/quickshuttle-ride-plans.fAzgvX8n/driver-final-export.log` |
| Existing-screen lint baseline comparison | **No new findings** | TicketScanner: 9 existing errors/1 warning before and after; JourneyPreview: 0 errors/3 existing warnings before and after |
| Whitespace checks | **Passed** | `git diff --check` |

The scanner baseline errors concern existing Animated/ref rendering and permission-effect rules. The complete driver repository is not claimed to be lint-clean. Tests use mocked transports and do not establish disconnected multi-device exclusion; authoritative scan sync remains required.

### Outbox delivery checks actually executed

`RIDE_PLANS_OUTBOX_TEST_MONGO_URI='mongodb://127.0.0.1:27173/rideplans_test_outbox_delivery?replicaSet=rideplansTest' node --test backend/ridePlans/tests/outboxDelivery.test.js` from the server repository root: **7 passed, 0 failed**, including the parent suite. Tests cover false provider results retried against one inbox row, concurrent claims, stale-owner fencing, expired-claim recovery, no-device completion, unknown-event dead letters and balance/expiry/fee/fulfilment notification copy. All notification transports are mocked; only the disposable local database is created and dropped.

Outbox `DELIVERED` records a persisted inbox notification plus a documented push outcome (`ACCEPTED`, `NO_TOKEN` or `ACCOUNT_INACTIVE`), or an internal operation. Provider acceptance is not proof of device display. Push retries are at least once if a provider response is lost; the stable ride-plan event ID is included for consumer deduplication.

### Passenger checks actually executed

| Check | Result | Evidence |
| --- | --- | --- |
| Existing and new passenger tests | **140 passed, 0 failed** | `node --test tests/*.test.cjs`; `/private/tmp/rideplans-passenger-final-tests.log` |
| New Ride Plans tests within the suite | **11 passed** | Personal-unit/group rejection, exact dated stop keys, safe IDs/caps/expiry, scoped intent, late-session payment safety, paid/wallet recovery, duplicate tap, idempotent first-ride retry, unapproved supplement prevention, queue review, explicit Flexi alternatives and wallet choice |
| New-module ESLint | **Passed, 0 errors/warnings** | `npx eslint ridePlans --no-cache` |
| Android and iOS JavaScript export | **Passed** | `CI=1 npx expo export --platform android --platform ios`; `/private/tmp/rideplans-passenger-native-build.log` |
| Web export | **Passed** | `/private/tmp/rideplans-passenger-web-build.log` |
| Public mobile layout QA | **Passed** | Fresh isolated Chrome tab, local fixture API, 390×844 viewport: catalogue, guest My Packs prompt and product details; no horizontal overflow or runtime errors. `/private/tmp/rideplans-passenger-browser.log` |

The source package retains test/build logs and representative mobile screenshots. Local UI fixtures are test-only and never enter the app/API catalogue. Whole-repository passenger lint is not claimed clean: older PaymentScreen/TicketScreen/MyBookings hook purity/effect findings predate this feature and are outside its scope.

A JavaScript export/build does not establish Android/iOS physical notification delivery, native payment SDK behavior, live GPS accuracy or app-store release readiness.

Production-scale load, real PhonePe settlement/refund receipt, production migration/index rollout, physical-device background/terminated notification delivery, and human legal/tax review were not exercised. Perform them in the authorized release environment with controlled test accounts before public rollout.
