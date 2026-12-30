const { Entitlement, Purchase, Reservation, Fee, Outbox } = require('../models');
const { owned, validQuote, saveQuote } = require('./quotes');
const { command } = require('../transaction');
const { fail } = require('../errors');
const { DEFAULTS } = require('../constants');
const { taxInclusive } = require('../money');
const { move } = require('./ledger');

const checkUsage = async (entitlement, session) => {
  const balances = entitlement.balances || {};
  const usedCredits = (balances.boarded || 0) + (balances.completed || 0) + (balances.forfeited || 0) + (balances.used || 0);
  const isPartiallyUsed = usedCredits > 0 || (entitlement.status === 'ACTIVE' && balances.available < entitlement.creditCap && entitlement.kind === 'FLEXIBLE_PACK');
  if (isPartiallyUsed) {
    fail('PLAN_ALREADY_USED', 'This ride plan cannot be cancelled or refunded after using ride credits. Please use your remaining rides before validity expires.', 409, 'CANNOT_CANCEL_USED_PLAN');
  }
  const query = Reservation.find({
    entitlementId: entitlement._id,
    state: { $in: ['CONFIRMED', 'HELD', 'BOARDED', 'COMPLETED'] }
  });
  const reservations = await (session ? query.session(session) : query);
  if (reservations.some((r) => ['BOARDED', 'COMPLETED'].includes(r.state))) {
    fail('PLAN_ALREADY_USED', 'This ride plan cannot be cancelled or refunded after using ride credits. Please use your remaining rides before validity expires.', 409, 'CANNOT_CANCEL_USED_PLAN');
  }
  if (reservations.some((r) => ['CONFIRMED', 'HELD'].includes(r.state))) {
    fail('ACTIVE_RESERVATIONS_EXIST', 'Please cancel your reserved trips before cancelling your ride plan.', 409, 'CANCEL_RIDES_FIRST');
  }
};

const planCancellationQuote = async (ownerId, entitlementId) => {
  const entitlement = await owned(Entitlement, entitlementId, ownerId);
  if (['CANCELLED', 'CLOSED'].includes(entitlement.status)) {
    fail('PLAN_NOT_CANCELLABLE', 'This ride plan is already cancelled or closed.', 400);
  }
  if (new Date(entitlement.expiresAt) <= new Date()) {
    fail('PLAN_EXPIRED', 'Expired ride plans cannot be refunded.', 400);
  }
  await checkUsage(entitlement);
  const purchase = await Purchase.findById(entitlement.purchaseId);
  if (!purchase || !purchase.paidAt) fail('PURCHASE_NOT_FOUND', 'Verified purchase record not found for this plan.', 404);
  if (['REFUNDED', 'CANCELLED'].includes(purchase.state)) fail('ALREADY_REFUNDED', 'This plan has already been refunded.', 400);

  const feePaise = 5900;
  const fee = taxInclusive(feePaise, DEFAULTS.feeTaxBps);
  const isFeeExceeded = purchase.amountPaise <= feePaise;
  const refundablePaise = isFeeExceeded ? 0 : Math.max(0, purchase.amountPaise - feePaise);
  const canCancel = !isFeeExceeded;
  const ruleSummary = isFeeExceeded
    ? `Cancellation fee (₹59.00) is greater than or equal to the plan purchase price (₹${(purchase.amountPaise / 100).toFixed(2)}). This pack is non-refundable and cannot be cancelled.`
    : `Plan cancellation fee of ₹59.00 will be deducted. Net refund of ₹${(refundablePaise / 100).toFixed(2)} will be credited to your QuickShuttle Wallet.`;

  return saveQuote(ownerId, 'PLAN_CANCEL', { entitlementId }, {
    entitlementId: entitlement._id,
    purchaseId: purchase._id,
    amountPaidPaise: purchase.amountPaise,
    feePaise,
    feeBasePaise: fee.basePaise,
    feeTaxPaise: fee.taxPaise,
    refundablePaise,
    canCancel,
    isFeeExceeded,
    ruleSummary,
  }, { entitlementId: entitlement._id });
};

const cancelPlan = (ownerId, entitlementId, input) => command(ownerId, 'PLAN_CANCEL', input.idempotencyKey, { entitlementId, ...input }, async (session) => {
  const q = await validQuote(input.quoteId, ownerId, 'PLAN_CANCEL', session);
  const entitlement = await owned(Entitlement, entitlementId, ownerId, session);
  if (['CANCELLED', 'CLOSED'].includes(entitlement.status)) fail('PLAN_NOT_CANCELLABLE', 'This plan is already cancelled.', 400);
  await checkUsage(entitlement, session);

  const purchase = await Purchase.findById(entitlement.purchaseId).session(session);
  if (!purchase || !purchase.paidAt) fail('PURCHASE_NOT_FOUND', 'Verified purchase not found.', 404);
  if (purchase.amountPaise <= 5900) {
    fail('FEE_EXCEEDS_PRICE', `This plan purchase price (₹${(purchase.amountPaise / 100).toFixed(2)}) is less than or equal to the cancellation fee (₹59.00). It cannot be cancelled.`, 400);
  }

  entitlement.status = 'CANCELLED';
  await entitlement.save({ session });

  if (entitlement.balances?.available > 0) {
    await move(entitlement._id, { available: -entitlement.balances.available, forfeited: entitlement.balances.available }, {
      session,
      businessKey: `plan-cancel:${entitlement._id}:credit`,
      event: 'PLAN_CANCELLED'
    });
  }

  const [fee] = await Fee.create([{
    ownerId,
    businessKey: `plan-cancel:${entitlement._id}:fee`,
    grossPaise: 5900,
    basePaise: q.snapshot.feeBasePaise,
    taxPaise: q.snapshot.feeTaxPaise,
    paidPaise: 5900,
    state: 'PAID',
    paymentPurchaseId: purchase._id,
    policyIds: entitlement.productSnapshot?.policies?.map((p) => p.id || p._id) || []
  }], { session });

  let refund = null;
  if (q.snapshot.refundablePaise > 0) {
    const crypto = require('crypto');
    const { RefundOperation } = require('../models');

    await require('./funding').creditWallet({
      ownerId,
      amountPaise: q.snapshot.refundablePaise,
      operationId: `plan-cancel:${entitlement._id}:wallet`,
      referenceId: entitlement._id,
      session,
    });

    const [refundRecord] = await RefundOperation.create([{
      ownerId,
      purchaseId: purchase._id,
      reservationId: null,
      feeId: fee?._id,
      businessKey: `plan-cancel:${entitlement._id}:refund`,
      amountPaise: q.snapshot.refundablePaise,
      allocations: [{
        source: 'WALLET',
        amountPaise: q.snapshot.refundablePaise,
        refundPaise: q.snapshot.refundablePaise,
        state: 'COMPLETED',
      }],
      state: 'COMPLETED',
      completedAt: new Date(),
      reason: 'Passenger cancelled unused ride plan (₹59 fee deducted).',
      providerRefundId: `QSRF${crypto.createHash('sha256').update(`plan-cancel:${entitlement._id}:refund`).digest('hex').slice(0, 30)}`,
    }], { session });
    refund = refundRecord;

    purchase.refundPaise = (purchase.refundPaise || 0) + q.snapshot.refundablePaise;
    const captured = purchase.capturedPaise ?? purchase.amountPaise;
    purchase.state = purchase.refundPaise >= captured ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
    await purchase.save({ session });
  }

  await Outbox.create([{
    businessKey: `plan-cancelled:${entitlement._id}`,
    type: 'PLAN_CANCELLED',
    ownerId,
    payload: { entitlementId: entitlement._id, feeId: fee?._id, refundId: refund?._id }
  }], { session });

  q.consumedAt = new Date();
  await q.save({ session });

  return { entitlement, refund, fee };
});

module.exports = { planCancellationQuote, cancelPlan, checkUsage };

