const { canUseBookingJourney, bookingJourneyDirection } = require('./bookingJourneyEligibility');
const Booking = require('../models/Booking');

const JOURNEY_BOOKING_FIELDS = 'scheduleId journeyInstanceId returnScheduleId returnJourneyInstanceId planType validFrom validUntil commuteDirection runningDaysSnapshot returnRunningDaysSnapshot cancelledDirections paymentStatus bookingStatus pnrNumber seatNumbers customerId boardingStop dropStop totalAmount entitlementVersion rideReservationId productPurchaseId productLabel fundingType reservationState passengerPickupAt passengerDropAt';
const idOf = (value) => String(value?._id || value || '');
const selectJourneyBookings = (bookings, schedule, instance = null) => {
  const scheduleId = schedule?._id || schedule;
  const departure = instance?.plannedDepartureTime || schedule?.departureDate;
  return bookings.filter((booking) => {
    if (!canUseBookingJourney(booking, scheduleId, departure)) return false;
    if (booking.planType === 'MONTHLY' || !instance || schedule?.isRecurring !== true) return true;
    const reference = bookingJourneyDirection(booking, scheduleId) === 'RETURN'
      ? booking.returnJourneyInstanceId : booking.journeyInstanceId;
    return idOf(reference) === idOf(instance);
  });
};

const loadJourneyBookings = async (instances) => {
  const scheduleIds = [...new Set(instances.map((instance) => idOf(instance.scheduleId)).filter(Boolean))];
  if (!scheduleIds.length) return [];
  return Booking.find({ paymentStatus: 'Completed', bookingStatus: { $in: ['Confirmed', 'Boarded'] },
    $or: [{ scheduleId: { $in: scheduleIds } }, { returnScheduleId: { $in: scheduleIds } }] })
    .select(JOURNEY_BOOKING_FIELDS).lean();
};

module.exports = { JOURNEY_BOOKING_FIELDS, selectJourneyBookings, loadJourneyBookings };
