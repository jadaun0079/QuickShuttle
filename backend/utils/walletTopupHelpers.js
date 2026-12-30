const Passenger = require('../models/Passenger');
const WalletTransaction = require('../models/WalletTransaction');
const { verifyPhonePePaymentMatchesAmount } = require('./paymentVerification');
const { runMongoTransaction, withSession, withSessionOptions } = require('./mongoTransaction');

const TOPUP_MIN_RUPEES = 1;
const TOPUP_MAX_RUPEES = 50000;

async function completeWalletTopup({ merchantTransactionId, userId = null }) {
  const query = {
    phonePeMerchantTransactionId: merchantTransactionId,
    reason: 'TOPUP',
  };
  if (userId) query.userId = userId;

  const intent = await WalletTransaction.findOne(query);
  if (!intent) {
    return { ok: false, statusCode: 404, reason: 'Wallet top-up transaction was not found.' };
  }
  if (intent.status === 'SUCCESS') {
    const passenger = await Passenger.findById(intent.userId).select('walletBalance');
    return {
      ok: true,
      alreadyCompleted: true,
      balance: Number(passenger?.walletBalance || intent.balanceAfter || 0),
      creditedAmount: 0,
    };
  }

  const verification = await verifyPhonePePaymentMatchesAmount({
    merchantTransactionId,
    expectedAmountRupees: intent.amount,
  });
  if (!verification.ok) {
    if (!verification.pending) {
      intent.status = 'FAILED';
      intent.referenceId = verification.status?.code || intent.referenceId;
      await intent.save();
    }
    return {
      ok: false,
      pending: verification.pending,
      statusCode: verification.pending ? 409 : 400,
      reason: verification.reason,
    };
  }

  let balanceAfter = 0;
  let credited = false;
  await runMongoTransaction(async (session) => {
    const current = await withSession(
      WalletTransaction.findOne(query),
      session,
    );
    const passenger = await withSession(
      Passenger.findById(intent.userId).select('walletBalance'),
      session,
    );
    if (!current || !passenger) throw new Error('Wallet top-up account was not found.');
    if (current.status === 'SUCCESS') {
      balanceAfter = Number(passenger.walletBalance || 0);
      return;
    }

    const balanceBefore = Number(passenger.walletBalance || 0);
    balanceAfter = Math.round((balanceBefore + Number(current.amount)) * 100) / 100;
    passenger.walletBalance = balanceAfter;
    await passenger.save(withSessionOptions(session));

    current.balanceBefore = balanceBefore;
    current.balanceAfter = balanceAfter;
    current.status = 'SUCCESS';
    current.referenceId = verification.providerTransactionId;
    current.phonePeTransactionId = verification.providerTransactionId;
    await current.save(withSessionOptions(session));
    credited = true;
  });

  return {
    ok: true,
    alreadyCompleted: !credited,
    balance: balanceAfter,
    creditedAmount: credited ? Number(intent.amount) : 0,
  };
}

module.exports = {
  TOPUP_MIN_RUPEES,
  TOPUP_MAX_RUPEES,
  completeWalletTopup,
};
