const crypto = require('crypto');
const Booking = require('../models/Booking');
const Transaction = require('../models/Transaction');
const Refund = require('../models/Refund');
const Passenger = require('../models/Passenger');
const WalletTransaction = require('../models/WalletTransaction');
const Schedule = require('../models/Schedule');
const { isWalletFeatureEnabled } = require('../constants/featureFlags');
const { REFUND_STATUS, REFUND_SOURCE, PAYMENT_METHOD } = require('../constants/paymentConstants');
const {
  getPhonePeRefundStatus,
  initiatePhonePeRefund,
} = require('./phonePeClient');
const { runMongoTransaction, withSession, withSessionOptions } = require('./mongoTransaction');
const {
  createPassengerNotification,
  NOTIFICATION_TYPES,
} = require('./passengerNotificationHelper');

const roundMoney = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const normalizeSeats = (seats) => [...new Set(
  (seats || []).map((seat) => String(seat).trim()).filter(Boolean),
)].sort();
const makeOperationKey = ({ bookingId, seats, transactionId }) =>
  crypto
    .createHash('sha256')
    .update(`${bookingId}|${transactionId ? `${transactionId}|` : ''}${normalizeSeats(seats).join(',')}`)
    .digest('hex');
const makeReceipt = (operationKey, attempt = 1) =>
  `qsrf_${operationKey.slice(0, 28)}_${attempt}`.slice(0, 40);
const makeRefundTransactionId = (operationKey, attempt = 1) =>
  `QSR${operationKey.slice(0, 30)}${attempt}`.slice(0, 38);

const getRefundState = (gatewayStatus) => {
  const status = String(gatewayStatus || '').trim().toUpperCase();
  if (['COMPLETED', 'PAYMENT_SUCCESS', 'REFUND_SUCCESS', 'PROCESSED'].includes(status)) {
    return REFUND_STATUS.PROCESSED;
  }
  if (
    [
      'FAILED',
      'PAYMENT_ERROR',
      'PAYMENT_DECLINED',
      'REFUND_FAILED',
      'TRANSACTION_NOT_FOUND',
    ].includes(status)
  ) {
    return REFUND_STATUS.FAILED;
  }
  return REFUND_STATUS.PENDING;
};

async function notifyRefundStarted(refundRecord, message) {
  if (!refundRecord?._id) return;
  const claimedAt = new Date();
  const claimedRefund = await Refund.findOneAndUpdate(
    { _id: refundRecord._id, requestNotifiedAt: null },
    { $set: { requestNotifiedAt: claimedAt } },
    { returnDocument: 'after' },
  );
  if (!claimedRefund) return;

  try {
    const booking = await Booking.findById(claimedRefund.bookingId)
      .select('customerId pnrNumber scheduleId bookingStatus paymentStatus')
      .lean();
    if (!booking?.customerId) throw new Error('Passenger not found for refund notification.');
    await createPassengerNotification({
      passengerId: booking.customerId,
      type: NOTIFICATION_TYPES.BOOKING_FAILED,
      title: 'Refund Initiated',
      message: message || `Your booking for PNR ${booking.pnrNumber} was cancelled. A refund of Rs ${claimedRefund.amount} has been initiated.`,
      data: {
        bookingId: String(booking._id),
        scheduleId: String(booking.scheduleId),
        pnr: booking.pnrNumber || '',
        pnrNumber: booking.pnrNumber || '',
        bookingStatus: booking.bookingStatus,
        paymentStatus: booking.paymentStatus,
        refundStatus: claimedRefund.status,
        refundAmount: claimedRefund.amount,
        refundId: String(claimedRefund._id),
        action: 'TRACK_REFUND',
      },
    });
  } catch (error) {
    await Refund.updateOne(
      { _id: claimedRefund._id, requestNotifiedAt: claimedAt },
      { $set: { requestNotifiedAt: null } },
    );
    throw error;
  }
}

async function notifyRefundOutcome(refundRecord) {
  const status = String(refundRecord?.status || '').toUpperCase();
  if (![REFUND_STATUS.PROCESSED, REFUND_STATUS.FAILED].includes(status)) return;
  const notifiedField = status === REFUND_STATUS.PROCESSED
    ? 'completionNotifiedAt'
    : 'failureNotifiedAt';
  const claimedAt = new Date();
  const claimedRefund = await Refund.findOneAndUpdate(
    { _id: refundRecord._id, status, [notifiedField]: null },
    { $set: { [notifiedField]: claimedAt } },
    { returnDocument: 'after' },
  );
  if (!claimedRefund) return;

  try {
    const booking = await Booking.findById(claimedRefund.bookingId)
      .select('customerId pnrNumber scheduleId bookingStatus paymentStatus')
      .lean();
    if (!booking?.customerId) throw new Error('Passenger not found for refund notification.');
    const processed = status === REFUND_STATUS.PROCESSED;
    await createPassengerNotification({
      passengerId: booking.customerId,
      type: processed
        ? NOTIFICATION_TYPES.REFUND_PROCESSED
        : NOTIFICATION_TYPES.REFUND_FAILED,
      title: processed ? 'Refund Successful' : 'Refund Needs Attention',
      message: processed
        ? `Your refund of Rs ${claimedRefund.amount} for PNR ${booking.pnrNumber} has been processed.`
        : `Your refund for PNR ${booking.pnrNumber} could not be completed automatically. Please contact support.`,
      data: {
        bookingId: String(booking._id),
        scheduleId: String(booking.scheduleId),
        pnr: booking.pnrNumber || '',
        pnrNumber: booking.pnrNumber || '',
        bookingStatus: booking.bookingStatus,
        paymentStatus: booking.paymentStatus,
        refundStatus: status,
        refundAmount: claimedRefund.amount,
        action: 'TRACK_REFUND',
      },
    });
  } catch (error) {
    await Refund.updateOne(
      { _id: claimedRefund._id, [notifiedField]: claimedAt },
      { $set: { [notifiedField]: null } },
    );
    throw error;
  }
}

async function applyCancellationState(refundId, refundState, session) {
  const refund = await withSession(Refund.findById(refundId), session);
  if (!refund) throw new Error('Refund record not found.');
  const booking = await withSession(Booking.findById(refund.bookingId), session);
  if (!booking) throw new Error('Booking not found.');

  const seats = normalizeSeats(refund.cancelledSeats);
  const cancelledDirection = refund.cancelledDirection;
  if (cancelledDirection) {
    booking.cancelledDirections = [...new Set([...(booking.cancelledDirections || []), cancelledDirection])];
  }
  const cancelSeats = !cancelledDirection || ['OUTBOUND', 'RETURN'].every((direction) =>
    booking.cancelledDirections.includes(direction));
  if (cancelSeats) booking.seatNumbers.forEach((seat) => {
    if (seats.includes(String(seat.seatNumber))) seat.status = 'Cancelled';
  });
  const allCancelled = booking.seatNumbers.every((seat) => seat.status === 'Cancelled');
  if (allCancelled) {
    booking.bookingStatus = 'Cancelled';
    booking.ticketStatus = 'Expired';
    booking.lockedUntil = null;
  }
  booking.refundStatus = refundState;
  booking.tripCancelRefundPending = false;
  booking.tripCancelRefundDueAt = null;

  const settledOrPending = await withSession(
    Refund.find({
      bookingId: booking._id,
      status: { $in: [REFUND_STATUS.REQUESTED, REFUND_STATUS.PENDING, REFUND_STATUS.PROCESSED] },
    }).select('amount status'),
    session,
  );
  const totalRefundAmount = roundMoney(
    settledOrPending.reduce((sum, item) => sum + Number(item.amount || 0), 0),
  );
  booking.refundAmount = totalRefundAmount;
  const paidAmount = Number(booking.amountPaid || booking.totalAmount || 0);
  if (
    refundState === REFUND_STATUS.PROCESSED &&
    allCancelled &&
    roundMoney(settledOrPending.filter((item) => item.status === REFUND_STATUS.PROCESSED)
      .reduce((sum, item) => sum + Number(item.amount || 0), 0)) >= roundMoney(paidAmount)
  ) {
    booking.paymentStatus = 'Refunded';
  }
  await booking.save(withSessionOptions(session));

  if (cancelledDirection && booking.planType === 'RETURN') {
    const { completeReturnBoarding } = require('./ticketBoarding');
    await completeReturnBoarding(booking, session);
  }

  if (seats.length) {
    const scheduleIds = cancelledDirection
      ? [cancelledDirection === 'RETURN' ? booking.returnScheduleId : booking.scheduleId].filter(Boolean)
      : [booking.scheduleId, booking.returnScheduleId].filter(Boolean);
    await Promise.all(scheduleIds.map((scheduleId) =>
      Schedule.findByIdAndUpdate(
        scheduleId,
        { $pull: { bookedSeats: { $in: seats } } },
        withSessionOptions(session),
      ),
    ));
  }

  const transaction = refund.transactionId
    ? await withSession(Transaction.findById(refund.transactionId), session)
    : null;
  if (transaction && refundState === REFUND_STATUS.PROCESSED) {
    const processedRefunds = await withSession(
      Refund.find({
        transactionId: transaction._id,
        status: REFUND_STATUS.PROCESSED,
      }).select('amount phonePeRefundTransactionId'),
      session,
    );
    const processedAmount = roundMoney(Math.max(
      processedRefunds.reduce((sum, item) => sum + Number(item.amount || 0), 0),
      Number(transaction.refundAmount || 0) + Number(refund.amount),
    ));
    transaction.refundAmount = processedAmount;
    transaction.refundId = refund.phonePeRefundTransactionId || transaction.refundId;
    transaction.status = processedAmount >= Number(transaction.amount)
      ? 'refunded'
      : 'partial_refund';
    transaction.errorDescription = refund.reason;
    await transaction.save(withSessionOptions(session));
    if (Number(booking.refundAmount) < processedAmount
      || (allCancelled && processedAmount >= roundMoney(paidAmount) && booking.paymentStatus !== 'Refunded')) {
      booking.refundAmount = Math.max(Number(booking.refundAmount), processedAmount);
      if (allCancelled && processedAmount >= roundMoney(paidAmount)) booking.paymentStatus = 'Refunded';
      await booking.save(withSessionOptions(session));
    }
  }
  return { booking, allCancelled };
}

async function applyPhonePeRefundUpdate(refundRecord, gatewayRefund) {
  const gatewayState = gatewayRefund?.state || gatewayRefund?.code;
  const nextStatus = getRefundState(gatewayState);
  await runMongoTransaction(async (session) => {
    const refund = await withSession(Refund.findById(refundRecord._id), session);
    if (!refund) throw new Error('Refund record not found.');
    if (refund.status === REFUND_STATUS.PROCESSED) return;
    if (nextStatus === REFUND_STATUS.PROCESSED && Number.isFinite(gatewayRefund?.amount)
      && gatewayRefund.amount !== Math.round(Number(refund.amount) * 100)) {
      throw new Error('PhonePe refund amount does not match the requested amount.');
    }
    refund.phonePeRefundProviderTransactionId =
      gatewayRefund?.providerTransactionId || refund.phonePeRefundProviderTransactionId;
    refund.phonePeStatus = gatewayState || refund.phonePeStatus;
    const willRetry = nextStatus === REFUND_STATUS.FAILED && refund.attempts < 5;
    refund.status = willRetry ? REFUND_STATUS.REQUESTED : nextStatus;
    refund.lastError = nextStatus === REFUND_STATUS.FAILED
      ? gatewayRefund?.message || 'PhonePe refund failed.'
      : null;
    if (nextStatus === REFUND_STATUS.PROCESSED) refund.processedAt = new Date();
    await refund.save(withSessionOptions(session));

    if (nextStatus === REFUND_STATUS.FAILED && willRetry) {
      await applyCancellationState(refund._id, REFUND_STATUS.PENDING, session);
    } else if (nextStatus === REFUND_STATUS.FAILED) {
      await applyCancellationState(refund._id, REFUND_STATUS.FAILED, session);
    } else {
      await applyCancellationState(refund._id, nextStatus, session);
    }
  });
  return Refund.findById(refundRecord._id);
}

async function processWalletRefund(refundRecord) {
  await runMongoTransaction(async (session) => {
    const refund = await withSession(Refund.findById(refundRecord._id), session);
    if (!refund || refund.status === REFUND_STATUS.PROCESSED) return;
    const passenger = await withSession(
      Passenger.findById(refund.passengerId).select('walletBalance'),
      session,
    );
    if (!passenger) throw new Error('Passenger not found for wallet refund.');
    const existingCredit = await withSession(
      WalletTransaction.findOne({ operationId: refund.operationKey }),
      session,
    );
    if (!existingCredit) {
      const balanceBefore = Number(passenger.walletBalance || 0);
      passenger.walletBalance = roundMoney(balanceBefore + refund.amount);
      await passenger.save(withSessionOptions(session));
      await WalletTransaction.create([{
        userId: refund.passengerId,
        amount: refund.amount,
        type: 'CREDIT',
        reason: 'REFUND',
        referenceId: String(refund.bookingId),
        operationId: refund.operationKey,
        balanceBefore,
        balanceAfter: passenger.walletBalance,
        status: 'SUCCESS',
      }], withSessionOptions(session));
    }
    refund.status = REFUND_STATUS.PROCESSED;
    refund.phonePeStatus = 'COMPLETED';
    refund.processedAt = refund.processedAt || new Date();
    refund.lastError = null;
    await refund.save(withSessionOptions(session));
    await applyCancellationState(refund._id, REFUND_STATUS.PROCESSED, session);
  });
  return Refund.findById(refundRecord._id);
}

async function initiateGatewayRefund(refundRecord, { allowRetry = true } = {}) {
  const token = crypto.randomUUID();
  const now = new Date();
  const refund = await Refund.findOneAndUpdate(
    {
      _id: refundRecord._id,
      status: { $ne: REFUND_STATUS.PROCESSED },
      $or: [{ processingUntil: null }, { processingUntil: { $lte: now } }],
    },
    { $set: { processingToken: token, processingUntil: new Date(now.getTime() + 5 * 60_000) } },
    { returnDocument: 'after' },
  );
  if (!refund) return Refund.findById(refundRecord._id);

  try {
    let previousFailed = false;
    if (refund.attempts > 0 && refund.phonePeRefundTransactionId) {
      let currentStatus;
      try {
        currentStatus = await getPhonePeRefundStatus(refund.phonePeRefundTransactionId);
      } catch (error) {
        if (!allowRetry) {
          await Refund.updateOne({ _id: refund._id }, { $set: { lastError: error.message } });
          return await Refund.findById(refund._id);
        }
      }
      if (currentStatus) {
        const state = getRefundState(currentStatus.state || currentStatus.code);
        if (state !== REFUND_STATUS.FAILED || !allowRetry) {
          return await applyPhonePeRefundUpdate(refund, currentStatus);
        }
        previousFailed = ['FAILED', 'REFUND_FAILED'].includes(currentStatus.state);
      }
    }
    if (!allowRetry) return refund;
    if (previousFailed) {
      if (!refund.phonePeAttemptIds.includes(refund.phonePeRefundTransactionId)) {
        refund.phonePeAttemptIds.push(refund.phonePeRefundTransactionId);
      }
      refund.phonePeRefundTransactionId = makeRefundTransactionId(refund.operationKey, refund.attempts + 1);
      refund.receipt = makeReceipt(refund.operationKey, refund.attempts + 1);
      refund.phonePeStatus = null;
    }
    refund.status = REFUND_STATUS.REQUESTED;
    refund.attempts += 1;
    refund.lastAttemptAt = new Date();
    refund.lastError = null;
    await refund.save();

    try {
      const gatewayRefund = await initiatePhonePeRefund({
        refundTransactionId: refund.phonePeRefundTransactionId,
        originalTransactionId: refund.phonePeOriginalTransactionId,
        amountPaise: Math.round(Number(refund.amount) * 100),
      });
      return await applyPhonePeRefundUpdate(refund, gatewayRefund);
    } catch (error) {
      const status = refund.attempts < 5 ? REFUND_STATUS.REQUESTED : REFUND_STATUS.FAILED;
      await Refund.findByIdAndUpdate(refund._id, { status, lastError: error.message || 'PhonePe refund request failed.' });
      await runMongoTransaction((session) => applyCancellationState(
        refund._id, status === REFUND_STATUS.REQUESTED ? REFUND_STATUS.PENDING : status, session,
      ));
      return await Refund.findById(refund._id);
    }
  } finally {
    await Refund.updateOne(
      { _id: refund._id, processingToken: token },
      { $set: { processingToken: null, processingUntil: null } },
    );
  }
}

async function cancelUnpaidBooking(bookingId, seats) {
  let result;
  await runMongoTransaction(async (session) => {
    const booking = await withSession(Booking.findById(bookingId), session);
    if (!booking) throw new Error('Booking not found.');
    const selected = normalizeSeats(seats);
    booking.seatNumbers.forEach((seat) => {
      if (selected.includes(String(seat.seatNumber))) seat.status = 'Cancelled';
    });
    if (booking.seatNumbers.every((seat) => seat.status === 'Cancelled')) {
      booking.bookingStatus = 'Cancelled';
      booking.ticketStatus = 'Expired';
      booking.lockedUntil = null;
    }
    await booking.save(withSessionOptions(session));
    const scheduleIds = [booking.scheduleId, booking.returnScheduleId].filter(Boolean);
    await Promise.all(scheduleIds.map((scheduleId) =>
      Schedule.findByIdAndUpdate(
        scheduleId,
        { $pull: { bookedSeats: { $in: selected } } },
        withSessionOptions(session),
      ),
    ));
    result = { booking, cancelledSeats: selected, refund: null, refundInitiated: false, refundAmount: 0 };
  });
  return result;
}

async function cancelBookingForTripCancellation(
  bookingId,
  seats,
  refundStatus = REFUND_STATUS.FAILED,
) {
  let result;
  await runMongoTransaction(async (session) => {
    const booking = await withSession(Booking.findById(bookingId), session);
    if (!booking) throw new Error('Booking not found.');
    const selected = normalizeSeats(seats);
    booking.seatNumbers.forEach((seat) => {
      if (selected.includes(String(seat.seatNumber))) seat.status = 'Cancelled';
    });
    if (booking.seatNumbers.every((seat) => seat.status === 'Cancelled')) {
      booking.bookingStatus = 'Cancelled';
      booking.ticketStatus = 'Expired';
      booking.lockedUntil = null;
    }
    if (booking.paymentStatus === 'Completed') booking.refundStatus = refundStatus;
    await booking.save(withSessionOptions(session));
    const scheduleIds = [booking.scheduleId, booking.returnScheduleId].filter(Boolean);
    await Promise.all(scheduleIds.map((scheduleId) =>
      Schedule.findByIdAndUpdate(
        scheduleId,
        { $pull: { bookedSeats: { $in: selected } } },
        withSessionOptions(session),
      ),
    ));
    result = booking;
  });
  return result;
}

async function requestBookingRefund({
  bookingId,
  transactionId = null,
  seatNumbers,
  source = REFUND_SOURCE.PASSENGER,
  reason,
  requestedBy = null,
  allowAlreadyCancelled = false,
  cancelledDirection = null,
  refundAmount = null,
  cancellationFee = 0,
}) {
  const booking = await Booking.findById(bookingId);
  if (!booking) throw new Error('Booking not found.');
  if (booking.entitlementVersion === 2) {
    require('../ridePlans/errors').fail('VERSIONED_REFUND_REQUIRED', 'Use the ride reservation cancellation and original-source refund operation.');
  }
  if (cancelledDirection && (source !== REFUND_SOURCE.TRIP_CANCELLATION ||
      booking.planType !== 'RETURN' || !['OUTBOUND', 'RETURN'].includes(cancelledDirection) ||
      !Number.isFinite(Number(refundAmount)) || Number(refundAmount) <= 0)) {
    throw new Error('A valid operator direction refund amount is required.');
  }
  const transaction = transactionId
    ? await Transaction.findById(transactionId)
    : await Transaction.findOne({
      bookingId: booking._id,
      status: { $in: ['success', 'partial_refund', 'refunded'] },
    }).sort({ createdAt: -1 });
  if (transactionId && (!transaction || String(transaction.bookingId) !== String(booking._id)
    || !['success', 'partial_refund', 'refunded'].includes(transaction.status))) {
    throw new Error('A successful original transaction for this booking is required.');
  }
  const allSeats = normalizeSeats(booking.seatNumbers.map((seat) => seat.seatNumber));
  const selectedSeats = normalizeSeats(seatNumbers?.length ? seatNumbers : allSeats);
  const invalidSeats = selectedSeats.filter((seat) => !allSeats.includes(seat));
  if (invalidSeats.length) throw new Error(`Seat(s) not found in this booking: ${invalidSeats.join(', ')}`);
  if (!allowAlreadyCancelled) {
    const cancelled = selectedSeats.filter((seatNumber) =>
      booking.seatNumbers.some((seat) =>
        String(seat.seatNumber) === seatNumber && seat.status === 'Cancelled'));
    if (cancelled.length) throw new Error(`Seat(s) already cancelled: ${cancelled.join(', ')}`);
  }
  if (!transactionId && booking.paymentStatus !== 'Completed' && booking.paymentStatus !== 'Refunded') {
    return cancelUnpaidBooking(booking._id, selectedSeats);
  }
  const walletEnabled = isWalletFeatureEnabled();
  const provider = walletEnabled ? PAYMENT_METHOD.WALLET : (
    transaction?.method === PAYMENT_METHOD.WALLET
      || (!transaction?.method && booking.paymentMethod === PAYMENT_METHOD.WALLET)
      ? PAYMENT_METHOD.WALLET : PAYMENT_METHOD.PHONEPE
  );
  const originalTransactionId = transaction?.phonePeMerchantTransactionId
    || (!transactionId ? booking.phonePeMerchantTransactionId : null);
  if (provider !== PAYMENT_METHOD.WALLET && !originalTransactionId) {
    throw new Error('Original PhonePe merchant order ID is missing. Refund cannot be sent to the original payment account.');
  }
  const paidAmount = roundMoney(transaction ? transaction.amount : booking.amountPaid || booking.totalAmount);
  if (!Number.isFinite(paidAmount) || paidAmount <= 0) throw new Error('Original payment amount is invalid.');
  const operationSeats = cancelledDirection ? [...selectedSeats, `direction:${cancelledDirection}`] : selectedSeats;
  let operationKey = makeOperationKey({ bookingId: booking._id, transactionId: transaction?._id, seats: operationSeats });
  const legacyKey = makeOperationKey({ bookingId: booking._id, seats: operationSeats });
  const paymentScope = transaction
    ? { $or: [{ transactionId: transaction._id }, { transactionId: null, phonePeOriginalTransactionId: originalTransactionId }] }
    : { bookingId: booking._id };
  let refund;
  let zeroRefundCancelled = false;
  const appliedFee = Number(cancellationFee) || 0;
  try {
    await runMongoTransaction(async (session) => {
      await Booking.updateOne({ _id: booking._id }, { $inc: { __v: 1 } }, withSessionOptions(session));
      refund = await withSession(Refund.findOne({
        bookingId: booking._id,
        ...paymentScope,
        operationKey: { $in: [operationKey, legacyKey] },
      }), session);
      if (transactionId && !cancelledDirection) {
        const openRefund = await withSession(Refund.findOne({
          bookingId: booking._id,
          ...paymentScope,
          status: { $in: [REFUND_STATUS.REQUESTED, REFUND_STATUS.PENDING] },
        }).sort({ createdAt: -1 }), session) || await withSession(Refund.findOne({
          bookingId: booking._id, ...paymentScope, status: REFUND_STATUS.FAILED,
        }).sort({ createdAt: -1 }), session);
        if (openRefund) refund = openRefund;
      }
      if (refund && transaction && !refund.transactionId) {
        refund.transactionId = transaction._id;
        await refund.save(withSessionOptions(session));
      }
      if (refund && (!transactionId || refund.status === REFUND_STATUS.PENDING)) return;
      const existing = await withSession(Refund.find({
        bookingId: booking._id,
        ...paymentScope,
        status: { $in: [REFUND_STATUS.REQUESTED, REFUND_STATUS.PENDING, REFUND_STATUS.PROCESSED] },
      }).select('amount status'), session);
      const processed = roundMoney(Math.max(transaction?.status === 'refunded' ? paidAmount : Number(transaction?.refundAmount || 0), existing
        .filter((item) => item.status === REFUND_STATUS.PROCESSED)
        .reduce((sum, item) => sum + Number(item.amount || 0), 0)));
      const reserved = roundMoney(existing
        .filter((item) => item.status !== REFUND_STATUS.PROCESSED && String(item._id) !== String(refund?._id))
        .reduce((sum, item) => sum + Number(item.amount || 0), 0));
      const remaining = roundMoney(paidAmount - processed - reserved);
      if (refund?.status === REFUND_STATUS.PROCESSED) {
        if (remaining <= 0) return;
        operationKey = makeOperationKey({ bookingId: booking._id, transactionId: transaction._id,
          seats: [...selectedSeats, `refunded:${processed}`] });
        refund = await withSession(Refund.findOne({ operationKey }), session);
      }
      if (refund) {
        if (Number(refund.amount) > remaining) throw new Error('Refund exceeds the remaining original payment amount. Check existing refunds first.');
        return;
      }
      const allRemaining = selectedSeats.length === booking.seatNumbers.filter((seat) => seat.status !== 'Cancelled').length;
      const rawAmount = roundMoney(Math.min(remaining, cancelledDirection ? Number(refundAmount)
        : transactionId || allRemaining ? remaining
          : (paidAmount * selectedSeats.length) / Math.max(1, allSeats.length)));
      const feeToDeduct = Math.min(rawAmount, appliedFee);
      const amount = roundMoney(Math.max(0, rawAmount - feeToDeduct));
      if (!Number.isFinite(amount) || amount <= 0) {
        if (rawAmount > 0 && feeToDeduct >= rawAmount) {
          zeroRefundCancelled = true;
          return;
        }
        throw new Error('No refundable amount remains for this transaction.');
      }
      [refund] = await Refund.create([{
        bookingId: booking._id,
        transactionId: transaction?._id || null,
        passengerId: booking.customerId,
        operationKey,
        provider,
        source,
        status: REFUND_STATUS.REQUESTED,
        amount,
        cancelledSeats: selectedSeats,
        cancelledDirection,
        reason: String(reason || 'Booking cancellation refund').trim(),
        phonePeOriginalTransactionId: originalTransactionId || null,
        phonePeRefundTransactionId: provider === PAYMENT_METHOD.PHONEPE ? makeRefundTransactionId(operationKey) : null,
        receipt: makeReceipt(operationKey),
        requestedBy,
      }], withSessionOptions(session));
    });
  } catch (error) {
    if (error?.code !== 11000) throw error;
    refund = await Refund.findOne({ operationKey });
    if (!refund) throw error;
  }
  if (zeroRefundCancelled) {
    const cancelledBooking = await cancelUnpaidBooking(booking._id, selectedSeats);
    return {
      booking: cancelledBooking,
      cancelledSeats: selectedSeats,
      refund: null,
      refundInitiated: false,
      refundAmount: 0,
      cancellationFee: appliedFee,
    };
  }
  const processedRefund = refund.status === REFUND_STATUS.PROCESSED ? refund
    : refund.provider === PAYMENT_METHOD.WALLET ? await processWalletRefund(refund)
      : await initiateGatewayRefund(refund);
  return {
    booking: await Booking.findById(booking._id),
    cancelledSeats: processedRefund.cancelledSeats,
    refund: processedRefund,
    refundInitiated: true,
    refundAmount: processedRefund.amount,
    cancellationFee: appliedFee,
  };
}

async function reconcileRefund(refundRecord, { refundTransactionId = null } = {}) {
  try {
    let result;
    if (refundTransactionId && refundTransactionId !== refundRecord.phonePeRefundTransactionId) {
      const status = await getPhonePeRefundStatus(refundTransactionId);
      result = getRefundState(status.state || status.code) === REFUND_STATUS.PROCESSED
        ? await applyPhonePeRefundUpdate(refundRecord, status) : refundRecord;
    } else {
      result = refundRecord.provider === PAYMENT_METHOD.WALLET
        ? await processWalletRefund(refundRecord)
        : await initiateGatewayRefund(refundRecord, { allowRetry: refundRecord.attempts < 5 });
    }
    await notifyRefundOutcome(result).catch(() => null);
    return result;
  } catch (error) {
    await notifyRefundOutcome(await Refund.findById(refundRecord._id)).catch(() => null);
    throw error;
  }
}

module.exports = {
  requestBookingRefund,
  cancelBookingForTripCancellation,
  notifyRefundOutcome,
  notifyRefundStarted,
  reconcileRefund,
  REFUND_SOURCE,
  REFUND_STATUS,
};
