const crypto = require('crypto');
const JourneyInstance = require('../models/JourneyInstance');
const { Lease, Purchase, Entitlement, Reservation, RefundOperation, Outbox, SlotClaim } = require('./models');
const { strictTransaction, lockAccount } = require('./transaction');
const { move, activateNext } = require('./services/ledger');
const { conservation, exhausted } = require('./rules');
const { fail } = require('./errors');
const { deliverOutbox } = require('./services/outboxDelivery');
const processEntitlement = async (id) => strictTransaction(async (session) => {
  let e = await Entitlement.findById(id).session(session); await lockAccount(e.ownerId, session);
  if (!conservation(e)) fail('LEDGER_INVARIANT', 'Entitlement conservation failed.');
  const now = new Date();
  if (e.status === 'PENDING_ACTIVATION' && e.validFrom <= now && e.expiresAt > now) {
    e.status = 'ACTIVE'; await e.save({ session });
    if (e.kind !== 'SCHEDULED_FLEXI') e = await move(e._id, { available: e.creditCap }, { session, businessKey: `grant:${e._id}`, event: 'ACTIVATED', grantedDelta: e.creditCap });
  }
  if (e.status === 'ACTIVE' && e.kind !== 'SCHEDULED_FLEXI' && exhausted(e)) await activateNext(e, session, now);
  if (e.expiresAt <= now && e.status !== 'QUEUED') {
    if (e.status === 'PENDING_ACTIVATION' && e.kind !== 'SCHEDULED_FLEXI' && !e.granted)
      e = await move(e._id, { expired: e.creditCap }, { session, businessKey: `grant:${e._id}`, event: 'EXPIRED_BEFORE_ACTIVATION', grantedDelta: e.creditCap });
    if (e.balances.available) e = await move(e._id, { available: -e.balances.available, expired: e.balances.available },
      { session, businessKey: `expire:${e._id}`, event: 'UNUSED_EXPIRED' });
    e.status = 'EXPIRED'; await e.save({ session }); await activateNext(e, session, now);
  }
});
const warnExpiry = async (id) => strictTransaction(async (session) => {
  const e = await Entitlement.findById(id).session(session); if (!e) return;
  await lockAccount(e.ownerId, session);
  const now = new Date();
  if (!['ACTIVE', 'PENDING_ACTIVATION'].includes(e.status) || !e.expiresAt || e.expiresAt <= now || e.expiresAt > new Date(now.getTime() + 3 * 86400000) ||
    e.expiryWarningFor && e.expiryWarningFor.getTime() === e.expiresAt.getTime()) return;
  const businessKey = `expiry-warning:${e._id}:${e.expiresAt.toISOString()}`;
  await Outbox.updateOne({ businessKey }, { $setOnInsert: { businessKey, ownerId: e.ownerId, type: 'EXPIRY_WARNING',
    payload: { entitlementId: e._id, expiresAt: e.expiresAt, available: e.balances.available, reserved: e.balances.reserved } } }, { upsert: true, session });
  e.expiryWarningFor = e.expiresAt; await e.save({ session });
});
const settleDeparted = async (id) => strictTransaction(async (session) => {
  const r = await Reservation.findById(id).session(session); await lockAccount(r.ownerId, session);
  const trip = await JourneyInstance.findById(r.leg.journeyInstanceId).session(session);
  if (trip?.status !== 'COMPLETED') return;
  if (r.state === 'CONFIRMED') {
    r.state = 'NO_SHOW'; r.version += 1; await r.save({ session });
    if (['ENTITLEMENT', 'COMPENSATION'].includes(r.fundingType)) {
      const e = await move(r.entitlementId, { reserved: -1, forfeited: 1 }, { session, businessKey: `noshow:${r._id}`, event: 'NO_SHOW', reservationId: r._id });
      await activateNext(e, session);
    }
    await SlotClaim.updateOne({ reservationId: r._id }, { $set: { terminalUse: true } }, { session });
  } else if (r.state === 'BOARDED') {
    r.state = 'COMPLETED'; r.completedAt = new Date(); r.version += 1; await r.save({ session });
    await require('../utils/ridePlanBridge').completeProjection(r, { session });
  }
});
const runJobs = async ({ limit = 40 } = {}) => {
  limit = Math.min(100, Math.max(1, Number(limit) || 40));
  const owner = crypto.randomUUID(), now = new Date();
  const lease = await Lease.findOneAndUpdate({ key: 'ride-plan-jobs', $or: [{ until: { $lte: now } }, { owner }] },
    { $set: { owner, until: new Date(Date.now() + 120000) } }, { returnDocument: 'after' });
  if (!lease) { try { await Lease.create({ key: 'ride-plan-jobs', owner, until: new Date(Date.now() + 120000) }); } catch (error) { if (error.code === 11000) return { skipped: true }; throw error; } }
  let lostLease = false;
  const renewal = setInterval(() => {
    Lease.updateOne({ key: 'ride-plan-jobs', owner, until: { $gt: new Date() } }, { $set: { until: new Date(Date.now() + 120000) } })
      .then((result) => { if (!result.matchedCount) lostLease = true; }).catch(() => { lostLease = true; });
  }, 30000); renewal.unref();
  const requireLease = async () => {
    if (lostLease || !await Lease.exists({ key: 'ride-plan-jobs', owner, until: { $gt: new Date() } })) fail('JOB_LEASE_LOST', 'The ride-plan job lease changed. Retry with the current owner.', 503);
  };
  const results = { expiredHolds: 0, reconciled: 0, entitlements: 0, expiryWarnings: 0, settled: 0, notifications: 0, errors: [] };
  const attempt = async (label, fn) => { await requireLease(); try { await fn(); results[label] += 1; } catch (error) {
    if (error.code !== 'PAYMENT_PENDING') results.errors.push({ task: label, code: error.code || 'RETRY_REQUIRED' }); } };
  try {
    const expired = await Purchase.find({ state: 'PAYMENT_PENDING', holdExpiresAt: { $lte: now } }).sort({ holdExpiresAt: 1, _id: 1 }).limit(limit);
    for (const p of expired) await attempt('expiredHolds', () => strictTransaction(async (session) => {
      await lockAccount(p.ownerId, session); const current = await Purchase.findById(p._id).session(session);
      if (current.state !== 'PAYMENT_PENDING') return;
      await require('./services/reservations').expirePurchaseHolds(current, session);
      await require('./services/funding').releaseWallet(current, session);
      current.state = 'EXPIRED'; await current.save({ session });
    }));
    const pending = await Purchase.find({ state: { $in: ['PAYMENT_PENDING', 'EXPIRED', 'PAID', 'FULFILMENT_FAILED', 'FAILED'] },
      nextReconcileAt: { $lte: now }, $or: [{ reconcileUntil: null }, { reconcileUntil: { $lte: now } }],
      createdAt: { $gte: new Date(Date.now() - 7 * 86400000) } }).sort({ nextReconcileAt: 1, _id: 1 }).limit(limit);
    for (const p of pending) await attempt('reconciled', async () => {
      const token = crypto.randomUUID();
      const claimed = await Purchase.findOneAndUpdate({ _id: p._id, nextReconcileAt: { $lte: now },
        $or: [{ reconcileUntil: null }, { reconcileUntil: { $lte: now } }] },
      { $set: { reconcileToken: token, reconcileUntil: new Date(Date.now() + 120000), nextReconcileAt: new Date(Date.now() + 60000) },
        $inc: { reconcileAttempts: 1 } }, { returnDocument: 'after' });
      if (!claimed) return;
      const heartbeat = setInterval(() => Purchase.updateOne({ _id: p._id, reconcileToken: token },
        { $set: { reconcileUntil: new Date(Date.now() + 120000) } }).catch(() => null), 30000); heartbeat.unref();
      try { await require('./services/purchases').settleVerifiedOrder(p.providerOrderId); }
      finally {
        clearInterval(heartbeat);
        await Purchase.updateOne({ _id: p._id, reconcileToken: token }, { $set: { reconcileUntil: null, reconcileToken: null,
          nextReconcileAt: new Date(Date.now() + Math.min(3600000, 30000 * Math.max(1, claimed.reconcileAttempts))) } });
      }
    });
    const maintenanceDue = { $or: [{ nextMaintenanceAt: null }, { nextMaintenanceAt: { $lte: now } }] };
    const entitlements = await Entitlement.find({ $and: [maintenanceDue, { $or: [
      { status: 'PENDING_ACTIVATION', validFrom: { $lte: now } }, { status: 'ACTIVE', expiresAt: { $lte: now } },
      { status: 'ACTIVE', kind: { $ne: 'SCHEDULED_FLEXI' }, 'balances.available': 0, 'balances.held': 0, 'balances.reserved': 0 },
    ] }] }).sort({ validFrom: 1, _id: 1 }).limit(limit);
    for (const e of entitlements) await attempt('entitlements', async () => {
      try { await processEntitlement(e._id); }
      catch (error) { await Entitlement.updateOne({ _id: e._id }, { $set: { nextMaintenanceAt: new Date(Date.now() + 1800000), maintenanceError: error.code || 'RETRY_REQUIRED' } }); throw error; }
    });
    const warnings = await Entitlement.find({ status: { $in: ['ACTIVE', 'PENDING_ACTIVATION'] },
      expiresAt: { $gt: now, $lte: new Date(now.getTime() + 3 * 86400000) },
      $expr: { $ne: [{ $ifNull: ['$expiryWarningFor', null] }, '$expiresAt'] } }).sort({ expiresAt: 1, _id: 1 }).limit(limit);
    for (const e of warnings) await attempt('expiryWarnings', () => warnExpiry(e._id));
    const terminalRides = async (status, states) => Reservation.aggregate([
      { $match: { state: { $in: states }, ...maintenanceDue, ...(status === 'COMPLETED' ? { 'leg.dropAt': { $lte: now } } : {}) } },
      { $lookup: { from: JourneyInstance.collection.name, localField: 'leg.journeyInstanceId', foreignField: '_id', as: 'actualJourney' } },
      { $match: { 'actualJourney.status': status } }, { $sort: { 'leg.dropAt': 1, _id: 1 } }, { $limit: limit }, { $project: { _id: 1, leg: 1 } },
    ]);
    const departed = await terminalRides('COMPLETED', ['CONFIRMED', 'BOARDED']);
    for (const r of departed) await attempt('settled', async () => {
      try { await settleDeparted(r._id); }
      catch (error) { await Reservation.updateOne({ _id: r._id }, { $set: { nextMaintenanceAt: new Date(Date.now() + 1800000), maintenanceError: error.code || 'RETRY_REQUIRED' } }); throw error; }
    });
    const cancelled = await terminalRides('CANCELLED', ['CONFIRMED', 'HELD', 'CANCELLED_PASSENGER']);
    for (const r of cancelled) await attempt('settled', () => require('./services/remedies').remedyJourney({ journeyInstanceId: r.leg.journeyInstanceId,
      eventId: `cancelled-reconciliation:${r.leg.journeyInstanceId}`, reason: 'Operator-cancelled journey reconciliation.' }));
    const refunds = await RefundOperation.find({ state: { $in: ['REQUESTED', 'PROCESSING', 'FAILED'] }, nextAttemptAt: { $lte: now } })
      .sort({ nextAttemptAt: 1, _id: 1 }).limit(limit);
    for (const r of refunds) await attempt('reconciled', () => require('./services/refunds').reconcileRefund(r._id));
    results.notifications = await deliverOutbox(limit); return results;
  } finally { clearInterval(renewal); await Lease.updateOne({ key: 'ride-plan-jobs', owner }, { $set: { until: new Date() } }); }
};
module.exports = { runJobs, deliverOutbox, processEntitlement, settleDeparted, warnExpiry };
