# Ride Plans architecture

`backend/ridePlans/` contains the V2 domain; existing operations remain in their established controllers. Passenger and admin routers preserve the `/api/app` and `/api/admin` authentication contracts. No new domain service mutates an existing legacy monthly entitlement.

## Ownership and inventory

`ProductVersion`, `PriceVersion` and `Policy` are sellable/versioned definitions. `Purchase` is the immutable quoted financial target and provider/wallet saga; it is not a ticket. An `Entitlement` represents flexible credits, an exact scheduled Flexi calendar or compensation. `Reservation` is one actual dated personal leg.

Each reservation has one backwards-compatible `Booking` projection with `entitlementVersion:2`, `rideReservationId`, `productPurchaseId` and `fundingType`. That projection is the **only shared passenger inventory count**. Canonical reservations are never counted again. `InventoryClaim` enforces a unique live seat key; open seating uses unique reservation tokens and the actual bus capacity. Shared journey mutex writes serialize both legacy and V2 acquisition/settlement. Inventory remains conservative for the whole journey; no partial segment resale was added.

The operations bridge inspects actual dated route, bus, driver, ordered stops, passenger pickup/drop, assignment version, scope eligibility and configured shift. It acquires/confirms/releases/moves the projection inside the same strict transaction as the credit and slot claims. Ordinary cash group bookings remain on the existing flow; personal packs cannot create several passenger seats per unit.

## Credits and commands

The invariant is `granted + netAdjustments = available + held + reserved + used + forfeited + expired`. Every transfer creates one unique append-only `Ledger` business event and conditionally increments the materialized buckets. All buckets are nonnegative integers. Reserving moves available→held/reserved; confirmation held→reserved; boarding reserved→used; late use reserved→forfeited; eligible cancellation restores or expires a unit. Scheduled Flexi reservations have paid allocations and no second fungible balance.

`Command` stores actor/operation/idempotency-key plus a canonical request fingerprint and result. A changed payload under the same key conflicts. Account locks serialize purchases, shift limits, credit decisions, cancellation and boarding. Seat acquisition locks actual journeys in deterministic order. Duplicate boarding is protected by a unique `BoardingClaim`, reservation state and the projection update in one transaction.

All monetary/credit mutations use `strictTransaction`, which checks a primary replica-set/sharded topology and majority/snapshot semantics. A standalone local MongoDB is explicitly unavailable for V2 writes. External gateway and push calls happen outside database transactions.

## Payment and recovery

Quotes bind owner, actual legs, published versions, allocations, expiry and required policy hashes. Server prices determine amounts; client status/amount cannot activate a purchase. PhonePe initialization follows a persisted purchase/order. Verified settlement uses the existing provider adapter and stable provider identity. Valid duplicate/out-of-order callbacks cannot create another entitlement or receipt.

Wallet amounts are explicitly selected in the quote and consented before debit. Failure/expiry releases the recorded wallet amount once. If gateway capture later arrives after that release, its original gateway portion is compensated; a released wallet is never debited again to rescue an expired order. A standalone paid pack stays usable if the separately requested first ride loses availability.

Flexi holds the full accepted calendar before checkout and confirms all dated reservations transactionally. Failed paid fulfilment releases holds and queues one original-source refund. Reschedule payment holds protect target inventory while retaining the original ticket; failed acquisition/settlement preserves that ticket. Extra paid supplements retain their own source allocations for cancellation/refund.

Cancellation creates per-leg immutable outcomes. Pack credit restoration and a monetary fee obligation are distinct. Cash/Flexi fee invoices and refunds preserve net paid allocations. Refund operations distinguish requested, processing, completed, failed and manual review; per-source limits prevent refunding more than was captured. Reconciliation uses the same provider refund identity before retrying an uncertain request.

## Operational effects and jobs

Operational mutation outbox events invoke the same idempotent remedy service used by reconciliation. An operator cancellation or approved material change does not charge a passenger fee. A later operator-fault classification reverses/waives the fee and restores the appropriate remaining benefit once. Expired source credits produce separate lineage-bearing compensation.

Durable jobs own expiring holds, provider reconciliation, scheduled activation/expiry, no-show/completion, cancellations, refunds and outbox delivery. Due predicates and next-attempt timestamps prevent an early non-due row from starving later work. Claims have token fencing and renewable leases; losing a lease cannot overwrite the newer owner's result. Canonical payment/refund/credit identities remain the final protection across retries.

Outbox inbox delivery and push outcomes are separate. A retry reuses the same persisted notification identity instead of inserting another inbox row. No token, disabled push, retryable provider failure and actual push success are not interchangeable statuses. Offline driver acceptance remains provisional and is revalidated online.

## Security and finance

Every passenger command checks ownership. Existing admin JWT authentication is supplemented by scoped ride-plan permissions, with superadmin access to all actions. Published policy content is sanitized, hashed and bound to acceptance records. Admin changes require reasons and immutable audit entries. Public catalogue responses contain published products, never sample draft prices; administrative payment lists omit checkout secrets.

New-product receipts, fee revenue, pending/completed refunds and credit usage are reported separately from legacy earnings. New amounts remain unallocated until an explicitly approved, implemented attribution policy exists. Refunds do not fabricate bank receipt, and a credit return alone does not move driver cash.
