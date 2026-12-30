# Ride plans migration and compatibility

## Preservation contract

Legacy tickets are adapted rather than recreated. Never recalculate stored monthly validity, replace QR/PNR, invent remaining credits, redistribute prior driver earnings or remove financial/boarding history. `Booking.entitlementVersion` defaults to 1 for new legacy writes; old records without the field still follow legacy adapters. V2 projections explicitly use 2 and link one canonical reservation.

The additive schema introduces reservation/purchase/funding links, explicit service/shift metadata, journey inventory/assignment versions and compatible transaction/refund target fields. Existing legacy enums are retained. New product sample prices/policies are drafts; no production seed executes on server startup.

## Read-only audit

Run only against an explicitly authorized database, from `QuickShuttle/backend`:

```sh
node ridePlans/scripts/migrateLegacy.js --uri '<authorized Mongo URI>'
```

The script loads no `.env` and defaults to dry run. Its bounded batch report includes active/expired/pending legacy monthly records, amounts, missing validity/driver/fare fields, protected-field checksums, overlaps and next checkpoint. Continue using `--after '<nextCheckpoint>'`. Review each checkpoint and aggregate reports; overlapping-seat reporting is bounded by the inspected batch and is not proof that the entire collection is overlap-free.

Checksums cover original owner, schedule/instance/return references, dates, recurring days, direction, QR/PNR, seats, boarding logs, paid values, earning snapshots and payment/refund links without printing raw QR credentials.

## Explicit metadata backfill

After reviewing the dry-run report and backup, an authorized operator may run:

```sh
node ridePlans/scripts/migrateLegacy.js --uri '<authorized Mongo URI>' --apply-metadata --after '<reviewed checkpoint>'
```

This labels legacy records with the immutable legacy purchased-contract designation and metadata migration version. It does not change protected financial/ticket fields; checksum mismatch stops processing. Repeated application is idempotent. Preserve the original stored legacy dates, including month-end boundaries.

No production apply command was executed during development. Real isolated replica-set tests applied the metadata script twice to test-only records and verified one initial metadata write, zero repeated writes and identical original ticket/date/driver snapshots.

## Index and infrastructure readiness

Use a supported MongoDB replica set or sharded deployment. V2 commands fail with `TRANSACTIONS_REQUIRED` on a standalone MongoDB connection; they never fall back to unsafe multi-document writes. Review and build new unique/index definitions in the authorized deployment process before enabling sales, including reservation projection uniqueness, canonical idempotency/ledger/boarding/slot keys and query indexes. Existing payment-index maintenance remains the existing application process; do not treat a local test index build as a production migration rehearsal.

Exclusive seat inventory and open-seating capacity both count only the Booking projection, never projection plus canonical reservation. Legacy paid monthly coverage and unexpired holds remain part of that same check.

## Rollout and rollback

1. Back up and audit protected identities and money totals in the intended environment.
2. Deploy compatibility readers, canonical boarding/refund support and shared inventory transaction code before enabling any sale.
3. Configure route eligibility, actual service shifts/timezone, prices, tax, policy versions, PhonePe permissions, driver readiness and durable jobs.
4. Enable a controlled staff/test cohort, then explicitly approved sales flags.
5. To stop rollout, disable new sales/redemption as appropriate. Preserve canonical records, projections, ledgers and existing ticket access.

Shared legacy inventory serialization detects already sold V2 projections even after sale flags are disabled. Background recovery also starts when active V2 projections exist. Never roll back to an old backend or driver build that cannot honor sold V2 tickets; never delete records to make reserved seats appear available.
