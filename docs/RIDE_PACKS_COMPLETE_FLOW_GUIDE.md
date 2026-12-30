# QuickShuttle Ride Packs: Complete Current Flow & Admin Guide

**Source review date: 3 November 2026**  
**Repos:** QuickShuttle backend + admin frontend, PassengerApp, DriverQuickShuttle.

Yeh guide abhi repos mein maujood implementation ko explain karti hai. Yeh proposed Cityflo specification ya future features ki list nahi hai. Field names aur internal statuses code ke according hain; explanation Hinglish mein hai.

**Verification boundary:** Source code inspect kiya gaya hai. Is guide ke liye live database, deployed feature flags, real PhonePe payments, driver phone, GPS ya production jobs verify nahi kiye gaye. `.env` values read/change nahi ki gayi hain. Code mein feature available hona aur production mein correctly enabled/configured hona alag cheezein hain.

## Contents

1. [Sabse pehle: kaun sa plan kya karta hai](#1-sabse-pehle-kaun-sa-plan-kya-karta-hai)
2. [Important terms](#2-important-terms)
3. [Overall flow](#3-overall-flow)
4. [Admin screens aur access](#4-admin-screens-aur-access)
5. [Routes, schedules aur daily journeys setup](#5-routes-schedules-aur-daily-journeys-setup)
6. [Product form: har field ka meaning](#6-product-form-har-field-ka-meaning)
7. [Coverage selections](#7-coverage-selections)
8. [Rules aur additional configuration](#8-rules-aur-additional-configuration)
9. [Price form aur tax](#9-price-form-aur-tax)
10. [Policy documents](#10-policy-documents)
11. [Operating calendar](#11-operating-calendar)
12. [Admin ka complete filled example](#12-admin-ka-complete-filled-example)
13. [Passenger: pack purchase se ticket tak](#13-passenger-pack-purchase-se-ticket-tak)
14. [Activation, queue aur expiry](#14-activation-queue-aur-expiry)
15. [Credits ka actual calculation](#15-credits-ka-actual-calculation)
16. [One way, return aur personal-use limits](#16-one-way-return-aur-personal-use-limits)
17. [Flexi pass ka complete flow](#17-flexi-pass-ka-complete-flow)
18. [Payments, recovery aur refunds](#18-payments-recovery-aur-refunds)
19. [Cancellation aur outstanding fees](#19-cancellation-aur-outstanding-fees)
20. [Rescheduling aur operator changes](#20-rescheduling-aur-operator-changes)
21. [Tickets, QR aur live location](#21-tickets-qr-aur-live-location)
22. [Driver ka daily flow](#22-driver-ka-daily-flow)
23. [Driver earnings aur finance](#23-driver-earnings-aur-finance)
24. [Admin operations, recovery aur reports](#24-admin-operations-recovery-aur-reports)
25. [Backend records, jobs aur performance](#25-backend-records-jobs-aur-performance)
26. [Feature flags aur rollout requirements](#26-feature-flags-aur-rollout-requirements)
27. [Current limitations aur important cautions](#27-current-limitations-aur-important-cautions)
28. [Common problems ka diagnosis](#28-common-problems-ka-diagnosis)
29. [End-to-end acceptance checklist](#29-end-to-end-acceptance-checklist)
30. [Source files aur related docs](#30-source-files-aur-related-docs)

## 1. Sabse pehle: kaun sa plan kya karta hai

| Model | Passenger kya kharidta hai? | Seat kab reserve hoti hai? | Ticket / QR |
|---|---|---|---|
| **Ride Pack / FLEXIBLE_PACK** | Fixed validity ke andar use karne ke liye ride credits | Har dated journey separately reserve karne par | Har confirmed dated direction ka apna reservation aur QR |
| **Flexi / SCHEDULED_FLEXI** | Selected recurring service ke 5 ya 20 operating dates ka calendar | Checkout mein poore accepted calendar ki seats hold; verified payment par confirm | Calendar ki har dated direction ka separate reservation / QR |
| **V2 paid ride / CASH** | Selected dated ride, normal monetary fare par | Ride checkout par | Har dated direction ka separate reservation / QR |
| **Legacy Monthly** | Purane monthly booking contract ka entitlement | Existing monthly booking flow ke according | Purana reusable monthly PNR / QR, original validity aur daily direction rules ke saath |

**Ride Pack kharidna bus seat kharidna nahi hai.** Pack payment ke baad passenger ko eligible date, journey, pickup/drop aur seat select karke ride confirm karni hoti hai. Sirf pack receipt dikhakar kisi bhi bus mein board nahi kar sakte.

**Flexi aur old monthly same nahi hain.** Flexi selected operating dates ko upfront reserve karta hai. Legacy Monthly apne purane contract aur reusable QR par chalta hai. Existing monthly customers automatically naye Ride Pack/Flexi mein convert nahi hote.

Internal `CASH` ka matlab yahan **normal monetary paid ride** hai, jo PhonePe / enabled wallet checkout se pay hoti hai. Iska matlab driver ko cash dena nahi hai.

## 2. Important terms

| Term | Meaning / example |
|---|---|
| Product | Admin ka sellable plan definition: “10 Rides · 30 Days” |
| Product version | Us plan ke price, scope aur terms ka immutable revision |
| Purchase | Passenger ka payment/order record |
| Entitlement | Paid purchase se mila use karne ka right: pack credits ya scheduled Flexi pass |
| Credit | Ek eligible one-direction ride reserve karne ki unit |
| Reservation | Ek passenger ki ek dated journey/direction ki confirmed ya held seat |
| Schedule | Recurring service template: route, timing, direction, assignments/configuration |
| JourneyInstance | Kisi actual date ki operation; actual bus, driver, timing aur assignment version |
| Direction / leg | Outbound ya return ki ek independent ride |
| Shift | Business service slot, jaise MORNING / EVENING; direction se alag concept |
| Quote | Backend ka time-limited validated price/calendar/cancellation preview |
| Hold | Payment tak temporary seat/credit lock |
| Ledger | Credits kis event se available/reserved/used etc. hue, uska transactional record |
| Booking projection | V2 reservation ki existing Booking system mein compatibility copy |

Example: Ek 10-credit pack purchase → ek entitlement. Monday outbound reserve → ek reservation. Monday return reserve → doosra reservation. Dono milkar 2 credits commit karte hain, 10 nahi.

## 3. Overall flow

```mermaid
flowchart TD
    A[Admin: route + recurring service + dated journeys] --> B[Published policies + verified price/tax]
    B --> C[Product draft → readiness preview → publish]
    C --> D[Passenger selects product]
    D --> E{Product family}
    E -->|Ride Pack| F[Purchase quote → verified payment → entitlement]
    F --> G[Choose dated ride + stops + seat]
    G --> H[Ride quote → credit/seat hold or direct confirmation]
    E -->|Flexi| I[Choose services + weekdays + start date]
    I --> J[Review full dated calendar → payment → all confirmed]
    H --> K[Dated reservation + PNR/QR]
    J --> K
    K --> L[Assigned driver scans exact journey]
    L --> M[Boarded → completed; unused confirmed ride → no-show]
```

Backend payment status, available seats, credit ledger aur ownership validate karta hai. Passenger/driver app ke local labels final authority nahi hain.

## 4. Admin screens aur access

| Screen | Route | Kaam |
|---|---|---|
| Ride products | `/dashboard/ride-plans/products` | Product drafts, versions, prices, preview, publish/pause/archive |
| Purchases & rides | `/dashboard/ride-plans/operations` | Purchases, entitlements, dated reservations, cancellation fees, permitted corrections |
| Policies & calendars | `/dashboard/ride-plans/policies` | Customer policy versions aur operating calendar |
| Reports & readiness | `/dashboard/ride-plans/reports` | Readiness, utilisation, refunds, exceptions, audit, finance configuration |

Superadmin ke paas full access hai. Staff ko explicit `ridePlanPermissions` chahiye:

- `ride_catalogue_read`, `ride_catalogue_edit`, `ride_catalogue_publish`
- `ride_policy_publish`, `ride_operations`, `ride_audit_read`, `ride_reports_read`
- `ride_finance_refund`, `ride_credit_adjust`, `ride_fee_waive`

Screen visible hona har action ki permission hona nahi hai. Backend bhi permission check karta hai.

## 5. Routes, schedules aur daily journeys setup

Product banana first operational step nahi hai. Pehle actual route aur service available honi chahiye.

### 5.1 Route fields

| Admin field | Internal field | Admin kya fill kare / effect |
|---|---|---|
| Include route in eligible V2 coverage | `ridePlanEligible` | Sirf intended active routes enable kare |
| Ride-plan city ID | `ridePlanCityId` | Consistent city key, e.g. `gurugram`; same key product/service mein use ho |
| Ride-plan service category | `ridePlanCategory` | Business category, e.g. `COMMUTE` |
| Verified route fare tax rate | `ridePlanFareTax.rateBps` | Actual approved fare tax rate, basis points mein |
| Fare tax / invoice code | `ridePlanFareTax.code` | Actual accounting/tax code |
| Tax verified / inclusive | `ridePlanFareTax.configured`, `.inclusive` | Verification ke baad enable; inclusive fares current flow mein required |

Route ke pickup/drop stops, stable stop keys, travel order, stop time offsets aur OD fares bhi correct hone chahiye. Stop ka display name aur stable key interchangeable nahi hain.

**Route OD fare** paid dated rides ka fare hai. **Product price** poore Ride Pack/Flexi purchase ka price hai. Dono alag configuration hain.

### 5.2 Schedule fields

| Admin field | Internal field | Effect |
|---|---|---|
| Offer this service for ride plans | `ridePlanService.enabled` | Recurring service ko V2 use ke liye opt in karta hai |
| City | `ridePlanService.cityId` | Schedule-specific city; missing ho toh route fallback |
| Category | `ridePlanService.serviceCategory` | Schedule-specific category; route fallback |
| Timezone | `ridePlanService.timezone` | Supported value `Asia/Kolkata` |
| Shift | `ridePlanService.shiftKey` | Actual business slot, e.g. `MORNING` / `EVENING` |

Actual JourneyInstance ka `shiftKey` ho toh woh schedule value se authoritative hai. Calendar ke shift time fields automatically schedule ka shift calculate nahi karte.

**Important limit:** Pack/Flexi/compensation mein ek owner + IST service date + shift ke liye ek live reservation ya terminal use allowed hai. Agar outward aur evening return dono ko `MORNING` diya, legitimate return block ho sakti hai. Genuine operating shifts configure karein; limit bypass karne ke liye har route ka fake unique shift na banayein.

### 5.3 Dated journey requirements

- Actual journey new reservation ke liye `SCHEDULED` ho aur passenger pickup future mein ho.
- Actual assigned bus ki capacity/seat layout available ho. Template bus ki seat actual bus mein na ho toh booking reject ho sakti hai.
- Bus/driver assignment aur route stops consistent hon.
- Return ke liye compatible actual reverse service/journey bhi ho, sirf product par `ROUND_TRIP` likhna enough nahi hai.
- Numbered bus mein seat reserve hoti hai; shuttle/open-seating mode mein capacity claim hota hai.

## 6. Product form: har field ka meaning

Screen: **Ride products → Create ride plan / Continue draft setup**. Normal admin ko JSON ya database IDs paste nahi karne hote. Typed controls existing API payload internally generate karte hain.

Editor five sections mein organized hai: **Plan details → Coverage & rules → Price & tax → Policies & availability → Review & publish**. Desktop dialog available width use karta hai (maximum approximately 1320px), small screens par fields stack hoti hain, aur actions separate visible footer mein rehte hain. Sections switch karne par entered values preserve hoti hain. Unsaved changes ke saath close karne par discard confirmation milti hai.

Required fields par red `*`, optional labels aur inline errors hain. Label ke right info icon click/tap karein: purpose, example aur restrictions milengi. Form header ka info icon complete workflow explain karta hai. Draft-save aur publication requirements alag hain; marked publication selections incomplete ho sakti hain jab valid basic draft save kar rahe hon, lekin publication preview unhe require karega.

| UI field | Admin kya fill kare / current behavior |
|---|---|
| Plan name | Customer-facing plan name; passenger name nahi. Example: `20-day Return Flexi · 40 rides` |
| Internal product code | Stable internal identity; new plan name se suggestion banti hai, manually correct kar sakte hain. Existing code readonly aur versions mein same |
| Plan type | **Ride Pack — flexible credits** ya **Flexi Pass — scheduled dates**. Compatible internal entitlement kind save par automatically derive hota hai |
| Journey mode | **One way** / **Both directions**. Flexi mein each operating date ki direction count; pack mein per-leg credit semantics unchanged |
| Number of rides | Ride Pack ka positive integer cap. Unlimited naam ke saath bhi actual cap disclose karein |
| Operating dates | Flexi mein **5 operating dates · Weekly** / **20 operating dates · Monthly** |
| Included rides | Flexi mein calculated readonly: operating dates × directions. 20 × 2 = 40 |
| Validity in calendar days | Pack activation se whole IST calendar days |
| Declared calendar-day validity | Flexi required product metadata; actual purchased expiry reviewed final scheduled leg se derive hoti hai |
| Cancellation option | Flexi: **Refundable Flexi** / **Super Saver · non-refundable**; existing cancellation engine unchanged |
| Description | Optional truthful explanation of included travel, cap and restrictions |
| Reason / audit note | Explicit save/version action ka meaningful 4–1000-character reason; audit mein recorded |

`COMPENSATION` ordinary sale option nahi hai; authorized Operations se issue hoti hai. Existing paid-ride catalogue records inspect kar sakte hain, lekin normal creation form unsupported PAY_PER_TRIP pack workflow invent nahi karta.

Existing mismatched family/kind draft par warning aati hai. Screen load database record repair nahi karta: admin ko proposed compatible kind review karke **Save draft** karna hota hai. Flexi date/leg count bhi coherent calculated values ke saath explicit save hota hai. Additional unknown stored configuration preserve hoti hai; it does not become new executable behavior.

### Product lifecycle

`Create/continue draft → Save draft → Price & tax → Policies & availability → Review & publish → Preview checkout & readiness → Confirm publish`.

- Basic details save hone ke baad price configuration available hoti hai.
- Changed plan/price ko fresh preview se pehle save karein; open unsaved price edit save/cancel karein.
- Preview ke missing items relevant section par le jaate hain. Configuration readiness aur deployment sales readiness separate hain.
- Published product readonly hai. **Version actions → Create next draft version** future change ke liye.
- Same code ki new published version prior published version pause karti hai; old purchases apne snapshots par rehti hain.
- **Pause new sales** / **Archive sales version** new sales stop karte hain, issued tickets delete nahi karte. Lifecycle actions reason + explicit confirmation require karte hain.

## 7. Coverage selections

Admin UI ab JSON editor nahi dikhati. **Coverage** dropdown select karein:

| Choice | Admin selection |
|---|---|
| All eligible services | All operationally eligible routes/services; entire database ki every bus nahi |
| Selected cities | Searchable city multi-select |
| Selected routes | Searchable actual route names; intended reverse route separately select karein |
| Selected corridor routes | Explicit actual route selection; reverse route discovery automatic nahi |
| Selected pickup / drop pairs | **Add pickup / drop pair** → route → pickup → later drop, all searchable |

**Allow return-direction services** toggle direction eligibility permit karta hai; missing reverse route/stop pair automatically add nahi karta. **Service exclusions (optional)** mein Excluded routes aur Excluded categories select hote hain. Exclusions inclusion se priority lete hain.

City/category choices configured Route metadata aur Schedule service overrides dono se aati hain. Same value deduplicate hoti hai; schedule-only city/category bhi search, pagination aur saved-selection hydration mein available rehti hai.

Saved inactive/unavailable/missing selections visibly retain hoti hain; selected record IDs internally hydrate hote hain. Admin names select karta hai, IDs API automatically bhejti hai. Route-specific stop controls canonical stable stop keys aur travel order use karte hain.

Product coverage **aur purchased price coverage** dono redemption restrict karte hain. Price coverage ko sirf display-discount filter na samjhein.

**Developer reference only — admin ko paste nahi karna:** internally all-eligible choice still `{"type":"ALL_ELIGIBLE","includeReverse":true}` map hoti hai; other supported types `CITY`, `ROUTE_SET`, `CORRIDOR_PAIR`, `STOP_PAIR` hain. Existing custom scope keys preserve hoti hain.

## 8. Rules aur additional configuration

### 8.1 Ride Pack controls

| Control | Actual effect |
|---|---|
| Activation timing | Selected / next eligible service date, ya Purchase date. Validity IST midnight se; first QR scan activation nahi |
| Advance booking window (days) | Active pack se future dated rides reserve karne ka calendar-day window, normally 5 |
| Low-balance reminder threshold | Optional available-credit threshold; blank backend default retain karta hai, zero supported |
| Service timezone | Readonly supported `Asia/Kolkata` |

Advance window exact rolling 120 hours nahi hai. Existing API key `rules.bookingHorizonDays` internally set hoti hai; admin ko duplicate JSON value maintain nahi karni.

### 8.2 Flexi controls

| Control | Actual effect |
|---|---|
| Operating calendar | Search published calendar by code/version; selected code internally saved |
| Calendar / reschedule window (days) | Outer calendar/reschedule window. Blank weekly fallback 30 / monthly 75 days; unlimited travel nahi |
| Service timezone | Readonly IST |

Passenger apne checkout mein at least 3 weekdays select karta hai. Current passenger UI Mon–Fri expose karti hai. Existing weekend rule preserve hota hai; admin form passenger weekend support invent nahi karti.

Operating calendar blank ho toh current backend published-calendar fallback use hota hai. Multi-city operation mein actual intended published calendar select karein.

### 8.3 Policies and availability controls

- **Published purchase policies:** Search title/type/language/version; multiple published policy selections. Internally actual policy IDs save hote hain.
- **Sale starts (IST)** / **Sale ends (IST):** Optional date-time pickers, inclusive start/exclusive end; new sale availability, purchased expiry nahi.
- **Catalogue display order:** Lower numbers first; price-priority se separate.
- **Additional saved copy (preserved):** Existing marketing/localizations metadata inspect kar sakte hain. It does not automatically render new promotional badges/translations.

Unexposed saved keys preserve hote hain. Unsupported rule warnings resolve kiye bina publication readiness pass nahi hoti; arbitrary JSON keys se runtime business rules override nahi hote.

### 8.4 Fixed / unsupported behavior

| Setting | Current truth |
|---|---|
| Personal use / pack queue limits | Existing fixed engine rules; UI labels inhe configurable nahi banate |
| Cancellation fee / cutoff | ₹59 per eligible cancelled leg; passenger pickup se 30 minutes |
| Auto-renewal | Unsupported; enabled saved rule publication block karega |
| Automatic holiday extension | Unsupported; enabled saved rule publication block karega |
| Optional Super Saver replacement allowance | Unsupported; enabled saved rule publication block karega |

Policy text/runtime mismatch se feature enable nahi hota. Existing unsupported configurations silently discard nahi ki jaati.

## 9. Price form aur tax

Plan draft save → **Price & tax → Add price configuration**. Existing draft price → **Edit draft price**. Normal UI rupees, percentage aur IST date-time controls use karti hai.

| Field | Meaning / fill example |
|---|---|
| Total price (₹) | Whole pack/pass amount. ₹1,680 ke liye `1680`; ₹925.50 ke liye `925.50` |
| Fare tax rate (%) | Actual approved percentage. Verified 5% ho toh `5`; basis-point calculation admin nahi karta |
| Fare tax / invoice code | Actual accounting-approved nonempty tax identifier, invented placeholder nahi |
| Tax configuration verified | Real verification ke baad ON; unverified price draft reh sakti hai, publish nahi |
| Entered price includes tax | Current publication inclusive prices require karti hai; entered total par same tax again add nahi hota |
| Coverage | Structured coverage selectors; product/price restrictions both apply |
| Price timing and priority (optional) | Collapsed advanced section: Effective from (IST), Effective until (IST), Price priority |
| Reason for price revision | Meaningful 4–1000-character audit reason |

Rupees up to 2 decimals accept hoti hain. API internally exact integer paise use karti hai (`1680` → `168000`). Tax percentage internally integer basis points (`5` → `500`); invalid excess precision silently round nahi hoti. Existing amount/date/config edit-resave preserves stored values.

Total, effective rate per included ride aur valid verified inclusive tax ka indicative breakup review mein dikh sakta hai. Final financial breakup saved server configuration se authoritative hai. Cancellation-fee18%GST fare/pack ka automatic tax default nahi hai.

Priority normal single price ke liye 0 rakhein. Price selection: `STOP_PAIR > ROUTE_SET/CORRIDOR_PAIR > CITY > ALL_ELIGIBLE`, phir same specificity mein higher priority. Equal-specificity/equal-priority overlapping price pair publication block kar sakti hai.

**Restricted price preview ab available hai:** Review & publish mein **Preview purchase context** ke Preview city / Preview route / Preview pickup / Preview drop selectors se genuine applicable context select karein, phir fresh server preview. Stop-pair price matching pickup/drop need karti hai. Preview read-only hai; commercial coverage broaden ya actual purchase create nahi karta.

## 10. Policy documents

Screen: **Policies & calendars** → policies tab. Search/status filters aur cursor-based pages use hote hain. Published policies ke title/version product selector mein available hote hain.

| Form field | Fill / behavior |
|---|---|
| Policy type | Friendly supported document type selection |
| Policy version | Unique type+language revision, e.g. `2026-11-v1` |
| Language | English/Hindi; selecting language auto-translate nahi karta |
| Document title | Optional customer heading |
| Effective from (IST) | Optional picker; blank effective on publication |
| Complete policy text | Required approved plain text, maximum 150,000 characters; unresolved placeholders nahi |
| Customer preview | Readable content preview beside editor |
| Business identity, contacts and legal details verified | Actual verification attestation; publication prerequisite |
| Reason / audit note | Explicit save/publication ka 4–1000-character reason |

**Save policy draft → review saved text → Publish saved policy**. Unsaved changes ke saath publish disabled hai. Published versions readonly; list se new version create karein.

Cancellation type fixed supported ₹59/30-minute terms explain karta hai; normal JSON rules editing required nahi. Explicit draft save stored cancellation keys ko existing engine values ke saath align karta hai while extra keys preserve hoti hain. False free-cancellation claims still reject hoti hain. Other stored rule metadata technical inspection ke liye collapsed reh sakta hai; new checkout behavior enable nahi karta.

Product mein applicable **all linked** policies published/verified hon. Missing/draft saved references visible retain hoti hain. Exact purchased policy versions/hashes unchanged remain hote hain; new document version old acceptance replace nahi karti.

## 11. Operating calendar

Screen: **Policies & calendars** → calendars tab → new operating calendar/revision. JSON authoring replaced with form rows.

| Field / control | Meaning |
|---|---|
| Calendar code | Stable business identifier, e.g. `GURUGRAM_COMMUTE`; product selector stores this code |
| Revision | Positive unique numeric revision for same code |
| Service timezone | Supported India Standard Time |
| Shift name | Actual business slot, e.g. `MORNING`, `EVENING` |
| Starts / Ends (IST) | Optional descriptive time pickers; overnight range allowed |
| Add service shift / Remove shift | Maintain actual named shift rows; at least one required |
| Add holiday date / Remove | Local date pickers; remove unused blank row |
| Reason / audit note | Required meaningful reason |

**Save calendar draft → review → Publish saved calendar** are separate correctly named actions. Unsaved changed draft cannot publish; published revision readonly, next revision must be created explicitly. Code/version and unknown shift metadata preserve across compatible editing.

Calendar does not create schedules/daily JourneyInstances. Shift start/end descriptions do not automatically assign authoritative journey shifts.

Published matching holidays skip **outbound operating dates** during future Flexi build; shifted return date not independently holiday-filtered. No automatic purchased-calendar rebuild, extra ride or validity extension. Product calendar selector chooses latest published revision of its code; saved unavailable code remains visible for correction.

## 12. Admin ka complete filled example

### 12.1 Example A: 10 rides, 30 days, Gurugram

Actual price/tax/legal approval independently confirm karein. Suggested setup:

1. Intended outbound/return routes eligible, correct city/category/stops/fares; actual recurring journeys, bus/driver/shift ready karein.
2. Customer policy drafts complete/verify/publish karein.
3. **Create ride plan → Plan details:** Plan name `10 Rides · 30 Days`, Ride Pack type, 10 rides, 30 calendar days. Internal code suggestion review karein; description optional.
4. **Coverage & rules:** Selected cities → Gurugram; intended return permission; activation selected/next eligible service; advance 5 days.
5. Enter meaningful audit reason → **Save draft**.
6. **Price & tax:** Add price configuration → total `1680` rupees; actual verified tax percentage/code, inclusive status, intended coverage and price reason → Save price.
7. **Policies & availability:** Select applicable published documents by title/version; optional sale dates/order.
8. Save changed draft → **Review & publish**. Select genuine preview context if price restricted → fresh **Preview checkout & readiness**.
9. Resolve linked errors; review summary → publish confirmation. Deployment flags/provider/driver/jobs readiness remain separate.
10. Passenger buys pack, separately reserves actual morning ride. Eligible evening reverse ride uses a second reservation and another credit.

### 12.2 Example B: 20 operating dates, both-directions Flexi

| Selection | Value |
|---|---|
| Plan name | `20-day Return Flexi · 40 rides` |
| Plan type | Flexi Pass — scheduled dates |
| Journey mode | Both directions |
| Operating dates | 20 operating dates · Monthly |
| Included rides | Automatically 40 |
| Declared calendar-day validity | Positive declared metadata; actual purchase expiry from accepted calendar |
| Cancellation option | Refundable Flexi, or Super Saver according to approved offer |
| Operating calendar | Actual published Gurugram calendar selected by name/code |
| Calendar / reschedule window | 75 days if intended; blank monthly fallback is 75 |
| Price | Owner-approved whole-pass rupees total, actual verified fare-tax details |
| Policies | Applicable actual published documents selected |

Passenger chooses at least 3 weekdays plus services/stops/seats. Backend builds 20 actual operating dates × 2 directions = 40 reservations; not 20 consecutive days or 75 days unlimited rides. Purchase requires full accepted available calendar. The existing Super Saver/refundable cancellation behavior remains as section 19, including operator exceptions.

### 12.3 Development sample catalogue

**Create missing sample drafts** explicitly run karne par missing samples create hote hain, existing records overwrite nahi hote.

| Draft | Cap | Calendar days | Sample total |
|---|---:|---:|---:|
| 5 Rides | 5 | 30 | ₹925 |
| 10 Rides | 10 | 30 | ₹1,680 |
| 15 Rides | 15 | 30 | ₹2,370 |
| 25 Rides | 25 | 30 | ₹3,375 |
| Unlimited Monthly | **50** | 30 | ₹4,800 |
| Unlimited Quarterly | **150** | 90 | ₹13,950 |
| Starter | 3 | 30 | No seeded price |
| Unlimited Half-Yearly | **300** | 180 | No seeded price |

5/20 operating dates × one-way/round-trip × refundable/Super Saver ke Flexi draft variants bhi hain, unpriced. Sample drafts mein tax unverified aur policy placeholders ho sakte hain. **Seed ≠ ready-to-sell catalogue**, aur sample totals owner-approved live pricing ka proof nahi hain.

## 13. Passenger: pack purchase se ticket tak

### 13.1 App mein entry

- Bottom tab **Ride Packs** hai. Inside catalogue, **My Packs**, **Flexi Passes**, help/policies ke entry points hain.
- Home par owned pack summary balance/expiry/queued information expose karti hai.
- Guest public catalogue/product/policies dekh sakta hai; own pack, purchase/reservation ke liye login required hai.
- Allowed checkout-return intent preserve hota hai. Guest ko payment/personal records ka access nahi milta.

### 13.2 Standalone Ride Pack purchase

1. Passenger published product open kare: total price, effective per-ride rate, cap, validity, scope, cancellation terms review kare.
2. Jahan required ho, actual activation service/date, stops aur personal seat selection provide kare. Standalone purchase mein yeh context **seat reserve nahi karta**.
3. Backend purchase quote banata hai; actual applicable price, policies, queue eligibility, readiness aur fees check hoti hain.
4. Quote normally **5 minutes** valid hai. Expire/change ho toh fresh quote review chahiye.
5. Passenger policies accept kare; wallet sirf offered ho aur explicitly select/consent kare toh use hota hai.
6. Payment order create → PhonePe / eligible wallet flow → backend verifies payment.
7. Purchase fulfil hone par entitlement `ACTIVE`, `PENDING_ACTIVATION` ya `QUEUED` ban sakta hai. Status dekhkar next action lein.

### 13.3 Pack use karke dated ride reserve karna

1. Trip/pack se **Use my ride pack** flow open kare.
2. Actual dated journey, pickup/drop aur actual bus ka seat choose kare; return chahiye toh second actual leg bhi select kare.
3. Backend eligible **ACTIVE** pack, validity, scope, horizon, shift, existing journeys aur availability validate karta hai.
4. Quote shows committed credits and any seat supplement. Normal pack base fare credit se covered hai.
5. Zero additional amount ho toh confirmation directly ho sakti hai. Supplement ho toh temporary hold + verified payment ke baad confirmation.
6. Confirmed reservation ka PNR/QR aur ticket detail available hota hai. Pack payment receipt ko boarding ticket na samjhein.

### 13.4 “Buy pack for this journey” ka first-ride behavior

Pack purchase aur first ride reservation **do separate operations** hain. Passenger app retained first-ride intent se active paid pack ke liye separate reservation attempt kar sakti hai; backend activation apne aap first ride book nahi karta.

- Pack `QUEUED` / future inactive ho toh immediate first ride redeem nahi hoti.
- Seat meanwhile unavailable ho toh purchased pack valid rehta hai, first ride fail ho sakti hai.
- Additional supplement ho toh explicit review required; recovery silently extra payment nahi karti.
- Retained intent missing ho toh passenger manually **Use pack** kare.
- Is recovery ko automatic both-directions booking na samjhein: second return leg ko independently select/confirm karna zaroori hai.

### 13.5 Existing booking checkout se choices

Capability ke according checkout **Use my ride pack**, **Buy pack for this journey**, **Build weekly/monthly Flexi**, aur **Pay for separate dated rides** offer kar sakta hai. Disabled/unready V2 feature ko button visible hone se usable assume nahi karein.

## 14. Activation, queue aur expiry

### Calendar validity

Flexible pack validity IST calendar days mein hai, first QR scan se start nahi hoti.

Example: Activation **3 Nov 2026**, validity **30** → validFrom 3 Nov 00:00 IST; final valid calendar date **2 Dec**; expiry **3 Dec 00:00 IST**, exclusive. Afternoon purchase ka matlab next 30 × 24 hours from payment nahi hai.

`NEXT_PUBLISHED_SERVICE_DATE` selected/next eligible service ke date se start karta hai. Selected service tomorrow ho toh entitlement future activation mein ho sakta hai. `ON_PURCHASE` purchase date se start karta hai.

### Active + queued limit

- Flexible packs ke liye one active/pending-activation predecessor + one queued successor intended flow hai.
- Pending purchases aur live flexible packs ko account-level checking mein count karke combined maximum **2** enforce hota hai.
- Queued pack se ride reserve nahi kar sakte; displayed estimated dates change ho sakti hain.
- Fulfilled Flexi aur compensation entitlements flexible-pack count se separate hain, lekin overlapping rides/shift limits still apply. Current purchase guard pending `PRODUCT_PURCHASE` orders broadly count karta hai, isliye pending Flexi checkout naya non-Flexi pack purchase karte waqt limit mein contribute kar sakta hai.

### Queue kab activate hoti hai?

Predecessor expire ho, ya settled exhaustion ho: `available = 0`, `held = 0`, `reserved = 0`.

Last credit sirf reserve karne se successor activate nahi hota, kyunki old ride cancel ho kar credit wapas aa sakta hai. Scan/no-show/late-cancel/expiry ke settlement ke baad activation ho sakti hai. Successor ko activation-day se fresh validity milti hai; unused old units rollover nahi hoti.

Existing `EXPIRED` / `EXHAUSTED` status ko sirf admin balance adjustment automatically active nahi banata; section 24 ki limitation dhyan mein rakhein.

## 15. Credits ka actual calculation

| Bucket | Meaning |
|---|---|
| `available` | New eligible reservation ke liye free units |
| `held` | Pending paid checkout ke temporary committed units |
| `reserved` | Confirmed future/unboarded rides ki units |
| `used` | Driver scan se boarded units |
| `forfeited` | Late cancellation / no-show mein lost units |
| `expired` | Validity cross kar chuki unused/returned units |

Example 10-credit active pack:

| Event | Available | Held | Reserved | Used | Forfeited |
|---|---:|---:|---:|---:|---:|
| Pack activated | 10 | 0 | 0 | 0 | 0 |
| One zero-supplement ride confirmed | 9 | 0 | 1 | 0 | 0 |
| Driver scan | 9 | 0 | 0 | 1 | 0 |
| Second ride confirmed | 8 | 0 | 1 | 1 | 0 |
| Second ride eligible early-cancelled | 9 | 0 | 0 | 1 | 0 |

Last event par separate ₹59 fee assess hoti hai; restored unit se ₹59 deduct nahi hota. Agar woh ride late cancel hoti, available 8 hi rehta aur forfeited 1 hota.

Supplement payment pending ho toh unit `available → held → reserved`. Unpaid hold expire ho toh valid source mein unit wapas available; source expired ho toh expired bucket.

Ledger invariant: granted + net adjustments = all balance buckets ka sum. Scan second time unit deduct nahi karta: `reserved → used` ek baar hota hai.

## 16. One way, return aur personal-use limits

- **One direction = 1 credit. Both directions = 2 credits.** Same QR ko new V2 trip mein return ride ke liye reuse nahi karte.
- Actual dated outbound aur actual dated return selected/linked ho sakte hain, apni seat aur operation ke saath.
- Return-only actual card se booking ek one-way leg hai; us par automatically both-directions price charge nahi hona chahiye.
- V2 paid paired rides mein configured compatible linked return pricing allocate hoti hai: first leg apna one-way fare retain karti hai, return paired total ka residual. Arbitrary 50/50 allocation nahi.
- Return card se “both directions” ka matlab already-passed morning leg book karna nahi; all selected pickups future aur valid honi chahiye.
- Independent return discovery enabled hona zaroori hai; sirf product `includeReverse` se Home par two cards guarantee nahi hote.
- Personal pack/Flexi flow one account/one traveller/one seat per leg ke liye hai. Ek pack ki 3 units se same bus par 3 friends fund karna current supported flow nahi hai.
- Legacy ordinary group booking apne existing payment flow mein separate hai.
- Same date/shift pack/Flexi/compensation duplication aur overlapping live V2 journeys block hote hain. CASH shift-credit claim nahi leta, lekin overlap checks apply hote hain.

## 17. Flexi pass ka complete flow

1. Passenger published weekly/monthly Flexi variant choose kare: refundable ya Super Saver, one-way ya round-trip.
2. Start date aur **minimum 3 distinct weekdays** select kare. Current app UI Mon–Fri expose karti hai.
3. Recurring outbound service, pickup/drop, actual seat select kare.
4. Round-trip mein compatible recurring reverse/paired service aur return seat/stops select kare. Supported return-date offset bhi validated hota hai.
5. Backend selected weekdays, holidays, valid actual journeys, pickup times aur seat availability se next **5 / 20 operating dates** derive karta hai, allowed extension window ke andar.
6. Requested seat kisi date par unavailable lekin alternatives available hon toh passenger ko **date-specific alternative seat** explicitly accept karni hoti hai; re-quote hota hai.
7. Full required calendar complete nahi ho sakta toh payable full-pass quote nahi banta. Silently incomplete paid pass sell nahi hota.
8. Calendar review mein dates, both directions, seats, final operating date, payment total aur terms accept kare.
9. Complete calendar ki inventory hold hoti hai. Verified payment par all reservations transactionally confirm hoti hain.
10. Payment capture ke baad full fulfilment impossible ho toh partial fake confirmation ke bajay refund/recovery operation create hota hai.

**Actual expiry** chosen start se final accepted leg ke drop date ke next IST day par derive hoti hai. `validityDays` label ko calendar review ke actual last operating day ka substitute na samjhein.

Flexi mein normal flexible-pack `available` balance 0 ho sakta hai, kyunki benefit dated reservations mein stored hai. Calendar/status dekhna chahiye, sirf 0 available ko pass unusable na samjhein.

**No rolling auto-generation:** Current implementation poora accepted calendar upfront banati hai. Har raat next date auto-add ya automatic paid renewal nahi hota. `autoGenerationClosed` field ka presence rolling scheduler ka proof nahi hai.

**Whole pass close:** Remaining confirmed legs ka preview banega. Har cancellable leg ki applicable fee/refund sum hogi, then those remaining legs cancel + pass closed. Already used/boarded legs undo/refund nahi hote.

## 18. Payments, recovery aur refunds

### Payment authority

- Backend PhonePe order, paid amount, currency aur provider status verify karta hai. App ka “success” callback alone fulfilment nahi karta.
- Native PhonePe SDK supported installed native build mein use hota hai; Expo Go mein custom native payment module available assume nahi kar sakte. Web hosted checkout separate path hai.
- Wallet feature + V2 wallet readiness dono required hain. Passenger ko offered allocation dekhkar explicitly consent karna hota hai; silent wallet debit nahi.
- Wallet + PhonePe split ki original allocations save hoti hain.

### Quote vs payment hold

| Timer | Current rule |
|---|---|
| Quote | 5 minutes |
| Seat/credit payment hold | Default 15 minutes; server `PAYMENT_HOLD_MINUTES` 5–30 range mein clamp hota hai |
| Offline driver manifest | 15 minutes; payment hold se unrelated |

### App close / pending payment

**My Packs → Purchase history** mein existing order ka **Check payment / Continue payment** use karein. Same pending order ko verify kiye bina doosra payment start na karein.

- Backend idempotency key same request retry ko duplicate purchase/debit se protect karti hai.
- Quote expire/change ho toh explicit fresh review/new attempt chahiye.
- Failed/expired holds release hote hain; wallet allocation release/recovery hoti hai.
- Late successful payment jiske seats/calendar fulfil nahi ho sakte, original-source refund queue karta hai.
- Previously released wallet split ko late callback par dobara blindly debit nahi karte.

### Refund destination aur status

Original wallet contribution wallet ko, original PhonePe contribution original provider order ke through return hoti hai. Mixed payment ka refund original paid allocation caps ke according split hota hai; arbitrary promo-to-cash conversion nahi hota.

`REQUESTED → PROCESSING → COMPLETED` normal refund lifecycle hai; `FAILED` / `MANUAL_REVIEW` exceptions ho sakti hain. **Requested / Processing ka matlab passenger bank mein paisa receive hona nahi hai.**

Provider reconciliation/retry same logical refund identity use karti hai. Receipt captured amount, available tax/payment-source breakdown aur refund/pending state expose kar sakti hai.

Passenger ke liye fulfilled Ride Pack purchase/queued pack ka general “refund whole pack” endpoint current flow mein nahi hai. Individual dated-ride cancellation aur operator remedies alag workflows hain.

## 19. Cancellation aur outstanding fees

### Deadline

Passenger ke **own pickup time se 30 minutes pehle**, backend ko request receive honi chahiye. Bus origin departure ka time har passenger ka cancellation deadline nahi hai. Exactly T−30 minutes eligible hai; uske baad late.

### Current matrix

| Ticket / funding | Eligible early cancellation | Late / no-show |
|---|---|---|
| Unpaid HELD reservation | Seat/held unit release; no cancellation fee | Unpaid hold release; no paid ticket refund |
| Ride Pack / compensation | One unit restore within original source validity; separate ₹59 fee; paid supplement refund eligibility separate | Unit forfeited; no unit restore/refund; no extra ₹59 fee |
| Paid CASH dated ride | Allocated paid fare + supplement minus capped ₹59 monetary refund | No monetary refund; no extra fee |
| Refundable Flexi leg | Allocated paid leg value minus capped ₹59 refund | No refund; no extra fee |
| Super Saver Flexi leg | Normal passenger cancellation: no refund/restoration, no extra fee | Same no-refund behavior |

₹59 **per leg** = ₹50 base + ₹9 GST. It is a cancellation fee tax rule, not the assumed pack/route fare tax.

Examples:

- Pack ki morning + evening dono eligible cancel → 2 credits restore + ₹118 assessed fees.
- Paid eligible leg refundable value ₹200 → ₹59 fee, ₹141 refund.
- Paid leg value ₹40 → fee capped ₹40, refund ₹0; fee ko value se zyada deduct nahi karte.
- Early pack cancel original source expiry ke baad settle ho toh old validity resurrect nahi hoti; returned unit expired bucket mein ja sakti hai.

### Pack cancellation mein wallet kam ho toh?

Ride cancellation/credit restoration ko wallet shortfall undo nahi karta. Fee separate obligation `ASSESSED` ban sakti hai.

Outstanding `ASSESSED` / `PARTIALLY_PAID` fee new V2 pack purchases, Flexi purchases aur new ride reservation quotes ko block karti hai. **Existing confirmed tickets aur valid boarding scans remain usable.**

Passenger **Fees & payments** se quote review → explicit payment/eligible wallet consent → verify kare. Admin authorized reason ke saath waive kar sakta hai. Waiver ko paid collection mat samjhein.

Cancellation quote ke baad cutoff cross ho jaye ya reservation version change ho toh backend recheck karta hai. Stale early-refund preview ko blindly honor nahi karte. Boarded/completed ride passenger-cancellable nahi hai.

**Legacy separation:** Purane ordinary/monthly bookings ki existing refund policy new ₹59 model se automatically replace nahi hoti. Legacy Up & Down total ₹250, retained one-way ₹150 ho toh eligible return-only cancellation residual ₹100 use karti hai, arbitrary half ya automatic new fee nahi.

## 20. Rescheduling aur operator changes

### Passenger reschedule

- Original ride confirmed, unboarded, pickup se pehle ho; target actual journey future aur available ho.
- Same route aur **same exact pickup/drop stop keys** required. Different route/stops ke liye cancellation + fresh reservation.
- Non-Flexi rides, including CASH, same service day **and shift** mein move ho sakti hain.
- Refundable Flexi another date par allowed window ke andar move ho sakti hai; default weekly 30 / monthly 75 day extension limit.
- Super Saver current code same service day reschedule allow kar sakta hai. “No passenger refund” ko “har type ka reschedule prohibited” na likhein.
- Positive seat-supplement difference charge ho sakta hai; lower supplement ka applicable refund queue ho sakta hai. Generic separate reschedule fee current implementation mein nahi hai.
- Replacement payment/seat-hold fail ho toh original reservation preserve hoti hai. Successful move par assignment/version lineage update hoti hai; reservation PNR/QR identity stays.
- Original cutoff ke andar late move karne se later pickup ka new refund window unlock nahi hota; refund-lock stored ho sakta hai.
- Outstanding-fee guard new bookings par hai; current reschedule path separately same no-fees guard invoke nahi karta. Isse blanket “fee due ho toh every action blocked” na describe karein.

### Operator cancellation / material changes

- Operator cancel par passenger cancellation fee nahi.
- CASH/Flexi allocated value aur applicable supplement original sources ko refundable; operator cancellation Super Saver ke normal no-refund rule se exception hai.
- Pack unit valid original entitlement mein return; original expiry cross ho toh separate **1-ride / 7-day compensation** entitlement remedy ho sakti hai.
- Material pickup change current default **strictly greater than 10 minutes** hai. Eligible confirmed ticket ko changed pickup se pehle fee-free remedy option mil sakta hai.
- Driver/bus assignment alone automatically monetary refund reason nahi banta. Reserved seats/capacity/stops aur operational safety compatibility check hoti hai.
- Changed assignment stale quotes invalidate kar sakti hai; fresh quote required.
- Previously passenger-cancelled ride par later operator cancellation relevant fee/unit/refund remedy re-evaluate kar sakti hai; duplicate refund nahi hona chahiye.

## 21. Tickets, QR aur live location

### New V2 pack/Flexi/paid rides

Pack ownership card balance/validity/queued state batata hai. **Dated reservation card** specific journey ka ticket hai. Entitlement detail mein calendar, reservation details, purchased terms aur ledger milte hain.

- Har dated leg ka own PNR/opaque QR hai; driver exact journey par validate karta hai.
- Ek day outbound scan ke baad same QR se evening return ya next day trip board nahi karte; us specific reservation ka QR open karein.
- Group/round-trip linkage dono reservations ko connect kar sakti hai; scan state independent hai.
- My Packs/calendar se date select karke us date ki actual leg/ticket open karein.
- Default calendar today filter use karta hai; “show all” bounded list hai, unlimited render nahi. Specific date lookup se other dates fetch ho sakti hain.

### Legacy Monthly

- Existing monthly PNR/QR, paid amount, seats, validity aur boarding records preserve hote hain.
- Original reusable QR original contract ke daily direction limits ke according use hota hai.
- Monthly calendar selected date ki actual outbound/return instances show/resolve karta hai.
- Off-day/missing journey par unrelated date ki bus ko silently current trip nahi dikhana chahiye.
- Migration metadata designation hai; old customer ko automatically new per-leg QR/Flexi calendar contract mein convert nahi karti.

### Live map kya show karta hai?

Ticket map selected **actual dated journey** ki assigned bus/driver ka available GPS use karta hai. Outbound aur return alag actual journeys ho toh corresponding leg switch/open karni hogi.

Date select karne ka matlab us date ki journey context select karna hai. Latest stored GPS fix ho sakta hai; **complete historical GPS breadcrumb/trail/replay current flow mein store nahi hota**. Past date ka “live” continuous replay promise nahi hai.

Future journey ya driver GPS publish na kar raha ho toh “waiting/not live” valid state hai. Passenger ko wrong day ki location dikhakar live marker fill nahi karna chahiye. Location availability driver permissions, actual started journey, network aur backend events par depend karti hai.

## 22. Driver ka daily flow

1. Driver apni **exact dated assigned duty/journey** open kare; existing accept/start/complete flow follow kare.
2. Outbound aur return alag operations hon toh corresponding actual duty select kare. Duty mein passengers, seats aur product/funding labels available ho sakte hain; legacy monthly separately labelled hai.
3. Online scanner passenger QR + current journey instance + unique scan operation key backend ko bhejta hai.
4. Backend ownership/payment/confirmed reservation, exact date/journey, assigned driver aur duplicate boarding validate karta hai.
5. Pack ride mein `reserved → used`, reservation `BOARDED`. Same valid repeated scan second credit deduct nahi karta; already-boarded result milta hai.
6. Completed actual journey + leg drop time ke baad background settlement boarded tickets complete aur unscanned confirmed tickets no-show kar sakta hai.

Driver pack sell, credit balance change, cancellation fee waive ya entitlement refund in journey screens se nahi karta.

**₹0 amount caution:** Base pack ride ka monetary ticket amount ₹0 ho sakta hai aur payment status Completed ho sakta hai. Driver authoritative confirmed-ticket validation use kare; pack passenger se base fare dobara collect na kare.

### Offline scan

- Online exact journey manifest download hona chahiye; V2 manifest supported version 2 aur roughly **15-minute** validity use karta hai.
- Offline checks exact journey, supported date/state, manifest expiry, paid/confirmed state, local cancellation/revocation/already-boarded seat validate karte hain.
- Offline success **provisional** hai: device locally boarded mark + scan timestamp/operation key queue karta hai.
- Queue driver identity se bound hai; reconnect par current token se sync hota hai.
- Server current authoritative reservation revalidate karta hai. Cancelled/duplicate/invalid scan reject ho sakta hai.
- Rejection par stale manifest clear aur **Offline boarding needs review** conflict record show ho sakta hai. Dispatch ko contact/manifest refresh karein.
- Acknowledge button review notice dismiss karta hai; backend cancellation/refund reverse ya boarding approve nahi karta.
- Network failure queue ko retain kar sakta hai; stale/offline ticket indefinitely globally valid nahi hai.

Driver success overlay ke har state mein full product/direction metadata milna guaranteed nahi; detail/manifest fields aur online scan response different shapes use karte hain.

## 23. Driver earnings aur finance

**Critical current behavior:** `entitlementVersion: 2` wali **all** Booking projections existing driver payable earnings se excluded hain, including V2 paid `CASH` rides.

| Booking type | Current earning behavior |
|---|---|
| Existing legacy ordinary booking | Existing earnings rules |
| Existing legacy monthly | Existing full-month booking-time assigned-driver attribution rule, once; daily scan se repeat monthly income nahi |
| New V2 Ride Pack | Receipts UNALLOCATED; automatic driver earning/payout allocation nahi |
| New V2 Flexi | UNALLOCATED; scan par automatic earnings credit nahi |
| New V2 paid CASH | Existing driver earnings se excluded; same UNALLOCATED gap |

Redesigned finance creation UI **Keep receipts unallocated** supported mode dikhati hai. Historical proposed `PURCHASE_ATTRIBUTED` / `FULFILLED_RIDE` revisions inspect kar sakte hain, lekin unimplemented allocation formula/payout ko selectable executable configuration nahi banaya gaya. **Only UNALLOCATED currently publishable hai.**

V2 finance report ka payable driver earnings currently 0 / automated payouts false ho sakta hai. Revenue receive hona driver payable earning generate hona nahi hai. Naye product ko old monthly booking-time full payout rule par automatically chal raha assume na karein.

## 24. Admin operations, recovery aur reports

### Purchases & rides

Readable paginated cards aur details normal raw-JSON inspection replace karte hain. Select passenger by **name / phone / email**; safe identity metadata existing record ke saath dikhata hai.

| Filter / action | Meaning |
|---|---|
| Record type | Purchases / owned entitlements / dated reservations / cancellation fees |
| Passenger | Searchable existing passenger selection; internal ID automatically submitted |
| State | That record type ki actual lifecycle states, friendly labels ke saath |
| Exact record ID | Optional actual 24-character database reference from support case; PNR/payment-order fuzzy search nahi |
| Apply filters / Reset / Refresh | Server-side bounded page fetch; full database frontend par load nahi hota |
| Load more records | Next cursor page |
| View details | Passenger, plan, payment/benefit, validity, actual date/direction/stops/seat and history sections |

Purchase saved/paid/fulfilled, reservation confirmed/boarded, fee assessed/paid aur refund requested/completed different states hain. UI inhe generic success mein merge nahi karti. Technical references remain available for support without requiring admin to copy them for normal selection.

### Adjust rides or extend expiry

Entitlement card → **Adjust / extend**:

- **Ride adjustment:** Positive units add; negative units remove only available uncommitted rides. Leave blank for expiry-only change.
- **New expiry (IST):** Optional date-time picker; extension only, not shortening. Existing server validity checks remain authoritative.
- **Reason for this operation:** Required 4–1000-character business reason.
- **Preview impact:** Current → resulting available rides/expiry visible.
- **Confirm audited operation:** Requires current preview. Editing relevant values invalidates preview.

At least units or expiry required. Held/reserved/used units cannot be silently removed. Extension/adjustment does not automatically reactivate EXPIRED/EXHAUSTED status; use proper replacement workflow when needed.

### Issue replacement rides

Entitlement card → **Issue replacement**:

| Field | Meaning |
|---|---|
| Replacement rides | Positive integer 1–300 |
| Replacement validity (days) | 1–180 calendar days; default 7 |
| Reason for this operation | Explain approved customer case |

Preview shows units/validity/expiry, then explicit confirmation. It creates a separate scoped compensation entitlement; not a paid purchase, monetary refund or personal-use bypass. Original payment/ticket history stays.

### Waive cancellation fee

Only outstanding ASSESSED/PARTIALLY_PAID fees expose **Review waiver**. Enter reason → preview outstanding rupee amount → confirm audited operation. Waiver clears an obligation; it does not record bank payment/refund. Permission checks remain server-enforced.

### Reports & readiness

Reports expose readable summary, utilisation, refunds, exceptions and audit views with appropriate bounded pagination/export. **Refresh** queries real server state; it does not approve a provider outcome.

Refund report **Review refund recovery** fills the refund-operation reference automatically. Support can supply the actual reference if necessary; PNR/Booking/order IDs are not equivalent. Enter **Recovery reason → Review recovery action → Confirm recovery action**. Provider state is reconciled before any retry; do not treat Processing as customer-bank receipt.

**Run bounded maintenance** uses existing jobs safeguards, one batch up to 50 due records. It cannot enable sales/readiness flags or manually approve money. All actions retain existing permissions/reason/idempotency/preview semantics.

### Finance policy form

| Field / action | Current meaning |
|---|---|
| Attribution mode | Readonly **Keep receipts unallocated**; no executable new allocation formula |
| Revision status | Save as draft / Publish unallocated policy |
| Owner has reviewed and approved this policy | Genuine owner attestation, required by UI for publishing |
| Reason for revision | Required 4–1000-character audit explanation |
| Preview supported impact | Authoritative supported-mode impact, no payout action |
| Create immutable policy revision | Save after reviewed preview; server assigns next revision number |
| View revision / Load older revisions | Inspect existing immutable history, including older unsupported proposals without enabling them |

Normal supported finance workflow does not require JSON formulas. V2 funds remain UNALLOCATED and excluded from payable driver earnings; legacy earnings behavior is unchanged.

## 25. Backend records, jobs aur performance

### Records kahan store hote hain?

`backend/ridePlans/models.js` Mongo models define karta hai. Exact physical collection naming Mongoose mapping se derive hoti hai; logical model names:

| Model | Kya store hota hai |
|---|---|
| `RidePlanProductVersion`, `RidePlanPriceVersion` | Versioned catalogue, scope, total price, tax |
| `RidePlanPolicy`, `RidePlanAcceptance`, `RidePlanCalendar` | Legal versions/acceptance hashes aur operating calendar |
| `RidePlanPurchase` | Order, payment allocations, captured/refunded totals, fulfilment context |
| `RidePlanEntitlement`, `RidePlanLedger` | Owned benefit, validity, balances aur unit events |
| `RidePlanReservation`, `RidePlanGroup` | Actual dated legs, PNR, QR reference, paired/calendar linkage |
| `RidePlanInventoryClaim`, `RidePlanSlotClaim`, `RidePlanBoardingClaim` | Seats/capacity, date-shift ownership, once-only boarding |
| `RidePlanFee`, `RidePlanRefundOperation` | Outstanding fees aur original-source refund lifecycle |
| `RidePlanQuote`, `RidePlanCommand` | Validated quotes aur idempotent commands |
| `RidePlanOutbox`, `RidePlanInbox`, `RidePlanLease`, `RidePlanAudit` | Durable events, deduplication, job ownership aur audit |

V2 reservation existing `Booking` mein compatibility projection banati hai: one dated `ONE_WAY` row per reservation, `entitlementVersion: 2`, source reservation/purchase/entitlement links. Actual return direction reservation/journey context se aati hai; projection ka ONE_WAY label pack product identity nahi hai.

### Consistency controls

- Credits, paid reservations, inventory and ownership changes database transactions use karte hain. Supported Mongo replica-set/sharded transaction setup required; unsafe partial-write fallback nahi hai.
- Idempotency keys/fingerprints same command retry duplicate debit/confirmation se protect karte hain.
- Inventory claims aur shared existing Booking checks legacy/V2 double booking avoid karne ke liye coordinate hote hain.
- Assignment version change aur quote expiry stale checkout reject kar sakte hain.
- History/calendar queries bounded/paginated hain; poori ledger/all dates ek endless mobile list mein load karna required nahi.

### Background work

Due-record maintenance handles activation/queue/expiry, payment reconciliation, expired holds, completion/no-show, refund retries aur notification outbox delivery. Backend job process normally minute-based cycle aur distributed lease use karta hai.

Notifications purchase/activation, low balance, expiry warning (3 days), confirmation/cancellation, boarding, fees, refunds/operator changes ke events queue kar sakti hain. Retries ke baad dead-letter exception ho sakti hai; successful outbox processing ka matlab phone ne notification dekhi, yeh guarantee nahi.

Push/GPS/payment providers ke actual config, device permissions, network aur job health operational dependencies hain. Source code se API latency SLA ya live delivery guarantee establish nahi hoti.

## 26. Feature flags aur rollout requirements

Yeh **backend switch names** hain, secrets/values nahi. Current source default false hai; actual deployment values independently check karni hongi.

| Flag | Capability |
|---|---|
| `RIDE_PLANS_SALES` | Flexible product sales |
| `RIDE_PLANS_REDEMPTION` | Pack/compensation ride redemption |
| `RIDE_PLANS_FLEXI` | Scheduled Flexi sales |
| `RIDE_PLANS_CASH_RESERVATIONS` | Normal paid V2 dated rides |
| `RIDE_PLANS_CANCELLATION` | V2 passenger cancellation |
| `RIDE_PLANS_DRIVER_SCAN` | V2 driver boarding path |
| `RIDE_PLANS_RETURN_DISCOVERY` | Independent return discovery |
| `RIDE_PLANS_GATEWAY_READY` | V2 PhonePe payment readiness |
| `RIDE_PLANS_DRIVER_READY` | Compatible driver rollout readiness |
| `RIDE_PLANS_JOBS_READY` | Durable jobs operational readiness |
| `WALLET_FEATURE_ENABLED` + `RIDE_PLANS_WALLET_READY` | Both required for V2 wallet funding |

Sales, redemption, Flexi aur paid V2 reservation capabilities additionally driverReady + driverScan + jobsReady require karti hain. Gateway initialization separately gateway readiness check karta hai.

Admin frontend `.env` ya Passenger public API URL ko backend sale switch samajhkar change nahi karein. Environment changes apply karne ke liye relevant backend process restart/deployment bhi required ho sakta hai. Is guide ne koi environment setting change nahi ki hai.

Rollout ko published catalogue/policies, verified tax, eligible route/service/actual inventory, transaction-capable Mongo, payment reconciliation, compatible driver scan aur healthy jobs ke saath assess karein. Sirf flags true karna full readiness nahi hai.

## 27. Current limitations aur important cautions

1. **Old monthly vs V2:** Legacy reusable QR contract aur new dated per-leg QR flows intentionally separate hain. New pack ko “one QR for every ride for one month” advertise na karein.
2. **New driver earnings:** All V2 rows existing payable earnings se excluded; allocation/payout modes unfinished hain (section 23).
3. **Contextual price preview:** Restricted prices ke liye actual city/route/stops select karke fresh preview karein. Incorrect context ka unavailable price business coverage broaden karke bypass na karein (section 9).
4. **Supported controls ≠ new business engine:** Compensation ordinary product creation se separate hai; unsupported paid-ride catalogue creation hidden hai. Preserved marketing/localizations/arbitrary rule metadata new executable behavior enable nahi karti.
5. **Flexi weekends:** Backend option hai; current Passenger UI Mon–Fri only. New admin editor operating dates × directions se cap derive karta hai; explicit save ke bina old draft migrate nahi hoti.
6. **Automatic features absent:** Auto-renewal, automatic holiday validity extension aur optional Super Saver replacement allowance publication ke liye supported nahi.
7. **First ride separate:** Pack purchase alone no seat/QR. App first-leg recovery seat availability/local intent/active status par depend karti hai; both directions auto-confirm nahi hoti.
8. **GPS history:** Latest actual-journey fix available ho sakti hai; complete historical trail/replay implemented nahi hai.
9. **Offline scan provisional:** Expiring manifest server sync ka substitute nahi. Conflicts dispatch review require karte hain.
10. **Return-manifest labels: static review concern.** V2 Booking projection actual leg boarding/drop store karti hai, lekin `driverController.js` manifest RETURN path un labels ko legacy style swap karta hai. Isse V2 return passenger boarding/drop labels double-reverse ho sakte hain; stop timeline mein bhi legacy direction helper use hota hai. Source-level concern confirm hua hai, runtime reproduction is guide ke scope mein nahi hui. Actual RETURN manifest/stop timeline verify kiye bina un labels ko certified correct na maana jaye. Is documentation task mein code change nahi kiya gaya.
11. **Runtime not certified:** Live flags, seeded/published products, device build, provider health, Mongo topology, GPS delivery aur job process this guide mein production-tested nahi hain.

## 28. Common problems ka diagnosis

| Symptom | Pehle kya check karein |
|---|---|
| App mein packs nahi | Published versions, sale window, API environment, actual server capability response |
| Product dikhta hai, buy disabled | Readiness missing reasons, verified price/tax, all linked policies, driver/jobs switches |
| `NO_APPLICABLE_PRICE` | Review & publish ke Preview purchase context mein matching city/route/pickup/drop select karein; actual price effective window aur scope verify karein |
| Pack paid, ticket nahi | Entitlement purchase vs dated reservation; firstRide recovery result, active/queued status |
| Balance hai, ride reject | Active validity, pickup future, product AND price scope, horizon, same date/shift claim, overlap |
| Return reject | Actual compatible future reverse service, both scopes, actual seat, distinct genuine shift where needed |
| Flexi calendar unavailable | At least 3 weekdays, recurring journeys, holiday calendar, full 5/20 dates, paired return, explicit alternative-seat acceptance |
| Flexi balance 0 | Calendar reservations inspect karein; normal fungible balance zero hona expected ho sakta hai |
| Queue start nahi | Predecessor held/reserved units still pending; settled exhaustion or expiry aur maintenance job |
| Cancel hua, refund pending | Funding/early-late eligibility, refund operation state, provider reconciliation; cancellation ≠ completed bank refund |
| Restored credit, new booking blocked | Outstanding cancellation fee obligation |
| Driver ₹0 ticket dekhta hai | Confirmed paid pack redemption expected ho sakti hai; second cash collection nahi |
| Scan rejected | Correct actual journey/date/assigned driver, paid confirmed state, QR already used/cancelled, offline manifest age |
| Driver earnings nahi badhi | V2 current UNALLOCATED exclusion; legacy rule automatically apply nahi hota |
| Map “not live” | Selected dated leg, started journey, actual driver/bus, fresh GPS, permissions/network |
| Calendar holiday ignored | Published matching `calendarCode`, correct revision/date strings, already purchased snapshot vs future build |

## 29. End-to-end acceptance checklist

Yeh verification cases hain; tick karne se pehle real configured staging/device par run karein. Document ke banne ka matlab yeh all live cases execute hue hain nahi hai.

- [ ] Correct admin permissions ke saath draft → verified price/policies → preview → publish.
- [ ] Guest catalogue browse, authenticated checkout return, no other passenger data access.
- [ ] One pack purchase, correct paise total, explicit wallet choice, provider verified receipt.
- [ ] App close/network interruption → same existing order recover; duplicate payment/pack nahi.
- [ ] Active pack one-way ride: correct date/stops/seat, 1 credit, ticket + QR.
- [ ] Outbound + return: 2 real journeys/reservations, 2 credits, independent passenger lists/QR.
- [ ] Return-only normal paid ride: one-way fare; paired ride uses configured residual allocation.
- [ ] Same date/shift duplicate + overlapping journey reject; actual morning/evening legitimate use works.
- [ ] Seat supplement hold, expiry release, late-capture recovery.
- [ ] Pack early cancel: unit restore + ₹59 fee; late cancel/no-show: no restore.
- [ ] Fee pending new checkout blocked, existing ticket still scannable; pay/waive clears appropriate block.
- [ ] Active + queued pack, last reserved credit does not prematurely activate successor.
- [ ] Flexi 5/20 operating dates, both directions, holidays, unavailable date/alternative seats accepted, full payment fulfilment.
- [ ] Refundable vs Super Saver cancellation and same-day/date-change reschedule restrictions.
- [ ] Driver exact dated manifest; especially RETURN boarding/drop/stop-timeline labels inspect karein.
- [ ] Online duplicate scan once-only; offline provisional scan sync/rejection visible.
- [ ] Completion/no-show jobs, refund reconciliation, expiry/activation and notification exceptions.
- [ ] Legacy monthly existing QR/date/directions/amount unchanged; V2 per-leg ticket separate.
- [ ] Actual ticket date/direction map; missing/future GPS shows honest state.
- [ ] Reports V2 UNALLOCATED earnings accurately disclose karein; no false automatic driver payout.

## 30. Source files aur related docs

Relative repo links QuickShuttle root ke according hain. Passenger/Driver paths repo names ke saath diye gaye hain.

### Backend

| File | Main responsibility |
|---|---|
| [models.js](../backend/ridePlans/models.js) | Records, states, indexes |
| [constants.js](../backend/ridePlans/constants.js), [rules.js](../backend/ridePlans/rules.js), [config.js](../backend/ridePlans/config.js) | Fixed defaults, eligibility/rules, capabilities |
| [catalogue.js](../backend/ridePlans/services/catalogue.js), [admin.js](../backend/ridePlans/services/admin.js), [seed.js](../backend/ridePlans/seed.js) | Readiness/pricing, admin versions, draft samples |
| [quotes.js](../backend/ridePlans/services/quotes.js), [purchases.js](../backend/ridePlans/services/purchases.js) | Quotes, payment/activation/queue |
| [reservations.js](../backend/ridePlans/services/reservations.js), [ledger.js](../backend/ridePlans/services/ledger.js) | Reserve/cancel/reschedule, balances |
| [flexi.js](../backend/ridePlans/services/flexi.js) | Operating dates, seats, closure |
| [funding.js](../backend/ridePlans/services/funding.js), [fees.js](../backend/ridePlans/services/fees.js), [refunds.js](../backend/ridePlans/services/refunds.js), [receipts.js](../backend/ridePlans/services/receipts.js) | Money, fee, refund, receipt |
| [boarding.js](../backend/ridePlans/services/boarding.js), [remedies.js](../backend/ridePlans/services/remedies.js) | Driver scan, operator remedies |
| [read.js](../backend/ridePlans/services/read.js), [reports.js](../backend/ridePlans/services/reports.js), [jobs.js](../backend/ridePlans/jobs.js) | Bounded reads, finance/readiness, maintenance |
| [adminLookups.js](../backend/ridePlans/services/adminLookups.js) | Authorized paginated city/route/stop/policy/calendar/passenger selectors and saved-selection hydration |
| [passenger.js](../backend/ridePlans/routes/passenger.js), [admin.js](../backend/ridePlans/routes/admin.js), [rbac.js](../backend/ridePlans/rbac.js) | HTTP endpoints and permissions |
| [ridePlanBridge.js](../backend/utils/ridePlanBridge.js), [driverEarnings.js](../backend/utils/driverEarnings.js) | Existing Booking integration, earnings separation |
| [driverController.js](../backend/controllers/driverController.js) | Actual driver manifest / QR integration |

### Admin frontend

`frontend/src/pages/admin/ridePlans/`:

- `RideProducts.jsx`, `ProductEditor.jsx`, `ProductFields.jsx`, `ProductReview.jsx`, `ProductPrices.jsx`, `PriceForm.jsx`
- `CoverageFields.jsx`, `RemoteSelect.jsx`, `FieldHelp.jsx`, `RidePlanShared.jsx`
- `RidePolicies.jsx`, `PolicyEditor.jsx`, `ServiceCalendarEditor.jsx`, `policyFormAdapters.js`
- `RideOperations.jsx`, `OperationAction.jsx`, `OperationDetails.jsx`, `operationFormAdapters.js`
- `RideReports.jsx`, `RideReportContent.jsx`, `RecoveryControls.jsx`, `FinancePolicyEditor.jsx`, `useRidePlanAccess.js`
- `ridePlanAdapters.js`, `ridePlanFormAdapters.js`, `productFormAdapters.js`

Operational eligibility: `frontend/src/pages/admin/routes/RouteRidePlanFields.jsx` and `frontend/src/pages/admin/schedules/RideServiceFields.jsx`.

### Passenger app

`PassengerApp/ridePlans/screens/`:

- `RidePlansScreen.jsx`, `ProductDetailScreen.jsx`, `PlanCheckoutScreen.jsx`
- `EntitlementScreen.jsx`, `RideReservationCheckoutScreen.jsx`, `FlexiPlanScreen.jsx`
- `ReservationScreen.jsx`, `ReservationChangeScreen.jsx`, `FeeObligationsScreen.jsx`
- `HelpScreen.jsx`, `PolicyScreen.jsx`

`PassengerApp/ridePlans/components/`: `HomePackSummary.jsx`, `PurchaseHistory.jsx`, `PurchaseReceipt.jsx`, `JourneyLegPicker.jsx`, `LegacyMonthlyCalendar.jsx`, `FlexiCalendarReview.jsx`, `ReservationManagePanel.jsx`, `FeePaymentCard.jsx`.

Payment/recovery: `PassengerApp/ridePlans/hooks/usePlanPayment.js`, `ridePlans/utils/checkoutIntent.js`, `ridePlans/utils/firstRideRecovery.js`.

Tab entry: `PassengerApp/app/(passenger)/(tabs)/ride-packs.jsx` and corresponding `_layout.jsx`.

### Driver app

`DriverQuickShuttle/quickshuttle-driver-app/`:

- `journey/screens/JourneyPreviewScreen.jsx`
- `journey/screens/TicketScannerScreen.jsx`
- `journey/utils/offlineTicketManifest.js`, `journey/utils/v2Manifest.js`
- `services/syncService.js`

### Existing deeper references

- [API contract](RIDE_PLANS_API.md)
- [Architecture](RIDE_PLANS_ARCHITECTURE.md)
- [Operations](RIDE_PLANS_OPERATIONS.md)
- [Decisions](RIDE_PLANS_DECISIONS.md)
- [Legacy migration](RIDE_PLANS_MIGRATION.md)
- [Test matrix](RIDE_PLANS_TEST_MATRIX.md)
- [Policy drafts](RIDE_PLANS_POLICY_DRAFTS.md)
- [Original implementation request](QuickShuttle_Codex_Implementation_Prompt.md)
- [Original monthly-plan flow](MONTHLY_PLAN_CURRENT_FLOW.md)

**Document scope:** Guide current Ride Plans behavior aur redesigned admin controls explain karti hai. Admin UX update typed forms, lookup/read pagination and safe presentation tak limited hai; passenger/driver financial rules, purchased records, environment settings ya live database configuration is redesign se change nahi ki gayi hain. Source review is not live-provider/device certification.
