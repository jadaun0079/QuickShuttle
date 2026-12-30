const { ProductVersion, PriceVersion, Policy } = require('./models');
const samples = [
  ['RIDES_5_30D', '5 Rides Pack', 5, 30, 92500], ['RIDES_10_30D', '10 Rides Pack', 10, 30, 168000],
  ['RIDES_15_30D', '15 Rides Pack', 15, 30, 237000], ['RIDES_25_30D', '25 Rides Pack', 25, 30, 337500],
  ['UNLIMITED_MONTHLY_30D', 'Unlimited Monthly', 50, 30, 480000], ['UNLIMITED_QUARTERLY_90D', 'Unlimited Quarterly', 150, 90, 1395000],
  ['STARTER_3_30D', 'Starter 3 Rides', 3, 30], ['UNLIMITED_HALF_YEARLY_180D', 'Unlimited Half-Yearly', 300, 180],
];
const policyDrafts = [
  ['ride-pack', 'Ride Pack Terms & Fair Usage', 'A ride pack is personal and does not reserve a seat. One one-way reservation commits one ride; going and returning uses two. Unused credits expire. Capped Unlimited plans show their maximum rides. A fulfilled pack purchase can be cancelled and refunded only if 0 rides have been used from the pack, subject to a ₹59 plan cancellation fee. Once 1 or more rides are used, the plan cannot be cancelled or refunded and remaining rides must be utilized before expiry. Cancelling an individual dated ride at least 30 minutes before pickup is free: 1 ride credit is restored to your pack with ₹0 cancellation fee. Unpaid fees (if any) prevent new V2 bookings; existing tickets remain valid. {{supportContact}}'],
  ['flexi', 'Flexi Pass Terms', 'Flexi schedules the exact dated operating calendar accepted at checkout. Cancelling an individual dated ride at least 30 minutes before pickup is free (₹0 fee). Cancelling the entire unused Flexi pass before using any rides carries a ₹59 plan cancellation fee and returns the remaining paid value. Super Saver has no refund or replacement under its default terms. Once 1 or more rides are used, the pass cannot be cancelled or refunded. There is no automatic renewal. {{supportContact}}'],
  ['cancellation', 'Cancellation, Rescheduling & Refunds', 'Server receipt exactly 30 minutes before passenger pickup qualifies for early cancellation. Cancelling an individual dated ride from a pack is free: 1 ride credit is restored to your pack with ₹0 cancellation fee. Standard ticket cancellation incurs a ₹35 cancellation fee, with the net balance refunded instantly to your QuickShuttle Wallet. Ride plan / pack cancellation and refund is allowed only if 0 rides have been used from the pack, subject to a ₹59 plan cancellation fee deducted from the refund and credited to QuickShuttle Wallet. Once 1 or more rides are used from the plan, no plan cancellation or refund is permitted. Cancellations are disabled within 30 minutes of departure. Late cancellations and no-shows forfeit the ride without another fee. Operator cancellation has no passenger fee. Moving a late ride does not reopen refund eligibility. Provider refund states are requested, processing, completed or failed. Legacy tickets retain their purchased terms. {{supportContact}}'],
  ['privacy', 'Ride Plans Privacy Addendum', 'Ride plans process account identity, purchase/payment-provider references, policy acceptance, credit usage, reservations, boarding and support records. All refunds from cancelled trips or eligible unused pack cancellations are credited directly and securely to the passenger’s QuickShuttle Wallet. Drivers receive the minimum data for actual reserved trips. Precise passenger location is optional and manual search remains available. Published provider, retention, deletion and grievance facts require verification. {{privacyContact}} {{grievanceContact}}'],
  ['general-terms', 'General Ride Plan Terms', 'Purchases bind the exact product, scope, price, tax and policy versions displayed before payment. Plans are personal, capped where shown and subject to actual journey availability. Individual trip cancellation is free before the 30-minute cutoff, returning 1 credit to your pack. Plan refund is allowed only if 0 rides have been used, less a ₹59 cancellation fee. Once 1 or more rides are used, the plan cannot be refunded. Existing paid tickets are preserved. {{legalIdentity}} {{supportContact}}'],
  ['faq', 'How Ride Plans Work', 'Packs provide flexible one-way ride credits across their stated coverage; Flexi pre-books an exact calendar. Return uses another ride. Book ahead only within the disclosed horizon. Waiting packs activate on predecessor expiry or settled final use, not merely reserved balance. Cancelling a dated ride is free: 1 ride credit is restored to your pack with ₹0 fee. Plan refund is available only if 0 rides have been used from the pack, subject to a ₹59 plan cancellation fee. Once any ride is used, the plan cannot be cancelled. No automatic renewal occurs. {{supportContact}}'],
];
const seedDrafts = async (actorId, session) => {
  const policies = [];
  for (const [type, title, body] of policyDrafts) policies.push(await Policy.findOneAndUpdate({ type, version: 'v2-draft-1', locale: 'en' },
    { $setOnInsert: { type, title, body, version: 'v2-draft-1', locale: 'en', status: 'DRAFT', legalConfigured: false,
      rules: type === 'cancellation' ? { feePaise: 5900, cutoffMinutes: 30 } : {} } }, { upsert: true, returnDocument: 'after', session }));
  const items = [];
  const rows = [...samples, ...[5, 20].flatMap((count) => ['ONE_WAY', 'ROUND_TRIP'].flatMap((mode) => [true, false].map((refundable) =>
    [`FLEXI_${count === 5 ? 'WEEKLY' : 'MONTHLY'}_${mode}_${refundable ? 'REFUNDABLE' : 'SUPER_SAVER'}`,
      `${count === 5 ? 'Weekly' : 'Monthly'} ${mode === 'ROUND_TRIP' ? 'Up & Down' : 'One-way'} ${refundable ? 'Refundable' : 'Super Saver'} Flexi`,
      count * (mode === 'ROUND_TRIP' ? 2 : 1), count === 5 ? 30 : 75, undefined, count, mode, refundable])))];
  for (const [index, [code, name, cap, days, amount, operatingDateCount, journeyMode, refundable]] of rows.entries()) {
    const product = await ProductVersion.findOneAndUpdate({ code, version: 1 }, { $setOnInsert: { code, version: 1, name,
      productFamily: operatingDateCount ? 'FLEXI' : 'RIDE_PACK', entitlementKind: operatingDateCount ? 'SCHEDULED_FLEXI' : 'FLEXIBLE_PACK',
      journeyMode: journeyMode || 'ONE_WAY', creditCap: cap, validityDays: days, operatingDateCount, refundable: Boolean(refundable),
      status: 'DRAFT', sample: true, scope: { type: 'ALL_ELIGIBLE', includeReverse: true },
      rules: { timezone: 'Asia/Kolkata', bookingHorizonDays: 5, activationMode: 'NEXT_PUBLISHED_SERVICE_DATE', personalUse: true,
        autoRenew: false, maxActive: 1, maxQueued: 1, extensionDays: operatingDateCount === 5 ? 30 : 75 },
      policyIds: policies.map((p) => p._id), displayOrder: index, createdBy: actorId } }, { session, upsert: true, returnDocument: 'after' });
    if (amount) await PriceVersion.updateOne({ productVersionId: product._id }, { $setOnInsert: { productVersionId: product._id,
      amountPaise: amount, currency: 'INR', scope: { type: 'ALL_ELIGIBLE' }, priority: 0, status: 'DRAFT',
      tax: { configured: false, inclusive: true }, createdBy: actorId } }, { upsert: true, session });
    items.push(product);
  }
  return { items, policies };
};
module.exports = { seedDrafts, samples, policyDrafts };
