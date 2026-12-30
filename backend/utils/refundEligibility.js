const JourneyInstance = require('../models/JourneyInstance');

const resolveBookingScheduledStart = async (booking, schedule) => {
  if (!booking?.journeyInstanceId) return schedule?.departureDate || null;

  const instance = await JourneyInstance.findOne({
    _id: booking.journeyInstanceId,
    scheduleId: booking.scheduleId,
  })
    .select('plannedDepartureTime')
    .lean();

  return instance?.plannedDepartureTime || null;
};

module.exports = { resolveBookingScheduledStart };
