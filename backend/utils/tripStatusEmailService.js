const Booking = require('../models/Booking');
const JourneyInstance = require('../models/JourneyInstance');
const { buildJourneyEntitlementScope } = require('./bookingEntitlementScope');
const { canUseBookingJourney } = require('./bookingJourneyEligibility');
const { sendTripStatusAlert } = require('./emailService');

const sendTripStatusEmailsForBookings = async ({
  scheduleId,
  journeyInstanceId,
  includeUnscopedBookings = false,
  status,
  extraInfo,
}) => {
  const instance = journeyInstanceId ? await JourneyInstance.findById(journeyInstanceId)
    .select('plannedDepartureTime').lean() : null;
  const journeyScope = buildJourneyEntitlementScope({ scheduleId,
    journeyInstanceId: includeUnscopedBookings ? null : journeyInstanceId,
    entitlementDate: instance?.plannedDepartureTime });
  const bookings = await Booking.find({
    ...journeyScope,
    paymentStatus: 'Completed',
    bookingStatus: { $in: ['Confirmed', 'Boarded'] },
  })
    .populate('customerId', 'email')
    .lean();

  const results = await Promise.allSettled(
    bookings.filter((booking) => !instance || canUseBookingJourney(booking, scheduleId, instance.plannedDepartureTime))
      .map((booking) => sendTripStatusAlert(booking.customerId?.email, {
      pnrNumber: booking.pnrNumber,
      status,
      extraInfo,
    })),
  );

  return {
    attempted: results.length,
    sent: results.filter((result) => result.status === 'fulfilled' && result.value?.success).length,
  };
};

module.exports = { sendTripStatusEmailsForBookings };
