const crypto = require('crypto');
const Booking = require('../models/Booking');
const Transaction = require('../models/Transaction');
const Refund = require('../models/Refund');
const WalletTransaction = require('../models/WalletTransaction');
const WebhookEvent = require('../models/WebhookEvent');
const Offer = require('../models/Offer');
const {
  getPhonePeConfig,
  verifyPhonePeCallback,
} = require('../utils/phonePeClient');
const { verifyPhonePePaymentMatchesBooking } = require('../utils/paymentVerification');
const { completeBookingAfterGatewayPayment } = require('../utils/completeBookingPayment');
const { completeWalletTopup } = require('../utils/walletTopupHelpers');
const {
  notifyRefundOutcome,
  notifyRefundStarted,
  requestBookingRefund,
  reconcileRefund,
  REFUND_SOURCE,
} = require('../utils/refundService');
const { runMongoTransaction, withSessionOptions } = require('../utils/mongoTransaction');
const { runBookingPaymentSuccessSideEffects } = require('../utils/bookingPaymentSuccessSideEffects');
const { refundCapturedPaymentForCancelledTrip } = require('../utils/tripCancellationRefunds');

const parseBody = (body) => {
  if (!Buffer.isBuffer(body)) return body || {};
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    return {};
  }
};

const reserveWebhookEvent = async ({ eventId, eventType, entityId }) => {
  try {
    return await WebhookEvent.create({ eventId, eventType, entityId });
  } catch (error) {
    if (error?.code !== 11000) throw error;
    return WebhookEvent.findOneAndUpdate(
      {
        eventId,
        $or: [
          { status: 'FAILED' },
          { status: 'RECEIVED', updatedAt: { $lt: new Date(Date.now() - 5 * 60_000) } },
        ],
      },
      { $set: { status: 'RECEIVED', lastError: null }, $inc: { attempts: 1 } },
      { returnDocument: 'after' },
    );
  }
};

const paymentWebhook = async (req, res) => {
  let webhookEvent = null;
  try {
    const body = parseBody(req.body);
    const authorization = req.headers.authorization;
    const callback = verifyPhonePeCallback({ body, authorization });
    if (!callback.valid) {
      return res.status(400).json({ success: false, message: 'Invalid PhonePe callback authorization.' });
    }

    const merchantRefundId = String(callback.payload?.merchantRefundId || '').trim();
    const merchantTransactionId = String(
      callback.payload?.merchantOrderId || callback.payload?.originalMerchantOrderId || '',
    ).trim();
    const callbackEntityId = merchantRefundId || merchantTransactionId;
    if (!callbackEntityId) {
      return res.status(400).json({ success: false, message: 'PhonePe order id is missing.' });
    }

    const responseBody = JSON.stringify(body);
    const eventId = `phonepe_${crypto.createHash('sha256').update(responseBody).digest('hex')}`;
    webhookEvent = await reserveWebhookEvent({
      eventId,
      eventType: String(callback.type || 'PHONEPE_CALLBACK'),
      entityId: callbackEntityId,
    });
    if (!webhookEvent) {
      return res.status(200).json({ success: true, message: 'Duplicate callback ignored.' });
    }

    if (merchantRefundId.startsWith('QSRF')) {
      const operation = await require('../ridePlans/models').RefundOperation.findOne({ providerRefundId: merchantRefundId });
      if (operation) await require('../ridePlans/services/refunds').reconcileRefund(operation._id);
      webhookEvent.status = 'PROCESSED'; webhookEvent.processedAt = new Date(); await webhookEvent.save();
      return res.status(200).json({ success: true, message: operation ? 'Ride-plan refund callback processed.' : 'No matching refund operation.' });
    }
    if (merchantTransactionId.startsWith('QSRP') && !merchantRefundId) {
      try { await require('../ridePlans/services/purchases').settleVerifiedOrder(merchantTransactionId); }
      catch (error) { if (error.code !== 'PAYMENT_PENDING') throw error; }
      webhookEvent.status = 'PROCESSED'; webhookEvent.processedAt = new Date(); await webhookEvent.save();
      return res.status(200).json({ success: true, message: 'Ride-plan payment callback reconciled.' });
    }

    const refund = merchantRefundId
      ? await Refund.findOne({ $or: [
        { phonePeRefundTransactionId: merchantRefundId },
        { phonePeAttemptIds: merchantRefundId },
      ] })
      : null;
    if (merchantRefundId) {
      if (refund) await reconcileRefund(refund, { refundTransactionId: merchantRefundId });
      webhookEvent.status = 'PROCESSED';
      webhookEvent.processedAt = new Date();
      await webhookEvent.save();
      return res.status(200).json({
        success: true,
        message: refund ? 'Refund callback processed.' : 'No matching refund record.',
      });
    }

    const walletTopup = await WalletTransaction.findOne({
      phonePeMerchantTransactionId: merchantTransactionId,
      reason: 'TOPUP',
    });
    if (walletTopup) {
      await completeWalletTopup({ merchantTransactionId });
      webhookEvent.status = 'PROCESSED';
      webhookEvent.processedAt = new Date();
      await webhookEvent.save();
      return res.status(200).json({ success: true, message: 'Wallet callback processed.' });
    }

    const booking = await Booking.findOne({ phonePeMerchantTransactionId: merchantTransactionId });
    if (!booking) {
      webhookEvent.status = 'PROCESSED';
      webhookEvent.processedAt = new Date();
      await webhookEvent.save();
      return res.status(200).json({ success: true, message: 'No matching payment record.' });
    }

    const transaction = await Transaction.findOne({
      bookingId: booking._id,
      phonePeMerchantTransactionId: merchantTransactionId,
    });
    const verification = await verifyPhonePePaymentMatchesBooking({
      merchantTransactionId,
      bookingTotalRupees: booking.totalAmount,
    });
    if (!verification.ok) {
      if (!verification.pending) {
        const updates = [
          Booking.findOneAndUpdate(
            { _id: booking._id, bookingStatus: 'Pending' },
            { paymentStatus: 'Failed', bookingStatus: 'Cancelled', lockedUntil: null },
          ),
        ];
        if (transaction?._id) {
          updates.push(Transaction.findByIdAndUpdate(transaction._id, {
            status: 'failed',
            phonePeResponseCode: verification.status?.code,
            errorDescription: verification.reason,
          }));
        }
        await Promise.all(updates);
      }
    } else {
      let completion;
      await runMongoTransaction(async (session) => {
        completion = await completeBookingAfterGatewayPayment(
          booking._id,
          verification.providerTransactionId || merchantTransactionId,
          {
            ...(session ? { session } : {}),
            phonePeMerchantTransactionId: merchantTransactionId,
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
          reason: `Automatic refund after callback seat conflict: ${completion.conflictSeats.join(', ')}`,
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

    webhookEvent.status = 'PROCESSED';
    webhookEvent.processedAt = new Date();
    await webhookEvent.save();
    return res.status(200).json({ success: true, message: 'PhonePe callback processed.' });
  } catch (error) {
    if (webhookEvent?._id) {
      await WebhookEvent.findByIdAndUpdate(webhookEvent._id, {
        status: 'FAILED',
        lastError: error.message,
      }).catch(() => null);
    }
    return res.status(500).json({ success: false, message: 'Callback processing failed.', error: error.message });
  }
};

const paymentRedirect = (req, res) => {
  const merchantTransactionId = String(
    req.query.merchantTransactionId || req.body?.merchantTransactionId || '',
  ).trim();
  const appReturnUrl = getPhonePeConfig().appReturnUrl;
  const separator = appReturnUrl.includes('?') ? '&' : '?';
  return res.redirect(
    302,
    `${appReturnUrl}${separator}merchantTransactionId=${encodeURIComponent(merchantTransactionId)}`,
  );
};

module.exports = { paymentRedirect, paymentWebhook };
