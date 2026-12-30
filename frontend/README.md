# QuickShuttle admin and public website

Ride Plans V2 is available under **Dashboard → Ride Plans**. All catalogue, price, scope, policy, calendar, finance, purchase, entitlement, reservation, adjustment, compensation and fee actions call the authenticated versioned backend. No retail prices or balances are stored as frontend fixtures. Create missing development sample drafts using the audited catalogue action, configure real tax/prices/policies/scopes, inspect server readiness, then publish a saved revision. Existing purchased terms remain immutable.

The admin editor now uses **Plan details → Coverage & rules → Price & tax → Policies & availability → Review & publish**. Responsive wider dialogs include required-field markers, click/tap field guides, inline validation, explicit unsaved-change handling and separate actions. Searchable authorized lookups replace routine JSON and raw database-ID entry; rupees, tax percentages and IST pickers convert to unchanged backend contracts. Product family derives its compatible entitlement on explicit draft save, and Flexi operating dates/directions derive its included rides. Existing extra metadata and purchased versions are preserved.

Catalogue/policy/calendar/operations lists use bounded server filtering and pagination. Read-only contextual preview supports restricted prices without widening coverage. Policy/calendar editors use draft-save then explicit publication; operations/finance views show readable details and existing audited previews/recovery. The supported finance creation mode remains UNALLOCATED; this interface does not introduce new earnings formulas, payouts or cancellation rules. The safe lookup endpoint is documented in `../docs/RIDE_PLANS_API.md`.

The route editor exposes V2 eligibility and verified fare-tax setup independently of legacy OD fares. Outbound/return schedules have independent service/shift configuration. Daily assignment and status edits require a server impact preview and another version/compatibility check at execution. Staff edit forms expose granular ride-plan permissions; backend authorization remains authoritative.

Payment Management identifies V2 financial targets and directs them to ride-plan finance operations instead of a legacy blanket refund/delete action. New-product receipts remain unallocated to payable driver earnings. Finance policy drafts and previews do not enable unsupported automated payouts.

Public `/ride-packs`, `/flexi-pass-policy`, `/ride-plans-help` and `/ride-plan-policies/:type?version=&locale=` render only server-published exact policy versions as safe plain text. English and Hindi are requested explicitly. Missing legal facts leave documents unpublished. The FAQ calculator uses the published cancellation policy; final fees/refunds always come from a reservation quote. Legacy legal pages are explicitly labelled and link to the separate V2 documents. Website booking calls to action open the Passenger App.

Validation: `npm run build`; `node --test tests/*.test.js tests/*.test.mjs`. Local checks do not establish live gateway/refund success, physical-device behavior or production legal readiness. See `../docs/RIDE_PLANS_API.md` and the implementation/test documentation.

## Feedback inbox

The dashboard sidebar's **Feedback** item opens `/dashboard/feedback`. It lists
passenger suggestions/issues with search, category/status filters and pagination.
**View & reply** shows the original message, optional private screenshot, account
contact details and the conversation. Send a reply with a review status, or update
status alone. Replies appear in the passenger's app notifications and feedback
history. Account details come from backend authentication; direct call/email
shortcuts require the passenger's optional contact permission.

Requires the backend `/api/feedback/admin` endpoints and existing admin login.
Validate with `npm run build`. The reply dialog stacks on narrow screens; the table
scrolls horizontally so contact details remain readable.


The reply panel is a live chat: the first bubble is the passenger's original
message, followed by both sides' messages. Passenger and admin changes are loaded
via authenticated socket events and reconnect/visibility refresh. Resolved chats
show an end marker; the passenger composer stays hidden until an admin changes
status to an active state. Contact/form metadata remains separate from the chat.
When developing against a localhost API, the shared socket uses that same origin
so messages do not accidentally connect to a production server.
