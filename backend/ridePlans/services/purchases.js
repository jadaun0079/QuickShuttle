const crypto = require('crypto');
const { Purchase, Entitlement, Acceptance, Policy, Reservation, Outbox, Inbox, Fee, Group } = require('../models');
const Transaction = require('../../models/Transaction');
const { command, strictTransaction, lockAccount, fingerprint } = require('../transaction');
const { validQuote, owned, noFees } = require('./quotes');
const { move } = require('./ledger');
const { fail } = require('../errors');
const { requireCapability } = require('../config');
const { getPaymentHoldMinutes } = require('../../constants/paymentConstants');
const phonepe = require('../../utils/phonePeClient');
const { validity } = require('../rules');
const { lockProductSale } = require('./productSales');
const bridge = () => require('../../utils/ridePlanBridge');
const acceptPolicies = async (ownerId, purchaseId, quote, accepted, session) => {
  for (const p of quote.snapshot.policies || []) {
    if (!(accepted || []).map(String).includes(String(p.id))) fail('POLICY_ACCEPTANCE_REQUIRED', 'Accept the displayed purchase terms before continuing.', 400);
    const policy = await Policy.findById(p.id).session(session);
    if (!policy || policy.contentHash !== p.contentHash) fail('POLICY_ACCEPTANCE_REQUIRED', 'The policy version must be refreshed.');
    await Acceptance.create([{ ownerId, purchaseId, quoteId: quote._id, policyId: policy._id, contentHash: policy.contentHash, channel: 'APP' }], { session });
  }
};
const createOrder = async ({ ownerId, kind, amountPaise, snapshot, quote, reservationIds = [], feeId, session }) => {
  const providerOrderId = phonepe.createPhonePeTransactionId('QSRP');
  const walletPaise = snapshot.paymentAllocation?.walletPaise || 0, gatewayPaise = amountPaise - walletPaise;
  const [purchase] = await Purchase.create([{ ownerId, kind, amountPaise, snapshot, quoteId: quote?._id,
    productVersionId: quote?.productVersionId, providerOrderId, reservationIds, feeId, state: 'PAYMENT_PENDING',
    holdExpiresAt: new Date(Date.now() + getPaymentHoldMinutes() * 60000), allocations: [
      ...(walletPaise ? [{ source: 'WALLET', amountPaise: walletPaise }] : []),
      ...(gatewayPaise ? [{ source: 'PHONEPE', amountPaise: gatewayPaise, providerOrderId }] : []),
    ] }], { session });
  await require('./funding').debitWallet(purchase, walletPaise, session);
  const [transaction] = await Transaction.create([{ userId: ownerId, targetType: kind, targetId: purchase._id, productPurchaseId: purchase._id,
    phonePeMerchantTransactionId: providerOrderId, amount: amountPaise / 100, currency: 'INR', status: 'pending', method: gatewayPaise ? walletPaise ? 'SPLIT' : 'PHONEPE' : 'WALLET' }], { session });
  purchase.transactionId = transaction._id; await purchase.save({ session }); return purchase;
};
const initializePayment = async (purchaseId, ownerId, mode = 'HOSTED') => {
  let purchase = await owned(Purchase, purchaseId, ownerId);
  const gatewayPaise = purchase.allocations.find((source) => source.source === 'PHONEPE')?.amountPaise || 0;
  if (!gatewayPaise && purchase.state === 'PAYMENT_PENDING') return settleVerifiedOrder(purchase.providerOrderId);
  if (purchase.payment || purchase.state !== 'PAYMENT_PENDING') return { purchase, phonePePayment: purchase.payment, transactionId: purchase.transactionId };
  try {
    requireCapability('gatewayReady');
    const raw = mode === 'SDK' ? await phonepe.initiatePhonePeSdkPayment({ merchantTransactionId: purchase.providerOrderId, amountPaise: gatewayPaise })
      : await phonepe.initiatePhonePePayment({ merchantTransactionId: purchase.providerOrderId, amountPaise: gatewayPaise });
    const payment = { ...raw }; delete payment.raw;
    purchase = await Purchase.findOneAndUpdate({ _id: purchaseId, state: 'PAYMENT_PENDING' }, { $set: { payment } }, { returnDocument: 'after' });
    return { purchase, phonePePayment: payment, transactionId: purchase?.transactionId };
  } catch (error) {
    console.error('Ride plan payment initialization error:', error?.message || error);
    await strictTransaction(async (session) => {
      const pending = await Purchase.findOne({ _id: purchaseId, state: 'PAYMENT_PENDING' }).session(session);
      if (!pending) return;
      pending.lastError = error?.message || 'CHECKOUT_INITIALIZATION_UNCERTAIN'; pending.state = 'FAILED';
      pending.holdExpiresAt = new Date(); await pending.save({ session });
      await require('./reservations').expirePurchaseHolds(pending, session);
      await require('./funding').releaseWallet(pending, session);
    });
    fail('PAYMENT_INITIALIZATION_FAILED', 'Checkout could not be opened. This payment attempt will still be verified; check purchase history before starting another payment.', 503, 'CHECK_PURCHASE_HISTORY');
  }
};
const purchase = async (ownerId, input, kind = 'PURCHASE') => {
  requireCapability(kind === 'FLEXI' ? 'flexiSales' : 'catalogueSales');
  const result = await command(ownerId, 'PURCHASE', input.idempotencyKey, input, async (session) => {
    await noFees(ownerId, session);
    const quote = await validQuote(input.quoteId, ownerId, kind, session);
    if (quote.snapshot.paymentAllocation?.walletPaise > 0 && input.walletConsent !== true) fail('WALLET_CONSENT_REQUIRED', 'Confirm the displayed wallet allocation before payment.', 400);
    const pendingCount = await Purchase.countDocuments({ ownerId, kind: 'PRODUCT_PURCHASE', state: 'PAYMENT_PENDING', holdExpiresAt: { $gt: new Date() } }).session(session);
    const activePacks = await Entitlement.find({ ownerId, kind: 'FLEXIBLE_PACK', status: { $in: ['ACTIVE', 'PENDING_ACTIVATION', 'QUEUED'] },
      $or: [{ status: 'QUEUED' }, { expiresAt: { $gt: new Date() } }] }).session(session);
    const product = await lockProductSale(quote.productVersionId, session);
    const samePlanActive = activePacks.find((e) => {
      const codeMatch = (e.productSnapshot?.code === product?.code) || (String(e.productSnapshot?._id) === String(product?._id));
      const hasRidesLeft = ((e.balances?.available ?? 0) > 0 || (e.balances?.reserved ?? 0) > 0 || e.status === 'QUEUED');
      return codeMatch && hasRidesLeft;
    });
    if (samePlanActive) fail('SAME_PLAN_ACTIVE', 'You already have an active pass of this plan. You can repurchase after using all its rides.', 409);
    if (kind !== 'FLEXI' && pendingCount + activePacks.length >= 10) fail('PACK_LIMIT', 'Maximum pack limit reached.');
    if (kind === 'FLEXI') {
      const priorPending = await Purchase.find({
        ownerId,
        kind: 'PRODUCT_PURCHASE',
        state: 'PAYMENT_PENDING',
      }).session(session);
      for (const p of priorPending) {
        p.state = 'FAILED';
        p.lastError = 'SUPERSEDED_BY_NEW_CHECKOUT';
        p.holdExpiresAt = new Date();
        await p.save({ session });
        await require('./reservations').expirePurchaseHolds(p, session);
        await require('./funding').releaseWallet(p, session);
      }
    }
    let paymentAllocation = quote.snapshot.paymentAllocation;
    if (input.walletConsent && input.walletPaise > 0) {
      paymentAllocation = await require('./funding').quoteFunding(ownerId, quote.amountPaise, input.walletPaise);
    }
    const order = await createOrder({ ownerId, kind: 'PRODUCT_PURCHASE', amountPaise: quote.amountPaise,
      snapshot: { ...quote.snapshot, paymentAllocation: paymentAllocation || quote.snapshot.paymentAllocation, firstRideIntent: input.firstRideIntent || null }, quote, session });
    await acceptPolicies(ownerId, order._id, quote, input.acceptedPolicyVersions, session);
    if (kind === 'FLEXI') {
      const reservations = await require('./reservations').makeReservations(ownerId, quote.snapshot, { session, purchase: order, hold: true, flexi: true });
      order.reservationIds = reservations.map((r) => r._id); await order.save({ session });
    }
    quote.consumedAt = new Date(); await quote.save({ session }); return { purchaseId: order._id };
  });
  return initializePayment(result.purchaseId, ownerId, input.phonePeCheckoutMode);
};
const activatePurchase = async (purchase, session) => {
  const snapshot = purchase.snapshot, product = snapshot.product;
  const scheduled = product.productFamily === 'FLEXI';
  const status = new Date(snapshot.expiresAt) <= new Date() ? 'EXPIRED'
    : new Date(snapshot.validFrom) > new Date() ? 'PENDING_ACTIVATION' : 'ACTIVE';
  const [e] = await Entitlement.create([{ ownerId: purchase.ownerId, purchaseId: purchase._id,
    kind: scheduled ? 'SCHEDULED_FLEXI' : 'FLEXIBLE_PACK', status, productSnapshot: { ...product, policies: snapshot.policies },
    rules: { ...product.rules, priceScope: snapshot.price?.scope }, scope: product.scope, creditCap: product.creditCap, validFrom: snapshot.validFrom, expiresAt: snapshot.expiresAt,
    predecessorId: null }], { session });
  if (!scheduled && status === 'ACTIVE') await move(e._id, { available: e.creditCap }, { session, businessKey: `grant:${e._id}`, event: 'PURCHASE_ACTIVATED', grantedDelta: e.creditCap });
  if (!scheduled && status === 'EXPIRED') await move(e._id, { expired: e.creditCap }, { session, businessKey: `grant:${e._id}`, event: 'LATE_SETTLEMENT_EXPIRED', grantedDelta: e.creditCap });
  if (scheduled) {
    const reservations = await Reservation.find({ purchaseId: purchase._id }).session(session);
    if (reservations.length !== snapshot.legs.length || reservations.some((r) => r.state !== 'HELD' || r.holdExpiresAt <= new Date())) fail('FULFILMENT_FAILED', 'The quoted calendar hold expired.');
    await require('./reservations').confirmReservationsBatch(reservations, e._id, session);
  }
  purchase.entitlementId = e._id; return e;
};
const settleVerifiedOrder = async (providerOrderId) => {
  const purchase = await Purchase.findOne({ providerOrderId });
  if (!purchase) return null;
  if (['FULFILLED', 'REFUND_PENDING', 'REFUNDED', 'PARTIALLY_REFUNDED'].includes(purchase.state)) return purchaseDetail(purchase.ownerId, purchase._id);
  const gatewayPaise = purchase.allocations.find((source) => source.source === 'PHONEPE')?.amountPaise || 0;
  const status = gatewayPaise ? await phonepe.getPhonePeTransactionStatus(providerOrderId) :
    { state: 'COMPLETED', merchantTransactionId: providerOrderId, amount: 0, providerTransactionId: `wallet:${purchase._id}` };
  if (status.merchantTransactionId !== providerOrderId || status.state === 'COMPLETED' && (!Number.isSafeInteger(status.amount) || status.amount !== gatewayPaise) ||
    Number.isFinite(status.amount) && status.amount !== gatewayPaise ||
    status.raw?.currency && status.raw.currency !== purchase.currency)
    fail('PAYMENT_MISMATCH', 'The provider payment does not match this order.', 409, 'CONTACT_SUPPORT');
  if (['FAILED', 'CANCELLED', 'EXPIRED'].includes(status.state)) {
    await strictTransaction(async (session) => {
      await lockAccount(purchase.ownerId, session);
      const current = await Purchase.findById(purchase._id).session(session);
      if (current.paidAt || ['FULFILLED', 'REFUND_PENDING', 'REFUNDED'].includes(current.state)) return;
      current.state = 'FAILED'; current.lastError = 'The payment provider reports this payment was not completed.';
      await require('./reservations').expirePurchaseHolds(current, session);
      await require('./funding').releaseWallet(current, session); await current.save({ session });
      await Transaction.updateOne({ _id: current.transactionId }, { $set: { status: 'failed' } }, { session });
    });
    return purchaseDetail(purchase.ownerId, purchase._id);
  }
  if (status.state !== 'COMPLETED') fail('PAYMENT_PENDING', 'Payment verification is still pending. Your provider confirmation will be checked again.', 409, 'VERIFY_PAYMENT');
  try {
    await strictTransaction(async (session) => {
      await lockAccount(purchase.ownerId, session);
      const current = await Purchase.findById(purchase._id).session(session);
      if (['FULFILLED', 'REFUND_PENDING', 'REFUNDED', 'PARTIALLY_REFUNDED'].includes(current.state)) return;
      const eventKey = `phonepe:paid:${providerOrderId}`;
      if (!await Inbox.exists({ eventKey }).session(session)) await Inbox.create([{ eventKey, type: 'PAYMENT_SUCCESS', targetId: current._id, digest: fingerprint({ amount: status.amount, providerOrderId }) }], { session });
      current.state = 'PAID'; current.paidAt = current.paidAt || new Date(); current.providerTransactionId = status.providerTransactionId;
      current.capturedPaise = current.allocations.filter((source) => !source.releasedPaise).reduce((sum, source) => sum + source.amountPaise, 0);
      if (current.allocations.some((source) => source.source === 'WALLET' && source.releasedPaise)) {
        if (gatewayPaise) await require('./refunds').queueRefund({ purchase: current, amountPaise: gatewayPaise,
          businessKey: `late-released-wallet:${current._id}`, reason: 'Gateway capture arrived after the wallet allocation was released.', session });
        current.state = gatewayPaise ? 'REFUND_PENDING' : 'FAILED'; await current.save({ session });
        await Transaction.updateOne({ _id: current.transactionId }, { $set: { amount: current.capturedPaise / 100, status: 'success' } }, { session }); return;
      }
      if (current.kind === 'PRODUCT_PURCHASE') await activatePurchase(current, session);
      else if (current.kind === 'CANCELLATION_FEE') {
        const fee = await Fee.findById(current.feeId).session(session);
        if (fee && !['PAID', 'REVERSED', 'WAIVED'].includes(fee.state)) {
          fee.paidPaise = fee.grossPaise; fee.state = 'PAID'; await fee.save({ session });
          await Outbox.create([{ businessKey: `fee-paid:${fee._id}`, type: 'FEE_PAID', ownerId: fee.ownerId,
            payload: { feeId: fee._id, purchaseId: current._id, amountPaise: fee.paidPaise } }], { session });
        }
        else {
          await require('./refunds').queueRefund({ purchase: current, amountPaise: current.amountPaise, businessKey: `duplicate-fee:${current._id}`,
            reason: 'Fee was already settled or waived before this payment arrived.', session });
          current.state = 'REFUND_PENDING';
        }
      } else if (current.kind === 'RESCHEDULE') await require('./reservations').settleReschedule(current, session);
      else {
        const reservations = await Reservation.find({ purchaseId: current._id }).session(session);
        if (reservations.some((r) => r.state !== 'HELD' || r.holdExpiresAt <= new Date())) fail('FULFILMENT_FAILED', 'The selected ride hold expired.');
        for (const r of reservations) await require('./reservations').confirmReservation(r, session);
      }
      if (current.state !== 'REFUND_PENDING') { current.state = 'FULFILLED'; current.fulfilledAt = new Date(); }
      await current.save({ session });
      await Transaction.updateOne({ _id: current.transactionId }, { $set: { status: 'success', phonePeTransactionId: status.providerTransactionId } }, { session });
      await Outbox.create([{ businessKey: `paid:${current._id}`, type: 'PURCHASE_FULFILLED', ownerId: current.ownerId,
        payload: { purchaseId: current._id, entitlementId: current.entitlementId } }], { session });
    });
  } catch (error) {
    if (!['FULFILMENT_FAILED', 'SEAT_UNAVAILABLE', 'SHIFT_LIMIT', 'HOLD_EXPIRED'].includes(error.code) &&
      !(purchase.kind === 'RESCHEDULE' && ['VERSION_CONFLICT', 'ALREADY_BOARDED', 'PICKUP_CUTOFF_PASSED', 'JOURNEY_UNAVAILABLE'].includes(error.code))) throw error;
    await strictTransaction(async (session) => {
      const current = await Purchase.findById(purchase._id).session(session);
      if (['FULFILLED', 'REFUND_PENDING', 'REFUNDED'].includes(current.state)) return;
      current.state = 'REFUND_PENDING'; current.paidAt = new Date(); current.lastError = error.message; await current.save({ session });
      await require('./reservations').expirePurchaseHolds(current, session);
      await require('./refunds').queueRefund({ purchase: current, amountPaise: current.amountPaise, businessKey: `fulfilment:${current._id}`, reason: 'Paid calendar or ride could not be fulfilled.', session });
      await Outbox.create([{ businessKey: `fulfilment-failed:${current._id}`, type: current.snapshot.product?.productFamily === 'FLEXI'
        ? 'FLEXI_FULFILMENT_FAILED' : 'RIDE_FULFILMENT_FAILED', ownerId: current.ownerId,
      payload: { purchaseId: current._id, amountPaise: current.amountPaise, refundState: 'REQUESTED' } }], { session });
      await Transaction.updateOne({ _id: current.transactionId }, { $set: { status: 'success', phonePeTransactionId: status.providerTransactionId } }, { session });
    });
  }
  return purchaseDetail(purchase.ownerId, purchase._id);
};
const purchaseDetail = async (ownerId, id) => {
  const purchase = await owned(Purchase, id, ownerId);
  const receipt = await require('./receipts').receipt(purchase);
  return { purchase, entitlement: purchase.entitlementId ? await Entitlement.findById(purchase.entitlementId) : null,
    reservations: await Reservation.find({ purchaseId: purchase._id }).lean(), phonePePayment: purchase.payment, transactionId: purchase.transactionId,
    receipt, refunds: receipt.refunds, verificationPending: purchase.lastError === 'CHECKOUT_INITIALIZATION_UNCERTAIN' && !purchase.paidAt };
};
module.exports = { acceptPolicies, createOrder, initializePayment, purchase, activatePurchase, settleVerifiedOrder, purchaseDetail };
