const { Entitlement, Reservation, Inbox, Outbox, Fee, Purchase, RefundOperation } = require('../models');
const { strictTransaction, lockAccount } = require('../transaction');
const { move } = require('./ledger');
const { cancellation, validity } = require('../rules');
const compensate = async (r, source, businessKey, session) => {
  const existing = await Entitlement.findOne({ sourceReservationId: r._id, kind: 'COMPENSATION' }).session(session);
  if (existing) return existing;
  const [e] = await Entitlement.create([{ ownerId: r.ownerId, kind: 'COMPENSATION', status: 'ACTIVE', sourceEntitlementId: source._id,
    sourceReservationId: r._id, productSnapshot: { name: 'Operator replacement ride', validityDays: 7 }, rules: source.rules, scope: source.scope,
    creditCap: 1, ...validity(new Date(), 7) }], { session });
  await move(e._id, { available: 1 }, { session, businessKey: `${businessKey}:compensation`, event: 'OPERATOR_COMPENSATION', grantedDelta: 1,
    reservationId: r._id, reason: 'Original pack expired before operator remedy.' });
  return e;
};
const reclassifyCancellation = async (r, reason, session) => {
  if (r.entitlementId && await require('../../users/planSettlementModel').exists({ entitlementId: r.entitlementId }).session(session))
    return { reservationId: r._id, alreadySettled: true };
  const key = `operator-reclassify:${r._id}`;
  if (['ENTITLEMENT', 'COMPENSATION'].includes(r.fundingType) && !r.cancellation?.restoreUnits) {
    const source = await Entitlement.findById(r.entitlementId).session(session);
    const usable = source.status === 'ACTIVE' && source.expiresAt > new Date();
    await move(source._id, { forfeited: -1, [usable ? 'available' : 'expired']: 1 }, { session, businessKey: `${key}:credit`,
      event: 'OPERATOR_RECLASSIFICATION', reservationId: r._id, reason });
    if (!usable) await compensate(r, source, key, session);
  }
  const fee = await Fee.findOne({ reservationId: r._id, state: { $nin: ['REVERSED', 'WAIVED'] } }).session(session);
  if (fee) {
    if (fee.paidPaise && fee.paymentPurchaseId && ['ENTITLEMENT', 'COMPENSATION'].includes(r.fundingType)) {
      const source = await Purchase.findById(fee.paymentPurchaseId).session(session);
      await require('./refunds').queueRefund({ purchase: source, feeId: fee._id, reservationId: r._id, amountPaise: fee.paidPaise,
        businessKey: `${key}:paid-fee`, reason: 'Operator fault reclassified a passenger cancellation fee.', session });
    }
    fee.state = fee.paidPaise ? 'REVERSED' : 'WAIVED'; fee.waiverReason = reason; await fee.save({ session });
  }
  const refundable = r.amountPaise + (r.supplementPaise || 0);
  if (r.purchaseId && refundable > 0) {
    const committed = await RefundOperation.find({ reservationId: r._id, feeId: null }).session(session).lean();
    const remaining = refundable - committed.reduce((sum, refund) => sum + refund.amountPaise, 0);
    if (remaining > 0) await require('./refunds').queueReservationRefund(r, remaining, {
      businessKey: `${key}:remaining-value`, reason: 'Operator fault reclassification restores the remaining original paid value.', session });
  }
  r.state = 'CANCELLED_OPERATOR'; r.version += 1; r.operatorRemedy = { eligible: true, appliedAt: new Date(), reason };
  await r.save({ session });
  await require('../../utils/ridePlanBridge').releaseProjection(r, { session });
  await require('../models').SlotClaim.updateOne({ reservationId: r._id }, { $set: { live: false, terminalUse: false } }, { session });
  await Outbox.create([{ businessKey: `${key}:notice`, ownerId: r.ownerId, type: 'OPERATOR_CANCELLATION', payload: { reservationId: r._id } }], { session });
  return { reservationId: r._id, reclassified: true };
};
const remedyJourney = async ({ journeyInstanceId, reason = 'Operator cancelled the journey.', eventId }) => {
  const reservations = await Reservation.find({ 'leg.journeyInstanceId': journeyInstanceId, state: { $in: ['HELD', 'CONFIRMED', 'CANCELLED_PASSENGER'] } }).lean();
  const results = [];
  for (const item of reservations) {
    results.push(await strictTransaction(async (session) => {
      await lockAccount(item.ownerId, session);
      const r = await Reservation.findById(item._id).session(session);
      if (!['HELD', 'CONFIRMED', 'CANCELLED_PASSENGER'].includes(r.state)) return { reservationId: r._id, alreadyApplied: true };
      const key = `operator:${r._id}`;
      if (await Inbox.exists({ eventKey: key }).session(session)) return { reservationId: r._id, alreadyApplied: true };
      await Inbox.create([{ eventKey: key, type: 'OPERATOR_CANCEL', targetId: r._id }], { session });
      if (r.state === 'CANCELLED_PASSENGER') return reclassifyCancellation(r, reason, session);
      return require('./reservations').executeCancel(r, { ...cancellation(r, new Date(), true), reason, eventId }, { session, businessKey: key, operator: true });
    }));
  }
  return { affected: results.length, results };
};
const flagMaterialChange = async ({ journeyInstanceId, reason, eventId }) => {
  const instance = await require('../../models/JourneyInstance').findById(journeyInstanceId).lean();
  const reservations = await Reservation.find({ 'leg.journeyInstanceId': journeyInstanceId, state: 'CONFIRMED' }).lean();
  for (const item of reservations) await strictTransaction(async (session) => {
    await lockAccount(item.ownerId, session);
    const r = await Reservation.findById(item._id).session(session);
    if (r.state !== 'CONFIRMED' || r.operatorRemedy?.eventId === eventId) return;
    const offset = new Date(r.leg.pickupAt) - new Date(r.leg.plannedDepartureTime || r.leg.departureAt || r.leg.pickupAt);
    const changedPickupAt = instance ? new Date(new Date(instance.plannedDepartureTime).getTime() + offset) : r.leg.pickupAt;
    r.operatorRemedy = { eligible: true, reason, eventId, flaggedAt: new Date(), changedPickupAt }; r.version += 1;
    await r.save({ session });
    const businessKey = `material-change:${r._id}:${eventId}`;
    if (!await Outbox.exists({ businessKey }).session(session)) await Outbox.create([{ businessKey, ownerId: r.ownerId,
      type: 'OPERATOR_CHANGED', payload: { reservationId: r._id, changedPickupAt, reason } }], { session });
  });
};
module.exports = { compensate, remedyJourney, flagMaterialChange, reclassifyCancellation };
