const { Entitlement, Ledger, Outbox } = require('../models');
const { BUCKETS } = require('../constants');
const { conservation, exhausted, validity } = require('../rules');
const { fail } = require('../errors');
const move = async (entitlementId, deltas, { session, businessKey, event, reservationId, actorId, reason, grantedDelta = 0, adjustmentDelta = 0 }) => {
  if (!session) fail('TRANSACTIONS_REQUIRED', 'A transaction is required.', 503);
  const previous = await Ledger.findOne({ businessKey }).session(session);
  if (previous) return Entitlement.findById(entitlementId).session(session);
  const e = await Entitlement.findById(entitlementId).session(session);
  if (!e) fail('PACK_NOT_FOUND', 'Pack not found.', 404);
  const filter = { _id: e._id, version: e.version }, increments = { version: 1, granted: grantedDelta, netAdjustments: adjustmentDelta };
  for (const bucket of BUCKETS) {
    const delta = deltas[bucket] || 0;
    if (!Number.isSafeInteger(delta)) fail('INVALID_CREDIT', 'Ride quantities must be integers.', 400);
    if (delta < 0) filter[`balances.${bucket}`] = { $gte: -delta };
    increments[`balances.${bucket}`] = delta;
  }
  const updated = await Entitlement.findOneAndUpdate(filter, { $inc: increments }, { session, returnDocument: 'after' });
  if (!updated) fail('NO_AVAILABLE_CREDITS', 'The available ride balance changed. Refresh and try again.');
  if (!conservation(updated)) fail('LEDGER_INVARIANT', 'The ride balance requires support review.', 503);
  await Ledger.create([{ ownerId: e.ownerId, entitlementId, reservationId, businessKey, event, deltas, grantedDelta, adjustmentDelta,
    actorId, reason, effectiveAt: new Date() }], { session });
  const threshold = Number.isSafeInteger(e.rules?.lowBalanceThreshold) ? Math.max(0, e.rules.lowBalanceThreshold) : Math.min(2, Math.max(0, e.creditCap - 1));
  if (e.status === 'ACTIVE' && e.kind !== 'SCHEDULED_FLEXI' && e.balances.available > threshold && updated.balances.available <= threshold)
    await Outbox.create([{ businessKey: `low-balance:${businessKey}`, type: 'LOW_BALANCE', ownerId: e.ownerId,
      payload: { entitlementId, available: updated.balances.available, reserved: updated.balances.reserved, expiresAt: updated.expiresAt } }], { session });
  return updated;
};
const activateNext = async (e, session, now = new Date()) => {
  if (!(new Date(e.expiresAt) <= now || exhausted(e))) return;
  if (e.status === 'ACTIVE') { e.status = new Date(e.expiresAt) <= now ? 'EXPIRED' : 'EXHAUSTED'; await e.save({ session }); }
  const next = await Entitlement.findOne({ predecessorId: e._id, status: 'QUEUED' }).session(session);
  if (!next) return;
  Object.assign(next, validity(now, next.productSnapshot.validityDays));
  next.status = 'ACTIVE'; await next.save({ session });
  await move(next._id, { available: next.creditCap }, { session, businessKey: `grant:${next._id}`, event: 'ACTIVATED', grantedDelta: next.creditCap });
  await Outbox.create([{ businessKey: `activation:${next._id}`, type: 'PACK_ACTIVATED', ownerId: next.ownerId, payload: { entitlementId: next._id } }], { session });
};
module.exports = { move, activateNext };
