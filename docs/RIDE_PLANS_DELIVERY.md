# Ride Plans V2 delivery

Implemented locally across the shared backend/admin, Passenger App and Driver App on 3 November 2026. The supplied implementation prompt is the source of scope. The original paid monthly system remains a separate legacy contract.

## Implemented

| Repository | Changed behavior |
| --- | --- |
| QuickShuttle backend | Versioned product/price/policy catalogue, exact server quotes, personal credit ledger, activation/queue/expiry, multi-route scope and shift constraints, shared inventory, dated reservations, wallet/PhonePe allocation, recovery, cancellation fees, original-source refunds, atomic changes, Flexi calendars, operator remedies, receipts, scoped permissions, reports and durable jobs. |
| QuickShuttle admin/public frontend | Catalogue/version/price/policy editors, service eligibility/tax/shift controls, impact previews, purchases/entitlements/reservations/fees/refunds, reasoned adjustments and waivers, exception/readiness/report views, draft finance policy, staff permissions and public versioned policy/help pages. |
| Passenger App | Ride Packs bottom tab, catalogue and product detail, activation-service selection, My Packs and payment recovery, explicit wallet contribution, purchase/receipt review, personal redemption and separate cash dated rides, explicit second-leg/seat selection, scheduled Flexi weekday/calendar/seat alternatives, cancellation/fee/replacement screens, per-date ticket tracking and legacy monthly date selector. Notifications remain accessible through Home. |
| Driver App | Legacy and V2 QR/manifest support, dated personal ticket validation, provisional offline acceptance, stable synchronization identities and visible conflicts, product badges, separate actual journey operations and unallocated-finance explanation. |

Pack purchase does not issue a boarding QR. Each new V2 reservation is one dated leg with its own ticket. A legacy monthly pass retains its saved reusable QR, validity, running days and booking-time driver earnings. Buying a pack plus a first ride is explicitly two operations; a paid pack remains usable if that seat is lost.

Ordinary return-only travel uses one-way pricing. A two-leg purchase selects its future second journey explicitly and validates each actual bus/seat. The legacy group flow retains its existing shared-seat-label contract; V2 personal checkout supports different seat labels across the directions. Personal credits cannot pay for several passengers.

## Rules and choices

The implemented proposed defaults are in [RIDE_PLANS_DECISIONS.md](RIDE_PLANS_DECISIONS.md). They include capped unlimited products, one active/starting plus one queued pack, exact 30-minute early cancellation boundary, separate ₹59 pack-cancellation receivable, capped monetary refund fee, fee-free operator remedies and unallocated new receipts. These defaults do not rewrite legacy purchases.

The six screenshot totals are editable **sample drafts**. Starter, half-yearly, custom/restricted and weekly/monthly one-way/return Flexi variants are supported through the same catalogue. The apps do not hard-code retail prices. Fare/pack tax is configured independently; no blanket 18% fare tax is inferred from the cancellation-fee tax.

## Verification and limits

Exact commands and outcomes are in [RIDE_PLANS_TEST_MATRIX.md](RIDE_PLANS_TEST_MATRIX.md). Backend/driver/passenger regression suites, actual local replica-set transaction tests, scoped new-module lint, admin production build and mobile exports were run. Provider and notification calls in database tests use controlled stubs. Local browser fixtures exercise public mobile layout; they are not production catalogue fixtures.

Implemented code needing release-environment checks: actual PhonePe native checkout, authenticated real callbacks, bank refund receipt, physical Android/iOS boarding and background/terminated push/GPS, production-size load and production migration/index rollout. JavaScript exports do not establish these outcomes.

Not enabled/implemented as live products: automatic renewal, holiday auto-extension, optional Super Saver allowance benefits and automated new-product driver payouts. Their configuration is rejected or remains draft until the owner supplies the required rules and a verified implementation exists. Ordinary Super Saver non-refundable behavior is implemented.

## Before live sales

1. Review [RIDE_PLANS_MIGRATION.md](RIDE_PLANS_MIGRATION.md), back up the target database and run its explicit read-only audit. No production data migration was run here.
2. Deploy compatibility backend/driver readers before selling V2 reservations. Keep MongoDB replica-set transactions and required indexes available.
3. Configure actual service eligibility, direction/shift calendars, retail prices/scopes, verified fare-tax/invoice treatment, complete legal/support facts and published policy versions/locales.
4. Verify gateway permissions, jobs, refunds and supported native builds using controlled release test accounts.
5. Review the readiness report and enable the affected flags for an authorized test cohort, then the approved rollout. No environment or live sales flags were changed by this source delivery.

Use [RIDE_PLANS_OPERATIONS.md](RIDE_PLANS_OPERATIONS.md) for recovery/rollback. Disabling future sales must preserve sold tickets, shared inventory, ledgers, scans and refunds; do not revert to an incompatible old backend after V2 sales.

## Source delivery

Changes are applied only after each affected original file matches its isolated starting baseline. Delivery retains original-file backups, a SHA-256 manifest and a ZIP containing the full updated contents of every changed/new file across all three repos. Existing `.env` files, installed dependencies, production records and the user's two supplied Markdown documents are preserved.

Further implementation references: [API](RIDE_PLANS_API.md), [architecture](RIDE_PLANS_ARCHITECTURE.md), [current-to-target](RIDE_PLANS_CURRENT_TO_TARGET.md), [public pages](RIDE_PLANS_PUBLIC_PAGES.md).
