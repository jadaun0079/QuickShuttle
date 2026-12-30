# Ride plans operations and recovery

Lifecycle notices include transactional low-balance threshold crossings, once-per-entitlement/expiry warnings within three days, outstanding and verified paid fees, failed paid Flexi/ride fulfilment and refund failures. Unique business identities prevent retry duplicates. An expiry extension creates a new warning identity; an unchanged expiry does not resend. The durable outbox worker records inbox and push outcomes separately.

## Configuration and readiness

Flags are read server-side and default off: `RIDE_PLANS_SALES`, `RIDE_PLANS_REDEMPTION`, `RIDE_PLANS_CASH_RESERVATIONS`, `RIDE_PLANS_FLEXI`, `RIDE_PLANS_CANCELLATION`, `RIDE_PLANS_DRIVER_SCAN`, `RIDE_PLANS_RETURN_DISCOVERY`, `RIDE_PLANS_GATEWAY_READY`, `RIDE_PLANS_DRIVER_READY`, `RIDE_PLANS_JOBS_READY`. Changing a flag does not publish a product or authorize a production payment.

Wallet funding additionally requires the existing wallet feature and `RIDE_PLANS_WALLET_READY=true`. It remains disabled otherwise. Every allocation is quoted and explicitly consented; enabling the flag never authorizes an automatic wallet debit.

Before sales, configure actual route `ridePlanEligible`, city/category and fare-tax metadata, plus each schedule's `ridePlanService` enabled state, authoritative shift key, city/category and supported `Asia/Kolkata` timezone. Return shift and bus can differ. Fare/pack tax must be verified separately; 18% applies only to the owner-specified ₹50 cancellation fee.

Publish prices and policies through permission-checked admin actions. Do not publish sample prices, placeholder business contacts or draft legal/privacy claims. Purchased scope/price/policy versions are retained when future sale versions change.

MongoDB must support transactions. Confirm driver app V2 compatibility and canonical scan support before enabling passenger reservations. Staff permissions are explicit `ridePlanPermissions`; superadmin has the complete allowed permission set. Existing route/schedule endpoints also guard new ride-plan configuration fields.

`MONGO_DIRECT_CONNECTION=true` can report topology `Single` even when connected to a replica-set primary. Ride-plan transaction checks and readiness also inspect that server's handshake: it must be `RSPrimary`, identify its replica set, support sessions and advertise transaction-capable wire version. A genuine standalone or direct secondary remains unsupported. Keep the existing connection configuration for a reachable primary; do not disable transaction protection to bypass `TRANSACTIONS_REQUIRED`. After applying the backend fix, restart/reload the backend before retrying the admin product action.

## Admin form workflow

The Ride Plans admin uses typed controls instead of routine JSON, raw policy IDs, basis points or ISO strings. Start **Create ride plan**, complete **Plan details → Coverage & rules → Price & tax → Policies & availability → Review & publish**, save changes and run a fresh server preview. Plan family derives the compatible entitlement kind on explicit save; Flexi operating dates and directions derive its included ride count. Existing mismatches are shown for review, never repaired on load. Published versions remain read-only.

Required fields show a red asterisk; publication-only requirements are explained separately. Click the info icon beside a field or the form-header guide for meaning, examples and constraints. Large dialogs use up to 1320px width with responsive field grids and a separate action footer. Unsaved edits require discard confirmation. Readiness issues link back to the relevant section.

Select actual city, route, pickup/drop, published policy and operating calendar records by name. Search results and management pages are bounded; saved missing/inactive references are retained for correction. Restricted prices can be previewed using the actual city/route/stops context without changing coverage or reserving seats. Backend IDs and JSON remain internal contracts. Product and price coverage both continue to restrict redemption.

Enter total prices in rupees and fare-tax rates in percentages; exact paise/basis-point conversion happens in the frontend. Date-time pickers show IST. Verification is an owner/accounting attestation, not an automatic tax approval. Saving a price does not publish a plan. Existing extra configuration keys are preserved; unsupported settings do not become executable through the new controls.

Policy and calendar editors have separate **Save draft** and **Publish saved** actions. Calendar shift/holiday rows replace JSON authoring; descriptive shift times still do not assign operational shifts. Operations show safe passenger names, payment/benefit details and exact record references. Adjustment, compensation, waiver and refund recovery retain preview/review and explicit confirmation. Finance creation exposes only supported UNALLOCATED mode; historic unsupported proposals remain inspectable and no new payout formula is introduced.

## Durable background processing

The existing background-job owner invokes bounded ride-plan jobs every minute; persisted leases prevent overlapping ownership. Holds, payment reconciliation, activation/expiry, queued activation, departed rides, refunds and outbox retry state survive process restart. The timer triggers durable work; it is not the financial source of truth.

Daily administrative changes serialize against journey inventory, revalidate compatibility and write a versioned `JOURNEY_OPERATION_CHANGED` outbox event in the same transaction. Cancellation invokes the canonical remedy without passenger fees; material pickup changes expose a fee-free operator-remedy option. Reconciliation also detects cancelled actual journeys when older duty/bulk paths did not create an outbox event.

Outbox delivery is deduplicated through existing passenger notification storage and uses enabled push preferences/channels. Delivered-to-outbox processing is not proof of a device receiving an OS alert. Failed retries become visible exceptions; do not hide failed provider/refund/notification work behind a generic success label.

## Support cases

| Case | Authorized handling |
| --- | --- |
| Payment captured, pack missing | Retrieve purchase and provider order; reconcile the same order, inspect fulfilment exception and existing ledger before retry. |
| Pack active, selected ride lost | Keep the paid entitlement; show the failed first-reservation outcome and offer a new explicitly selected available ride. |
| Cancellation succeeded, fee payment failed | Confirm credit restoration and outstanding fee; preserve existing tickets, block only new V2 bookings, then create an explicit fee payment order or reasoned authorized waiver. |
| Refund processing/failed | Inspect original source allocation and unique refund operation; reconcile before requesting another provider refund. Never mark money completed without provider evidence. |
| Operator cancellation after pack expiry | Inspect one linked compensation entitlement with provenance and configured expiry; do not resurrect the old pack or credit a queued successor silently. |
| Stale offline scan rejected | Display conflict, refresh actual dated manifest and inspect canonical boarding/cancellation. Do not debit or restore a second credit as a scan side effect. |
| Daily seat/route replacement rejected | Use impact preview; retain original assignment or explicitly cancel/remedy the affected dated operation. Never silently choose a different passenger seat. |
| Active V2 calendar blocks master edit | Apply reviewed individual dated changes. To change future sale templates, preserve existing purchased instances and their compatibility. |
| Legacy missing earning/fare snapshot | Use the exception report and immutable source records. Do not guess from current price/driver; legacy attribution freezes at the best available old assignment before authorized driver edits. |
| New pack/Flexi receipts awaiting allocation | Keep funds in the unallocated reporting bucket. Driver scans, usage valuation and cancellation fees are not payable earnings. Owner-approved versioned allocation remains a finance configuration task. |

Inspect purchase/entitlement/reservation, ledger, fees, refunds, audit/outbox and actual journey together using correlation/business operation IDs. Avoid logging full QR, OTP, provider credentials or precise passenger location. Financial remediation uses audited domain commands rather than direct Mongo balance edits.

## Release and recovery checks

Review replica-set health, bounded job ownership, pending/expired holds, paid-unfulfilled purchases, refund backlog, fee obligations, negative/conservation errors, stale offline conflicts, material-change remedy backlog and dead-letter notifications. Reconcile captured cash, source refunds, fee tax and entitlement usage separately; restored credits do not represent a new bank refund.

For rollback, stop new sale/write capabilities while keeping compatibility readers, boarding, financial recovery and sold inventory active. Follow `RIDE_PLANS_MIGRATION.md`; never delete purchased records or deploy a backend that cannot honor issued V2 tickets.
