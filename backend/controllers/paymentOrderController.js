const Booking = require('../models/Booking');
const Transaction = require('../models/Transaction');
const Offer = require('../models/Offer');
const { completeBookingAfterGatewayPayment } = require('../utils/completeBookingPayment');
const {
  createPhonePeTransactionId,
  initiatePhonePePayment,
} = require('../utils/phonePeClient');
const { verifyPhonePePaymentMatchesBooking } = require('../utils/paymentVerification');
const { runMongoTransaction, withSessionOptions } = require('../utils/mongoTransaction');
const {
  notifyRefundOutcome,
  notifyRefundStarted,
  requestBookingRefund,
  REFUND_SOURCE,
  REFUND_STATUS,
} = require('../utils/refundService');
const { runBookingPaymentSuccessSideEffects } = require('../utils/bookingPaymentSuccessSideEffects');
const { resolveBookingTripAvailability } = require('../utils/bookingTripAvailability');
const {
  refundCapturedPaymentForCancelledTrip,
} = require('../utils/tripCancellationRefunds');

const createOrder = async (req, res) => {
  try {
    const { bookingId, amount, userId } = req.body;
    if (!bookingId || !amount || !userId) {
      return res.status(400).json({ success: false, message: 'bookingId, amount, and userId are required.' });
    }

    const booking = await Booking.findById(bookingId).populate('customerId', 'phone');
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found.' });
    const requesterId = String(req.user._id);
    const requestedUserId = String(userId);
    const bookingUserId = String(booking.customerId?._id || booking.customerId);
    if (req.userType !== 'admin' && requestedUserId !== requesterId) {
      return res.status(403).json({ success: false, message: 'Unauthorized user context.' });
    }
    if (requestedUserId !== bookingUserId) {
      return res.status(403).json({ success: false, message: 'Booking does not belong to provided user.' });
    }
    if (booking.entitlementVersion === 2) {
      return res.status(409).json({ success: false, code: 'VERSIONED_PAYMENT_REQUIRED',
        message: 'Resume the original ride-plan payment order rather than creating another booking payment.' });
    }
    if (booking.paymentStatus === 'Completed') {
      return res.status(400).json({ success: false, message: 'Booking is already paid.' });
    }
    const tripAvailability = await resolveBookingTripAvailability(booking);
    if (!tripAvailability.available) {
      return res.status(409).json({
        success: false,
        message: 'This trip is no longer available. Payment cannot be started.',
      });
    }
    if (
      booking.bookingStatus === 'Cancelled' ||
      booking.paymentStatus === 'Failed' ||
      (booking.lockedUntil && booking.lockedUntil <= new Date())
    ) {
      return res.status(409).json({ success: false, message: 'This booking payment hold has expired. Please create a new booking.' });
    }

    const normalizedAmount = Number(amount);
    if (!Number.isFinite(normalizedAmount) || normalizedAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid amount.' });
    }
    if (normalizedAmount !== Number(booking.totalAmount)) {
      return res.status(400).json({ success: false, message: 'Amount mismatch for booking.' });
    }

    const existingTransaction = booking.phonePeMerchantTransactionId
      ? await Transaction.findOne({
        bookingId: booking._id,
        phonePeMerchantTransactionId: booking.phonePeMerchantTransactionId,
        status: 'pending',
      })
      : null;
    if (existingTransaction && booking.phonePePaymentUrl) {
      return res.status(200).json({
        success: true,
        message: 'Existing payment order returned.',
        data: {
          merchantTransactionId: existingTransaction.phonePeMerchantTransactionId,
          transaction: existingTransaction,
          amount: Math.round(Number(booking.totalAmount) * 100),
          currency: existingTransaction.currency || 'INR',
          paymentUrl: booking.phonePePaymentUrl,
        },
      });
    }

    const merchantTransactionId = createPhonePeTransactionId('QSB');
    let transaction;
    await runMongoTransaction(async (session) => {
      const created = await Transaction.create([{
        userId: booking.customerId?._id || booking.customerId,
        bookingId: booking._id,
        amount: normalizedAmount,
        phonePeMerchantTransactionId: merchantTransactionId,
        status: 'pending',
        currency: 'INR',
      }], withSessionOptions(session));
      transaction = created[0];
      booking.phonePeMerchantTransactionId = merchantTransactionId;
      booking.paymentMethod = 'PHONEPE';
      booking.paymentStatus = 'Pending';
      await booking.save(withSessionOptions(session));
    });

    let payment;
    try {
      payment = await initiatePhonePePayment({
        merchantTransactionId,
        merchantUserId: bookingUserId,
        amountPaise: Math.round(normalizedAmount * 100),
        mobileNumber: booking.customerId?.phone,
      });
    } catch (paymentError) {
      await Promise.all([
        Transaction.findByIdAndUpdate(transaction._id, {
          status: 'failed',
          errorDescription: paymentError.message,
        }),
        Booking.findByIdAndUpdate(booking._id, {
          paymentStatus: 'Failed',
          bookingStatus: 'Cancelled',
          lockedUntil: null,
        }),
      ]);
      throw paymentError;
    }
    booking.phonePePaymentUrl = payment.paymentUrl;
    await booking.save();

    return res.status(201).json({
      success: true,
      message: 'Payment order created successfully.',
      data: {
        merchantTransactionId,
        transaction,
        amount: Math.round(normalizedAmount * 100),
        currency: 'INR',
        paymentUrl: payment.paymentUrl,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to create payment order.', error: error.message });
  }
};

const verifyPayment = async (req, res) => {
  const { merchantTransactionId, bookingId, transactionId } = req.body;
  try {
    if (!merchantTransactionId || !bookingId || !transactionId) {
      return res.status(400).json({ success: false, message: 'merchantTransactionId, bookingId, and transactionId are required.' });
    }
    const transaction = await Transaction.findOne({
      _id: transactionId,
      bookingId,
      phonePeMerchantTransactionId: merchantTransactionId,
    });
    if (!transaction) return res.status(404).json({ success: false, message: 'Transaction not found.' });
    if (String(transaction.userId) !== String(req.user._id)) {
      return res.status(403).json({ success: false, message: 'You are not authorized to verify this transaction.' });
    }
    const booking = await Booking.findById(bookingId);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found.' });
    if (
      transaction.status === 'success' &&
      booking.paymentStatus === 'Completed' &&
      booking.bookingStatus !== 'Cancelled'
    ) {
      return res.status(200).json({ success: true, message: 'Transaction already verified.', data: booking });
    }

    const verification = await verifyPhonePePaymentMatchesBooking({
      merchantTransactionId,
      bookingTotalRupees: booking.totalAmount,
    });
    if (!verification.ok) {
      if (!verification.pending) {
        transaction.status = 'failed';
        transaction.phonePeResponseCode = verification.status?.code;
        transaction.errorDescription = verification.reason;
        await transaction.save();
        if (booking.bookingStatus === 'Pending' && booking.paymentStatus !== 'Completed') {
          booking.paymentStatus = 'Failed';
          booking.bookingStatus = 'Cancelled';
          booking.lockedUntil = null;
          await booking.save();
        }
      }
      return res.status(verification.pending ? 409 : 400).json({
        success: false,
        pending: Boolean(verification.pending),
        message: verification.reason,
      });
    }

    let completion;
    await runMongoTransaction(async (session) => {
      completion = await completeBookingAfterGatewayPayment(
        bookingId,
        verification.providerTransactionId || merchantTransactionId,
        {
          ...(session ? { session } : {}),
          phonePeMerchantTransactionId: merchantTransactionId,
          phonePeResponseCode: verification.responseCode,
          transactionId,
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
      const refund = await refundCapturedPaymentForCancelledTrip({
        bookingId,
      });
      return res.status(409).json({
        success: false,
        message: refund.refundInitiated
          ? 'Payment was captured after the trip became unavailable. An automatic refund has been initiated.'
          : 'Payment was captured after the trip became unavailable, but the automatic refund could not be started. Please contact QuickShuttle support.',
        data: {
          bookingId,
          bookingStatus: 'Cancelled',
          paymentStatus: 'Completed',
          refundStatus: refund.status,
          refundId: refund.refundId,
        },
      });
    }
    if (completion?.seatConflict) {
      const refund = await requestBookingRefund({
        bookingId,
        seatNumbers: booking.seatNumbers.map((seat) => seat.seatNumber),
        source: REFUND_SOURCE.SEAT_CONFLICT,
        reason: `Automatic refund after paid seat conflict: ${completion.conflictSeats.join(', ')}`,
        allowAlreadyCancelled: true,
      });
      await notifyRefundStarted(
        refund.refund,
        `Your booking for PNR ${booking.pnrNumber} could not be confirmed because the seats became unavailable. A refund of Rs ${refund.refundAmount} has been initiated.`,
      ).catch(() => null);
      await notifyRefundOutcome(refund.refund).catch(() => null);
      return res.status(409).json({
        success: false,
        message: refund.refund?.status === REFUND_STATUS.FAILED
          ? 'Payment was completed, but the seats became unavailable and the automatic refund could not be completed. Please contact QuickShuttle support.'
          : 'Payment was completed, but the seats became unavailable. An automatic refund has been initiated.',
        data: {
          bookingId,
          conflictSeats: completion.conflictSeats,
          refundId: refund.refund?._id,
          refundStatus: refund.refund?.status,
          refundAmount: refund.refundAmount,
        },
      });
    }
    if (completion?.refundProtected) {
      return res.status(409).json({
        success: false,
        message: 'This payment is linked to a cancelled booking and its refund workflow.',
        data: {
          bookingId,
          bookingStatus: completion.booking.bookingStatus,
          refundStatus: completion.booking.refundStatus,
        },
      });
    }
    if (completion && !completion.alreadyPaid) {
      await runBookingPaymentSuccessSideEffects(completion.booking).catch(() => null);
    }

    return res.status(200).json({
      success: true,
      message: 'Payment verified and booking confirmed.',
      data: {
        pnrNumber: completion.booking.pnrNumber,
        bookingId: completion.booking._id,
        paymentStatus: completion.booking.paymentStatus,
        bookingStatus: completion.booking.bookingStatus,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to verify payment.', error: error.message });
  }
};

module.exports = { createOrder, verifyPayment };
