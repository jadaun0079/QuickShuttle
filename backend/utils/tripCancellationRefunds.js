const Booking = require('../models/Booking');
const JourneyInstance = require('../models/JourneyInstance');
const Schedule = require('../models/Schedule');
const {
  cancelBookingForTripCancellation,
  notifyRefundOutcome,
  requestBookingRefund,
  REFUND_SOURCE,
  REFUND_STATUS,
} = require('./refundService');
const {
  createPassengerNotification,
  NOTIFICATION_TYPES,
} = require('./passengerNotificationHelper');
const { sendTripStatusAlert } = require('./emailService');
const { resolveDirectionRefundAmount } = require('./directionRefund');
const { buildJourneyEntitlementScope } = require('./bookingEntitlementScope');
const { bookingJourneyDirection, canUseBookingJourney } = require('./bookingJourneyEligibility');

/** Wait 6 hours before auto-refunding to wallet if trip is not restarted (disclosed policy states under 24 hours). */
const TRIP_CANCEL_REFUND_DELAY_MS = 6 * 60 * 60 * 1000;

const getPassengerId = (booking) => booking?.customerId?._id || booking?.customerId;

const isPaidBooking = (booking) =>
  booking?.paymentStatus === 'Completed' || booking?.paymentStatus === 'Refunded';

async function resolveTripScope(scheduleOrInstanceId) {
  const journeyInstance = await JourneyInstance.findById(scheduleOrInstanceId)
    .select('scheduleId status plannedDepartureTime')
    .lean();
  const masterSchedule = await Schedule.findById(journeyInstance?.scheduleId || scheduleOrInstanceId)
    .select('isRecurring status updatedAt').lean();
  const tripScope =
    journeyInstance && masterSchedule?.isRecurring
      ? {
          $and: [
            { planType: { $ne: 'MONTHLY' } },
            {
              $or: [
                {
                  scheduleId: journeyInstance.scheduleId,
                  journeyInstanceId: journeyInstance._id,
                },
                {
                  returnScheduleId: journeyInstance.scheduleId,
                  returnJourneyInstanceId: journeyInstance._id,
                },
              ],
            },
          ],
        }
      : {
          $or: [
            { scheduleId: journeyInstance?.scheduleId || scheduleOrInstanceId },
            { returnScheduleId: journeyInstance?.scheduleId || scheduleOrInstanceId },
          ],
        };
  return { journeyInstance, masterSchedule, tripScope };
}

async function notifyMonthlyOccurrenceCancelled({ scheduleId, journeyInstance: instance, masterSchedule }, reason) {
  const scope = instance ? buildJourneyEntitlementScope({ scheduleId,
    journeyInstanceId: instance._id, entitlementDate: instance.plannedDepartureTime }) : {
    $or: [{ scheduleId, cancelledDirections: { $ne: 'OUTBOUND' } },
      { returnScheduleId: scheduleId, cancelledDirections: { $ne: 'RETURN' } }],
    validUntil: { $gte: new Date() },
  };
  const bookings = await Booking.find({
    ...scope,
    planType: 'MONTHLY', paymentStatus: 'Completed', bookingStatus: { $in: ['Confirmed', 'Boarded'] },
  }).populate('customerId', 'email').lean();
  await Promise.allSettled(bookings.filter((booking) =>
    instance ? canUseBookingJourney(booking, scheduleId, instance.plannedDepartureTime)
      : (booking.seatNumbers || []).some((seat) => seat.status !== 'Cancelled')).map(async (booking) => {
    const direction = bookingJourneyDirection(booking, scheduleId);
    if (!direction || (booking.cancelledDirections || []).includes(direction) ||
      ![direction, 'BOTH'].includes(booking.commuteDirection || 'OUTBOUND')) return;
    const message = `Your ${direction.toLowerCase()} trip for PNR ${booking.pnrNumber} was cancelled by the operator. Your monthly pass remains valid for other available journeys. ${reason}`;
    const notification = await createPassengerNotification({
      passengerId: getPassengerId(booking), type: NOTIFICATION_TYPES.BOOKING_CANCELLED,
      dedupeKey: `monthly-trip-cancel:${booking._id}:${instance?._id || `${scheduleId}:${masterSchedule?.updatedAt || ''}`}`,
      title: 'Trip Cancelled', message,
      data: { bookingId: String(booking._id), scheduleId: String(instance?._id || scheduleId),
        masterScheduleId: String(scheduleId), direction, pnrNumber: booking.pnrNumber,
        bookingStatus: booking.bookingStatus, action: 'VIEW_BOOKING' },
    });
    if (notification) await sendTripStatusAlert(booking.customerId?.email, {
      pnrNumber: booking.pnrNumber, status: 'Cancelled', extraInfo: message,
    });
  }));
}

async function isTripStillCancelled(booking) {
  const instanceIds = [booking?.journeyInstanceId, booking?.returnJourneyInstanceId]
    .filter(Boolean);
  if (instanceIds.length) {
    const instances = await JourneyInstance.find({ _id: { $in: instanceIds } })
      .select('status')
      .lean();
    if (instances.some((instance) => instance.status === 'CANCELLED')) return true;
  }
  const scheduleIds = [booking?.scheduleId, booking?.returnScheduleId].filter(Boolean);
  const schedules = await Schedule.find({ _id: { $in: scheduleIds } })
    .select('status')
    .lean();
  return schedules.some((schedule) => schedule.status === 'CANCELLED');
}

async function notifyCancelledPassenger({ booking, result, reason, deferred = false }) {
  const passengerId = getPassengerId(booking);
  if (!passengerId) return;

  const refundStatus = result?.status || 'NONE';
  const refundAmount = Number(result?.amount || 0);
  const refundInitiated = Boolean(result?.refundInitiated);

  let refundCopy;
  if (result?.direction && result?.error) {
    refundCopy = ` Your ${result.direction.toLowerCase()} trip refund needs a historical fare review. Please contact QuickShuttle support. Your other direction remains valid.`;
  } else if (deferred && isPaidBooking(booking)) {
    refundCopy = result?.direction
      ? ` Your ${result.direction.toLowerCase()} trip is on hold under 24 hours. If it is not restarted, the refundable amount of Rs ${refundAmount} will be refunded automatically to your QuickShuttle Wallet within 24 hours. Your other direction remains valid.`
      : ' Your ticket stays on hold under 24 hours in case the trip is restarted. If it is not restarted, your refund will be processed automatically to your QuickShuttle Wallet within 24 hours.';
  } else if (refundInitiated) {
    refundCopy =
      refundStatus === REFUND_STATUS.FAILED
        ? ' The refund could not be completed automatically. Please contact QuickShuttle support.'
        : ` A refund of Rs ${refundAmount} is ${
            refundStatus === REFUND_STATUS.PROCESSED ? 'processed' : 'being processed'
          }.`;
  } else if (isPaidBooking(booking)) {
    refundCopy =
      ' The refund could not be initiated automatically. Please contact QuickShuttle support.';
  } else {
    refundCopy = ' No refund is required because payment was not completed.';
  }

  await Promise.allSettled([
    createPassengerNotification({
      passengerId,
      type: NOTIFICATION_TYPES.BOOKING_CANCELLED,
      title: 'Trip Cancelled',
      message: `Your trip for PNR ${booking.pnrNumber} was cancelled by the operator.${refundCopy}`,
      data: {
        bookingId: String(booking._id),
        scheduleId: String(booking.scheduleId),
        pnr: booking.pnrNumber || '',
        pnrNumber: booking.pnrNumber || '',
        bookingStatus: result?.direction || (deferred && isPaidBooking(booking)) ? booking.bookingStatus : 'Cancelled',
        direction: result?.direction || '',
        paymentStatus: booking.paymentStatus,
        refundInitiated,
        refundStatus: deferred ? 'DEFERRED' : refundStatus,
        refundAmount: deferred && !result?.direction ? Number(booking.totalAmount || booking.amountPaid || 0) : refundAmount,
        refundDueAt: deferred ? result?.refundDueAt || booking.tripCancelRefundDueAt || null : null,
        action: deferred ? 'VIEW_BOOKING' : refundInitiated ? 'TRACK_REFUND' : 'VIEW_BOOKING',
        cancellationReason: reason,
      },
    }),
    booking.customerId?.email
      ? sendTripStatusAlert(booking.customerId.email, {
          pnrNumber: booking.pnrNumber,
          status: 'Cancelled',
          extraInfo: `${reason}${String(reason).trim().endsWith('.') ? '' : '.'}${refundCopy}`,
        })
      : Promise.resolve(null),
  ]);
}

async function notifyTripRestartedPassenger(booking) {
  const passengerId = getPassengerId(booking);
  if (!passengerId) return;

  await Promise.allSettled([
    createPassengerNotification({
      passengerId,
      type: NOTIFICATION_TYPES.BOOKING_CONFIRMED,
      title: 'Trip Restarted',
      message: `Good news — your trip for PNR ${booking.pnrNumber} has been restarted by the operator. Your ticket is still valid.`,
      data: {
        bookingId: String(booking._id),
        scheduleId: String(booking.scheduleId),
        pnr: booking.pnrNumber || '',
        pnrNumber: booking.pnrNumber || '',
        bookingStatus: booking.bookingStatus,
        paymentStatus: booking.paymentStatus,
        action: 'VIEW_TICKET',
        ticketRoute: '/ticket',
      },
    }),
    sendTripStatusAlert(booking.customerId?.email, {
      pnrNumber: booking.pnrNumber,
      status: 'Restarted',
      extraInfo: 'Your trip has been restarted by the operator. Your ticket remains valid.',
    }),
  ]);
}

/**
 * Admin trip cancel entry point.
 * - Unpaid bookings: cancel immediately (no refund).
 * - Paid bookings: notify now, keep ticket on hold, refund after 24h unless trip is restarted.
 */
async function refundConfirmedBookingsForCancelledTrip(scheduleId, reason = 'Trip cancelled') {
  const { tripScope, journeyInstance, masterSchedule } = await resolveTripScope(scheduleId);
  const cancelledScheduleId = journeyInstance?.scheduleId || scheduleId;
  if (journeyInstance) await require('./journeyOperationalEvents').enqueueCancelledJourney(journeyInstance._id, reason);
  await notifyMonthlyOccurrenceCancelled({ scheduleId: cancelledScheduleId, journeyInstance, masterSchedule }, reason);
  const bookings = await Booking.find({
    ...tripScope,
    planType: { $ne: 'MONTHLY' },
    entitlementVersion: { $ne: 2 },
    bookingStatus: { $in: ['Pending', 'Confirmed', 'Boarded'] },
    tripCancelRefundPending: { $ne: true },
  }).populate('customerId', 'email');

  const results = [];
  const dueAt = new Date(Date.now() + TRIP_CANCEL_REFUND_DELAY_MS);

  for (const booking of bookings) {
    const activeSeats = booking.seatNumbers
      .filter((seat) => seat.status !== 'Cancelled')
      .map((seat) => seat.seatNumber);

    try {
      if (booking.planType === 'RETURN' && isPaidBooking(booking) && booking.paymentStatus !== 'Refunded') {
        const direction = String(booking.returnScheduleId) === String(cancelledScheduleId) ? 'RETURN' : 'OUTBOUND';
        if ((booking.cancelledDirections || []).includes(direction)) continue;
        const existing = (booking.tripCancellationLegs || []).find((leg) => leg.direction === direction && leg.pending);
        if (existing) continue;
        booking.tripCancellationLegs = [
          ...(booking.tripCancellationLegs || []).filter((leg) => leg.direction !== direction),
          { direction, scheduleId: cancelledScheduleId, journeyInstanceId: journeyInstance?._id || null,
            cancelledAt: new Date(), refundDueAt: dueAt, pending: true, reason },
        ];
        await booking.save();
        const summary = { bookingId: String(booking._id), direction, deferred: true,
          refundInitiated: false, status: 'DEFERRED',
          amount: await resolveDirectionRefundAmount(booking, direction), refundDueAt: dueAt };
        results.push(summary);
        await notifyCancelledPassenger({ booking, result: summary, reason, deferred: true });
        continue;
      }
      if (!isPaidBooking(booking) || booking.paymentStatus === 'Refunded') {
        await cancelBookingForTripCancellation(booking._id, activeSeats, REFUND_STATUS.NONE);
        const summary = {
          bookingId: String(booking._id),
          refunded: false,
          refundInitiated: false,
          deferred: false,
          status: 'NONE',
          amount: 0,
          refundId: null,
        };
        results.push(summary);
        await notifyCancelledPassenger({ booking, result: summary, reason, deferred: false });
        continue;
      }

      booking.tripCancelledAt = new Date();
      booking.tripCancelRefundDueAt = dueAt;
      booking.tripCancelRefundPending = true;
      booking.tripCancellationReason = String(reason || 'Trip cancelled').trim();
      await booking.save();

      const summary = {
        bookingId: String(booking._id),
        refunded: false,
        refundInitiated: false,
        deferred: true,
        status: 'DEFERRED',
        amount: Number(booking.amountPaid || booking.totalAmount || 0),
        refundId: null,
        refundDueAt: dueAt,
      };
      results.push(summary);
      await notifyCancelledPassenger({ booking, result: summary, reason, deferred: true });
    } catch (error) {
      const direction = booking.planType === 'RETURN' && isPaidBooking(booking)
        ? String(booking.returnScheduleId) === String(cancelledScheduleId) ? 'RETURN' : 'OUTBOUND' : null;
      const leg = direction && booking.tripCancellationLegs?.find((item) => item.direction === direction && item.pending);
      if (leg) {
        leg.lastError = error.message;
        await booking.save().catch(() => null);
      }
      const summary = {
        bookingId: String(booking._id),
        refunded: false,
        refundInitiated: false,
        deferred: false,
        status: isPaidBooking(booking) ? REFUND_STATUS.FAILED : 'NONE',
        amount: 0,
        error: error.message,
        ...(direction ? { direction } : {}),
      };
      results.push(summary);
      await notifyCancelledPassenger({ booking, result: summary, reason, deferred: false }).catch(
        () => null,
      );
    }
  }

  return results;
}

/**
 * Clear deferred refunds when admin restarts / reschedules a cancelled trip.
 */
async function clearDeferredTripCancellationRefunds({
  scheduleId = null,
  journeyInstanceId = null,
  notifyPassengers = true,
} = {}) {
  const filter = { $and: [{ $or: [
    { tripCancelRefundPending: true, refundStatus: REFUND_STATUS.NONE },
    { tripCancellationLegs: { $elemMatch: { pending: true } } },
  ] }] };
  if (journeyInstanceId) {
    filter.$or = [
      { journeyInstanceId },
      { returnJourneyInstanceId: journeyInstanceId },
    ];
  } else if (scheduleId) {
    filter.$or = [{ scheduleId }, { returnScheduleId: scheduleId }];
  }
  else return { cleared: 0 };

  const bookings = await Booking.find(filter).populate('customerId', 'email');
  let cleared = 0;

  for (const booking of bookings) {
    if (booking.planType === 'RETURN' && booking.tripCancellationLegs?.length) {
      let changed = false;
      booking.tripCancellationLegs.forEach((leg) => {
        const matches = journeyInstanceId ? String(leg.journeyInstanceId) === String(journeyInstanceId)
          : String(leg.scheduleId) === String(scheduleId);
        if (leg.pending && matches) { leg.pending = false; changed = true; }
      });
      if (!changed) continue;
      await booking.save();
      cleared += 1;
      if (notifyPassengers) await notifyTripRestartedPassenger(booking).catch(() => null);
      continue;
    }
    booking.tripCancelRefundPending = false;
    booking.tripCancelRefundDueAt = null;
    booking.tripCancelledAt = null;
    booking.tripCancellationReason = '';
    await booking.save();
    cleared += 1;
    if (notifyPassengers) {
      await notifyTripRestartedPassenger(booking).catch(() => null);
    }
  }

  return { cleared };
}

/**
 * Cron: after 24h, refund paid bookings still pending if the trip was not restarted.
 */
async function processDueTripCancellationRefunds({ limit = 40 } = {}) {
  const now = new Date();
  const dueBookings = await Booking.find({
    $or: [
      { tripCancelRefundPending: true, tripCancelRefundDueAt: { $lte: now }, refundStatus: REFUND_STATUS.NONE },
      { tripCancellationLegs: { $elemMatch: { pending: true, refundDueAt: { $lte: now } } } },
    ],
    paymentStatus: 'Completed',
    bookingStatus: { $in: ['Confirmed', 'Boarded', 'Pending'] },
  })
    .sort({ tripCancelRefundDueAt: 1 })
    .limit(limit)
    .populate('customerId', 'email');

  const results = [];

  for (const booking of dueBookings) {
    if (booking.planType === 'RETURN' && booking.tripCancellationLegs?.some((leg) => leg.pending)) {
      for (const leg of booking.tripCancellationLegs.filter((item) => item.pending && item.refundDueAt <= now)) {
        try {
          const trip = leg.journeyInstanceId
            ? await JourneyInstance.findById(leg.journeyInstanceId).select('status').lean()
            : await Schedule.findById(leg.scheduleId).select('status').lean();
          if (trip?.status !== 'CANCELLED') {
            await Booking.updateOne({ _id: booking._id }, { $set: { 'tripCancellationLegs.$[leg].pending': false } },
              { arrayFilters: [{ 'leg.direction': leg.direction }] });
            continue;
          }
          const current = await Booking.findById(booking._id);
          const amount = await resolveDirectionRefundAmount(current, leg.direction);
          const activeSeats = current.seatNumbers.filter((seat) => seat.status !== 'Cancelled').map((seat) => seat.seatNumber);
          const result = amount > 0 ? await requestBookingRefund({ bookingId: current._id, seatNumbers: activeSeats,
            source: REFUND_SOURCE.TRIP_CANCELLATION, reason: leg.reason || 'Trip direction cancelled by operator.',
            cancelledDirection: leg.direction, refundAmount: amount }) : null;
          await Booking.updateOne({ _id: booking._id }, {
            $addToSet: { cancelledDirections: leg.direction },
            $set: { 'tripCancellationLegs.$[leg].pending': false },
          }, { arrayFilters: [{ 'leg.direction': leg.direction }] });
          if (!result) {
            const { completeReturnBoarding } = require('./ticketBoarding');
            const cancelledBooking = await Booking.findById(booking._id);
            await completeReturnBoarding(cancelledBooking);
          }
          if (result) await notifyRefundOutcome(result.refund).catch(() => null);
          results.push({ bookingId: String(booking._id), direction: leg.direction,
            refundInitiated: Boolean(result), amount: result?.refundAmount || 0, status: result?.refund?.status || 'NONE' });
        } catch (error) {
          await Booking.updateOne({ _id: booking._id }, {
            $set: { 'tripCancellationLegs.$[leg].lastError': error.message },
          }, { arrayFilters: [{ 'leg.direction': leg.direction }] }).catch(() => null);
          results.push({ bookingId: String(booking._id), direction: leg.direction, error: error.message });
        }
      }
      continue;
    }
    try {
      const stillCancelled = await isTripStillCancelled(booking);
      if (!stillCancelled) {
        booking.tripCancelRefundPending = false;
        booking.tripCancelRefundDueAt = null;
        booking.tripCancelledAt = null;
        booking.tripCancellationReason = '';
        await booking.save();
        await notifyTripRestartedPassenger(booking).catch(() => null);
        results.push({ bookingId: String(booking._id), skipped: true, reason: 'trip_restarted' });
        continue;
      }

      const activeSeats = booking.seatNumbers
        .filter((seat) => seat.status !== 'Cancelled')
        .map((seat) => seat.seatNumber);
      const reason =
        booking.tripCancellationReason ||
        'Trip cancelled by the operator. Automatic refund after 24-hour hold.';

      const result = await requestBookingRefund({
        bookingId: booking._id,
        seatNumbers: activeSeats,
        source: REFUND_SOURCE.TRIP_CANCELLATION,
        reason,
        allowAlreadyCancelled: false,
      });

      booking.tripCancelRefundPending = false;
      await booking.save();

      await notifyRefundOutcome(result.refund).catch(() => null);
      results.push({
        bookingId: String(booking._id),
        refunded: result.refund?.status === REFUND_STATUS.PROCESSED,
        refundInitiated: Boolean(result.refundInitiated),
        status: result.refund?.status || 'NONE',
        amount: result.refundAmount || 0,
        refundId: result.refund?._id || null,
      });
    } catch (error) {
      try {
        const seats = booking.seatNumbers
          .filter((seat) => seat.status !== 'Cancelled')
          .map((seat) => seat.seatNumber);
        await cancelBookingForTripCancellation(booking._id, seats, REFUND_STATUS.FAILED);
        booking.tripCancelRefundPending = false;
        await booking.save();
      } catch (_fallbackError) {
        /* keep pending for next cron retry */
      }
      results.push({
        bookingId: String(booking._id),
        refunded: false,
        error: error.message,
      });
    }
  }

  return results;
}

async function refundCapturedPaymentForCancelledTrip({
  bookingId,
  reason = 'Payment was captured after the trip was cancelled.',
}) {
  const booking = await Booking.findById(bookingId).populate('customerId', 'email');
  if (!booking) throw new Error('Booking not found.');
  const seats = booking.seatNumbers.map((seat) => seat.seatNumber);
  const previousRefundStatus = booking.refundStatus;
  let result;
  try {
    result = await requestBookingRefund({
      bookingId,
      seatNumbers: seats,
      source: REFUND_SOURCE.TRIP_CANCELLATION,
      reason,
      allowAlreadyCancelled: true,
    });
  } catch (error) {
    await cancelBookingForTripCancellation(booking._id, seats, REFUND_STATUS.FAILED).catch(
      () => null,
    );
    const failedSummary = {
      bookingId: String(booking._id),
      refunded: false,
      refundInitiated: false,
      status: REFUND_STATUS.FAILED,
      amount: 0,
      refundId: null,
      error: error.message,
    };
    if (previousRefundStatus === 'NONE') {
      await notifyCancelledPassenger({ booking, result: failedSummary, reason });
    }
    return failedSummary;
  }
  const summary = {
    bookingId: String(booking._id),
    refunded: result.refund?.status === REFUND_STATUS.PROCESSED,
    refundInitiated: Boolean(result.refundInitiated),
    status: result.refund?.status || 'NONE',
    amount: result.refundAmount || 0,
    refundId: result.refund?._id || null,
  };
  if (!previousRefundStatus || previousRefundStatus === 'NONE') {
    await notifyCancelledPassenger({ booking, result: summary, reason });
  }
  await notifyRefundOutcome(result.refund).catch(() => null);
  return summary;
}

module.exports = {
  TRIP_CANCEL_REFUND_DELAY_MS,
  clearDeferredTripCancellationRefunds,
  processDueTripCancellationRefunds,
  refundCapturedPaymentForCancelledTrip,
  refundConfirmedBookingsForCancelledTrip,
};
