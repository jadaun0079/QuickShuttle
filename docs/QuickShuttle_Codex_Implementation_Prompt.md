# QuickShuttle — Complete Codex Implementation Prompt

Prepared: 3 November 2026, Asia/Kolkata. Language: English for direct use in an IDE coding agent.

**How to use:** Open all three repositories in the IDE workspace. Give Codex this entire file and the owner's supplied `MONTHLY_PLAN_CURRENT_FLOW.md`, if that document is available in the workspace. Say: “Implement this specification across the available repositories. Start by inspecting the current code and follow the phased delivery and acceptance criteria.” This is a development specification, not application code or a production deployment. No private Cityflo architecture is claimed.

## 1. Mission and authority

You are implementing changes for the owner of QuickShuttle. Deliver working, integrated Passenger App, Driver App, backend and admin frontend changes. Do not stop at a plan, mockup, static admin page, database schema, or disconnected frontend. Work through the implementation phases, run relevant checks, and report concrete results and remaining environment limitations.

The goal is a Cityflo-style commute product experience using QuickShuttle's branding and infrastructure: pay-per-trip, Up & Down, reusable ride-credit packs, and scheduled Flexi Passes. The owner specifically requests every pack visible in the supplied screenshot and admin-managed prices/rules, plus cancellation at least 30 minutes before passenger pickup with a ₹50 fee plus 18% GST on that fee, totalling ₹59.

Requirements have three origins:

1. **Owner requirements:** screenshot pack lineup; admin control; multi-trip pack use; all affected apps; ₹59 early-cancellation fee; preserve purchased customers and the agreed legacy driver-earnings rule.
2. **External reference:** public Cityflo documents verified on 3 November 2026. These inform product behavior only; do not copy branding, copyrighted screen assets, legal text or assume their internal implementation.
3. **QuickShuttle design defaults:** every rule explicitly labelled “proposed default” below resolves an ambiguity for a coherent implementation. Implement these as documented, versioned configuration, not as an assertion that the owner previously approved them. Record them in `docs/RIDE_PLANS_DECISIONS.md`. Material unresolved financial/policy choices are listed in section 27. Build the affected capabilities; keep only the unresolved production behavior unavailable until configured. Do not block unrelated implementation.

The source audit pasted by the owner describes their local repositories as of 2 November 2026. It is supplied evidence, not proof that your current checkout still matches. Inspect current files, existing local changes, migrations and tests first. Preserve unrelated working-tree changes. Do not reset, stash, overwrite or mass-format other work.

## 2. Reference evidence and boundaries

Official references:

- https://www.cityflo.com/faqs/
- https://www.cityflo.com/refunds-and-cancellation-policy/
- https://www.cityflo.com/flexi-pass-policy/
- https://www.cityflo.com/subscription-policy/
- https://www.cityflo.com/how-it-works/
- QuickShuttle public product description: https://apps.apple.com/in/app/quickshuttle/id6800335430
- Privacy implementation background, with phased commencement to be checked at release: https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf

Compact factual reference summary: Cityflo distinguishes manually booked ride bundles from scheduled Flexi Passes. Its FAQ permits general packs across routes, with some route-restricted exceptions, and describes a five-day booking horizon, a smallest three-ride pack, and one active plus one waiting pack. Its cancellation policy restores an eligible cancelled pack ride rather than refunding pack cash, limits active reservations per shift, caps nominally unlimited plans, and permits seat supplements. Its Flexi policy describes scheduled one-way/return travel and different refundable/non-refundable variants. These are public product facts, not a database specification.

Public Cityflo material has wording differences: the FAQ describes Super Saver as non-refundable, while its Flexi policy describes limited cancellations. Rescheduling cutoffs differ between the general how-it-works page and the dedicated pass policy. Do not import that ambiguity. Implement the explicit QuickShuttle rules below. QuickShuttle's ₹59 cancellation fee is an owner-requested deviation, not Cityflo's policy.

QuickShuttle's public pages did not expose readable app internals through the research reader. The current-state comparison below is grounded in the owner's detailed source audit, not an independent checkout inspection. The iOS listing supports only the broad existence of booking, PhonePe, QR tickets, tracking and current commute options.

### Current → target comparison

| Area | Current QuickShuttle from supplied audit | Required target |
|---|---|---|
| Monthly purchase | One paid reusable `Booking`; no ride-credit balance | Retain legacy records; create distinct V2 pack/pass purchase and dated ride reservations |
| Product choice | `ONE_WAY`, `RETURN`, `MONTHLY` | Pay-per-trip, Up & Down, fixed packs, capped monthly/quarterly/half-yearly packs, weekly/monthly Flexi variants |
| Coverage | Selected recurring service and linked return | General packs across eligible routes; restricted packs declared before purchase; Flexi tied to chosen corridor/direction |
| Consumption | Monthly boarding logs by day/direction/seat | Pack availability committed at reservation, settled at boarding/departure, restored only by eligible reversal |
| Monthly duration | Stored rolling-month validity | Preserve legacy dates; V2 fixed pack validity and service-calendar Flexi rules |
| Cancellation | Booking/seat cancellation using original start and 24-hour rule | Per-reservation pickup cutoff, fee preview, credit restoration or monetary refund |
| Return-only | Generated return excluded/rejected | Both directions independently discoverable and bookable |
| Calendar | Automatic nearby monthly summary | Explicit entitlement calendar and exact dated assignment lookup |
| Pricing | Route stop-pair matrix | Versioned product catalogue plus scopes, service fares, supplements, cancellation/tax policies |
| Driver scan | Reusable legacy QR and monthly checks | Preserve legacy; dated V2 reservation QR and atomic single boarding |
| Earnings | Full legacy monthly amount once to booking-time driver | Preserve exactly; separately configure treatment of new unassigned pack receipts |
| Operations | Independent dated journeys/duties/GPS | Reuse; never create passenger-specific bus journeys or new GPS history as a side effect |

## 3. Repository reconnaissance and deliverables

Expected repositories, locate actual paths instead of assuming the working directory:

- `PassengerApp`: React Native passenger app, Android and iOS.
- `DriverQuickShuttle/quickshuttle-driver-app`: React Native driver app, Android and iOS.
- `QuickShuttle/backend`: Node.js API, MongoDB/Mongoose.
- `QuickShuttle/frontend`: admin web frontend.

Read applicable `AGENTS.md`, package scripts, navigation, shared API conventions, authentication, RBAC, transaction support, QR contracts and payment adapters. Record actual revisions and existing uncommitted changes. If a repo is missing, implement available components, write its exact required contract and report that repo as unavailable; never fabricate completed edits.

Required delivered documentation alongside code:

- `docs/RIDE_PLANS_CURRENT_TO_TARGET.md`: observed current code and changed behavior.
- `docs/RIDE_PLANS_DECISIONS.md`: owner rules, proposed defaults, unresolved choices.
- `docs/RIDE_PLANS_ARCHITECTURE.md`: entities, transitions, invariants and operational handling.
- `docs/RIDE_PLANS_API.md` and existing OpenAPI updates where applicable.
- `docs/RIDE_PLANS_MIGRATION.md`: dry run, counts, compatibility, rollback.
- `docs/RIDE_PLANS_TEST_MATRIX.md`: checks actually executed, results and limitations.
- `docs/RIDE_PLANS_OPERATIONS.md`: jobs, reconciliation, support, alerts and manual recovery.
- Versioned customer policy drafts and the implemented app/website policy pages.

## 4. Product catalogue: separate product type from direction and payment

Do not extend `planType` with dozens of overloaded enum strings. Keep existing enums for legacy compatibility. V2 separates `productFamily`, `entitlementKind`, `journeyMode`, route scope, validity, consumption policy, refund policy and pricing version.

### 4.1 Required screenshot packs

All prices below are **example values transcribed from the owner's screenshot**, not universal Cityflo prices or approved live QuickShuttle prices. Seed only into development/staging, or as unpublished production drafts. They are editable in admin. Never hard-code retail values into either mobile app.

| Product code | Customer label | Entitlement units | Validity | Sample total | Effective rate at full use |
|---|---|---:|---:|---:|---:|
| `RIDES_5_30D` | 5 Rides Pack | 5 | 30 calendar days | ₹925 | ₹185 |
| `RIDES_10_30D` | 10 Rides Pack | 10 | 30 calendar days | ₹1,680 | ₹168 |
| `RIDES_15_30D` | 15 Rides Pack | 15 | 30 calendar days | ₹2,370 | ₹158 |
| `RIDES_25_30D` | 25 Rides Pack | 25 | 30 calendar days | ₹3,375 | ₹135 |
| `UNLIMITED_MONTHLY_30D` | Unlimited Monthly | 50 maximum | 30 calendar days | ₹4,800 | ₹96 at 50 rides |
| `UNLIMITED_QUARTERLY_90D` | Unlimited Quarterly | 150 maximum | 90 calendar days | ₹13,950 | ₹93 at 150 rides |

The capped interpretation is a proposed QuickShuttle default based on the reference product. Always show “Up to 50 rides” / “Up to 150 rides” adjacent to the unlimited name before payment and on the entitlement screen. Do not imply mathematically unlimited use. Rate is total divided by cap, not a promise the user will take every ride.

### 4.2 Additional supported products

| Product | Required support | Initial publish state |
|---|---|---|
| Single one-way | Normal fare, either independently bookable direction | Preserve existing service availability |
| Up & Down | Two explicit dated legs; server-calculated paired price | Preserve and improve deliberate pairing |
| Starter 3 Rides | 3 credits, 30 days; optionally offered in single-ride flow | Draft until admin sets price |
| Unlimited Half-Yearly | Proposed 300-credit cap, 180 days | Draft until admin sets price |
| Custom fixed pack | Admin can configure 20, 40 or other positive counts | Draft per product; no invented screenshot price |
| Weekly Flexi one-way | Proposed 5 selected operating weekdays, 5 reservations | Draft until route/price configured |
| Weekly Flexi round-trip | Proposed 5 selected operating weekdays, 10 reservations | Draft until route/price configured |
| Monthly Flexi one-way | Proposed 20 selected operating weekdays, 20 reservations | Draft until route/price configured |
| Monthly Flexi round-trip | Proposed 20 selected operating weekdays, 40 reservations | Draft until route/price configured |
| Refundable Flexi | Early cancellation refunds that reservation's allocated paid value less fee | Draft until priced |
| Super Saver Flexi | Separate non-refundable fare; no early monetary refund by default | Draft until explicit policy configured |

Do not call every product “Monthly”. A 30-calendar-day flexible pack and a 20-operating-day scheduled pass are different products. Preserve a “Legacy Monthly” display for already-purchased entitlements. New legacy monthly sales may be disabled independently after V2 rollout.

### 4.3 Common catalogue fields

Versioned immutable published revisions include:

- Product code, family, name, localizations, description, display order, status (`DRAFT`, `PUBLISHED`, `PAUSED`, `ARCHIVED`), sale start/end, city/service categories.
- Credit count / disclosed cap; validity count and unit; activation mode; booking horizon; operating-calendar rules; purchase limits; active/queued limits.
- `ALL_ELIGIBLE`, `CITY`, `ROUTE_SET`, `CORRIDOR_PAIR`, `STOP_PAIR` coverage, eligible IDs, explicit reverse-direction coverage, exclusions and sales channels.
- Total amount in paise, currency, tax inclusion and fare-tax code/rate, scope-specific price records, supplements and offer compatibility.
- Daily/shift limits, personal-use rule, quantity limits, reservation limits, expiry/extension, refund and cancellation policy version IDs.
- Marketing badge, intended travel frequency, trial eligibility, reference-fare source and savings calculation.
- Policy document version IDs, release readiness, effective date, created/updated/published actor and reason.

Price, scope, tax or policy edits create a new sellable version. Existing purchases retain their snapshots. Stop selling an old version without rewriting its purchases. Pause sales separately from suspending a purchased user's entitlement.

## 5. Eligibility, directions, inventory and use rules

### 5.1 Multi-route packs

Proposed default: screenshot packs are personal-use `ALL_ELIGIBLE` products over the admin-enabled QuickShuttle commute network. A user can buy once and reserve unrelated eligible routes on different dates without repurchasing the same pack. Do not pin an all-route purchase to its first `scheduleId` or original stop pair.

Eligible means a published service/category included by the product's purchased scope and current operational availability. A blocked or newly excluded route must not erase a purchased promise: existing scope versions remain effective; handle a permanent service withdrawal through compensation/support. Restrict sale to matching geography where necessary and clearly show that restriction.

One one-way passenger reservation consumes one credit. Outbound plus return consumes two. General pack entitlement covers one account holder, one seat per leg. Existing cash group bookings continue. Do not silently let one personal pack pay for two travellers or use all personal packs on one account to bypass daily limits.

Proposed account-wide limit: at most one active pack-funded reservation per local service day per shift, across all packs. Define shifts in an admin-versioned service calendar; assign an authoritative `shiftKey` to each dated journey. Do not derive shift only from `OUTBOUND`/`RETURN` or phone clock. Multi-city overnight journeys use the service timezone/date; retain departure UTC for chronology. Separate time-overlap guards prevent a Flexi and a pack reserving physically impossible overlapping travel for the same user.

The shift rule is an active reservation rule, not an undocumented “two lifetime bookings a day” counter: an eligible early cancellation releases that slot. A boarded/no-show/late-cancelled reservation keeps its use for that departure slot. Enforce account-wide rules on the server and explain a rejection.

### 5.2 Stops, layouts and capacity

Validate actual dated journey assignment, ordered boarding/drop stop keys, same-stop rejection and service/category eligibility. A stop change must remain in the reservation's permitted route/scope and preserve correct prices/supplements.

Use the existing capacity model. If the repo supports seat reuse on non-overlapping stop segments, enforce segment overlap consistently. If it reserves seats for the full journey, retain that conservative model for V2 and document it; do not partially add segment resale in only one path. Include paid legacy monthly entitlements and unexpired pending holds in V2 availability checks. Conversely, legacy layout/create/payment paths must see V2 holds and confirmed reservations.

Open-seating uses inventory tokens/count rather than invented seat numbers. Map capacity to the actual assigned bus. Never assume outbound and return buses have identical seat IDs. For Flexi pre-booking, present date-specific alternatives where a seat differs; require the passenger to accept alternatives. Do not silently map A3 onto a different layout.

### 5.3 Independent return discovery

Remove current blanket rejection of generated `RETURN` services from search, scheduled trips, layout and create paths. Respect service visibility, availability, permissions and date. Show A→B and B→A as two linked but independently bookable cards, with their actual times, bus, seats and one-way fares.

Use distinct names for booking journey mode and schedule direction: `ROUND_TRIP` purchase is not the same concept as `RETURN` operational direction. A return-only purchase creates one reservation and charges that reverse service's configured one-way fare. Reverse OD fares can be independently maintained; copying from outbound is an explicit admin action, not a background overwrite.

For a round-trip purchase from either card, the initiated dated journey is one selected leg; the other must be an explicit compatible future journey. Never auto-charge for a morning outbound already departed when a user starts from an evening return card. Show the two dates/directions and quote before payment. Pair using stable recurrence/date identity plus explicit customer choice; validate chronology, service compatibility and availability. If no sensible future pair exists, offer one-way or another date instead of inventing a pair.

## 6. Time, activation, expiry and queue semantics

Proposed V2 defaults:

- Currency INR; integer paise. Store UTC instants and an explicit IANA service timezone (`Asia/Kolkata` initially). Format local dates as `03 Nov 2026`, avoiding ambiguous numeric dates.
- Pack activation is purchase service date if operating service exists in the chosen sales context; otherwise the next published operating date shown in checkout. Never guess it on a mobile device. Catalogue can instead use `ON_PURCHASE` or explicit scheduled activation when configured.
- Duration uses half-open intervals `[validFrom, expiresAt)`. A 30-day pack activated 3 Nov 2026 00:00 IST expires 3 Dec 2026 00:00 IST; display “Valid through 2 Dec 2026”. Date arithmetic uses calendar days in the entitlement timezone.
- The trip's passenger pickup instant must be inside the valid interval. Booking before expiry for a ride after expiry is rejected. Check both original service identity and actual changed pickup; operator changes beyond expiry use the compensation rule, not a surprise passenger loss.
- Booking horizon for flexible packs: proposed 5 calendar days ahead, constrained by published journeys, cutoff and expiry. Flexi reservations are allowed for their pre-generated coverage outside that horizon.
- Proposed quote TTL is 5 minutes; inventory/credit/payment hold TTL reuses the existing validated checkout hold configuration, with 5 minutes as a development default if none exists. Display the actual deadline; provider order validity cannot extend a seat hold implicitly. All TTLs are server-configured and revalidated on execution.
- Hold up to two nonterminal flexible packs: one active (or starting soon), one queued. Enforce across concurrent purchases and reserve a purchase slot during checkout. Failed checkout releases it.
- Queue activation is `PREDECESSOR_EXPIRY_OR_FINAL_USE`, not “available balance temporarily zero”. Outstanding future reservations count as reserved liability; they do not exhaust the predecessor merely by being booked. Allow pay-per-trip while all predecessor credits are reserved. Clearly explain this conservative rule.
- A predecessor is exhausted only after its final credit settles as used/forfeited and no reservations/holds remain. A queued successor activates once at that event or predecessor expiry. At activation recompute displayed dates from the stored duration/calendar rules and notify the user. Show estimated queue dates as estimates before activation.
- A cancelled predecessor ride cannot resurrect an expired pack or rewind a successor. Operator remedies after expiry are explicit adjustment/replacement entitlements with provenance. Never transfer an old credit invisibly into the queued pack.
- For initial release, customer cancellations after departure and expiry do not return usable credits. Eligible operator-cancelled reservations may receive a replacement credit valid for proposed 7 days from cancellation if the source pack is no longer usable. This is a separate compensation entitlement, not a cash refund or generic pack extension.
- No automatic renewal/payment mandate by default. “Buy again” is a new confirmed purchase. Build renewal settings only if an existing supported gateway mandate flow is explicitly configured; never label a purchase auto-renewing without a separate opt-in and revocation flow.

Holiday extension is an optional product/calendar feature, disabled by default unless admin enables it. When enabled, define eligible full-service shutdown days, show the computed expiry before payment, deduplicate later extensions and record their reason/calendar revision. Do not add every weekend or one cancelled journey as a holiday. No arbitrary carry-forward, pause or transfers in V2 default.

Legacy monthly validity is never recalculated by these rules. In particular preserve existing month-end dates including the supplied 31 Jan→27 Feb example.

## 7. Passenger purchase and use: complete screen flows

### 7.1 Main navigation and discovery

Add a Ride Packs destination reachable from Home and booking. Preserve existing navigation and guest browsing. Provide catalogue, “My Packs”, “Flexi Passes”, purchase history and help. Show an owned pack summary on Home with spendable/reserved/used counts, expiry and “Book a ride”. My Rides contains actual dated reservations, not a fake trip card for a standalone pack purchase.

Do not require precise passenger location to buy or use a pack. Manual city/route selection must work. Guests can inspect catalogue and rules; login is required to quote a personalized purchase/reservation. Preserve selected product/version, stops, date, trip/seat and checkout intent through OTP and app resume. Revalidate server availability and price afterwards.

### 7.2 Standalone pack purchase

Ride Packs → select city/scope if applicable → browse applicable cards → detail/rules → review purchase quote → login if needed → explicit policy acceptance → PhonePe/existing supported payment → server verification → pack purchase confirmation → My Pack.

Card requirements: title, credits/cap, validity, total, effective rate with denominator, intended frequency, badge, eligible coverage and sale state. Selected card and sticky “Proceed with selected pack” follow the screenshot's information hierarchy using QuickShuttle design tokens and accessible touch targets. Disable progression until valid selection. Do not use screenshot savings percentages as facts.

Detail/review must show exact activation or queued activation rule, expiry/estimate, route restrictions, daily limits, book-ahead window, seat supplements, personal use, cancellation fee and refund destination, unused-credit expiry, pack non-refundability, price/tax/offer breakdown and policy versions. Queue placement is prominent, not hidden after payment.

Purchase creates entitlement only. Do not consume a credit, hold a seat or issue a boardable ticket merely because a standalone pack was bought. Show a purchase invoice separate from a trip QR.

### 7.3 Purchase from a selected trip

Home/search → actual dated journey/direction → stops/seat or existing seat-first UI with retained state → choose payment product (`Pay per trip`, `Use my pack`, `Buy pack`, `Flexi`) → server quote → review → payment if due → confirmed reservation.

If buying a pack and booking the selected trip together, present two linked operations explicitly: pack purchase and first reservation. Use a transaction/saga so the paid pack remains usable even if the trip seat is lost after gateway settlement. Tell the user “Pack active; selected trip could not be booked”, and offer alternatives. Never show a confirmed ride when only the pack purchase succeeded. A pre-payment seat hold is short-lived and not guaranteed indefinitely by gateway callbacks.

### 7.4 Reserve with an existing pack

Search eligible journey → choose valid stops and seat → show “1 ride from [pack]” plus supplements/wallet use → quote → confirm → create dated reservation → display QR/PNR and updated balance.

Eligible pack selection is explicit if several exist; recommend earliest expiry, then oldest activation. Do not spend a non-eligible or queued pack silently. A balance-zero pack cannot make a new reservation even if the app cached a prior count. If blocked, explain whether credits are reserved, expired, exhausted, scope-ineligible or unavailable in that shift. Offer pay-per-trip without buying another unnecessary pack.

### 7.5 My Pack and My Rides

My Pack: initial credits, active holds, future reserved credits, used/forfeited, spendable, adjustment entries, pending cancellation fees, activation/expiry, eligible routes, reservation list and ledger history. Use plain labels and support links; do not expose internal accounting identifiers to passengers.

My Rides: independent dated outbound/return cards linked to their purchase/pass; actual service date, assigned bus/driver display allowed by existing privacy rules, stops, pickup, seat/capacity token, product badge, QR, tracking and manage options. A calendar filters reservations and shows Flexi dates, cancelled and past rides distinctly. A purchased pack does not guarantee a seat on an unreserved trip.

Preserve QR behavior for old monthly passes. V2 pack ownership card is never boardable. Only a paid/valid dated reservation produces a boardable identity; one scan cannot debit pack units again.

### 7.6 Round-trip pack use

Review both dated legs, each using one credit, potentially different seats/buses and pickup dates. Reserve both atomically where Mongo transactions cover inventory; otherwise use an explicit all-or-none saga with compensation before final confirmation. If only one leg is possible, ask the passenger to explicitly accept one-way and requote. Never debit two credits for a one-leg result. Cancelling one leg preserves the other QR and has one leg's fee/refund treatment.

## 8. Flexi Pass: scheduled reservations as a separate product

Flow: choose corridor and one-way/round-trip → choose refundable/Super Saver → weekly/monthly → start date → preferred weekday pattern → outbound and return services/stops/times → preferred seats and disclosed alternatives → inspect full dated calendar → price/policy review → payment → activate pass and all confirmed dated reservations.

Proposed calendar default: choose at least three weekdays from Monday–Friday and intersect them with actual running days. Weekly includes the next 5 matching available operating dates; monthly includes the next 20. Every included date is displayed before purchase, with derived final date. Weekend-enabled services may be offered only by a separately configured product. This is an explicit QuickShuttle hybrid scheduling choice; do not claim a precise match to every Cityflo city/app variant.

No phantom reservations for holidays or unpublished/cancelled journeys. Reject an unfulfillable calendar before payment. Generate/reuse `JourneyInstance` records over the whole proposed calendar, retaining their admin overrides. Reserve the selected count of actual operations; do not assume a 14/21-day existing generation window covers monthly/hybrid duration.

Use a durable fulfilment state if payment succeeds before the calendar is fully committed. Grant access only to confirmed reservations. If all-or-none fulfilment fails, compensate/reverse paid value through existing refund infrastructure; never leave a “fully booked pass” with silently missing dates. A passenger-accepted alternative calendar is a new quote.

Each reservation retains one allocated monetary amount, direction and fare/tax/discount allocation. Allocate paise deterministically with a stable largest-remainder rule so allocations exactly sum to the paid product total. Use those snapshots for refunds, never current admin price. For unequal outbound/return rates, use configured leg weights instead of blind 50/50.

Refundable Flexi proposed behavior: eligible early per-ride cancellation refunds that allocated amount less ₹59, with fee capped at the refundable monetary amount. It does not also restore a free ride. Same-route same-day rescheduling is free where supplements do not change; a move to another valid matching operating date is allowed within the purchased extension limit, subject to availability. Proposed extension limits: weekly at most 30 calendar days from start, monthly at most 75. Do not exceed these or service availability.

Super Saver proposed behavior: early or late passenger cancellation yields no monetary refund and no replacement credit, with no additional refund-processing cancellation fee. Same-day permitted rescheduling only. Public reference descriptions of limited free cancellations are inconsistent; implement optional per-shift allowance configuration but keep it disabled on published products until admin explicitly defines its benefit (e.g. replacement reservation), count, fee and expiry. A superficial “2 cancellations” label without defined value is unacceptable.

Cancelling an entire Flexi Pass means a batch preview of the remaining unboarded reservations, showing the total fee and total refund before confirmation. Default fee is per cancelled passenger leg, not one fee for the whole remaining month. Batch execution is idempotent and returns per-ride results; only successful cancellations affect totals. Disable future auto-generation before processing a pass closure so cancelled rides do not regenerate. Used/no-show reservations remain auditable.

Daily operations, tracking and driver duties remain attached to actual journeys. A pass purchase must not create its own driver duty, overwrite a linked schedule, or change the assigned driver's earnings as an incidental frontend change.

## 9. Cancellation, credit return and refunds: authoritative rule table

**Owner instruction:** an eligible passenger cancellation is at least 30 minutes before that passenger's scheduled pickup; cancellation fee is ₹50 plus ₹9 fee GST = ₹59 per passenger per cancelled one-way leg. It is not 18% of the whole trip fare. Fare GST is independently configured and must not automatically become 18%.

Use backend receipt time and the reservation's pickup timestamp, not bus origin time, app clock, GPS ETA or the legacy monthly purchase's first departure. Proposed boundary: exactly T−30:00 is eligible; T−29:59.999 is late. Store the applied cancellation quote/version and outcome.

| Reservation type | Eligible early passenger cancellation | Late cancellation / no-show |
|---|---|---|
| V2 cash/wallet single leg | Refund paid refundable amount minus up to ₹59; reverse associated eligible tax/discount allocation correctly | No fare refund; release seat if still operationally useful; no extra refund fee |
| V2 ordinary round trip | Apply rule separately to each selected eligible leg; retain historical fare allocation | No refund for late leg; other leg unaffected |
| V2 flexible pack | Restore one unit to the same pack and charge ₹59 separately; refund eligible monetary supplements per snapshot | Unit forfeited/used; no unit restoration, no extra cancellation fee |
| V2 refundable Flexi | Refund allocated paid leg value minus up to ₹59; no unit restoration as well | No monetary refund |
| V2 Super Saver | No refund/replacement by default; no additional fee for a zero-benefit cancellation | No refund/replacement |
| Existing legacy bookings | Retain purchased policy snapshot/current legacy contract | Do not retroactively replace by ₹59 policy |
| Operator-cancelled V2 trip | No passenger cancellation fee; restore pack unit or refund eligible paid/allocated leg value | Operator remedy must not be denied merely because passenger cutoff passed |

### 9.1 Pack fee collection: proposed explicit default

A pack unit is not cash. Returning one unit while also deducting ₹59 from a nonexistent trip payment is not an implementation. Implement these monetary and credit paths separately:

1. Show cancellation preview: “1 ride returns to your pack. Cancellation fee ₹50 + GST ₹9 = ₹59.” Show expiry of restored unit and refundable supplements.
2. On confirmed cancellation, atomically cancel reservation, restore its unit, release inventory and post a ₹59 cancellation-fee obligation exactly once.
3. Apply existing eligible monetary refund credit/wallet balance only with the passenger's explicit preview consent and correct netting entries. Never use promo credit as cash unless its contract permits fee payment.
4. If balance is insufficient, create an outstanding fee payable through the existing supported gateway; do not initiate an unauthorized external payment or put the wallet into an undocumented negative balance.
5. Cancellation remains completed if the fee payment fails or the user closes checkout. The restored unit is visible, and further V2 paid/pack bookings are blocked with “Pay outstanding cancellation fee” until settlement/authorized waiver. Existing confirmed rides remain valid; do not strand a passenger who already has a ticket.
6. Retry collection via explicit user action, not automatic repeated debits. Duplicate callbacks, repeated cancellations and app retries cannot charge twice.
7. Admin may waive with reason and audit. A later operator fault reclassification reverses/waives the fee; refund an already-collected fee to its original monetary source according to the remedy.

This receivable approach is a proposed QuickShuttle design default. Keep fee settlement strategy configurable if the owner instead selects prepaid fee-only cancellation; do not accidentally make cancellation impossible during a gateway outage. Include fee obligations in account deletion/support workflow without retaining unnecessary passenger data.

### 9.2 Refund arithmetic and destinations

- Monetary refund is never negative. If eligible refundable value is ₹40, total fee is capped at ₹40; split that capped gross into fee base/GST using configured tax-inclusive calculation and produce a valid breakdown. Do not show ₹59 charged when only ₹40 was retained.
- Example ₹200 paid single ride: ₹50 base fee + ₹9 GST, refund ₹141, absent separately non-refundable disclosed items. Return ₹141 to the selected permitted destination, not ₹200 plus a separate unnoticed charge.
- Sample pack: buy 10 credits for ₹1,680; reserve 2 → 8 spendable, 2 reserved. Cancel one eligible ride → 9 spendable, 1 reserved, ₹59 fee obligation. There is no ₹168 cash refund and no change in original pack receipt. Pay fee once; use the returned unit before its original expiry.
- Split payments restore wallet-funded and gateway-funded portions proportionately with deterministic paise allocation; do not refund more to a source than paid by it. Promotional discount is not cash refundable.
- Proposed monetary default: original paid source. Offer non-cash QuickShuttle refund credit only when existing wallet rules support it and the passenger explicitly chooses it in preview. A new closed-loop refund credit must not be presented as a bank account, transferable cash or unrestricted regulated wallet.
- Provider refund request, pending refund, completed refund and failed refund are distinct. A processing label is not bank receipt. Use documented provider timing/configuration; do not promise instant bank refunds.
- Proposed default: a successfully fulfilled pack purchase is normally non-refundable, including an active, unused or queued pack, subject to duplicate/failed fulfilment, operator service withdrawal, support remedies and applicable obligations. A successful purchase with no trip booked is not itself a payment failure. Show this before buying a waiting pack; the app must not imply an unconfigured cooling-off refund.
- Credits returned after a source entitlement has expired are recorded for audit but are not made spendable for a passenger late request. For operator cancellations use the separate compensation entitlement rule. Preserve entitlement lineage.

### 9.3 Rescheduling and cutoff-abuse prevention

Proposed QuickShuttle cutoff: changes allowed before passenger scheduled pickup (no post-pickup rescheduling initially). General reference pages mention a grace period, but a live boarding race is unnecessary for V2. Put this difference plainly in policy and app.

Flexible pack: same service day, same shift, same permitted route/stop scope; other date/route requires cancellation and rebooking with the disclosed fee. Refundable Flexi can move dates within its extension ceiling. New price/supplement difference must be quoted; any refund/extra collection uses original snapshots and confirmed authorization.

Use one replacement transaction: hold target inventory, validate entitlement and both pickup windows, atomically move reservation/slot and release old inventory; failure leaves the original ride valid. Keep credit committed once, never restore-and-spend in separate unguarded requests.

If the passenger reschedules after entering a non-refundable window, set permanent `passengerRefundLockedAt` with old pickup/reason. Moving to a later bus cannot reopen a passenger refund window. Repeated changes cannot clear it. Operator changes use a separate actor/reason pathway and cannot be mislabelled passenger changes. Boarded journeys cannot be rescheduled/cancelled into a new boardable ticket.

### 9.4 Operator changes

Scheduled instance cancellation, driver-duty auto-cancel and service withdrawal must trigger the same idempotent per-reservation remedy service, including new packs/Flexi and existing legacy branching. No fee for operator cancellation. Inform both passenger and support; keep the surviving return/outbound leg usable.

A material operator pickup change (proposed more than 10 minutes), incompatible bus replacement or invalidated stop permits a fee-free cancellation before that passenger's changed departure. Show this exception in the quote. It cannot be restricted by a passenger's ordinary late-refund lock. Reassignment/alternative service requires compatibility and customer notification/acceptance where the change is material.

Existing ordinary RETURN direction refund example remains: paid ₹250 with retained outbound ₹150 → cancelled return refundable value ₹100, not ₹125, before whatever purchased cancellation policy applies. Preserve existing operator hold/restart behavior for legacy ordinary RETURN; use an explicit versioned V2 operator policy rather than silently applying its 24-hour operational hold to every new pack.

## 10. Backend domain model and invariants

Adapt actual Mongoose conventions and collection names after inspection. The following are domain contracts, not a demand to duplicate entities that already exist. Centralize shared services instead of adding all logic into the existing large controllers.

| Entity | Minimum stored contract |
|---|---|
| Product / ProductVersion | Catalogue fields from section 4; immutable published revision; public eligibility and policy references |
| ProductPriceVersion | Product revision, scope, currency/paise, tax mode, offer rules, effective dates; no ambiguous overlapping published price priority |
| ProductPurchase | Owner, product/version, purchased scope/price/tax/policy snapshots, quantity, activation choice, source channel, quote ID, order/payment references, state, receipt; no boardable QR |
| Entitlement | Owner, purchase, kind `FLEXIBLE_PACK`/`SCHEDULED_FLEXI`/`COMPENSATION`, validity/timezone, cap, status, predecessor, activation, purchased rules, optimistic version |
| CreditLedgerEntry | Append-only event, entitlement, signed bucket deltas, reservation/operation ID, actor/reason, effective/recorded timestamps, reversal reference |
| RideReservation | Owner, entitlement/source purchase or pay-per-trip order, actual journey instance, schedule/direction, serviceDateKey/shiftKey, ordered stops/pickup timestamp, seat/token, state, inventory hold, source policy version, value/supplement snapshot, QR/PNR version, cancellation/refund lock |
| ReservationGroup | Ordinary round trip/Flexi grouping, explicit leg IDs, total/allocated monetary value, fulfilment state; never an extra inventory claim |
| InventoryClaim | Actual journey/seat or open capacity token, optional segment scope, reservation/hold reference, expiry/state; shared with legacy query adapter |
| AccountServiceSlotClaim | Owner, local service date, shift, policy class, reservation/hold, active/terminal use; serialized across entitlements |
| BoardingClaim | Reservation/ticket, actual dated journey, driver, boarding timestamp, online/offline provenance, unique operation key |
| FeeObligation | Owner, cancellation operation, gross/base/tax in paise, assessed/paid/waived/reversed amount, status and policy version |
| RefundOperation | Original payment allocations, reservation/purchase, requested/processing/completed/failed states, gateway IDs, retry metadata and unique business operation |
| PolicyDocumentVersion | Type, locale, immutable body/hash/version, effective date, publication metadata and applicable products |
| PolicyAcceptance | Owner, purchase/quote, exact version IDs/hash and acceptance time/channel; minimal necessary audit metadata |
| OutboxEvent / InboxEvent | Transactional domain side effects / deduplicated payment and operational callbacks |
| AdminAuditEntry | Actor/role, action, target/version, redacted before/after, reason, correlation ID, timestamp |

Use existing `Transaction`, `Refund`, wallet and invoice infrastructure where suitable. Extend their target linkage through a discriminated target (`LEGACY_BOOKING`, `PRODUCT_PURCHASE`, `RIDE_ORDER`, `CANCELLATION_FEE`) or equivalent backward-compatible contract. Do not assume a new purchase has a legacy `bookingId`; do not break admin reports/refund routes that currently require one. Old IDs remain resolvable.

If existing UI/driver APIs require a `Booking`, create one V2 compatibility projection referencing the canonical reservation; designate exactly one inventory/ledger owner. Do not count both the projection and reservation as two passengers. Version presentation models, authorization and refund routing explicitly. Document `entitlementVersion` or source discriminator on all shared query paths.

### 10.1 Credit buckets and conservation

For each flexible-pack or compensation entitlement use nonnegative integer buckets. Scheduled Flexi has allocated paid reservations, not a second spendable fungible pack balance; its cancelled monetary value is tracked in refund/accounting state and cannot be turned into available units as well.

`granted + net_authorized_adjustments = available + held + reserved + used + forfeited + expired`.

Every move is an append-only ledger event plus an atomic materialized-balance update. `available` is spendable; `held` is temporary checkout use; `reserved` is confirmed future use; `used` is boarded/completed; `forfeited` is late-cancel/no-show; `expired` is unspent value whose validity ended. Authorized negative adjustments cannot take committed/used units away.

Transitions:

- Purchase activation: grant → available.
- Create short hold: available → held and inventory/slot hold acquired together.
- Confirm reservation: held → reserved (or atomic available → reserved when no monetary checkout is required).
- Hold failure/timeout: held → available if valid, otherwise expired; release inventory/slot.
- Boarding: reserved → used exactly once; driver scan does not spend a second available unit.
- Eligible passenger cancellation: reserved → available, assess fee once, release inventory/slot; if expired follow explicit nonspendable/restoration rule.
- Late cancellation/no-show: reserved → forfeited once.
- Operator cancellation: reserved → available while valid. After source expiry, move the source reservation's reserved unit to its expired bucket with an operator-remedy reason and grant one separately linked compensation unit exactly once; report that reason separately from ordinary unused expiry. Reverse any already-settled charge only if a valid operator remediation event requires it. Boarded service disruption uses its own compensation decision, not a second automatic pack refund.
- Expiry: available → expired; outstanding held/reserved entries remain traceable. A reserved ride legitimately within validity is not invalidated only because a processing job runs late.

Never use floating-point quantities. Refunded/reversed events have unique business keys; restore a unit at most once even if passenger cancellation, operator cancellation and gateway webhooks race. Refund-lock affects benefit, not permission to release inventory or keep an audit record.

### 10.2 Required uniqueness and indexes

- Unique product code + version; unambiguous effective-price matching.
- Unique payment provider order/event identity and refund business operation key.
- Unique idempotency key per actor/operation plus request fingerprint; a different payload using the same key conflicts.
- Unique live seat/token claim per dated journey/seat (and correct overlapping segment protection if supported).
- Unique live account day/shift claim; keep terminal usage where policy requires it. A naive unique index on `status` is insufficient if several active statuses exist.
- Unique boarding consumption identity per reservation/ticket; if reassignment changes journey identity keep the reservation consumed flag authoritative too.
- Unique ledger business event key and compensation/fee cancellation key.
- Query indexes on owner/state/expiry, purchase/payment target, entitlement/reservation, journey/date/status, refund reconciliation and outbox retry.

A TTL index is cleanup, not an eligibility guard. Code checks `expiresAt/lockedUntil` on every command even before TTL removes records. Financial/ledger/policy acceptance records must not be deleted by a generic hold TTL.

MongoDB multi-document transactions require a replica set in supported deployments. Verify this prerequisite; tests must use an appropriate environment. If unavailable locally, provide setup instructions and fail the transactional feature clearly; do not silently run unsafe nontransactional double-spend logic. External gateway calls are outside database transactions and use a persisted saga/outbox.

## 11. State machines and concurrency behavior

Define explicit transition tables, allowed actors and compensations. Suggested states:

- Purchase: `CREATED → PAYMENT_PENDING → PAID → FULFILLING → FULFILLED`, with `FAILED`, `EXPIRED`, `FULFILMENT_FAILED`, `REFUND_PENDING`, `REFUNDED`, `PARTIALLY_REFUNDED`, `CHARGEBACK_REVIEW` as applicable.
- Entitlement: `PENDING_ACTIVATION`, `QUEUED`, `ACTIVE`, `EXHAUSTED`, `EXPIRED`, `SUSPENDED`, `CLOSED`. Suspension requires reason and does not quietly erase paid value.
- Reservation: `HELD → CONFIRMED → BOARDED → COMPLETED`; terminal alternatives `HOLD_EXPIRED`, `CANCELLED_PASSENGER`, `CANCELLED_OPERATOR`, `NO_SHOW`; distinguish refund/fee status from reservation status.
- Fee: `ASSESSED → PARTIALLY_PAID/PAID`, `WAIVED`, `REVERSED`; provider payment attempts tracked separately.
- Refund: `REQUESTED → PROCESSING → COMPLETED`, with retryable/permanent failure and manual-review state. A failed attempt does not mark refund complete.

Commands must atomically guard expected state and balance. Fetch-then-decrement without a conditional update/transaction is insufficient. Lock inventory, credit and account slot in a stable order with bounded retries and a deterministic conflict response. Do not hold database transactions open through network calls.

Test conflicting operations: last credit on two devices, same seat by legacy/V2 customers, queued purchase twice, cancel versus board, cancel versus operator event, expire versus reserve, refund versus dispute and reschedule versus payment success. Return consistent server state and actionable error; no negative balance or two successful owners for the same exclusive seat.

### Payment settlement failure cases

1. Duplicate valid success callback: return prior success, issue one entitlement/receipt, no duplicate earnings.
2. App says success but provider cannot verify: pending, not active.
3. Callback arrives after local timeout: reconcile provider-authoritative payment, fulfil only if safe; otherwise retain pack purchase if valid and compensate failed ride separately.
4. Payment captured, catalogue price changed: honour the still-valid locked quote/version; never silently upcharge or rewrite the purchased policy.
5. Amount/currency/order/customer mismatch or invalid signature: reject/quarantine; no entitlement.
6. Debit wallet plus gateway: one persisted allocation plan; retry cannot debit wallet again. Compensate wallet allocation when external payment fails as designed.
7. Reservation supplement payment fails: release hold/return credit and preserve the owned pack; do not mark a boardable ride paid.
8. Refund request times out: reconcile by refund operation ID before retrying a potentially duplicate provider refund.
9. Chargeback after credits used: preserve usage/financial evidence, flag dispute/suspend only under policy; do not delete logs or silently debit unrelated funds.
10. App killed/reinstalled: retrieve order/purchase/reservation state from server with authorization; never rely on local “success” flags.

Use the existing PhonePe integration and current official provider contracts in the repo. Never invent endpoints, signature schemes or production credentials. Add adapters/tests and describe unavailable provider configuration honestly.

## 12. API contracts and error handling

Preserve existing `/api/app`, `/api/driver`, `/api/admin` auth/middleware and legacy routes. Add versioned capability where required, with a compatibility/capability response for old clients. The paths below are a proposed coherent contract; align names with actual conventions and update all clients/docs together.

### Passenger APIs

| Method and path | Purpose |
|---|---|
| `GET /api/app/ride-products?cityId=&routeId=&journeyInstanceId=` | Public published catalogue and route-specific price/availability; no private ownership data |
| `GET /api/app/ride-products/:code` | Published detail, coverage and current policy summaries |
| `POST /api/app/product-purchase-quotes` | Personalized authoritative price, activation/queue, tax, scope, policies, expiry and required acceptance |
| `POST /api/app/product-purchases` | Idempotent purchase/order from valid accepted quote |
| `GET /api/app/product-purchases/:id` | Authorized payment/fulfilment state and recovery actions |
| `POST /api/app/product-purchases/:id/verify-payment` | Provider-backed reconciliation; never trust client status |
| `GET /api/app/my-entitlements` | Active/queued/past purchases and balances |
| `GET /api/app/my-entitlements/:id` | Owned pack/pass details, snapshots, calendar, policies |
| `GET /api/app/my-entitlements/:id/ledger?cursor=` | Paginated, customer-safe usage/adjustment history |
| `POST /api/app/ride-quotes` | One/multiple explicit dated legs, selected funding source, supplements and policy summary |
| `POST /api/app/ride-reservations` | Idempotent inventory + entitlement reservation using quote |
| `GET /api/app/ride-reservations?date=&cursor=` | Owned dated rides; adapt existing My Bookings response |
| `GET /api/app/ride-reservations/:id` | Owned ticket, actual assignment, manage eligibility, safe QR only when usable |
| `POST /api/app/ride-reservations/:id/cancellation-quotes` | Deadline, fee/base/tax, monetary sources or credit restoration, operator exception |
| `POST /api/app/ride-reservations/:id/cancel` | Execute accepted still-valid quote atomically |
| `POST /api/app/ride-reservations/:id/reschedule-quotes` | Validate replacement, fee/price difference and refund-lock impact |
| `POST /api/app/ride-reservations/:id/reschedule` | Atomic replacement with old reservation protected on failure |
| `POST /api/app/flexi-quotes` | Entire validated actual calendar and price allocation |
| `POST /api/app/flexi-purchases` | Payment/fulfilment saga with accepted calendar |
| `POST /api/app/flexi/:id/closure-quotes` and `/close` | Preview and execute remaining-ride cancellations |
| `GET /api/app/fee-obligations` | Owned unpaid fees and history |
| `POST /api/app/fee-obligations/:id/payment-orders` | Explicit fee checkout, idempotent settlement |
| `GET /api/app/policies/:type?version=&locale=` | Current/exact immutable policy content |
| `GET /api/app/entitlements/:id/calendar?from=&to=` | Bounded, authorized date-resolved reservations/assignments including legacy adapter |

Existing ticket/tracking endpoints may accept `reservationId` in addition to authorized `bookingId`; never replace ownership validation with knowledge of either identifier. An owned pack with no reservation does not authorize private tracking on every bus.

### Example command shapes

```json
{
  "quoteId": "server-generated-quote-id",
  "productVersionId": "published-version-id",
  "acceptedPolicyVersions": ["ride-pack-v2", "cancellation-v2"],
  "idempotencyKey": "client-generated-stable-operation-id"
}
```

```json
{
  "quoteId": "ride-quote-id",
  "funding": {"type": "ENTITLEMENT", "entitlementId": "owned-id"},
  "legs": [
    {"journeyInstanceId": "dated-id", "pickupStopKey": "A", "dropStopKey": "B", "seatId": "A3"}
  ],
  "idempotencyKey": "new-reservation-operation-id"
}
```

Amounts, validity, scope and ride count submitted by a client are never authoritative. Bind a quote to owner, request fingerprint, product/rule revisions, inventory context and short expiry. A quote is not an indefinite seat guarantee. Verify changed stop/bus/time/catalogue versions at execution; return requote rather than a silent mutation.

### Admin APIs

CRUD draft products/prices/scopes/policy drafts; publish/version/duplicate/pause/archive; preview for city/route/user context; purchases/entitlements/reservations with filtering; ledger and fee inspection; reasoned credit/expiry/fee adjustments; compensation execution; refund status/retry through supported provider workflow; service-calendar/shift configuration; analytics/export; permissions/audit history. Add explicit routes under `/api/admin/ride-products`, `/product-prices`, `/entitlements`, `/ride-reservations`, `/ride-policies`, `/fee-obligations`, `/ride-plan-reports` or established equivalents.

### Error contract

Return stable machine codes and a localized user message, correlation ID, safe current state and permitted next action. Cover `QUOTE_EXPIRED`, `PRODUCT_PAUSED`, `PRICE_CHANGED`, `NO_APPLICABLE_PRICE`, `SCOPE_NOT_ELIGIBLE`, `PACK_QUEUED`, `PACK_EXPIRED`, `NO_AVAILABLE_CREDITS`, `SHIFT_LIMIT`, `TRAVEL_OVERLAP`, `SEAT_UNAVAILABLE`, `INVALID_STOP_PAIR`, `PICKUP_CUTOFF_PASSED`, `REFUND_LOCKED`, `ALREADY_BOARDED`, `FEE_PAYMENT_REQUIRED`, `PAYMENT_PENDING`, `POLICY_ACCEPTANCE_REQUIRED`, `IDEMPOTENCY_CONFLICT` and `VERSION_CONFLICT`.

Do not return provider secrets, raw stack traces, another passenger's booking data or internal monetary ledgers. Rate limit purchase/cancel/quote/payment/scan routes appropriately while allowing idempotent retries.

## 13. Admin frontend: real screens and working actions

Build working pages integrated with backend/RBAC using current admin design/navigation patterns. Every save/publish/adjustment action needs loading, validation, success/error state and fresh server data. No local-only arrays or fake balances.

### Catalogue and editor

List products with family, published version, price/scope, status, sale dates and action permissions. Filter by city/type/status. Editor sections: Basics; Coverage; Credits/Validity; Pricing/Tax; Booking limits; Cancellation/Refund; Calendars/Activation; Marketing; Policy links; Preview/Publish.

Inputs include all catalogue fields from section 4. Admin can choose all eligible routes, subsets, corridors, stop pairs and reverse inclusion explicitly. Show excluded categories. Price priority is deterministic: exact configured scope over broader scope; reject ambiguous overlapping published records. Missing/zero price is unavailable, not free. Free promotional products must use an explicit auditable free-product mode and eligibility, not accidental zero amounts.

Card preview and checkout preview must consume the same server pricing and rules as mobile. Show “sample”, “draft” and caps accurately. Publishing validates required price, fare-tax configuration, fee policy, policy documents, coverage, calendar, timezone and all claims/savings. Changes to a published product create a version and show what existing customers retain.

### Operations

- Purchase detail: owner-safe information, purchased terms, receipts/payments, fulfilment, activation/queue, balance buckets and ledger.
- Reservation detail: actual trip, passenger stops, seat, paid source, cap debit, QR issuance state, boarding, cancellation reason, refunds, fees and timeline.
- Exception queue: paid-unfulfilled purchases, lost seat after payment, stuck refunds, failed callbacks, inconsistent ledger/inventory, operator compensation and pending earnings attribution.
- Adjustments: form for units/expiry/fee waiver/replacement compensation with reason, impact preview, permission and immutable audit. No direct “edit remaining balance” textbox that bypasses ledger.
- Daily editor integration: before bus/route/time/status change show affected reservations and legacy passes, incompatible seats/stops, remedies and notification count; reject unsafe changes atomically.
- Refund management: existing `PaymentManagement.jsx` handles new target types, original payment allocations, fee-tax invoice, status/retry and provider permissions. Manual “mark completed” must not fabricate gateway money movement.
- Policy manager: draft/version/localization/preview/publish/effective date, product applicability and acceptance counts. Policies in apps/site always resolve exact purchased versions.
- Reports: gross pack sales, tax components, refunds completed vs pending, credit utilisation/expiry, outstanding cancellation fees, operator cancellations, sold/unfulfilled, and driver attribution separately. Do not label all cash collected “driver earnings” or pack sales “completed ride revenue”.

### RBAC

Use existing roles; introduce scoped permissions where absent: catalogue read/edit/publish; policy publish; finance refund/retry; credit adjustment; fee waiver; operations change; audit/report access. Client-side button hiding is not authorization. Support agents should not change product prices or erase financial audit logs. Sensitive exports are permission-checked and redacted by purpose.

## 14. Driver app, manifests and boarding

Reuse existing independently dated outbound/return duties, T−30/T−28/T−26 alerts and T−15 unaccepted-duty handling unless current source/owner explicitly changes them. Pack work does not redesign driver duty acceptance, escalation or GPS storage.

Manifest combines ordinary legacy bookings, old monthly entitlements and V2 dated reservations into one deduplicated passenger list. Display personal pack/Flexi badges, actual boarding/drop stops, seat, payment-valid status and direction. Never list every pack holder on every eligible route; only actual reservations are boardable.

New reservation QR/PNR is bound to owned reservation/ticket, dated operation or authorized reassignment lineage, and paid/active status. Use existing secure QR approach with server-issued opaque or signed identifiers; keep keys server-side and version formats. Scan verifies driver assignment, selected actual journey, eligibility, not cancelled, not already consumed, and ticket identity. No raw payment payload or passenger private information inside a scannable QR.

Claim boarding atomically. A whole-group scan consumes only its explicit active ticket members; later per-ticket scan cannot reuse them. V2 scanning moves reserved→used once; never decrement spendable credits when scanning. Repeated success after network retry returns the previous boarding result or clear already-boarded state, not another debit.

Preserve old monthly QR validation by its old plan version, validity, recurring days, schedule direction and per-day per-seat logs. Do not force a legacy pass QR to become a single-use V2 ticket. Preserve ordinary RETURN completion behavior.

Offline: download a dated, versioned manifest with valid reservation identities and known revocations. Local scans enter a queue with stable operation IDs. Sync revalidates authoritatively. Explain provisional offline acceptance/conflicts; two disconnected devices cannot guarantee global duplicate exclusion. A cancelled reservation cached in an old manifest is a known offline risk; enforce refresh/expiry rules, disclose conflict to driver/support, and never silently award a second credit because sync rejects a stale scan.

Update driver screens and API adapters for new IDs without losing assigned journey context or mixing master schedule IDs with dated instances. Test app resume, offline recovery and independent return duties on Android/iOS. Driver earnings presentation follows section 16, not an assumption that every manifest line is a new payment.

## 15. Tracking, dated calendar and notifications

Add a bounded calendar API/view for legacy passes and V2 scheduled reservations. Legacy calendar uses stored validity/running-day snapshots and actual dated instance resolution; it does not need to create fake paid bookings for all dates. V2 pack calendar shows only reserved/used dates; unbooked days are not free automatic entitlements.

For selected date and direction load that instance's actual assigned bus/driver/time/status. Tracking checks reservation ownership or legacy entitlement for that exact date/direction. Prefer instance GPS; accept a schedule mirror only when `last_location_journey_id` matches. Keep existing verified-fix freshness/accuracy behavior and stale-response cancellation when changing direction/date. A future ride shows no invented live fix; a past ride may show last known position with timestamp if authorized and retained.

No full historical GPS playback is required by this pack change. Do not append unbounded GPS arrays. Continue latest-fix updates and existing socket/poll/background lifecycle. Any later route-history feature requires a separate scope/retention/storage design.

Use a transactional outbox and event IDs for notifications: pack purchase/activation/queue transition; first reservation; low balance; expiry warning; completed fee payment/outstanding fee; cancellation credit/monetary refund; refund failure; operator change/cancellation; Flexi fulfilment failure. Respect OS notification permissions and existing preferences. Do not send marketing messages by default or pretend delivery succeeded from an enqueue alone. Trip alerts are date/direction/reservation aware and deduplicated; return pickup remains the correct reverse stop.

## 16. Earnings, accounting and existing approved financial rules

**Never change the owner's existing legacy monthly driver attribution:** full paid amount once to the booking-time outbound assigned driver on payment/recognition day; completed refunds reduce that attribution; future reassignment or scans do not redistribute it. Preserve `earningDriverId`, `earningRecognizedAt`, timestamps and reporting fallback. Do not give the return driver an automatic second share.

A standalone multi-route pack can be bought before any driver is selected. Therefore the old “booking-time assigned driver” rule has no defined driver for that sale. Do not invent one, silently assign first-use driver the whole pack, or multiply earnings by scan count.

Proposed implementation default: record new unassigned pack receipts in a separate unallocated entitlement-funds/reporting bucket; keep them out of payable driver earnings until an explicit owner-configured policy exists. Implement a clear allocation-policy interface and report queue, not fictional payouts. This is a reporting safeguard, not a claim about statutory revenue recognition. Reservation usage can have analytical value allocation without becoming payable driver income.

Admin must explicitly configure one supported new-product attribution policy before payout automation includes those products, for example purchase-attributed driver where a real agreed anchor exists, or a separately approved allocation per fulfilled ride. Do not enable either by inference. Show sample impact and version the choice. A finance configuration gap blocks only that automated payout behavior and affected products if the owner's launch policy requires it; it must not block building/testing the catalogue and booking system.

Likewise, new Flexi upfront attribution to the chosen first outbound driver is a possible explicit policy, not silently inherited approval for every new product. Keep legacy behavior intact while recording new-product amounts as unallocated until selected. Chargebacks, monetary refunds, pack-credit restorations and fee revenue are different entries. A credit return alone does not move cash from a driver. A ₹59 cancellation fee is not automatically driver earnings.

Provide reconciliation views tying product purchase cash, wallet allocation, refunds, fees, entitlement usage and attribution to unique source transactions without double counting. Accounting reports must distinguish receipt allocation from actual external bank payouts.

## 17. Prices, offers, taxes, invoices and honest marketing

Use server-only pricing. Resolve price from product revision, purchase scope, service/category and active sales context. Snapshot amounts/rules in the quote and purchase. Do not let mobile select a cheaper arbitrary `priceVersionId` for an ineligible scope.

Proposed example seeds treat screenshot totals as customer-payable totals for UI comparison, consistent with the current app's inclusive fare presentation. Their actual base/GST split requires admin-configured fare tax treatment; production publishing is unavailable until configured. The owner supplied 18% only for the ₹50 cancellation fee. Do not infer a bus-fare, pack-supply or seat-supplement GST rate from it. Have the actual applicable invoicing/tax setup reviewed before publication; no claim of tax compliance from this engineering spec.

Money arithmetic uses integer paise or a tested decimal library at defined boundaries. Round tax/discount/allocation deterministically, reconcile line totals, retain calculations and ensure receipts/credit notes/refund reports agree. Discounts are allocated proportionately to affected legs; refund uses net paid allocation. A free promo unit has no cash refund value.

Show effective per-ride rate as `net displayed pack price / disclosed units or cap`. ₹4,800/50=₹96 only at full cap; ₹13,950/150=₹93 at full cap. “Save X%” requires an applicable comparable standard fare and identical tax/supplement basis. Compute percentage from the quote's reference fare and a declared rounding rule. Do not copy the screenshot's 29/36/39/48/63/64 percentages as universal values or derive a fictitious reference fare to make them match. If comparable fare is absent, hide savings instead of misleading users.

Trial labels are admin-controlled offers with explicit account eligibility, scope, expiry, usage limits and stacking. Do not apply trial status to every account merely because the screenshot says Trial Offer. Starter 3 Rides is not automatically a free trial.

Issue separate records for pack purchase, additional trip monetary charges, cancellation fee invoice and refund/credit note as appropriate. A zero-new-cash pack redemption is not another full-price captured sale. Printable/email receipt delivery uses existing enabled channels and user privacy preferences; no fabricated payment success.

## 18. Customer policies, privacy and help: implement actual pages

“Privacy Policy” is for personal data. Product usage, expiry, restrictions and cancellation belong in separate ride-plan terms. Implement both, linking them from catalogue details, checkout, My Pack, My Rides, Help/More and the existing public website. Do not hide a fee in a privacy document.

Required policy types/pages, adapting to the site's actual route conventions:

1. Ride Pack Terms & Fair Usage, including each purchased pack's cap/scope/validity.
2. Flexi Pass / Subscription Terms, separately refundable and Super Saver.
3. Cancellation, Rescheduling & Refund Policy, replacing contradictory V2 copy while retaining legacy purchased versions.
4. Privacy Policy addendum for packs, dated reservations, payment and driver verification.
5. General Terms update covering versioned purchases and personal-use entitlements.
6. FAQ / How Ride Plans Work with examples, plan comparisons and fee calculator.

Policies must be server-versioned, localized consistently (English/Hindi support using existing i18n), accessible without login and retrievable by exact purchased version. Store acceptance for applicable purchase terms with timestamp and content version/hash. Display privacy notice separately; optional marketing/location permissions are not bundled into purchase consent. Do not require accepting revised commercial terms retroactively to view an already-paid legacy ticket.

The policy renderer should compose truthful text from versioned rules or validate policy claims against the same config, so admin cannot publish “free cancellation” while the quote charges ₹59. Where rich-text editing is supported, sanitize HTML, prevent script injection and run rule-summary consistency checks on publish.

### 18.1 Original customer wording to adapt and localize

The following is a starting content specification for QuickShuttle, not copied Cityflo legal text. Replace tokens from validated published configuration. Keep in draft if required legal identity, contacts, tax or retention facts are missing. Do not publish placeholders or claim features the code does not implement.

**Ride Pack Terms — core draft**

“A QuickShuttle Ride Pack is a prepaid personal entitlement to reserve the number of one-way journeys shown before purchase. Your pack does not automatically reserve a seat. Each confirmed one-way reservation commits one ride; travelling out and back uses two rides. You must reserve an available eligible service before boarding.

“Your purchase summary shows the eligible network or route restrictions, activation date, expiry, maximum usage and any extra seat charges. A general pack can be used on different eligible routes. A restricted pack can be used only within its stated coverage. A pack cannot be shared between passengers, transferred or exchanged for cash under the normal product rules.

“Plans called Unlimited have a stated usage cap. Your selected plan allows up to {{creditCap}} one-way reservations that are ultimately used or forfeited within {{validityDays}} days, subject to availability and the displayed day/shift limits. Cancelled rides are handled under the cancellation policy. The per-ride rate assumes full use of the displayed cap; actual value depends on your travel.

“You may hold the active and waiting packs allowed in your purchase summary. A waiting pack starts under its displayed activation rule. Its dates may be estimated until activation. Unused rides normally expire and do not carry forward. Holiday or operator compensation applies only as described for your purchased plan. An old pack is not automatically renewed or charged again.

“Cancelling an eligible reservation at least 30 minutes before your scheduled pickup returns one ride to the same valid pack and incurs a ₹50 cancellation fee plus ₹9 GST, totalling ₹59 per one-way passenger reservation. This is a credit return, not a cash refund of the pack price. If the fee cannot be settled from an approved source, it remains payable; existing confirmed trips remain valid, but new V2 bookings may be unavailable until it is paid or waived. The app previews this before you confirm.

“Late cancellation or missing a ride consumes that ride without a credit return. Operator-cancelled trips do not attract the passenger cancellation fee. If the original pack is no longer usable when an operator remedy is processed, a separately identified replacement entitlement may be issued under the displayed remedy terms.

“Once a pack purchase has been successfully fulfilled, it normally cannot be refunded, including if the pack is unused or waiting to activate. Duplicate charges, failed fulfilment, operator service withdrawal and applicable customer remedies are handled separately through Support. Contact {{supportContact}} for help and quote the purchase or reservation reference.”

**Flexi Pass Terms — core draft**

“A Flexi Pass schedules the dated journeys shown in your purchase calendar on the selected route, stops and service pattern. Weekly and monthly describe the number of included operating dates shown in your plan, not a guarantee of every calendar day. A round-trip operating date has two separately identifiable one-way reservations. Check each date, direction, seat or open-seating arrangement and final date before payment.

“Your Refundable or Super Saver variant is shown before purchase. For a Refundable ride cancelled at least 30 minutes before scheduled pickup, the eligible allocated paid value is refunded after a cancellation fee of ₹50 plus applicable fee GST, normally ₹59 in total, capped at the eligible refundable value. A Super Saver passenger cancellation has no monetary refund or replacement under its purchased default rules. Any separately published limited-cancellation benefit will be displayed before purchase.

“Permitted changes depend on the purchased plan, availability and the limits displayed in Manage Ride. Moving a passenger ride after entering the non-refundable window does not reopen its refund eligibility. Each remaining ride cancelled during whole-pass closure is assessed under its own rule and fee; the total is shown before confirmation. There is no automatic renewal without a separately accepted payment mandate.”

**Cancellation & Refund Policy — core draft**

“The cancellation deadline is calculated using your passenger pickup time and our server's receipt of your request. A request received exactly 30 minutes before scheduled pickup qualifies for the early-cancellation rule. Requests received later do not qualify for a passenger fare refund or pack credit return, except a specific operator-change remedy shown in the app.

“For an eligible cash-paid or Refundable Flexi reservation, the fee is retained from that reservation's refundable paid value; the refund cannot be negative. For a pack reservation, one ride is restored and the cancellation fee is a separate monetary obligation. An out-and-back booking has two legs; each selected cancelled leg is assessed separately. Your preview shows fee base, GST, net monetary refund or ride return, destination and any balance due.

“Where QuickShuttle cancels an unboarded trip or offers a qualifying operator-change remedy, we do not charge the passenger cancellation fee. Monetary refunds return to the permitted original sources or an explicitly selected eligible QuickShuttle credit. A refund may pass through Requested, Processing, Completed or Failed states; bank/provider processing is not instantaneous. The status screen and Support provide updates. A refund request does not itself prove the money reached your account.

“Already-used journeys, undisclosed third-party losses and unused expired pack units do not automatically become monetary refunds. Your purchased policy version and applicable customer remedies remain available. Legacy monthly passes retain their original stored validity and purchased conditions unless you explicitly accept an offered conversion.”

**Privacy Policy addendum — core draft**

“When you buy or use a ride plan, QuickShuttle processes account and contact information, product purchases, policy acknowledgements, payment-provider references, credit balances, dated reservations, boarding verification and cancellation/refund/support records to provide the service, maintain your balance, prevent duplicate use and handle payments and support.

“Payment processing is handled through the enabled payment providers. We do not need to store your card security code or UPI PIN. Your driver receives only the journey and passenger verification information needed for your reserved trip; owning a pack does not place you on every driver's passenger list.

“Passenger location access is optional for features that use your position. You may search manually without granting location access. Driver bus location is used for operational tracking under the driver service's permissions. The current feature uses latest/last-known bus location; it does not promise a full historical passenger location trail.

“Our published policy identifies the actual service providers, purposes, retention/deletion arrangements, security measures, access/correction/deletion and grievance request channels, and relevant international processing where applicable. We keep financial or dispute records for applicable obligations while minimizing or removing other personal information when it is no longer needed. Removing an account does not delete a required payment audit trail or instantly cancel an outstanding provider refund. Contact {{privacyContact}} or {{grievanceContact}} through the published request process.”

### 18.2 Privacy engineering and publication requirements

Before publishing, derive actual data categories/subprocessors/hosting/retention from this repo's SDKs and deployed configuration; do not invent provider names, storage regions, retention years or a grievance officer. Confirm legal identity and support contacts from existing verified business configuration. Give unresolved values an admin readiness status and keep only the affected legal page draft.

Implement least-privilege ownership checks, TLS using existing infrastructure, secrets outside client bundles, encrypted sensitive storage where supported, log redaction, pseudonymous telemetry, minimal driver manifest PII and account request handling. Do not log full QR payloads, payment credentials, OTPs or precise passenger location in analytics. Audit financial changes without preserving unnecessary profile data forever.

Do not introduce background passenger location tracking or a new marketing SDK as part of ride packs. Update Android/iOS permission explanations and privacy disclosures only to match actual behavior. Check applicable Indian privacy provisions and their commencement at release; do not claim that every provision in a published rules document is already effective. These drafts and the owner-specified fee tax are inputs for business/legal review, not a blanket legal-compliance certification.

### 18.3 Minimum FAQ examples

Explain “pack versus Flexi”, eligible multi-route use, one-way versus two credits for return, capped unlimited label, choosing an active/queued pack, validity start, five-day booking horizon, seat availability/supplements, personal use, ₹59 early fee, late/no-show, restored credit expiry, pending fee payment, operator cancellation, refundable versus Super Saver, original payment refund timing, no automatic renewal and legacy pass preservation. Use examples with the same arithmetic as section 9.

## 19. Migration and compatibility: preserve paid customers

Use expand → backfill metadata/adapters → dual read → guarded V2 write → gradual rollout. Migration is not a delete-and-recreate exercise. Build and run a read-only dry-run report before any mutation. Production data mutation/deployment is a separate action from local implementation.

Required legacy preservation:

- All existing `MONTHLY` Booking IDs, payment/refund links, owner, stored `validFrom`/`validUntil`, recurring-day snapshots and allowed directions.
- Booking PNR, per-seat QR/PNR, ticket identities, original seat entitlements and boarding logs.
- `scheduleId`, paired/return links, original journey IDs and stable recurrence identity.
- `fareSnapshot`, `earningDriverId`, `earningRecognizedAt`, original paid/recognized value and completed refund history.
- Current independent direction tracking/duty/manifest behavior and existing assigned bus/route/driver overrides.

Mark/adapt old records as `LEGACY_MONTHLY` without turning them into an arbitrary number of remaining credits. Legacy passes continue through their stored expiry and existing purchased cancellation policy. Old apps retain access to old tickets; an app upgrade must not invalidate QR/PNR. Do not run the new fixed-30-day expiry helper against old records, refresh legacy QR at migration, or backfill daily revenue allocation.

Both old and new inventory code paths must count one another's reservations/entitlements, including pending holds, until legacy passes end. A master `Schedule.bookedSeats` list is not sufficient for dated V2 availability. Avoid an intermediate rollout where V2 sells seats already held for legacy monthly users.

Policy lookup for legacy records without version snapshots uses a deliberate immutable legacy-policy designation based on reliable migration evidence, not the latest changed public page. Missing historical price/tax/leg allocation is flagged for review rather than reconstructed from current fares.

Optional early conversion of a legacy pass requires a concrete preview and explicit passenger acceptance of value/date/seat/fee effects. It is not part of default migration. Do not silently revoke reservations or replace validity with calculated credit counts.

Dry-run/report must include counts and value totals of active/expired/pending legacy passes; missing dates/driver/fare fields; QR identity checksum comparisons without exposing raw QR; overlapping seat entitlements; payment/refund exceptions; planned metadata writes. Migration script is checkpointed, idempotent, versioned and resumable; rerun makes no duplicate rows/credits.

Rollback freezes new sales/writes through flags, retains all V2 purchases/ledger/reservations and keeps compatibility read/boarding/refund paths working. Do not deploy an older build that cannot honour sold V2 tickets. Never roll back by deleting V2 financial/usage records or reselling reserved seats.

## 20. Jobs, recovery, observability and support

Durable scheduled tasks with leases/distributed ownership where multi-instance deployment exists:

- Release expired inventory/credit/slot/purchase-count holds.
- Verify stale payment orders and reconcile callbacks/amounts.
- Fulfil paid purchases/calendars or run explicit compensation.
- Activate scheduled/queued entitlements once; process expiry without erasing committed rides.
- Settle departed unboarded reservations to no-show using a defined operational grace event, and complete boarded rides without another debit.
- Process operator cancellations/approved changes, duplicate-safe credit/refund/fee remedies.
- Retry/reconcile monetary refunds and fee payments by provider/business operation ID.
- Process published calendar extensions and support adjustments once.
- Deliver deduplicated outbox events and dead-letter exceptions.
- Audit conservation between ledger/materialized buckets and inventory/reservations.

Do not use only in-process timers for financial fulfilment. Existing timers may trigger jobs but durable state must survive process restarts. Jobs use backend time and leases, support bounded batches/retries, and can be safely resumed. Do not add another one-second global loop for every customer.

Metrics/logs: purchase paid→fulfilled latency, callback duplicate/mismatch rate, reservation conflicts, credit conservation failures, expired holds, refund backlog/failure, fee outstanding/settlement, operator remedy failures, offline scan conflicts and queue activation anomalies. Correlation IDs tie purchase/reservation/payment/refund without dumping sensitive payloads.

Support runbooks: captured but no pack; pack active but selected ride lost; cancellation succeeded but fee payment failed; refund processing/failed; expired source after operator cancellation; stale offline scan accepted; incorrect daily slot lock; admin rule changed after purchase; missing legacy snapshot; service withdrawal. Remediation uses authorized auditable commands, not manual Mongo balance edits.

## 21. Concrete module change map

Locate these paths from the supplied audit and confirm actual code. New services/modules should use existing organization and tests rather than forcing these exact names.

### Backend

- `constants/commutePlans.js`, `constants/scheduleTrip.js`: preserve legacy enum semantics; add separate V2 domain rules and type adapters.
- `models/Route.js`, `Schedule.js`, `JourneyInstance.js`, `Booking.js`, `Transaction.js`, `Refund.js`: scope, versioned target links and compatible query integration; new product/entitlement/reservation/ledger models as needed.
- `controllers/customerController.js`, `routes/customerRoutes.js`: independent return search/layout/create, old/new booking projections, calendar, authorized ticket/tracking adapters; delegate new business logic into focused services.
- `utils/bookingEntitlementScope.js`, `bookingJourneyEligibility.js`, `bookingTripAvailability.js`: legacy/V2 inventory and eligibility integration.
- `utils/completeBookingPayment.js`, `paymentVerification.js`, `bookingPaymentSuccessSideEffects.js`: purchase/reservation/fee target dispatch and idempotent fulfilment.
- `utils/passengerBookingPresenter.js`, `passengerJourneySummary.js`, `pairedJourney.js`: exact dated target, safe ticket presentation and round-trip chronology.
- `controllers/driverController.js`, `routes/driverRoutes.js`, `utils/journeyPassengers.js`, `ticketBoarding.js`, `ticketHelpers.js`: manifest, QR adapter and atomic boarding with no double credit use.
- `controllers/adminController.js`, `routes/adminRoutes.js`, `utils/journeyAssignment.js`: catalogue APIs and operations impact/remedy safeguards.
- `utils/generateInstancesForSchedule.js`, `serviceDate.js`, `cronJobs.js`: full Flexi date coverage without replacing customized instances; durable new-product jobs.
- `utils/refundEligibility.js`, `constants/refundPolicy.js`, `tripCancellationRefunds.js`, `directionRefund.js`, `refundService.js`: policy-version dispatch, per-reservation cutoff, fee/credit versus cash, operator remedy.
- `utils/driverEarnings.js`: preserve legacy attribution, explicit new unallocated amounts/configured dispatch.
- `utils/journeyLocation.js`, `passengerTrackingAccess.js`, trip-start/pickup notification modules: keep exact journey authorization and date/direction dedupe.

Suggested focused new services: product pricing/quotes, entitlement/credit ledger, inventory claims, account slot claims, reservation command, scheduled pass fulfilment, cancellation/fee, reschedule, operator compensation, policy/version acceptance, purchase reconciliation. Share pure calculations across API paths through server modules, not by duplicating logic in three controllers.

### Passenger App

- Home screen/hooks/trip display/card: independent directions, owned pack summary and explicit selected date.
- Navigation and new Ride Packs/My Packs/Flexi catalogue/detail/calendar screens; reuse existing design system and safe-area/back behavior.
- `booking/BookingContext.jsx`, `SeatSelectionScreen.jsx`, `CommutePlanModal.jsx`, `StopPointSelectionContent.jsx`, `useStopPointSelection.js`: preserve guest context, selected points/seat, add product/funding choice and quote readiness.
- `constants/commutePlans.js`, `planSelection.js`, `commutePlanPricing.js`, `buildBookingPaymentPayload.js`, `commuteTax.js`: stop inventing client totals; support server quote DTOs and distinguish legacy type/direction.
- `PaymentScreen.jsx`, `useBusTicketPayment.js`: target-aware payment and recovery; separate pack activation from ride confirmation.
- `MyBookingsScreen.jsx`, `BookingCard.jsx`, `CommutePlanDetails.jsx`, `BookingJourneyLegs.jsx`: dated reservations and distinct legacy pass experience.
- `TicketScreen.jsx`, `TicketQrPanel.jsx`, `TicketJourneyTabs.jsx`: no boardable purchase-only QR; old identities preserved.
- `TrackingActions.jsx`, `TicketLiveTracker.jsx`, `useTicketLiveTracking.js`, `useJourneyUpdates.js`: exact date/instance, direction changes and stale-request guards.
- `bookingCategories.js`, `journeyLegs.js`, `ticketEligibility.js`: versioned expired/cancelled/pending state interpretation.
- `CancelSheet.jsx`, `constants/refundPolicy.js`: server cancellation preview, fee tax, credit versus money, pending fee/refund statuses.
- `services/api.js`: typed/validated DTO adapters, idempotency and consistent errors; use app's existing state/query library.

### Driver App

- Dashboard/journey cards and contexts: reservation IDs/adapters without changing independent duties.
- `TicketScannerScreen.jsx`, `offlineTicketManifest.js`: versioned V2 scan support alongside reusable legacy monthly identities.
- Journey details/service screens: correct dated passenger lists and actual assignments.
- Earnings screens/API adapters: distinguish already-attributed legacy amounts from unallocated new pack receipts.
- GPS/background session modules: preserve lifecycle; changes only if dated reservation integration requires them.

### Admin frontend

- Add Ride Products, Price/Scope editor, Entitlements/Purchases, Reservation operations, Policies and Reports pages in existing admin navigation.
- `routes/CommuteFareMatrix.jsx`, `CommuteZoneFareAutofill.jsx`: retain legacy OD fares and explicit reverse price configuration; avoid mixing pack totals into one-way fare cells.
- `Schedules.jsx`, `schedules/useSchedules.js`, return fields, daily editor/edit dialog: impact preview and actual compatibility/remedies.
- `Bookings.jsx`, `bookings/BookingDetailsDialog.jsx`: legacy/V2 source distinction and linked actual dated legs.
- `PaymentManagement.jsx`: new financial targets, fees, refunds and original source allocation.

### Public website

Find existing legal/help routes and render new versioned policies/FAQ there and in app web/native views. Avoid contradictory old “24 hours for all bookings” text; clearly label legacy policy applicability. Website CTA should accurately state whether it opens app booking or completes web booking. Do not add a separate full web-booking project unless the current website already supports it.

## 22. Automated verification: meaningful acceptance tests

The owner's previous audit reports 55 backend + 50 passenger + 17 driver tests passing in its then-current checkout. Treat these as historical reported results only. Inspect and run current relevant test commands; do not claim those counts passed now without execution.

Use existing framework. Add focused domain/integration/regression tests where they protect payment, inventory, boarding and legacy behavior. Concurrency tests must exercise actual database transaction/index behavior in a replica-set test environment where available; mocks alone do not establish atomicity.

### Catalogue and eligibility

1. Admin publishes a valid pack price/scope/policy revision; mobile sees it without a mobile release. Price change creates a new revision; purchased amount/rules unchanged.
2. All six screenshot products render with editable total/count/duration, correct effective rate and disclosed caps. Starter/half-yearly/flexi/custom products without prices cannot be sold.
3. Missing/zero price, overlapping price priority, invalid scope/stop order, ineligible route, paused sale and unauthorized admin actions are rejected.
4. General pack works on route A then unrelated eligible route B. Restricted pack rejects B and shows reason before payment. Return consumes its own unit.
5. Savings absent without valid comparison; no hard-coded screenshot percentage. Tax inclusion totals and paise rounding reconcile.

### Credits, inventory, daily slots

6. Ten-credit purchase has 10 available, no reservation/QR. Reserve two eligible legs: 8 available, 2 reserved, one captured pack payment.
7. Two simultaneous reservations with one available unit: exactly one succeeds, balances conserved. Retry same command returns same reservation.
8. Two passengers reserve same exclusive seat: at most one confirms. Repeat with legacy monthly occupying that seat and new V2 booking in each order.
9. Pending holds consume availability only until expiry; expiry/late callback cannot create a second owner. TTL delay cannot make a stale hold authoritative.
10. One account cannot bypass shift limit using another pack/device. Distinct next-day shift is allowed; midnight/overnight service date is consistent.
11. Open-seating count cannot exceed capacity; group cash bookings remain supported; a personal pack cannot fund multiple passengers.
12. Reschedule acquisition failure retains old ride and unit; success moves once. Unrelated date/route switch requires disclosed cancellation/rebooking.

### Payment and fulfilment

13. Duplicate/out-of-order callbacks, app retry and verification endpoint create one entitlement/receipt. Wrong signature, amount, currency or owner cannot activate it.
14. Capture after seat-hold timeout preserves paid pack, reports failed first reservation and offers alternatives; no phantom QR.
15. Gateway initialization failure releases holds. App death/resume recovers server state. Wallet/gateway split cannot double debit.
16. Flexi calendar payment with one failed dated reservation follows all-or-none compensation; no missing days behind a successful-calendar label.

### Cancellation/refund/fee

17. T−30:00 qualifies, T−29:59.999 does not. Cutoff uses passenger stop time; changing phone timezone or client amount cannot alter it.
18. ₹200 cash ride early cancel: ₹59 retained, ₹141 refundable, correct fee base/GST and original-source allocation.
19. Pack early cancel returns exactly one credit and assesses ₹59 once. Gateway fee payment fails: ride stays cancelled, restored unit visible, new bookings blocked, existing tickets valid. Later verified fee settlement clears only that obligation once.
20. Monetary refund value below ₹59 produces zero refund and capped fee, never negative refund/debt silently.
21. Late cancel/no-show forfeits unit, no extra refund fee. Operator cancellation instead restores/remedies without fee even inside passenger cutoff.
22. Cancel-versus-board/operator/remedy retries cannot give two restores, two fees, a free boarded ride or duplicate bank refund.
23. Move a ride inside old T−30 then later cancel: refund lock persists. Operator material-change remedy remains available separately.
24. Cancel one round-trip leg: other ticket valid; historical ₹250/₹150/₹100 value invariant retained. Refund uses net discounted snapshot and no current-price guessing.
25. Requested/processing/failed/completed provider outcomes display truthfully; retry timeout reconciles existing operation first.

### Validity, queue and scheduled passes

26. V2 30-day and 90-day exclusive-end boundary tests, leap year, month end, IST midnight and ride after expiry. Booking time before expiry is insufficient if pickup after expiry.
27. Legacy stored rolling expiry—including 31 Jan→27 Feb case—unchanged byte-for-byte where no intended metadata edit applies.
28. Queue activation once on actual exhaustion/expiry, not merely zero spendable from future reservations. Concurrent third purchase rejected. Cancellation does not rewind activated successor.
29. Operator cancellation after source expiry yields one traceable compensation entitlement with configured expiry, not silent resurrection of old pack.
30. Flexi generates actual selected weekday count, skips unavailable calendar days as quoted, supports linked overnight return and different layouts. Date movement respects selected weekdays and extension ceiling.
31. Super Saver is not shown as refundable; unpublished optional cancellation allowance cannot leak into public claims.

### Boarding, tracking, security, migration

32. New reservation QR scan succeeds once on authorized actual journey, rejects wrong direction/date/driver/cancelled/expired-unreserved ticket; scan does not debit a second unit.
33. Legacy reusable QR works on next eligible day/direction and still rejects duplicate same day/direction/seat; no migration reissue.
34. Offline queue sync is idempotent; stale-manifest cancellation/duplicate conflict is surfaced. Do not assert global offline conflict freedom.
35. Date/direction tracking rejects another user's reservation, uses actual assignment and correct GPS mirror identity, clears stale responses and shows no fabricated future live GPS.
36. Daily assignment editor rejects incompatible seats/stops and ongoing unsafe mutation; operator change triggers one correct remedy/notification.
37. Legacy monthly earnings recognised once on payment day, frozen driver attribution and processed refund reduction remain; no scan/journey-end double earnings. New unallocated purchases do not appear as payable earnings.
38. Migration dry-run changes no data; rerun metadata migration is idempotent; original QR/PNR/validity/payment/refund/earnings remain and inventory counts both generations.
39. Ownership/RBAC/IDOR, malformed input, forged idempotency, unsigned callbacks, rich-text policy XSS and sensitive-log checks.
40. Policy acceptance binds exact versions; old purchased terms retrievable; privacy/permission copy matches actual SDK behavior; account deletion flow respects required financial records and avoids blanket retention.

## 23. Manual QA and end-to-end scenarios

Run/check these on supported Android and iOS simulator/device environments when available; clearly report unavailable environments. Web admin gets responsive desktop/mobile QA, keyboard access and role checks. Screen snapshots alone do not prove payment or concurrency.

- Guest browses pack, selects trip/stops/seat, completes OTP, returns with context; price and availability revalidate.
- Buy 5/10/15/25/monthly/quarterly sample products in test mode; admin changes a sample total and newly quoted app purchase reflects it.
- Purchase once, reserve morning route A and evening route B, see separate QR, board each once, view correct balance.
- Open-seating redemption and independently bookable generated return-only service.
- Up & Down started from return card never includes a past outbound; review dates and unequal seat layouts.
- ₹59 early pack fee success/failure and restored-unit status; cash refund status; no-show and operator cancellation.
- Active/queued pack detail, pending payment, expiry boundary and replacement compensation.
- Weekly/monthly one-way/round-trip Flexi; hybrid dates; seat alternative acceptance; one-day changes; remaining-pass cancellation fee preview.
- Legacy monthly unchanged ticket identity, future day/direction scan, dated assignment/calendar and tracking.
- Admin sales pause/version publishing, custom/restricted pack, policy update, adjustment/waiver, refund failure and driver attribution exception report.
- Network loss during checkout/reservation/cancellation/reschedule/scan, app killed/resumed, stale cache and multi-device conflict.
- Small-screen/large-font safe areas, keyboard, screen readers, disabled controls, localized amounts/dates and correct Android hardware/iOS swipe back behavior.

## 24. Delivery phases and implementation order

Implement incrementally in this order, preserving a usable system between phases. Use feature flags and existing migration conventions. Do not enable unfinished or unconfigured products to real users.

1. **Inspect and record:** current source/checkout, actual API/data contracts, test baseline, owner rules vs defaults. Produce concise implementation map and continue work.
2. **Shared domain foundation:** product/rule/version models, money/date calculations, quote validation, ledger/inventory/slot primitives, legacy adapters, indexes and migration dry run.
3. **Admin + fixed-pack vertical slice:** functioning product editor/price/policy APIs and UI; development 5-ride product → purchase → entitlement → one actual reservation → ticket/driver manifest. No mocked production behavior.
4. **Complete flexible packs:** all screenshot products plus configurable additional products, queued activation, multi-route scope, limits, payment recovery and reports.
5. **Cancellation/refund/reschedule:** ₹59 obligations, cash refunds, credit restoration, operator remedy, late lock, fee settlement and failure recovery across apps/admin.
6. **Flexi products:** calendar quotes, actual dated reservations, all variants, seat alternatives, value allocation, fulfilment compensation and per-day management.
7. **Direction/calendar/tracking integration:** independent return discovery/booking, explicit future round-trip pairing, legacy date selector, V2 exact dated targets and stale-safe GPS.
8. **Driver/legacy regression:** QR dual support, offline manifests, independent duties, legacy earnings preservation and new unallocated finance reporting.
9. **Policies/help/operations:** complete actual screens/public pages, acceptance/versioning, jobs/reconciliation, support tools, metrics and readiness settings.
10. **Validate and package:** relevant automated tests/integration QA, migration/rollback rehearsal in test environment, documentation, change summary and exact unresolved production configuration. No unsupported assertion of production payment or physical-device success.

If work spans context windows, checkpoint completed phases/decisions/tests/files in a tracked progress document and continue. Do not replace real implementation with a checklist saying the owner should do it. Do not silently omit a repo or hide failed checks. Run tests appropriate to each phase; after passing, broaden only for changed or unresolved risk.

## 25. Release flags and operating readiness

Use flags/capabilities for V2 catalogue sales, flexible redemption, Flexi sales, independent return discovery, V2 cancellation and new driver scan support. Preserve backend/driver ticket compatibility before enabling passenger sales. Roll out staff/test cohort first, then broader traffic if the owner deploys.

Readiness shows concrete missing configuration: production prices/scopes; fare tax/invoicing; published policies and legal contacts; gateway permissions/refund capability; durable jobs/replica set; compatible driver app; finance attribution policy. A missing item disables only affected sale/behavior where necessary, with an admin explanation. Do not pop a broad consent/approval dialog into normal passenger flows for implementation choices.

No live purchase, bank refund, production migration, new public legal publication or automated external payout is part of validating local code. Prepare scripts/config/policy drafts and clearly identify final deployment actions. Use only authorized environments and current repository run/deploy instructions.

## 26. Completion acceptance criteria

The change is complete only when all applicable criteria are implemented and verified or a concrete unavailable environment is disclosed:

1. All six screenshot products exist as admin-managed products, and no app release is required to change future sale prices.
2. A user buys one applicable pack and uses it for separate eligible dated trips/routes; reservations, balances, shifts, inventory and QR remain consistent.
3. Single, return-only, ordinary round-trip, fixed/capped packs, Starter/Half-Yearly/custom draft support and weekly/monthly Flexi variants have coherent shared APIs and UI.
4. General versus restricted scope, one-way units, capped unlimited, activation/queue, expiry, supplements and fair-use limits are shown before payment.
5. ₹59 eligible cancellation behavior works end to end, including pack credit versus cash, fee settlement failure, late cutoff, operator remedy and idempotent refunds.
6. All existing paid monthly tickets keep exact stored validity, QR/PNR, seat entitlement, payment/refund links and driver attribution; old/new inventory coexist safely.
7. Driver manifests/scans work for both generations; independent duties and actual direction/date assignments remain intact.
8. Admin backend and frontend both support catalogue, prices, scope, policies, operations, fees, refunds, exceptions and audit. No fake local-only controls.
9. Policy/help pages are consistent with the quote engine, privacy disclosure reflects real data, and purchased versions remain accessible.
10. Security, payment/credit/inventory concurrency, migration and regression checks pass in actual available test environments; limitations and unrun device/provider checks are explicit.
11. Reports separate cash receipts, fees, refunds, pack usage and driver earnings, with no invented assignment of standalone pack revenue.
12. Source code is reviewable with change rationale, API contracts, safe migration/rollback, test commands/results, screenshots where useful and exact remaining live setup.

## 27. Explicit decisions and unresolved production choices

Do not pretend every proposed rule came from the owner. Carry this decision table into the implementation docs and final report. Develop against stated defaults; keep sensitive unresolved live settings unset rather than inventing answers or stopping all work.

| Topic | Instruction/default for implementation | Production decision/configuration |
|---|---|---|
| Screenshot prices | Development samples/unpublished drafts | Owner/admin enters actual live prices |
| Fare/pack/supplement tax | Existing inclusive style plus configurable validated tax model | Actual applicable tax/invoice treatment; 18% is specified only on cancellation fee |
| Cancellation scope | ₹59 for refund/credit-benefiting early V2 cancellations; per passenger leg | Owner can revise per-product policy before publishing; legacy not retroactively charged |
| Pack fee without wallet funds | Restore unit, record payable fee, block new bookings until explicit payment/waiver | Proposed default; configurable collection strategy |
| Refund destination | Original paid sources; optional explicit eligible refund credit | Existing gateway/wallet contract and enabled choices |
| Super Saver allowance | Non-refundable baseline; optional allowance supported but unpublished | Exact count/benefit/fee/expiry if owner wants an allowance |
| Multi-route | All admin-eligible commute routes for general products | Actual included cities/categories/exclusions |
| Unlimited | Monthly 50/quarterly 150/half-yearly 300 capped defaults | Disclosed admin cap and live product labels |
| Calendar | Fixed 30/90/180 days for packs; next 5/20 selected matching dates for Flexi | Published service calendars/weekday/extension settings |
| Queue | One active/starting and one queued; activate on expiry or settled final use | Owner may change in new policy revision |
| Operator post-expiry remedy | Traceable 7-day replacement entitlement by default | Approved compensation configuration/service-withdrawal process |
| Reschedule cutoff | Before scheduled passenger pickup, not post-pickup grace | Explicit local rule; no contradictory inherited reference copy |
| Driver earnings on new standalone packs | Separate unallocated bucket; no automatic new attribution | Owner explicitly selects financial allocation before automated payout inclusion |
| Legacy monthly | Preserve all purchased entitlements and agreed earning rule | Optional conversion is separate opt-in scope |
| Privacy/legal identity/retention | Read actual code/business config; draft missing facts | Verified business contacts, provider/retention facts and release review |
| Auto-renewal | Off; explicit repurchase only | Separate supported mandate project/authorization if requested |

## 28. Required final report from the IDE coding agent

Lead with what now works. Provide changed modules by repo, user-visible flows, migrations/indexes, configuration and test results. State which of the above proposed defaults were implemented, the exact owner configuration still required, and any repo/provider/device environment not available. Link documentation and representative screens if your environment supports them.

Separate “implemented and tested”, “implemented but environment not exercised”, and “not implemented” honestly. Do not call it a pixel-identical Cityflo clone or claim Cityflo's private QR/backend/payout architecture. Explain any unavoidable deviation with concrete behavior.

Do not claim that app-store listings, mocked callbacks or historical test results prove live payments, refund receipt, physical GPS or production load safety. Deliver a reviewable integrated change while preserving existing users and unrelated functionality.

**Begin by reading the actual repositories and applicable instructions, then implement the vertical slices above.**


