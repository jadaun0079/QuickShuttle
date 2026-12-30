const { Quote, ProductVersion, Entitlement, Fee, Reservation, Policy } = require('../models');
const { fingerprint } = require('../transaction');
const { fail } = require('../errors');
const { requireCapability } = require('../config');
const { DEFAULTS } = require('../constants');
const { validity, scopeEligible, validateEntitlementLeg, cancellation, startDay, addDays } = require('../rules');
const catalogue = require('./catalogue');
const { isOnSale } = require('./productSales');
const { taxBreakdown } = require('../money');
const bridge = () => require('../../utils/ridePlanBridge');
const owned = async (Model, id, ownerId, session) => {
  const query = Model.findOne({ _id: id, ownerId });
  if (Model === Reservation) query.select('+qrCodeHash');
  const record = await (session ? query.session(session) : query);
  if (!record) fail('NOT_FOUND', 'This item was not found.', 404); return record;
};
const saveQuote = async (ownerId, kind, request, snapshot, links = {}) => {
  const quote = await Quote.create({
    ownerId, kind, requestHash: fingerprint(request), request, snapshot, amountPaise: snapshot.amountPaise || 0,
    ...links, quoteExpiresAt: new Date(Date.now() + DEFAULTS.quoteMinutes * 60000)
  });
  return quoteDto(quote);
};
const quoteDto = (quote) => ({
  ...quote.toObject(), id: quote._id, ...quote.snapshot,
  quoteExpiresAt: quote.quoteExpiresAt, policies: quote.snapshot?.policies || []
});
const validQuote = async (id, ownerId, kind, session) => {
  const quote = await owned(Quote, id, ownerId, session);
  if (quote.kind !== kind) fail('INVALID_QUOTE', 'This quote cannot be used for that action.', 400);
  if (quote.consumedAt || quote.quoteExpiresAt <= new Date()) fail('QUOTE_EXPIRED', 'Please refresh this quote.', 409, 'REQUOTE');
  return quote;
};
const noFees = async (ownerId, session) => {
  const query = Fee.exists({ ownerId, state: { $in: ['ASSESSED', 'PARTIALLY_PAID'] } });
  if (await (session ? query.session(session) : query)) fail('FEE_PAYMENT_REQUIRED', 'Pay your outstanding cancellation fee before making a new booking.', 409, 'PAY_FEE');
};
const purchaseQuote = async (ownerId, input) => {
  const product = await ProductVersion.findById(input.productVersionId).lean();
  if (!isOnSale(product)) fail('PRODUCT_PAUSED', 'This product is not available for purchase.');
  requireCapability(product.productFamily === 'FLEXI' ? 'flexiSales' : 'catalogueSales'); await noFees(ownerId);
  if (product.saleFrom && new Date(product.saleFrom) > new Date() || product.saleUntil && new Date(product.saleUntil) <= new Date()) fail('PRODUCT_PAUSED', 'This product is outside its sale window.');
  const context = input.context || {};
  if (context.journeyInstanceId) Object.assign(context, await bridge().inspectLeg({
    journeyInstanceId: context.journeyInstanceId,
    pickupStopKey: context.pickupStopKey, dropStopKey: context.dropStopKey, seatId: context.seatId
  }, { ownerId, allowProductScope: true }));
  const info = await catalogue.detail(product, context);
  if (!info.readiness.ready) fail('PRODUCT_NOT_READY', info.readiness.missing[0]);
  if (!scopeEligible(product.scope, context) && product.scope?.type !== 'ALL_ELIGIBLE') fail('SCOPE_NOT_ELIGIBLE', 'Select a purchase context within this product coverage.');
  const active = await Entitlement.find({
    ownerId, kind: 'FLEXIBLE_PACK', status: { $in: ['ACTIVE', 'PENDING_ACTIVATION', 'QUEUED'] },
    $or: [{ status: 'QUEUED' }, { expiresAt: { $gt: new Date() } }]
  }).sort({ createdAt: 1 }).lean();
  const samePlanActive = active.find((e) => {
    const codeMatch = (e.productSnapshot?.code === product.code) || (String(e.productSnapshot?._id) === String(product._id));
    const hasRidesLeft = ((e.balances?.available ?? 0) > 0 || (e.balances?.reserved ?? 0) > 0 || e.status === 'QUEUED');
    return codeMatch && hasRidesLeft;
  });
  if (samePlanActive) fail('SAME_PLAN_ACTIVE', 'You already have an active pass of this plan. You can repurchase after using all its rides.', 409);
  if (product.productFamily !== 'FLEXI' && active.length >= DEFAULTS.maxPacks) fail('PACK_LIMIT', 'Maximum pack limit reached.');
  let activation = new Date();
  if (product.rules?.activationMode !== 'ON_PURCHASE') {
    if (context.pickupAt) activation = new Date(context.pickupAt);
    else {
      const instances = await require('../../models/JourneyInstance').find({
        status: 'SCHEDULED', plannedDepartureTime: { $gte: new Date() },
        ...(context.routeId ? { routeId: context.routeId } : {})
      }).sort({ plannedDepartureTime: 1 }).limit(500)
        .populate('scheduleId', 'ridePlanService isEnabled status').populate('routeId', 'ridePlanEligible ridePlanCityId ridePlanCategory').lean();
      const operating = instances.find((instance) => {
        const config = instance.scheduleId?.ridePlanService || {}, leg = {
          routeId: instance.routeId?._id,
          cityId: config.cityId || instance.routeId?.ridePlanCityId, serviceCategory: config.serviceCategory || instance.routeId?.ridePlanCategory
        };
        return config.enabled && instance.routeId?.ridePlanEligible === true && instance.scheduleId?.isEnabled !== false &&
          instance.scheduleId?.status !== 'CANCELLED' && (!context.cityId || String(leg.cityId) === String(context.cityId)) && scopeEligible(product.scope, leg);
      });
      if (!operating) fail('ACTIVATION_CONTEXT_REQUIRED', 'Select a published operating route or date to calculate pack activation.');
      activation = new Date(operating.plannedDepartureTime);
    }
  }
  const interval = validity(activation, product.validityDays, product.rules?.timezone);
  const price = info.product.price;
  const paymentAllocation = await require('./funding').quoteFunding(ownerId, price.amountPaise, input.walletPaise);
  return saveQuote(ownerId, 'PURCHASE', input, {
    product, price, productVersionId: product._id, amountPaise: price.amountPaise, currency: 'INR',
    paymentAllocation,
    ...interval, queue: { queued: false, predecessorId: null, rule: 'NONE', estimated: false },
    policies: info.product.policies, ruleSummary: info.product.ruleSummary
  }, { productVersionId: product._id });
};
const inspectLegs = async (ownerId, legs, session, options = {}) => {
  if (!Array.isArray(legs) || !legs.length || legs.length > 80) fail('INVALID_LEGS', 'Select between one and eighty dated journeys.', 400);
  const instanceIds = [...new Set(legs.map((l) => l.journeyInstanceId).filter(Boolean))];
  const validIds = instanceIds.filter((id) => require('mongoose').isValidObjectId(id));
  const instances = validIds.length > 1
    ? await require('../../models/JourneyInstance').find({ _id: { $in: validIds } })
        .populate('scheduleId routeId busId')
        .populate('driverId', 'name')
        .session(session || null)
        .lean()
    : [];
  const instanceMap = new Map(instances.map((i) => [String(i._id), i]));

  const inspected = [];
  for (const leg of [...legs].sort((a, b) => String(a.journeyInstanceId).localeCompare(String(b.journeyInstanceId)))) {
    const preloadedInstance = instanceMap.get(String(leg.journeyInstanceId));
    inspected.push(await bridge().inspectLeg(leg, { ownerId, session, instance: preloadedInstance, ...options }));
  }
  const ordered = inspected.sort((a, b) => new Date(a.pickupAt) - new Date(b.pickupAt));
  ordered.forEach((leg) => {
    require('../money').paise(leg.farePaise, false); require('../money').paise(leg.supplementPaise || 0);
    if (!Number.isFinite(new Date(leg.pickupAt).getTime()) || !Number.isFinite(new Date(leg.dropAt).getTime()) || new Date(leg.dropAt) <= new Date(leg.pickupAt))
      fail('TIME_NOT_CONFIGURED', 'Passenger pickup and drop times must be configured for this service.');
  });
  if (ordered.some((leg, i) => i > 0 && new Date(ordered[i - 1].dropAt) > new Date(leg.pickupAt)))
    fail('TRAVEL_OVERLAP', 'Selected journeys overlap.');
  return ordered;
};
const rideQuote = async (ownerId, input) => {
  await noFees(ownerId);
  if (!['CASH', 'ENTITLEMENT'].includes(input.funding?.type)) fail('INVALID_FUNDING', 'Choose cash or an owned pack.', 400);
  requireCapability(input.funding.type === 'CASH' ? 'cashReservations' : 'redemption');
  const legs = await inspectLegs(ownerId, input.legs);
  let entitlement = null;
  if (input.funding.type === 'ENTITLEMENT') {
    entitlement = await owned(Entitlement, input.funding.entitlementId, ownerId);
    legs.forEach((leg) => validateEntitlementLeg(entitlement, leg));
    if (entitlement.balances.available < legs.length) fail('NO_AVAILABLE_CREDITS', 'There are not enough spendable rides in this pack.');
  }
  const amountPaise = legs.reduce((sum, leg) => sum + (entitlement ? leg.supplementPaise || 0 : leg.farePaise + (leg.supplementPaise || 0)), 0);
  let policies = entitlement?.productSnapshot?.policies || [];
  if (!entitlement) {
    legs.forEach((leg) => taxBreakdown(leg.farePaise + (leg.supplementPaise || 0), leg.fareTax));
    const currentPolicies = await Policy.find({
      type: { $in: ['cancellation', 'general-terms'] }, status: 'PUBLISHED', legalConfigured: true,
      effectiveAt: { $lte: new Date() }, locale: 'en'
    }).sort({ effectiveAt: -1 }).lean();
    const versions = new Map(); currentPolicies.forEach((p) => { if (!versions.has(p.type)) versions.set(p.type, p); });
    const selected = [...versions.values()];
    if (selected.length !== 2) fail('POLICY_NOT_AVAILABLE', 'Cash ride terms must be published before V2 checkout.');
    policies = selected.map((p) => ({ id: String(p._id), type: p.type, title: p.title, version: p.version, contentHash: p.contentHash }));
  }
  const paired = !entitlement && legs.length === 2 ? await bridge().quoteRoundTrip(legs) : null;
  const total = paired ? paired.amountPaise + legs.reduce((sum, leg) => sum + (leg.supplementPaise || 0), 0) : amountPaise;
  const paymentAllocation = await require('./funding').quoteFunding(ownerId, total, input.walletPaise);
  return saveQuote(ownerId, 'RIDE', input, {
    legs, funding: input.funding, amountPaise: total, paymentAllocation,
    allocations: paired?.allocations, currency: 'INR',
    policies, ruleSummary: { credits: entitlement ? legs.length : 0, cancellationFeePaise: 0 }
  },
    { entitlementId: entitlement?._id });
};
const cancellationQuote = async (ownerId, id) => {
  requireCapability('cancellation'); const reservation = await owned(Reservation, id, ownerId);
  if (!['HELD', 'CONFIRMED'].includes(reservation.state)) fail(reservation.state === 'BOARDED' ? 'ALREADY_BOARDED' : 'VERSION_CONFLICT', 'This ride can no longer be cancelled.');
  return saveQuote(ownerId, 'CANCEL', { id }, {
    ...cancellation(reservation), reservationVersion: reservation.version, reservationId: reservation._id,
    amountPaise: 0, policies: reservation.sourceSnapshot?.policies || [], restoredExpiry: reservation.sourceSnapshot?.expiresAt
  }, { reservationId: reservation._id });
};
const rescheduleQuote = async (ownerId, id, input) => {
  const reservation = await owned(Reservation, id, ownerId);
  if (reservation.state !== 'CONFIRMED') fail('ALREADY_BOARDED', 'Only an unboarded confirmed ride can be changed.');
  if (new Date(reservation.leg.pickupAt) <= new Date()) fail('PICKUP_CUTOFF_PASSED', 'Changes must be requested before pickup.');
  const [leg] = await inspectLegs(ownerId, [input.leg]);
  const flexi = reservation.fundingType === 'FLEXI', old = reservation.leg;
  if (String(old.routeId) !== String(leg.routeId) || old.pickupStopKey !== leg.pickupStopKey || old.dropStopKey !== leg.dropStopKey)
    fail('SCOPE_NOT_ELIGIBLE', 'A different route or stop pair requires cancellation and a new booking.');
  if (!flexi && (old.serviceDateKey !== leg.serviceDateKey || old.shiftKey !== leg.shiftKey)) fail('SCOPE_NOT_ELIGIBLE', 'Pack rescheduling must stay on the same day and shift.');
  if (flexi && reservation.sourceSnapshot?.refundable) {
    const ceiling = addDays(startDay(reservation.sourceSnapshot.validFrom), reservation.sourceSnapshot.extensionDays || 75);
    if (new Date(leg.pickupAt) >= ceiling) fail('PACK_EXPIRED', 'The replacement is beyond your purchased extension limit.');
  } else if (flexi && old.serviceDateKey !== leg.serviceDateKey) fail('SCOPE_NOT_ELIGIBLE', 'Super Saver changes must stay on the same service day.');
  const differencePaise = (leg.supplementPaise || 0) - (reservation.supplementPaise || 0);
  return saveQuote(ownerId, 'RESCHEDULE', input, {
    leg, reservationVersion: reservation.version, amountPaise: Math.max(0, differencePaise), differencePaise,
    refundLock: new Date() > new Date(new Date(old.pickupAt).getTime() - 1800000), policies: reservation.sourceSnapshot?.policies || []
  }, { reservationId: reservation._id });
};
module.exports = { owned, saveQuote, quoteDto, validQuote, noFees, purchaseQuote, inspectLegs, rideQuote, cancellationQuote, rescheduleQuote };
