require('dotenv').config();

const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const {
  requestBookingRefund,
  notifyRefundStarted,
  notifyRefundOutcome,
  REFUND_SOURCE,
  REFUND_STATUS,
} = require('../utils/refundService');

const pnr = String(process.argv[2] || '').trim().toUpperCase();
const dryRun = process.argv.includes('--dry-run');

if (!pnr) {
  console.error('Usage: node scripts/refundMissedTripCancellation.js <PNR> [--dry-run]');
  process.exit(1);
}

(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  try {
    const booking = await Booking.findOne({ pnrNumber: pnr });
    if (!booking) {
      console.error(`Booking not found for PNR ${pnr}`);
      process.exitCode = 1;
      return;
    }

    console.log(
      JSON.stringify(
        {
          bookingId: String(booking._id),
          pnr: booking.pnrNumber,
          bookingStatus: booking.bookingStatus,
          paymentStatus: booking.paymentStatus,
          refundStatus: booking.refundStatus,
          totalAmount: booking.totalAmount,
          amountPaid: booking.amountPaid,
          seats: (booking.seatNumbers || []).map((s) => ({
            seat: s.seatNumber,
            status: s.status,
          })),
        },
        null,
        2,
      ),
    );

    if (booking.paymentStatus !== 'Completed' && booking.paymentStatus !== 'Refunded') {
      console.error('Payment was not completed — nothing to refund.');
      process.exitCode = 1;
      return;
    }

    if (booking.refundStatus === REFUND_STATUS.PROCESSED || booking.paymentStatus === 'Refunded') {
      console.log('Refund already processed. No action needed.');
      return;
    }

    const seats = (booking.seatNumbers || [])
      .filter((seat) => seat.status !== 'Cancelled')
      .map((seat) => seat.seatNumber);
    const seatsToRefund = seats.length
      ? seats
      : (booking.seatNumbers || []).map((seat) => seat.seatNumber);

    if (dryRun) {
      console.log('[dry-run] Would refund seats:', seatsToRefund);
      return;
    }

    const result = await requestBookingRefund({
      bookingId: booking._id,
      seatNumbers: seatsToRefund,
      source: REFUND_SOURCE.TRIP_CANCELLATION,
      reason: 'Missed automatic refund after trip cancellation (manual catch-up).',
      allowAlreadyCancelled: true,
    });

    booking.tripCancelRefundPending = false;
    booking.tripCancelRefundDueAt = null;
    await booking.save();

    await notifyRefundStarted(result.refund).catch(() => null);
    await notifyRefundOutcome(result.refund).catch(() => null);

    console.log(
      JSON.stringify(
        {
          ok: true,
          refundId: result.refund?._id || null,
          refundStatus: result.refund?.status || null,
          refundAmount: result.refundAmount || 0,
          refundInitiated: Boolean(result.refundInitiated),
        },
        null,
        2,
      ),
    );
  } finally {
    await mongoose.disconnect();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
