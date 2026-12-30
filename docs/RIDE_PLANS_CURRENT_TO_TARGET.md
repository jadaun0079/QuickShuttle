# Ride plans: observed implementation and changes

Prepared 3 November 2026. Read this with `RIDE_PLANS_PROGRESS.md`, the implementation specification and `RIDE_PLANS_API.md`.

## Existing behavior retained

The inspected backend uses CommonJS JavaScript, Express 5, Mongoose, PhonePe adapters, optional wallet funding, `Booking` tickets and real `JourneyInstance` operations. The passenger and driver clients use React Native/Expo; the admin client uses React/Vite. Existing independent outbound/return duties, actual dated assignments, verified latest GPS, stop progress and legacy driver earnings remain the operational base.

Existing `ONE_WAY`, `RETURN` and `MONTHLY` records remain legacy bookings. A purchased legacy monthly pass keeps its stored dates, recurring-day snapshots, booking/seat QR and PNR, selected seat, original journey links, payment/refund records and immutable earning attribution. No conversion to a guessed credit balance occurs. The existing legacy cancellation policy is retained for those purchases.

## Added behavior

| Area | Implementation |
| --- | --- |
| Catalogue | Versioned product, price, coverage and policy models; six screenshot packs as unpublished editable samples; Starter, custom/capped packs and Flexi variants remain unavailable until configured and published. |
| Purchase | Standalone purchase creates entitlement, receipt and ledger; it does not itself create a boardable trip. Source payment and purchased terms remain immutable. |
| Reservation | Canonical `RidePlanReservation` references one actual dated operation. One `Booking` compatibility projection is the sole shared inventory owner. My Bookings, manifests and tracking therefore see the same passenger once. |
| Inventory | Legacy checkout/settlement and V2 commands serialize through a write to the same `JourneyInstance.inventoryVersion` inside replica-set transactions. Paid legacy monthly seats and unexpired legacy/V2 pending holds block new conflicting sales. Full-journey seat exclusivity is retained; segment resale was not introduced. |
| Direction | `RIDE_PLANS_RETURN_DISCOVERY` exposes independently bookable reverse services with their actual bus, route and time. Ordinary flagged legacy Up & Down requires an explicit future second instance. V2 legs may use different seats. |
| Flexi | Selected outbound and reverse service, stable recurrence date offset, selected weekdays, actual date coverage and explicit date-specific seat alternatives. No automatic substitute seat or invisible missing date. |
| Cancellation | V2 server quote uses passenger pickup and purchased policy. Eligible pack cancellation restores its unit and assesses a separate ₹59 obligation; eligible monetary cancellation deducts the capped fee. Legacy policy is not retroactively changed. |
| Boarding | Existing hash/PNR remains the scan format. V2 projection dispatches to canonical single-consumption boarding; legacy reusable monthly/return log behavior remains separate. |
| Calendar/tracking | Owned legacy Booking calendar resolves actual dated assignments without creating paid daily tickets. Canonical calendars show real reservations. Tracking accepts owned Booking or reservation identity and retains verified instance GPS behavior. |
| Administration | Catalogue permissions, service/route eligibility and shift/tax configuration, assignment impact preview and version checks. Unsafe changes are rejected before persistence; material changes/cancellations produce durable events and canonical remedies. |
| Finance | Legacy amount remains credited once to booking-time driver on payment day, net of processed refunds. V2 receipts remain excluded from payable driver earnings until an explicit new-product allocation policy is approved. |

## Important operational boundaries

Flags default off. Published production prices, fare-tax codes/rates, legal identity/contact details, driver compatibility, durable jobs and gateway readiness are not inferred from sample data. All staging tests avoid real customer records and real provider calls. Public policy drafts must be verified before publication.

With active V2 reservations, master route geometry or schedule assignment/time changes are directed to reviewed dated operations. This deliberately avoids silently changing an entire purchased calendar. Incompatible seats/stops are rejected; an operator can explicitly cancel/remedy the affected dated service before adopting an incompatible replacement.

There is no background passenger GPS collection, new GPS-history store, automatic renewal, external payout or production migration in this change.
