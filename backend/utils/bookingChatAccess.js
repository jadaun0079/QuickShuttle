const JourneyInstance = require('../models/JourneyInstance');
const Schedule = require('../models/Schedule');
const { getIndiaDayRange } = require('../constants/commutePlans');
const { canUseBookingJourney } = require('./bookingJourneyEligibility');

const CHAT_BOOKING_FIELDS = 'customerId scheduleId journeyInstanceId returnScheduleId returnJourneyInstanceId pnrNumber paymentStatus bookingStatus seatNumbers planType validFrom validUntil commuteDirection cancelledDirections runningDaysSnapshot returnRunningDaysSnapshot';
const idOf = (value) => String(value?._id || value || '');

const getBookingChatDrivers = async (booking, now = new Date()) => {
  const scheduleIds = [booking.scheduleId, booking.returnScheduleId].filter(Boolean).map(idOf);
  const day = getIndiaDayRange(now);
  const monthly = booking.planType === 'MONTHLY';
  const instanceIds = [booking.journeyInstanceId, booking.returnJourneyInstanceId].filter(Boolean).map(idOf);
  const instances = await JourneyInstance.find({
    scheduleId: { $in: scheduleIds }, status: { $ne: 'CANCELLED' },
    ...(monthly ? { $or: [{ plannedDepartureTime: { $gte: day.start, $lte: day.end } }, { status: 'ONGOING' }] }
      : instanceIds.length ? { _id: { $in: instanceIds } } : {}),
  }).select('scheduleId driverId plannedDepartureTime status').sort({ plannedDepartureTime: 1 }).lean();
  const valid = instances.filter((instance) => canUseBookingJourney(booking, instance.scheduleId, instance.plannedDepartureTime));
  valid.sort((a, b) => {
    const priority = (item) => item.status === 'ONGOING' ? 0 : new Date(item.plannedDepartureTime) >= now ? 1 : 2;
    return priority(a) - priority(b) || new Date(a.plannedDepartureTime) - new Date(b.plannedDepartureTime);
  });
  const drivers = valid.map((instance) => idOf(instance.driverId)).filter(Boolean);
  if (!monthly && !instances.length && !instanceIds.length) {
    const schedules = await Schedule.find({ _id: { $in: scheduleIds }, isRecurring: { $ne: true }, status: { $ne: 'CANCELLED' } })
      .select('driverId departureDate').lean();
    schedules.forEach((schedule) => {
      if (canUseBookingJourney(booking, schedule._id, schedule.departureDate)) drivers.push(idOf(schedule.driverId));
    });
  }
  return [...new Set(drivers)];
};

module.exports = { CHAT_BOOKING_FIELDS, getBookingChatDrivers };
