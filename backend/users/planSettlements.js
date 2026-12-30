const crypto = require('node:crypto');
const mongoose = require('mongoose');
const Passenger = require('../models/Passenger');
const Transaction = require('../models/Transaction');
const WalletTransaction = require('../models/WalletTransaction');
const Settlement = require('./planSettlementModel');
const M = require('../ridePlans/models');
const { command, strictTransaction, lockAccount } = require('../ridePlans/transaction');
const { permissions } = require('../ridePlans/rbac');
const { fail } = require('../ridePlans/errors');
const { settlementPreview } = require('./planSettlementPreview');
const { closeSettledPlan } = require('./closeSettledPlan');
const { loadPassengerPlanBalances } = require('./planBalances');
const S = require('../wallet/settlementConstants');
const ExternalPaymentReference = require('../wallet/externalPaymentReference');
const validId = value => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
const authorize = actor => { if (!actor?._id || !permissions(actor).includes(S.PERMISSION)) fail('PERMISSION_DENIED', 'This action requires an authorized finance administrator.', 403); };
const validateIds = (ownerId, entitlementId) => {
  if (!validId(ownerId) || (entitlementId !== undefined && !validId(entitlementId))) fail('INVALID_PLAN', 'Select a valid passenger and plan.', 400);
};
async function loadPlanSettlementTotals(ownerIds) {
  if (!ownerIds.length) return new Map();
  const rows = await Settlement.aggregate([{ $match: { ownerId: { $in: ownerIds } } },
    { $group: { _id: '$ownerId', amountPaise: { $sum: '$amountPaise' }, count: { $sum: 1 } } }]);
  return new Map(rows.map(r => [String(r._id), { amountPaise: r.amountPaise, count: r.count }]));
}
async function state(ownerId) {
  const id = new mongoose.Types.ObjectId(ownerId);
  const [plans, totals] = await Promise.all([loadPassengerPlanBalances([id]), loadPlanSettlementTotals([id])]);
  return { ridePlanSummary: plans.get(String(id)), planSettlementSummary: totals.get(String(id)) || { amountPaise: 0, count: 0 } };
}
async function history(actor, ownerId, page = 1) {
  authorize(actor); validateIds(ownerId);
  if (!await Passenger.exists({ _id: ownerId })) fail('PASSENGER_NOT_FOUND', 'Passenger account was not found.', 404);
  const currentPage = Math.max(1, Math.min(Number.parseInt(page, 10) || 1, 1000000));
  const [balances, records] = await Promise.all([state(ownerId), Settlement.find({ ownerId }).select('-before -operationId')
    .sort({ createdAt: -1, _id: -1 }).skip((currentPage - 1) * 10).limit(10).lean()]);
  return { ...balances, records, page: currentPage, totalPages: Math.max(1, Math.ceil(balances.planSettlementSummary.count / 10)) };
}
async function preview(actor, ownerId, entitlementId) {
  authorize(actor); validateIds(ownerId, entitlementId);
  if (!entitlementId) fail('INVALID_PLAN', 'Select a passenger plan.', 400);
  return strictTransaction(async session => {
    await lockAccount(ownerId, session);
    return (await settlementPreview(ownerId, entitlementId, session)).preview;
  });
}
async function recordPayment(actor, ownerId, input = {}) {
  authorize(actor); validateIds(ownerId, input.entitlementId);
  if (!input.entitlementId) fail('INVALID_PLAN', 'Select a passenger plan.', 400);
  const { amountPaise, entitlementId } = input;
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 0) fail('INVALID_AMOUNT', 'Use the amount from a fresh plan preview.', 400);
  const method = amountPaise ? input.method : 'NONE';
  if (amountPaise && !S.METHODS.includes(method)) fail('INVALID_PAYMENT_METHOD', 'Select a valid payment method.', 400);
  const paymentReference = typeof input.paymentReference === 'string' ? input.paymentReference.trim() : '';
  if (amountPaise && !/^[A-Za-z0-9][A-Za-z0-9/_.:-]{3,99}$/.test(paymentReference)) fail('INVALID_PAYMENT_REFERENCE', 'Enter a valid UTR or receipt reference (4–100 characters).', 400);
  if (typeof input.note !== 'string' || input.note.trim().length < 4 || input.note.length > 500) fail('REASON_REQUIRED', 'Enter a clear reason of 4–500 characters.', 400);
  if (typeof input.previewVersion !== 'string' || !/^[a-f0-9]{64}$/.test(input.previewVersion)) fail('PREVIEW_REQUIRED', 'Review a fresh plan preview before recording payment.', 400);
  const payload = { entitlementId, amountPaise, method, paymentReference: amountPaise ? paymentReference : '', note: input.note.trim(), previewVersion: input.previewVersion };
  await Promise.all([Settlement.init(), ExternalPaymentReference.init()]);
  try {
    const result = await command(actor._id, 'ADMIN_PLAN_SETTLEMENT', input.idempotencyKey, { ownerId, ...payload }, async session => {
      await lockAccount(ownerId, session);
      const prepared = await settlementPreview(ownerId, entitlementId, session);
      if (prepared.preview.previewVersion !== input.previewVersion || prepared.preview.amountPaise !== amountPaise)
        fail('PLAN_BALANCE_CHANGED', 'The plan balance or reserved trips changed. Refresh the preview before recording payment.');
      const ref = paymentReference.toUpperCase();
      if (amountPaise && await WalletTransaction.exists({ settlementReference: ref }).session(session))
        fail('PAYMENT_ALREADY_RECORDED', 'This payment reference is already recorded against a wallet.');
      if (amountPaise) await ExternalPaymentReference.create([{ reference: ref, ownerId, source: 'PLAN' }], { session });
      const [record] = await Settlement.create([{ ownerId, entitlementId, purchaseId: prepared.purchase._id,
        operationId: `plan-settlement:${input.idempotencyKey}`, amountPaise, method, paymentReference: payload.paymentReference,
        ...(amountPaise ? { paymentReferenceKey: ref } : {}), note: payload.note,
        planName: prepared.preview.plan.name, usedRides: prepared.preview.plan.usedRides,
        remainingRides: prepared.preview.plan.remainingRides, cancelledTickets: prepared.remaining.length,
        before: { plan: prepared.preview.plan, balances: prepared.entitlement.balances.toObject(), status: prepared.entitlement.status },
        recordedBy: actor._id, recordedByName: actor.name || 'Admin' }], { session });
      await closeSettledPlan(prepared, record, session);
      if (amountPaise) {
        const [refund] = await M.RefundOperation.create([{ ownerId, purchaseId: prepared.purchase._id,
          businessKey: `admin-plan-settlement:${record._id}`, amountPaise, state: 'COMPLETED', completedAt: new Date(),
          allocations: [{ source: 'EXTERNAL', refundPaise: amountPaise, state: 'COMPLETED', method, paymentReference }],
          reason: `Admin external plan settlement: ${payload.note}` }], { session });
        record.refundId = refund._id; await record.save({ session });
        const purchase = prepared.purchase;
        purchase.refundPaise = (purchase.refundPaise || 0) + amountPaise;
        purchase.state = purchase.refundPaise >= (purchase.capturedPaise ?? purchase.amountPaise) ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
        await purchase.save({ session });
        if (purchase.transactionId) await Transaction.updateOne({ _id: purchase.transactionId }, { $set: {
          refundAmount: purchase.refundPaise / 100, status: purchase.state === 'REFUNDED' ? 'refunded' : 'partial_refund', refundId: paymentReference,
        } }, { session });
      }
      await M.Audit.create([{ actorId: actor._id, role: actor.adminRole, targetId: prepared.entitlement._id,
        action: 'PLAN_SETTLED_EXTERNALLY', before: record.before, after: { status: 'CANCELLED', amountPaise, settlementId: record._id }, reason: payload.note }], { session });
      await M.Outbox.create([{ businessKey: `admin-plan-settlement:${record._id}:notice`, ownerId, type: 'PLAN_SETTLED_EXTERNALLY',
        payload: { entitlementId, amountPaise, paymentReference: payload.paymentReference, settlementId: record._id } }], { session });
      return { recordId: String(record._id) };
    });
    return { ...await state(ownerId), record: await Settlement.findById(result.recordId).select('-before -operationId').lean() };
  } catch (error) {
    if (error.code === 11000) fail('PAYMENT_ALREADY_RECORDED', 'This plan or payment reference is already settled. Check its history.');
    throw error;
  }
}
module.exports = { preview, recordPayment, history, loadPlanSettlementTotals };
