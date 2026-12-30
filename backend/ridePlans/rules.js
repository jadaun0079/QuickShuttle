const { DEFAULTS, BUCKETS } = require('./constants');
const { fail } = require('./errors');
const { taxInclusive } = require('./money');
const indiaDateKey = (value) => new Intl.DateTimeFormat('en-CA', { timeZone: DEFAULTS.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
const startDay = (value) => new Date(`${indiaDateKey(value)}T00:00:00+05:30`);
const addDays = (value, count) => new Date(new Date(value).getTime() + count * 86400000);
const validity = (activation, days, timezone = DEFAULTS.timezone) => {
  if (timezone !== DEFAULTS.timezone || !Number.isSafeInteger(days) || days < 1) fail('INVALID_VALIDITY', 'A supported service timezone and positive validity are required.', 400);
  return { validFrom: startDay(activation), expiresAt: addDays(startDay(activation), days), timezone };
};
const scopeEligible = (scope = {}, leg = {}) => {
  const same = (values, value) => (values || []).map(String).includes(String(value));
  if ((scope.excludedRouteIds || []).map(String).includes(String(leg.routeId))) return false;
  const excluded = (scope.excludedCategories || []).filter((c) => c !== 'COMMUTE');
  if (excluded.includes(leg.serviceCategory)) return false;
  if (scope.includeReverse === false && leg.direction === 'RETURN') return false;
  if (scope.type === 'ALL_ELIGIBLE') return true;
  if (scope.type === 'CITY') return same(scope.cityIds, leg.cityId);
  if (['ROUTE_SET', 'CORRIDOR_PAIR'].includes(scope.type)) return same(scope.routeIds, leg.routeId);
  if (scope.type === 'STOP_PAIR') return (scope.stopPairs || []).some((pair) => String(pair.routeId) === String(leg.routeId) &&
    pair.pickupStopKey === leg.pickupStopKey && pair.dropStopKey === leg.dropStopKey);
  return false;
};
const validateEntitlementLeg = (entitlement, leg, now = new Date()) => {
  if (entitlement.status === 'QUEUED') fail('PACK_QUEUED', 'This pack is waiting for its predecessor to finish.', 409, 'USE_ACTIVE_PACK');
  if (entitlement.status !== 'ACTIVE') fail('PACK_EXPIRED', 'This pack is not active.', 409, 'CHOOSE_ANOTHER_FUNDING_SOURCE');
  const pickup = new Date(leg.pickupAt);
  if (pickup < new Date(entitlement.validFrom) || pickup >= new Date(entitlement.expiresAt)) fail('PACK_EXPIRED', 'This pickup is outside your purchased validity.');
  if (!scopeEligible(entitlement.scope, leg)) fail('SCOPE_NOT_ELIGIBLE', 'This journey is outside your purchased coverage.');
  if (entitlement.rules?.priceScope?.type && !scopeEligible(entitlement.rules.priceScope, leg)) fail('SCOPE_NOT_ELIGIBLE', 'This journey is outside the purchased price coverage.');
  if (entitlement.kind !== 'SCHEDULED_FLEXI' && pickup > addDays(startDay(now), (entitlement.rules?.bookingHorizonDays || DEFAULTS.bookingHorizonDays) + 1))
    fail('BOOKING_HORIZON', 'This journey is outside your pack booking window.');
  if (pickup <= now && leg.pickupAvailable !== true) fail('PICKUP_CUTOFF_PASSED', 'This pickup has already passed.');
};
const cancellation = (reservation, now = new Date(), operator = false) => {
  const deadline = new Date(new Date(reservation.leg.pickupAt).getTime() - DEFAULTS.cancellationMinutes * 60000);
  if (reservation.state === 'HELD') return { early: true, operator, deadline, restoreUnits: ['ENTITLEMENT', 'COMPENSATION'].includes(reservation.fundingType) ? 1 : 0,
    feePaise: 0, feeBasePaise: 0, feeTaxPaise: 0, feePayablePaise: 0, refundablePaise: 0, refundDestination: 'ORIGINAL_SOURCE',
    ruleSummary: 'This unpaid hold is released without a cancellation fee.' };
  const exception = operator || (reservation.operatorRemedy?.eligible === true && now < new Date(reservation.operatorRemedy.changedPickupAt || reservation.leg.pickupAt));
  const early = exception || now <= deadline && !reservation.passengerRefundLockedAt;
  const pack = ['ENTITLEMENT', 'COMPENSATION'].includes(reservation.fundingType);
  const superSaver = reservation.fundingType === 'FLEXI' && !reservation.sourceSnapshot?.refundable;
  const benefit = early && (!superSaver || exception);
  const refundableValue = benefit && !pack ? reservation.amountPaise + (reservation.supplementPaise || 0)
    : benefit ? reservation.supplementPaise || 0 : 0;
  const gross = benefit && !exception ? (pack ? 0 : Math.min(5900, refundableValue)) : 0;
  const fee = taxInclusive(gross, DEFAULTS.feeTaxBps);
  return { early, operator: exception, deadline, restoreUnits: pack && benefit ? 1 : 0,
    feePaise: gross, feeBasePaise: fee.basePaise, feeTaxPaise: fee.taxPaise,
    refundablePaise: Math.max(0, refundableValue - (pack ? 0 : gross)), feePayablePaise: 0,
    refundDestination: 'ORIGINAL_SOURCE', ruleSummary: pack && benefit ? 'Free cancellation: 1 ride credit restored to your pack (₹0 fee).'
      : benefit ? 'Allocated paid value less the displayed fee is refundable.' : 'No refund or ride restoration for this cancellation.' };
};
const conservation = (entitlement) => {
  const balances = entitlement.balances || {};
  return BUCKETS.every((bucket) => Number.isSafeInteger(balances[bucket]) && balances[bucket] >= 0) &&
    Number(entitlement.granted || 0) + Number(entitlement.netAdjustments || 0) === BUCKETS.reduce((sum, bucket) => sum + balances[bucket], 0);
};
const exhausted = (e) => e.balances.available === 0 && e.balances.held === 0 && e.balances.reserved === 0;
module.exports = { indiaDateKey, startDay, addDays, validity, scopeEligible, validateEntitlementLeg, cancellation, conservation, exhausted };
