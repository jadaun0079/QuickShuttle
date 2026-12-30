const { Fee, Purchase } = require('../models');
const { owned } = require('./quotes');
const { command } = require('../transaction');
const { fail } = require('../errors');
const paymentQuote = async (ownerId, id, input) => {
  const fee = await owned(Fee, id, ownerId);
  if (!['ASSESSED', 'PARTIALLY_PAID'].includes(fee.state)) fail('FEE_ALREADY_SETTLED', 'This fee is already settled.');
  const amountPaise = fee.grossPaise - fee.paidPaise;
  return { feeId: fee._id, amountPaise, totalPaise: amountPaise, currency: 'INR',
    feeBasePaise: fee.basePaise, feeTaxPaise: fee.taxPaise,
    paymentAllocation: await require('./funding').quoteFunding(ownerId, amountPaise, input.walletPaise) };
};
const paymentOrder = async (ownerId, id, input) => {
  const result = await command(ownerId, 'FEE_PAYMENT', input.idempotencyKey, { id, ...input }, async (session) => {
    const fee = await owned(Fee, id, ownerId, session);
    if (Number(input.walletPaise) > 0 && input.walletConsent !== true) fail('WALLET_CONSENT_REQUIRED', 'Confirm wallet use for this fee payment.', 400);
    if (!['ASSESSED', 'PARTIALLY_PAID'].includes(fee.state)) fail('FEE_ALREADY_SETTLED', 'This fee has already been paid or waived.');
    if (fee.paymentPurchaseId) {
      const previous = await Purchase.findById(fee.paymentPurchaseId).session(session);
      if (previous?.state === 'PAYMENT_PENDING' && previous.holdExpiresAt > new Date()) return { purchaseId: previous._id };
    }
    const purchase = await require('./purchases').createOrder({ ownerId, kind: 'CANCELLATION_FEE', feeId: fee._id,
      amountPaise: fee.grossPaise - fee.paidPaise, snapshot: { feeId: fee._id, grossPaise: fee.grossPaise, basePaise: fee.basePaise, taxPaise: fee.taxPaise,
        paymentAllocation: await require('./funding').quoteFunding(ownerId, fee.grossPaise - fee.paidPaise, input.walletPaise) }, session });
    fee.paymentPurchaseId = purchase._id; await fee.save({ session }); return { purchaseId: purchase._id };
  });
  return require('./purchases').initializePayment(result.purchaseId, ownerId, input.phonePeCheckoutMode);
};
module.exports = { paymentQuote, paymentOrder };
