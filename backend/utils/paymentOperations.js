const Booking = require('../models/Booking');
const Transaction = require('../models/Transaction');
const Refund = require('../models/Refund');
const WebhookEvent = require('../models/WebhookEvent');
const WalletTransaction = require('../models/WalletTransaction');
const Offer = require('../models/Offer');
const { REFUND_STATUS } = require('../constants/paymentConstants');
const {
  notifyRefundOutcome,
  notifyRefundStarted,
  reconcileRefund,
  requestBookingRefund,
  REFUND_SOURCE,
} = require('./refundService');
const { verifyPhonePePaymentMatchesBooking } = require('./paymentVerification');
const { completeBookingAfterGatewayPayment } = require('./completeBookingPayment');
const { completeWalletTopup } = require('./walletTopupHelpers');
const { runBookingPaymentSuccessSideEffects } = require('./bookingPaymentSuccessSideEffects');
const { refundCapturedPaymentForCancelledTrip } = require('./tripCancellationRefunds');
const {
  runMongoTransaction,
  shouldUseMongoTransactions,
  withSessionOptions,
} = require('./mongoTransaction');
const { isPaymentsFeatureEnabled } = require('../constants/featureFlags');

let jobsStarted = false;
let cleanupRunning = false;
let refundReconciliationRunning = false;
let paymentReconciliationRunning = false;
let walletTopupReconciliationRunning = false;

const isExpectedStringPartialUniqueIndex = (index, field) =>
  Boolean(
    index?.unique === true &&
    index?.sparse !== true &&
    index?.partialFilterExpression?.[field]?.$type === 'string',
  );

async function migratePaymentIndexes() {
  await Booking.createCollection();
  const indexes = await Booking.collection.indexes();
  const ttlIndex = indexes.find(
    (index) => index.key?.lockedUntil === 1 && index.expireAfterSeconds != null,
  );
  if (ttlIndex) await Booking.collection.dropIndex(ttlIndex.name);

  const refreshed = await Booking.collection.indexes();
  if (!refreshed.some((index) => index.key?.lockedUntil === 1)) {
    await Booking.collection.createIndex(
      { lockedUntil: 1 },
      { name: 'lockedUntil_1' },
    );
  }

  await WalletTransaction.createCollection();
  const walletIndexes = await WalletTransaction.collection.indexes();
  const operationIndex = walletIndexes.find((index) => index.key?.operationId === 1);
  if (
    operationIndex &&
    !isExpectedStringPartialUniqueIndex(operationIndex, 'operationId')
  ) {
    await WalletTransaction.collection.dropIndex(operationIndex.name);
  }

  await Transaction.createCollection();
  const transactionIndexes = await Transaction.collection.indexes();
  const retiredOrderIndex = transactionIndexes.find((index) => index.key?.orderId === 1);
  if (retiredOrderIndex) await Transaction.collection.dropIndex(retiredOrderIndex.name);
  const merchantTransactionIndex = transactionIndexes.find(
    (index) => index.key?.phonePeMerchantTransactionId === 1,
  );
  if (
    merchantTransactionIndex &&
    !isExpectedStringPartialUniqueIndex(
      merchantTransactionIndex,
      'phonePeMerchantTransactionId',
    )
  ) {
    await Transaction.collection.dropIndex(merchantTransactionIndex.name);
  }

  await Refund.createCollection();
  const refundIndexes = await Refund.collection.indexes();
  const retiredRefundIndex = refundIndexes.find((index) => index.key?.gatewayRefundId === 1);
  if (retiredRefundIndex) await Refund.collection.dropIndex(retiredRefundIndex.name);

  await Promise.all([
    Refund.init(),
    Transaction.init(),
    WebhookEvent.init(),
    WalletTransaction.init(),
  ]);
}

async function assertMongoTransactionSupport() {
  if (!shouldUseMongoTransactions()) return;
  const mongoose = require('mongoose');
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await Refund.findOne().session(session).select('_id').lean();
    });
  } catch (error) {
    throw new Error(`Production MongoDB must support transactions (replica set/Atlas): ${error.message}`);
  } finally {
    await session.endSession();
  }
}

async function releaseExpiredPaymentHolds() {
  if (cleanupRunning) return;
  cleanupRunning = true;
  try {
    const expired = await Booking.find({
      entitlementVersion: { $ne: 2 },
      bookingStatus: 'Pending',
      paymentStatus: 'Pending',
      lockedUntil: { $lte: new Date() },
    }).select('_id');
    if (!expired.length) return;
    const ids = expired.map((booking) => booking._id);
    await Booking.updateMany(
      { _id: { $in: ids }, bookingStatus: 'Pending', paymentStatus: 'Pending' },
      {
        $set: {
          bookingStatus: 'Cancelled',
          paymentStatus: 'Failed',
          ticketStatus: 'Expired',
          lockedUntil: null,
        },
      },
    );
    await Transaction.updateMany(
      { bookingId: { $in: ids }, status: 'pending' },
      { $set: { status: 'failed', errorDescription: 'Payment hold expired before capture confirmation.' } },
    );
  } finally {
    cleanupRunning = false;
  }
}

async function reconcileGatewayPayments() {
  if (paymentReconciliationRunning) return;
  paymentReconciliationRunning = true;
  try {
    const recentCutoff = new Date(Date.now() - 24 * 60 * 60_000);
    const bookings = await Booking.find({
      paymentMethod: 'PHONEPE',
      phonePeMerchantTransactionId: { $exists: true, $ne: null },
      paymentStatus: { $in: ['Pending', 'Failed'] },
      bookingStatus: { $in: ['Pending', 'Cancelled'] },
      createdAt: { $gte: recentCutoff },
    }).sort({ updatedAt: 1 }).limit(50);

    for (const booking of bookings) {
      const verification = await verifyPhonePePaymentMatchesBooking({
        merchantTransactionId: booking.phonePeMerchantTransactionId,
        bookingTotalRupees: booking.totalAmount,
      });
      if (!verification.ok) continue;

      const transaction = await Transaction.findOne({
        bookingId: booking._id,
        phonePeMerchantTransactionId: booking.phonePeMerchantTransactionId,
      }).sort({ createdAt: -1 });
      let completion;
      await runMongoTransaction(async (session) => {
        completion = await completeBookingAfterGatewayPayment(
          booking._id,
          verification.providerTransactionId || booking.phonePeMerchantTransactionId,
          {
            ...(session ? { session } : {}),
            phonePeMerchantTransactionId: booking.phonePeMerchantTransactionId,
            phonePeResponseCode: verification.responseCode,
            transactionId: transaction?._id,
          },
        );
        if (
          booking.appliedOfferId &&
          !completion.seatConflict &&
          !completion.tripUnavailable &&
          !completion.alreadyPaid
        ) {
          await Offer.findByIdAndUpdate(
            booking.appliedOfferId,
            { $inc: { currentTotalUses: 1 } },
            withSessionOptions(session),
          );
        }
      });
      if (completion?.tripUnavailable) {
        await refundCapturedPaymentForCancelledTrip({
          bookingId: booking._id,
        });
      } else if (completion?.seatConflict) {
        const refund = await requestBookingRefund({
          bookingId: booking._id,
          seatNumbers: booking.seatNumbers.map((seat) => seat.seatNumber),
          source: REFUND_SOURCE.SEAT_CONFLICT,
          reason: `Automatic refund after reconciled payment seat conflict: ${completion.conflictSeats.join(', ')}`,
          allowAlreadyCancelled: true,
        });
        await notifyRefundStarted(
          refund.refund,
          `Your booking for PNR ${booking.pnrNumber} could not be confirmed because the seats became unavailable. A refund of Rs ${refund.refundAmount} has been initiated.`,
        ).catch(() => null);
        await notifyRefundOutcome(refund.refund).catch(() => null);
      } else if (completion && !completion.alreadyPaid) {
        await runBookingPaymentSuccessSideEffects(completion.booking).catch(() => null);
      }
    }
  } finally {
    paymentReconciliationRunning = false;
  }
}

async function reconcileWalletTopups() {
  if (walletTopupReconciliationRunning) return;
  walletTopupReconciliationRunning = true;
  try {
    const recentCutoff = new Date(Date.now() - 24 * 60 * 60_000);
    const topups = await WalletTransaction.find({
      reason: 'TOPUP',
      status: 'PENDING',
      phonePeMerchantTransactionId: { $exists: true, $ne: null },
      createdAt: { $gte: recentCutoff },
    }).sort({ updatedAt: 1 }).limit(50);
    await Promise.allSettled(topups.map((topup) => completeWalletTopup({
      merchantTransactionId: topup.phonePeMerchantTransactionId,
      userId: topup.userId,
    })));
  } finally {
    walletTopupReconciliationRunning = false;
  }
}

async function reconcileOpenRefunds() {
  if (refundReconciliationRunning) return;
  refundReconciliationRunning = true;
  try {
    const retryBefore = new Date(Date.now() - 60_000);
    const refunds = await Refund.find({
      $or: [
        { status: REFUND_STATUS.PENDING },
        { status: REFUND_STATUS.FAILED, phonePeStatus: { $nin: ['FAILED', 'REFUND_FAILED'] } },
        { status: { $in: [REFUND_STATUS.REQUESTED, REFUND_STATUS.FAILED] }, attempts: { $lt: 5 } },
      ],
      updatedAt: { $lte: retryBefore },
    }).sort({ updatedAt: 1 }).limit(50);
    await Promise.allSettled(refunds.map((refund) => reconcileRefund(refund)));
  } finally {
    refundReconciliationRunning = false;
  }
}

async function initPaymentOperations() {
  if (!isPaymentsFeatureEnabled()) {
    console.warn('[PAYMENTS] Disabled by PAYMENTS_ENABLED=false; reconciliation jobs were not started.');
    return { started: false, reason: 'PAYMENTS_DISABLED' };
  }
  if (jobsStarted) return;
  jobsStarted = true;
  await assertMongoTransactionSupport();
  await migratePaymentIndexes();
  await reconcileGatewayPayments();
  await reconcileWalletTopups();
  await releaseExpiredPaymentHolds();
  await reconcileOpenRefunds();
  setInterval(async () => {
    try {
      await reconcileGatewayPayments();
      await reconcileWalletTopups();
      await releaseExpiredPaymentHolds();
    } catch (error) {
      console.error('[PAYMENTS] Reconciliation/hold cleanup failed:', error.message);
    }
  }, 60_000);
  setInterval(() => reconcileOpenRefunds().catch((error) => {
    console.error('[PAYMENTS] Refund reconciliation failed:', error.message);
  }), 2 * 60_000);
  return { started: true };
}

module.exports = {
  migratePaymentIndexes,
  releaseExpiredPaymentHolds,
  reconcileOpenRefunds,
  reconcileGatewayPayments,
  reconcileWalletTopups,
  initPaymentOperations,
  isExpectedStringPartialUniqueIndex,
};
