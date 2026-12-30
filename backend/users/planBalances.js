const Booking = require('../models/Booking');
const { Entitlement, Purchase, Reservation, RefundOperation } = require('../ridePlans/models');
const { RESERVATION } = require('../ridePlans/constants');

const CURRENT = ['ACTIVE', 'PENDING_ACTIVATION', 'QUEUED', 'SUSPENDED'];
const PAID = ['FULFILLED', 'PARTIALLY_REFUNDED', 'REFUND_PENDING', 'REFUNDED'];
const PACK = 'FLEXIBLE_PACK', FLEXI = 'SCHEDULED_FLEXI';
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const money = value => Number.isSafeInteger(value) && value >= 0;
const prorate = (paid, rides, total) => Number((BigInt(paid) * BigInt(rides) + BigInt(total) / 2n) / BigInt(total));
const emptySummary = () => ({ plans: [], remainingValuePaise: 0, pendingRefundPaise: 0, reviewRequired: false });

function planBalance(entitlement, purchase, reservations = {}, pendingRefundPaise = 0, now = new Date()) {
  const totalRides = count(entitlement.productSnapshot?.creditCap || entitlement.creditCap);
  const balances = entitlement.balances || {};
  const scheduled = entitlement.kind === FLEXI;
  const usedRides = scheduled ? count(reservations.used) : count(balances.used);
  const reservedRides = scheduled ? count(reservations.remaining) : count(balances.reserved) + count(balances.held);
  const forfeitedRides = scheduled ? count(reservations.forfeited) : count(balances.forfeited);
  const notGranted = ['QUEUED', 'PENDING_ACTIVATION'].includes(entitlement.status) && !entitlement.granted;
  const remainingRides = scheduled ? count(reservations.remaining) : notGranted ? totalRides
    : count(balances.available) + reservedRides;
  const expired = entitlement.status !== 'QUEUED' && entitlement.expiresAt && new Date(entitlement.expiresAt) <= now;
  const paidAmountPaise = purchase?.capturedPaise ?? purchase?.amountPaise;
  const refundedPaise = count(purchase?.refundPaise);
  const reviewRequired = !purchase || String(purchase.ownerId) !== String(entitlement.ownerId) || !PAID.includes(purchase.state)
    || !money(paidAmountPaise) || !totalRides || Boolean(entitlement.netAdjustments)
    || (scheduled ? count(reservations.total) !== totalRides
      : !notGranted && usedRides + forfeitedRides + count(balances.expired) + remainingRides !== totalRides);
  let remainingValuePaise = null;
  if (!reviewRequired) {
    const remainingPaidRides = Math.min(remainingRides, Math.max(0, totalRides - usedRides - forfeitedRides - count(balances.expired)));
    remainingValuePaise = expired ? 0 : scheduled
      ? Math.min(count(reservations.valuePaise), Math.max(0, paidAmountPaise - refundedPaise - pendingRefundPaise))
      : Math.max(0, prorate(paidAmountPaise, remainingPaidRides, totalRides) - refundedPaise - pendingRefundPaise);
  }
  return { id: String(entitlement._id), purchaseId: purchase ? String(purchase._id) : null,
    name: entitlement.productSnapshot?.name || purchase?.snapshot?.product?.name || 'Ride plan',
    kind: entitlement.kind, status: expired ? 'EXPIRED' : entitlement.status, expiresAt: entitlement.expiresAt || null,
    paidAmountPaise: money(paidAmountPaise) ? paidAmountPaise : null,
    purchasedAt: purchase?.paidAt || purchase?.createdAt || null,
    totalRides, usedRides, remainingRides: expired ? 0 : remainingRides, reservedRides,
    forfeitedRides, refundedPaise, pendingRefundPaise, remainingValuePaise, reviewRequired,
    valuation: scheduled ? 'DATED_RIDE_ALLOCATIONS' : 'PAID_PRICE_PER_RIDE' };
}

async function loadPassengerPlanBalances(ownerIds) {
  const result = new Map(ownerIds.map(id => [String(id), emptySummary()]));
  if (!ownerIds.length) return result;
  const [entitlements, legacy] = await Promise.all([
    Entitlement.find({ ownerId: { $in: ownerIds }, kind: { $in: [PACK, FLEXI] }, status: { $in: CURRENT } })
      .select('ownerId purchaseId kind status productSnapshot.name productSnapshot.creditCap creditCap balances granted netAdjustments expiresAt').lean(),
    Booking.find({ customerId: { $in: ownerIds }, entitlementVersion: { $ne: 2 }, planType: 'MONTHLY',
      paymentStatus: 'Completed', bookingStatus: { $in: ['Confirmed', 'Boarded'] },
      $or: [{ validUntil: { $gt: new Date() } }, { validUntil: null }] })
      .select('customerId pnrNumber productLabel amountPaid totalAmount validUntil').lean(),
  ]);
  const purchaseIds = [...new Map(entitlements.filter(row => row.purchaseId).map(row => [String(row.purchaseId), row.purchaseId])).values()];
  const flexiIds = entitlements.filter(row => row.kind === FLEXI).map(row => row._id);
  const [purchases, reservations, refunds] = await Promise.all([
    purchaseIds.length ? Purchase.find({ _id: { $in: purchaseIds }, ownerId: { $in: ownerIds }, kind: 'PRODUCT_PURCHASE' })
      .select('ownerId state amountPaise capturedPaise refundPaise snapshot.product.name paidAt createdAt').lean() : [],
    flexiIds.length ? Reservation.aggregate([
      { $match: { ownerId: { $in: ownerIds }, entitlementId: { $in: flexiIds }, fundingType: 'FLEXI' } },
      { $group: { _id: '$entitlementId', total: { $sum: 1 },
        used: { $sum: { $cond: [{ $in: ['$state', [RESERVATION.BOARDED, RESERVATION.COMPLETED]] }, 1, 0] } },
        remaining: { $sum: { $cond: [{ $in: ['$state', [RESERVATION.HELD, RESERVATION.CONFIRMED]] }, 1, 0] } },
        forfeited: { $sum: { $cond: [{ $eq: ['$state', RESERVATION.NO_SHOW] }, 1, 0] } },
        valuePaise: { $sum: { $cond: [{ $in: ['$state', [RESERVATION.HELD, RESERVATION.CONFIRMED]] }, '$amountPaise', 0] } } } },
    ]) : [],
    purchaseIds.length ? RefundOperation.aggregate([
      { $match: { ownerId: { $in: ownerIds }, purchaseId: { $in: purchaseIds }, state: { $ne: 'COMPLETED' } } },
      { $group: { _id: '$purchaseId', amountPaise: { $sum: '$amountPaise' } } },
    ]) : [],
  ]);
  const byPurchase = new Map(purchases.map(row => [String(row._id), row]));
  const byEntitlement = new Map(reservations.map(row => [String(row._id), row]));
  const byRefund = new Map(refunds.map(row => [String(row._id), row.amountPaise]));
  for (const entitlement of entitlements) {
    const summary = result.get(String(entitlement.ownerId));
    if (!summary) continue;
    const plan = planBalance(entitlement, byPurchase.get(String(entitlement.purchaseId)), byEntitlement.get(String(entitlement._id)), byRefund.get(String(entitlement.purchaseId)));
    summary.plans.push(plan); summary.remainingValuePaise += plan.remainingValuePaise || 0;
    summary.pendingRefundPaise += plan.pendingRefundPaise; summary.reviewRequired ||= plan.reviewRequired;
  }
  for (const booking of legacy) {
    const summary = result.get(String(booking.customerId));
    if (!summary) continue;
    summary.reviewRequired = true;
    summary.plans.push({ id: String(booking._id), name: booking.productLabel || `Legacy monthly pass · ${booking.pnrNumber}`,
      status: 'LEGACY_REVIEW', paidAmountPaise: Math.round(Number(booking.amountPaid ?? booking.totalAmount ?? 0) * 100),
      totalRides: null, usedRides: null, remainingRides: null, remainingValuePaise: null, reviewRequired: true, expiresAt: booking.validUntil });
  }
  return result;
}
module.exports = { loadPassengerPlanBalances, planBalance };
