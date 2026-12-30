# Ride Plans decisions

This document distinguishes the owner's rules from implementation defaults. Development does not authorize live publication, purchases, refunds, payouts or migration.

## Owner rules

- Preserve every existing paid monthly identity, QR/PNR, stored validity, running-day snapshot, payment/refund link and booking-time driver attribution. Do not convert legacy monthly bookings into credits.
- New credit packs can fund separate eligible one-way reservations. Outbound and return have separate dated tickets and consume one ride each.
- Default eligible V2 cancellation is server receipt at least 30 minutes before passenger pickup, including exactly T−30:00. Default fee is ₹50 plus ₹9 fee GST, ₹59 per passenger leg. Fare tax is separately configured; it is never inferred as 18%.
- Provide all six screenshot products as editable sample drafts. Do not publish sample prices as approved live prices.
- Keep legacy driver earnings unchanged. New unassigned pack/pass receipts are not automatically driver earnings.

## Versioned defaults implemented

- Personal flexible packs, conservative whole-journey inventory, one active/starting flexible pack and one queued pack, no automatic renewal. Purchase alone creates no reservation or boardable QR.
- Fixed calendar-day V2 validity `[validFrom, expiresAt)`, initially Asia/Kolkata. Do not apply this helper to legacy dates. Five-calendar-day flexible booking horizon, five-minute quotes, existing configured payment hold duration.
- One live account service-day/shift claim across entitlements; shifts come from configured services. Early cancellation releases the slot; boarded/no-show/late use retains it.
- Credits are append-only bucket transfers with conditional updates and real replica-set transactions. No unsafe standalone/development transaction fallback.
- Queued activation waits for expiry or actual final settled use, not zero spendable balance caused by future reservations. Activation never rewinds an already activated successor.
- Eligible pack cancellation restores one unit and posts a separate ₹59 receivable. It remains cancelled if fee checkout fails. Outstanding fees prevent new V2 bookings; already confirmed tickets stay valid.
- Cash and refundable Flexi retain a capped fee from the leg's paid allocation. Super Saver cancellation yields no refund or replacement and no extra fee. Operator remedies waive/refund passenger fees and do not depend on the passenger cutoff.
- Operator cancellation after a source pack is no longer usable creates a linked seven-day replacement entitlement. Source identity/expiry is preserved.
- Flexi chooses the next five or twenty available selected operating dates within a thirty/seventy-five-day ceiling. At least three configured weekdays are required. Chosen reverse service and explicit date-specific seat alternatives are respected. The entire calendar is quoted and held before payment; failed fulfilment compensates the paid source.
- Monetary allocation uses integer paise and stable largest remainder. Ordinary round-trip allocation preserves the configured first one-way value and the paired-fare residual, not 50/50 guessing.
- Wallet use requires both the existing wallet feature and explicit V2 readiness, a server quote and explicit confirmation. Gateway/wallet allocations are persisted, debited once and refunded proportionately to original sources with per-source caps. No promotional unit is silently treated as cash.
- Published product, price and policy revisions are immutable. New revisions do not rewrite purchases. Sample seed operations never overwrite existing drafts.
- New-product attribution remains `UNALLOCATED`. The finance configuration interface records versioned drafts/impact, but non-unallocated payout modes cannot be published before a verified integration exists.

## Live configuration still required

Actual retail prices/scopes, service eligibility and shifts, verified fare-tax/invoice configuration, complete published legal/contact policies, supported PhonePe configuration/refunds, durable jobs, compatible driver releases, device notification permissions and an owner-approved attribution integration are deployment prerequisites. Catalogue sales, redemption, cash V2 reservations, Flexi, cancellation and new scans have separate environment capabilities, default off.

Optional holiday extensions and optional Super Saver cancellation allowances remain unavailable for publication until their complete benefit/calendar rules are implemented and verified. No automatic renewal mandate or new payout automation is included. Public policy drafts retain placeholders and cannot be published until verified facts replace them.

No physical Android/iOS notification, payment-bank receipt or GPS result is asserted by local automated tests. Provider calls in transaction tests are stubbed; MongoDB replica-set transactions and indexes are exercised against a separate temporary localhost database.
