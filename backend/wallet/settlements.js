const mongoose = require('mongoose');
const Passenger = require('../models/Passenger');
const WalletTransaction = require('../models/WalletTransaction');
const { strictTransaction } = require('../ridePlans/transaction');
const { fail, RidePlanError } = require('../ridePlans/errors');
const { permissions } = require('../ridePlans/rbac');
const S = require('./settlementConstants');
const ExternalPaymentReference = require('./externalPaymentReference');

const validId = value => /^[a-f\d]{24}$/i.test(String(value || ''));
const referenceKey = value => value.trim().toUpperCase();
const match = userId => ({ ...(userId && { userId }), reason: S.REASON, type: S.TYPE, status: S.STATUS });
const privateFields = '+settlementReference +settlement.recordedBy +settlement.recordedByName +settlement.note';
const summaryRow = row => ({ amountPaise: Math.round((row?.amount || 0) * 100), count: row?.count || 0 });
const authorize = actor => {
  if (!actor?._id || !permissions(actor).includes(S.PERMISSION)) fail('PERMISSION_DENIED', 'This action requires an authorized finance administrator.', 403);
};
const publicRecord = row => {
  const record = row.toObject ? row.toObject() : row;
  const { settlementReference, operationId, ...data } = record;
  return data;
};
async function loadWalletSettlementTotals(ownerIds) {
  if (!ownerIds.length) return new Map();
  const rows = await WalletTransaction.aggregate([
    { $match: { ...match(), userId: { $in: ownerIds } } },
    { $group: { _id: '$userId', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
  ]);
  return new Map(rows.map(row => [String(row._id), summaryRow(row)]));
}
async function settlementState(ownerId, session) {
  const passenger = await Passenger.findById(ownerId).select('name phone walletBalance').session(session).lean();
  if (!passenger) fail('PASSENGER_NOT_FOUND', 'Passenger account was not found.', 404);
  const rows = await WalletTransaction.aggregate([
    { $match: match(new mongoose.Types.ObjectId(ownerId)) },
    { $group: { _id: null, amount: { $sum: '$amount' }, count: { $sum: 1 } } },
  ]).session(session);
  return { walletBalance: Number(passenger.walletBalance || 0), walletSettlementSummary: summaryRow(rows[0]) };
}
async function history(actor, ownerId, page = 1) {
  authorize(actor);
  if (!validId(ownerId)) fail('INVALID_PASSENGER', 'Select a valid passenger.', 400);
  const currentPage = Math.max(1, Math.min(Number.parseInt(page, 10) || 1, 1000000)), limit = 10;
  const [state, rows] = await Promise.all([
    settlementState(ownerId, null),
    WalletTransaction.find(match(ownerId)).select(privateFields).sort({ createdAt: -1, _id: -1 }).skip((currentPage - 1) * limit).limit(limit).lean(),
  ]);
  return { ...state, records: rows.map(publicRecord), page: currentPage,
    totalPages: Math.max(1, Math.ceil(state.walletSettlementSummary.count / limit)) };
}
async function recordPayment(actor, ownerId, input = {}) {
  authorize(actor);
  const { amountPaise, method, idempotencyKey } = input;
  if (!validId(ownerId)) fail('INVALID_PASSENGER', 'Select a valid passenger.', 400);
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) fail('INVALID_AMOUNT', 'Enter a positive amount with at most two decimal places.', 400);
  if (!S.METHODS.includes(method)) fail('INVALID_PAYMENT_METHOD', 'Select a valid payment method.', 400);
  const paymentReference = typeof input.paymentReference === 'string' ? input.paymentReference.trim() : '';
  if (!/^[A-Za-z0-9][A-Za-z0-9/_.:-]{3,99}$/.test(paymentReference)) fail('INVALID_PAYMENT_REFERENCE', 'Enter a valid UTR or receipt reference (4–100 characters).', 400);
  if (typeof input.note !== 'undefined' && (typeof input.note !== 'string' || input.note.length > 500)) fail('INVALID_NOTE', 'The note must be 500 characters or fewer.', 400);
  if (typeof idempotencyKey !== 'string' || !/^[\w:.-]{8,120}$/.test(idempotencyKey)) fail('IDEMPOTENCY_KEY_REQUIRED', 'Refresh this form and try again.', 400);
  const operationId = `wallet-settlement:${idempotencyKey}`, settlementReference = referenceKey(paymentReference);
  await Promise.all([WalletTransaction.init(), ExternalPaymentReference.init()]);
  try {
    return await strictTransaction(async session => {
      const prior = await WalletTransaction.findOne({ operationId }).select(privateFields).session(session).lean();
      if (prior) {
        if (String(prior.userId) !== String(ownerId) || Math.round(prior.amount * 100) !== amountPaise
          || prior.settlementReference !== settlementReference || prior.settlement?.method !== method
          || (prior.settlement?.note || '') !== (input.note || '').trim()) fail('IDEMPOTENCY_CONFLICT', 'This payment request was already used for different details. Refresh the history before continuing.');
        return { ...(await settlementState(ownerId, session)), record: publicRecord(prior), replayed: true };
      }
      if (await WalletTransaction.exists({ settlementReference }).session(session)) fail('PAYMENT_ALREADY_RECORDED', 'This payment reference has already been recorded. Check the payment history.');
      if (await require('../users/planSettlementModel').exists({ paymentReferenceKey: settlementReference }).session(session))
        fail('PAYMENT_ALREADY_RECORDED', 'This payment reference is already recorded against a plan.');
      await ExternalPaymentReference.create([{ reference: settlementReference, ownerId, source: 'WALLET' }], { session });
      const passenger = await Passenger.findById(ownerId).select('walletBalance').session(session).lean();
      if (!passenger) fail('PASSENGER_NOT_FOUND', 'Passenger account was not found.', 404);
      const beforePaise = Math.round(Number(passenger.walletBalance || 0) * 100);
      if (!Number.isSafeInteger(beforePaise) || beforePaise < amountPaise) fail('INSUFFICIENT_WALLET_BALANCE', 'The amount exceeds the current wallet balance. Refresh before recording payment.');
      const balanceAfter = (beforePaise - amountPaise) / 100;
      const update = await Passenger.updateOne({ _id: ownerId, walletBalance: passenger.walletBalance }, { $set: { walletBalance: balanceAfter } }, { session });
      if (update.modifiedCount !== 1) fail('WALLET_BALANCE_CHANGED', 'The wallet balance changed. Refresh before recording payment.');
      const [record] = await WalletTransaction.create([{ userId: ownerId, amount: amountPaise / 100, type: S.TYPE, reason: S.REASON,
        operationId, settlementReference, balanceBefore: beforePaise / 100, balanceAfter, status: S.STATUS,
        settlement: { paymentReference, method, note: (input.note || '').trim(), recordedBy: actor._id, recordedByName: actor.name || 'Admin' } }], { session });
      return { ...(await settlementState(ownerId, session)), record: publicRecord(record), replayed: false };
    });
  } catch (error) {
    if (error.code === 11000) fail('PAYMENT_ALREADY_RECORDED', 'This payment was already recorded. Refresh the history before trying again.');
    if (error.code === 'TRANSACTIONS_REQUIRED') throw new RidePlanError('SETTLEMENT_UNAVAILABLE', 'Wallet payments require a transactional database. Contact your administrator.', 503);
    throw error;
  }
}
module.exports = { recordPayment, history, loadWalletSettlementTotals };
