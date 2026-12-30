const { ProductVersion, PriceVersion, Policy } = require('../models');
const { capabilities } = require('../config');
const { fail } = require('../errors');
const { taxBreakdown } = require('../money');
const { scopeEligible } = require('../rules');
const { isOnSale } = require('./productSales');
const specificity = (scope) => ({ ALL_ELIGIBLE: 0, CITY: 1, ROUTE_SET: 2, CORRIDOR_PAIR: 2, STOP_PAIR: 3 }[scope?.type] || 0);
const salesContext = async (input = {}) => {
  let routeId = input.routeId, config = {}, direction;
  if (input.journeyInstanceId) {
    const journey = await require('../../models/JourneyInstance').findById(input.journeyInstanceId)
      .select('routeId scheduleId status').populate('scheduleId', 'ridePlanService tripDirection').lean();
    if (!journey || !journey.scheduleId) fail('JOURNEY_UNAVAILABLE', 'The selected journey is unavailable.');
    routeId = journey.routeId; config = journey.scheduleId.ridePlanService || {}; direction = journey.scheduleId.tripDirection;
  }
  const route = routeId ? await require('../../models/Route').findById(routeId).select('ridePlanCityId ridePlanCategory').lean() : null;
  return { ...input, ...(routeId ? { routeId: String(routeId) } : {}),
    ...(route || input.journeyInstanceId ? { cityId: config.cityId || route?.ridePlanCityId,
      serviceCategory: config.serviceCategory || route?.ridePlanCategory } : {}), ...(direction ? { direction } : {}) };
};
const scopesOverlap = (a = {}, b = {}) => {
  if (!a.type || !b.type || a.type === 'ALL_ELIGIBLE' || b.type === 'ALL_ELIGIBLE') return true;
  const common = (x = [], y = []) => x.some((value) => y.map(String).includes(String(value)));
  if (a.type === 'CITY' && b.type === 'CITY') return common(a.cityIds, b.cityIds);
  if (['ROUTE_SET', 'CORRIDOR_PAIR'].includes(a.type) && ['ROUTE_SET', 'CORRIDOR_PAIR'].includes(b.type)) return common(a.routeIds, b.routeIds);
  if (a.type === 'STOP_PAIR' && b.type === 'STOP_PAIR') return (a.stopPairs || []).some((p) => (b.stopPairs || []).some((q) =>
    String(p.routeId) === String(q.routeId) && p.pickupStopKey === q.pickupStopKey && p.dropStopKey === q.dropStopKey));
  return specificity(a) !== specificity(b);
};
const readiness = async (product, prices, policies) => {
  const missing = [], rules = product.rules || {};
  if (!product.name || !product.code || !product.scope?.type) missing.push('Product name, code and coverage are required.');
  if (['ROUTE_SET', 'CORRIDOR_PAIR'].includes(product.scope?.type) && !product.scope.routeIds?.length || product.scope?.type === 'CITY' && !product.scope.cityIds?.length ||
    product.scope?.type === 'STOP_PAIR' && !product.scope.stopPairs?.length) missing.push('Restricted coverage needs explicit eligible routes, cities or stop pairs.');
  if (product.productFamily !== 'PAY_PER_TRIP' && !(product.creditCap > 0 && product.validityDays > 0)) missing.push('Positive ride cap and validity are required.');
  if (!prices.some((p) => p.amountPaise > 0 && p.tax?.configured && p.tax.inclusive && Number.isSafeInteger(p.tax.rateBps) && p.tax.code)) missing.push('A positive price and configured fare tax are required.');
  if (!policies.length || policies.length !== (product.policyIds || []).length || policies.some((p) => p.status !== 'PUBLISHED' || !p.legalConfigured)) missing.push('Published, verified policy documents are required.');
  if (product.productFamily === 'FLEXI' && (!Number.isInteger(Number(product.operatingDateCount)) || Number(product.operatingDateCount) < 1 || Number(product.operatingDateCount) > 35)) missing.push('Flexi calendar must have valid operating dates.');
  if (rules.timezone && rules.timezone !== 'Asia/Kolkata') missing.push('Unsupported service timezone.');
  if (rules.autoRenew === true) missing.push('Automatic renewal is not configured.');
  if (rules.activationMode && !['ON_PURCHASE', 'NEXT_PUBLISHED_SERVICE_DATE'].includes(rules.activationMode)) missing.push('This activation mode is not enabled.');
  if (rules.holidayExtension?.enabled) missing.push('Automatic holiday extension is not enabled in this release; publish explicit validity instead.');
  if (rules.superSaverAllowance?.enabled) missing.push('Optional Super Saver replacement allowances are not enabled for publication.');
  const duplicate = prices.some((p, i) => prices.some((q, j) => i !== j && (p.priority || 0) === (q.priority || 0) &&
    specificity(p.scope) === specificity(q.scope) && scopesOverlap(p.scope, q.scope) && (!p.effectiveUntil || !q.effectiveFrom || new Date(p.effectiveUntil) > new Date(q.effectiveFrom)) &&
    (!q.effectiveUntil || !p.effectiveFrom || new Date(q.effectiveUntil) > new Date(p.effectiveFrom))));
  if (duplicate) missing.push('Price scope priorities overlap.');
  return { ready: missing.length === 0, missing };
};
const priceFor = (prices, context = {}, now = new Date()) => {
  const applicable = prices.filter((p) => (!p.effectiveFrom || new Date(p.effectiveFrom) <= now) && (!p.effectiveUntil || new Date(p.effectiveUntil) > now) &&
    (!p.scope?.type || scopeEligible(p.scope, context)));
  applicable.sort((a, b) => specificity(b.scope) - specificity(a.scope) || (b.priority || 0) - (a.priority || 0));
  if (!applicable.length) fail('NO_APPLICABLE_PRICE', 'No price is configured for this purchase context.');
  if (applicable.length > 1 && specificity(applicable[0].scope) === specificity(applicable[1].scope) && (applicable[0].priority || 0) === (applicable[1].priority || 0)) fail('AMBIGUOUS_PRICE', 'Price configuration needs administrator review.');
  const price = applicable[0]; taxBreakdown(price.amountPaise, price.tax); return price;
};
const dto = (product, price, policies, ready = { ready: true, missing: [] }) => {
  const cap = product.creditCap || 1, amountPaise = price?.amountPaise;
  const salesEnabled = product.productFamily === 'FLEXI' ? capabilities().flexiSales : capabilities().catalogueSales;
  return { ...product, family: product.productFamily, creditCount: cap, amountPaise, currency: 'INR',
    price: price ? { ...price, effectiveRatePaise: Math.round(amountPaise / cap) } : null,
    effectiveRatePaise: amountPaise ? Math.round(amountPaise / cap) : null,
    policies: policies.map((p) => ({ id: String(p._id), type: p.type, version: p.version, title: p.title, contentHash: p.contentHash })),
    canPurchase: isOnSale(product) && ready.ready && salesEnabled && capabilities().driverReady && capabilities().driverScan && capabilities().jobsReady,
    unavailableReason: !ready.ready ? ready.missing[0] : !salesEnabled ? 'Ride plan sales are not enabled yet.' : !capabilities().driverReady || !capabilities().driverScan || !capabilities().jobsReady ? 'Driver compatibility and durable jobs must be enabled.' : null,
    ruleSummary: { personalUse: true, ridesPerLeg: 1, maximumRides: cap, cancellationFeePaise: 0, planCancellationFeePaise: 5900,
      cancellationMinutes: 30, bookingHorizonDays: product.rules?.bookingHorizonDays || 5, nonRefundablePurchase: false, autoRenew: false } };
};
const detail = async (product, context = {}, admin = false) => {
  context = await salesContext(context);
  const prices = await PriceVersion.find({ productVersionId: product._id, ...(admin ? {} : { status: 'PUBLISHED' }) }).lean();
  const policies = await Policy.find({ _id: { $in: product.policyIds || [] } }).lean();
  const ready = await readiness(product, prices, policies); let price = null;
  try { price = priceFor(prices, context); } catch (error) { ready.ready = false; ready.missing.push(error.message); }
  return { product: dto(product, price, policies, ready), readiness: ready, prices, policies };
};
const list = async (context = {}) => {
  const now = new Date();
  const records = await ProductVersion.find({ status: 'PUBLISHED', deletedAt: null, $and: [
    { $or: [{ saleFrom: null }, { saleFrom: { $lte: now } }] }, { $or: [{ saleUntil: null }, { saleUntil: { $gt: now } }] },
  ] }).sort({ displayOrder: 1, version: -1 }).lean();
  const products = await Promise.all(records.map(async (p) => (await detail(p, context)).product));
  return { products, capabilities: capabilities() };
};
module.exports = { readiness, priceFor, dto, detail, list, scopesOverlap, specificity, salesContext };
