const crypto = require('crypto');
const { Purchase, RefundOperation, Outbox } = require('../models');
const Transaction = require('../../models/Transaction');
const { strictTransaction, lockAccount } = require('../transaction');
const { allocate, paise } = require('../money');
const { fail } = require('../errors');
const phonepe = require('../../utils/phonePeClient');
const queueRefund = async ({ purchase, reservationId, amountPaise, businessKey, reason, feeId, session }) => {
  paise(amountPaise, false);
  if (!purchase?.paidAt) fail('PAYMENT_PENDING', 'Only a verified paid source can be refunded.');
  const prior = await RefundOperation.findOne({ businessKey }).session(session); if (prior) return prior;
  const existing = await RefundOperation.find({ purchaseId: purchase._id, state: { $ne: 'MANUAL_REVIEW' } }).session(session).lean();
  const committed = existing.reduce((sum, item) => sum + item.amountPaise, 0);
  const sources = (purchase.allocations || [{ source: 'PHONEPE', amountPaise: purchase.amountPaise, providerOrderId: purchase.providerOrderId }])
    .filter((source) => !source.releasedPaise && source.amountPaise > 0);
  const paid = sources.reduce((sum, source) => sum + source.amountPaise, 0);
  if (amountPaise > paid - committed) fail('REFUND_EXCEEDS_PAYMENT', 'The refund exceeds the original unrefunded payment.');
  const capacities = sources.map((source) => source.amountPaise - existing.reduce((sum, refund) => sum + (refund.allocations || [])
    .filter((a) => a.source === source.source && a.providerOrderId === source.providerOrderId).reduce((s, a) => s + a.refundPaise, 0), 0));
  const amounts = allocate(amountPaise, sources.map((source) => source.amountPaise)).map((amount, i) => Math.min(amount, capacities[i]));
  let rest = amountPaise - amounts.reduce((sum, value) => sum + value, 0);
  amounts.forEach((amount, i) => { const extra = Math.min(rest, capacities[i] - amount); amounts[i] += extra; rest -= extra; });
  if (rest) fail('REFUND_EXCEEDS_PAYMENT', 'The original payment allocation is fully refunded.');
  const allocations = sources.map((source, i) => ({ ...source, refundPaise: amounts[i], state: amounts[i] ? 'REQUESTED' : 'COMPLETED' }));
  const [refund] = await RefundOperation.create([{ ownerId: purchase.ownerId, purchaseId: purchase._id, reservationId, feeId, businessKey,
    amountPaise, allocations, reason, providerRefundId: `QSRF${crypto.createHash('sha256').update(businessKey).digest('hex').slice(0, 30)}`, nextAttemptAt: new Date() }], { session });
  await Outbox.create([{ businessKey: `refund-requested:${refund._id}`, ownerId: purchase.ownerId,
    type: 'REFUND_REQUESTED', payload: { refundId: refund._id, amountPaise } }], { session });
  return refund;
};
const reconcileRefund = async (id) => {
  const token = crypto.randomUUID();
  const refund = await RefundOperation.findOneAndUpdate({ _id: id, state: { $in: ['REQUESTED', 'PROCESSING', 'FAILED'] },
    $or: [{ processingUntil: null }, { processingUntil: { $lte: new Date() } }] },
  { $set: { processingToken: token, processingUntil: new Date(Date.now() + 120000) }, $inc: { attempts: 1 } }, { returnDocument: 'after' });
  if (!refund) return RefundOperation.findById(id);
  const heartbeat = setInterval(() => RefundOperation.updateOne({ _id: id, processingToken: token },
    { $set: { processingUntil: new Date(Date.now() + 120000) } }).catch(() => null), 30000); heartbeat.unref();
  try {
    for (const [index, source] of refund.allocations.entries()) {
      if (source.state === 'COMPLETED' || !source.refundPaise) continue;
      if (source.source === 'WALLET') {
        await strictTransaction(async (session) => {
          await lockAccount(refund.ownerId, session);
          if (!await RefundOperation.exists({ _id: id, processingToken: token, processingUntil: { $gt: new Date() } }).session(session)) fail('REFUND_LEASE_LOST', 'Refund processing moved to another worker.');
          await require('./funding').creditWallet({ ownerId: refund.ownerId, amountPaise: source.refundPaise,
            operationId: `rideplan-refund:${refund._id}:wallet`, referenceId: refund._id, session });
          await RefundOperation.updateOne({ _id: id, processingToken: token }, { $set: { [`allocations.${index}.state`]: 'COMPLETED' } }, { session });
        });
        source.state = 'COMPLETED'; continue;
      }
      if (source.source !== 'PHONEPE') fail('REFUND_SOURCE_REVIEW', 'This payment source allocation requires finance review.');
      let provider = refund.attempts > 1 ? await phonepe.getPhonePeRefundStatus(refund.providerRefundId) : null;
      if (!provider || ['NOT_FOUND', 'REFUND_NOT_FOUND'].includes(provider.state || provider.code)) provider = await phonepe.initiatePhonePeRefund({
        refundTransactionId: refund.providerRefundId, originalTransactionId: source.providerOrderId, amountPaise: source.refundPaise });
      if (provider.amount != null && Number(provider.amount) !== source.refundPaise) fail('REFUND_MISMATCH', 'Provider refund amount needs review.');
      const state = String(provider.state || '').toUpperCase();
      source.state = ['COMPLETED', 'SUCCESS'].includes(state) ? 'COMPLETED' : ['FAILED', 'CANCELLED'].includes(state) ? 'FAILED' : 'PROCESSING';
    }
    return strictTransaction(async (session) => {
      await lockAccount(refund.ownerId, session);
      const current = await RefundOperation.findById(id).session(session);
      if (current.state === 'COMPLETED') return current;
      if (current.processingToken !== token || current.processingUntil <= new Date()) fail('REFUND_LEASE_LOST', 'Refund processing moved to another worker.');
      current.allocations = refund.allocations;
      current.state = current.allocations.every((source) => source.state === 'COMPLETED') ? 'COMPLETED'
        : current.allocations.some((source) => source.state === 'FAILED') ? 'FAILED' : 'PROCESSING';
      current.processingUntil = null; current.processingToken = null; current.nextAttemptAt = new Date(Date.now() + Math.min(3600000, 30000 * current.attempts));
      current.lastError = current.state === 'FAILED' ? 'Provider reports refund failure.' : null;
      if (current.state === 'FAILED') await Outbox.updateOne({ businessKey: `refund-failed:${current._id}` }, { $setOnInsert: {
        businessKey: `refund-failed:${current._id}`, ownerId: current.ownerId, type: 'REFUND_FAILED', payload: { refundId: current._id } } }, { upsert: true, session });
      if (current.state === 'COMPLETED') {
        current.completedAt = new Date();
        const purchase = await Purchase.findById(current.purchaseId).session(session);
        purchase.refundPaise += current.amountPaise;
        const captured = purchase.capturedPaise ?? purchase.amountPaise;
        purchase.state = purchase.refundPaise >= captured ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
        await purchase.save({ session });
        await Transaction.updateOne({ _id: purchase.transactionId }, { $set: { refundAmount: purchase.refundPaise / 100,
          status: purchase.refundPaise >= captured ? 'refunded' : 'partial_refund', refundId: current.providerRefundId } }, { session });
        await Outbox.create([{ businessKey: `refund-complete:${current._id}`, type: 'REFUND_COMPLETED', ownerId: current.ownerId,
          payload: { refundId: current._id, amountPaise: current.amountPaise } }], { session });
      }
      await current.save({ session }); return current;
    });
  } catch (error) {
    await strictTransaction(async (session) => {
      await lockAccount(refund.ownerId, session);
      const result = await RefundOperation.updateOne({ _id: id, processingToken: token, state: { $ne: 'COMPLETED' } }, { $set: {
        state: error.code === 'REFUND_SOURCE_REVIEW' ? 'MANUAL_REVIEW' : 'FAILED', processingUntil: null, processingToken: null,
        nextAttemptAt: new Date(Date.now() + 60000), lastError: 'Refund processing requires retry or support review.' } }, { session });
      if (result.matchedCount) await Outbox.updateOne({ businessKey: `refund-failed:${id}` }, { $setOnInsert: {
        businessKey: `refund-failed:${id}`, ownerId: refund.ownerId, type: 'REFUND_FAILED', payload: { refundId: id } } }, { upsert: true, session });
    });
    throw error;
  } finally { clearInterval(heartbeat); }
};
const queueReservationRefund = async (reservation, amountPaise, { businessKey, reason, session }) => {
  const sources = reservation.paymentSources?.length ? reservation.paymentSources : reservation.purchaseId ?
    [{ purchaseId: reservation.purchaseId, amountPaise: reservation.amountPaise + (reservation.supplementPaise || 0) }] : [];
  if (!sources.length) fail('REFUND_SOURCE_REVIEW', 'This ride has no original paid allocation.');
  const already = await RefundOperation.find({ reservationId: reservation._id }).session(session).lean();
  const available = sources.map((source) => ({ ...source, remaining: source.amountPaise - already.filter((r) => String(r.purchaseId) === String(source.purchaseId))
    .reduce((sum, r) => sum + r.amountPaise, 0) })).filter((source) => source.remaining > 0);
  if (amountPaise > available.reduce((sum, source) => sum + source.remaining, 0)) fail('REFUND_EXCEEDS_PAYMENT', 'This refund exceeds the remaining paid ride allocation.');
  const allocations = allocate(amountPaise, available.map((source) => source.remaining));
  const results = [];
  for (const [index, source] of available.entries()) if (allocations[index]) {
    const purchase = await Purchase.findById(source.purchaseId).session(session);
    results.push(await queueRefund({ purchase, reservationId: reservation._id, amountPaise: allocations[index],
      businessKey: `${businessKey}:${source.purchaseId}`, reason, session }));
  }
  return results;
};
module.exports = { queueRefund, reconcileRefund, queueReservationRefund };
