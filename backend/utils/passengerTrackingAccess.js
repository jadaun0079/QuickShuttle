const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const { buildJourneyEntitlementScope } = require('./bookingEntitlementScope');
const { canUseBookingJourney } = require('./bookingJourneyEligibility');

const TRACKING_BOOKING_FIELDS = [
  'scheduleId',
  'journeyInstanceId',
  'returnScheduleId',
  'returnJourneyInstanceId',
  'paymentStatus',
  'bookingStatus',
  'seatNumbers',
  'planType',
  'validFrom',
  'validUntil',
  'commuteDirection',
  'cancelledDirections',
  'runningDaysSnapshot',
  'returnRunningDaysSnapshot',
].join(' ');

const findPassengerTrackingBooking = async ({
  passengerId,
  bookingId = null,
  reservationId = null,
  scheduleId,
  journeyInstanceId = null,
  departure,
}) => {
  if (!passengerId || !scheduleId || !departure) return null;
  if (bookingId && !mongoose.Types.ObjectId.isValid(bookingId)) return null;
  if (reservationId && !mongoose.Types.ObjectId.isValid(reservationId)) return null;

  const bookings = await Booking.find({
    customerId: passengerId,
    paymentStatus: 'Completed',
    bookingStatus: { $in: ['Confirmed', 'Boarded'] },
    ...(bookingId ? { _id: bookingId } : {}),
    ...(reservationId ? { entitlementVersion: 2, rideReservationId: reservationId } : {}),
    ...buildJourneyEntitlementScope({
      scheduleId,
      journeyInstanceId,
      entitlementDate: departure,
    }),
  })
    .select(TRACKING_BOOKING_FIELDS)
    .lean();

  return bookings.find((booking) =>
    canUseBookingJourney(booking, scheduleId, departure)) || null;
};

module.exports = { findPassengerTrackingBooking };
