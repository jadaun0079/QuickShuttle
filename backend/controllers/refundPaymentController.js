const Booking = require('../models/Booking');
const Schedule = require('../models/Schedule');
const {
  PASSENGER_REFUND_POLICY_MESSAGE,
  isPassengerRefundEligible,
} = require('../constants/refundPolicy');
const { resolveBookingScheduledStart } = require('../utils/refundEligibility');
const {
  notifyRefundOutcome,
  notifyRefundStarted,
  requestBookingRefund,
  REFUND_SOURCE,
} = require('../utils/refundService');

const refundPayment = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const { reason } = req.body;
    if (!bookingId || !reason) {
      return res.status(400).json({ success: false, message: 'bookingId and reason are required.' });
    }
    const booking = await Booking.findById(bookingId);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found.' });

    const isOwner = String(booking.customerId) === String(req.user._id);
    const isAdmin = req.userType === 'admin';
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ success: false, message: 'You are not authorized to refund this booking.' });
    }
    if (!isAdmin) {
      const schedule = await Schedule.findById(booking.scheduleId)
        .select('departureDate isCancellationAllowed');
      if (!schedule) return res.status(404).json({ success: false, message: 'Schedule not found.' });
      const scheduledStart = await resolveBookingScheduledStart(booking, schedule);
      if (schedule.isCancellationAllowed === false || !isPassengerRefundEligible(scheduledStart)) {
        return res.status(400).json({ success: false, message: PASSENGER_REFUND_POLICY_MESSAGE });
      }
    }

    const result = await requestBookingRefund({
      bookingId,
      seatNumbers: booking.seatNumbers
        .filter((seat) => seat.status !== 'Cancelled')
        .map((seat) => seat.seatNumber),
      source: isAdmin ? REFUND_SOURCE.ADMIN : REFUND_SOURCE.PASSENGER,
      reason,
      requestedBy: req.user._id,
      allowAlreadyCancelled: isAdmin,
    });
    await notifyRefundStarted(result.refund).catch(() => null);
    await notifyRefundOutcome(result.refund).catch(() => null);
    return res.status(200).json({
      success: true,
      message: result.refund?.status === 'PROCESSED'
        ? 'Refund processed successfully.'
        : result.refund?.status === 'FAILED'
          ? 'The refund could not be completed automatically. Please contact QuickShuttle support.'
          : 'Refund request accepted and is being processed.',
      data: {
        refundId: result.refund?._id,
        phonePeRefundTransactionId: result.refund?.phonePeRefundTransactionId,
        refundStatus: result.refund?.status || 'NONE',
        refundAmount: result.refundAmount || 0,
        bookingId,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Refund failed.', error: error.message });
  }
};

module.exports = { refundPayment };
