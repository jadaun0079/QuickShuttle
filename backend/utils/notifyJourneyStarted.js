const Booking = require('../models/Booking');
const { buildJourneyEntitlementScope } = require('./bookingEntitlementScope');
const { bookingJourneyDirection, canUseBookingJourney } = require('./bookingJourneyEligibility');
const { createPassengerNotification, NOTIFICATION_TYPES } = require('./passengerNotificationHelper');
const { COMMUTE_DIRECTIONS } = require('../constants/commutePlans');
const { getIO } = require('./socket');

const emitJourneyStatus = (schedule, instance, status) => {
  const journeyId = String(instance?._id || schedule._id);
  const payload = { journeyId, journey_id: journeyId, scheduleId: String(schedule._id),
    status, tripDirection: schedule.tripDirection,
    actualStartTime: instance?.actualDepartureTime || schedule.actualStartTime };
  try {
    const io = getIO();
    const rooms = [...new Set([journeyId, String(schedule._id)])]
      .flatMap((id) => [`journey_${id}`, `trip_${id}`]);
    io.to(rooms).emit('journey:status_changed', payload);
  } catch (error) {
    console.warn('Journey status event unavailable:', error.message);
  }
};

const notifyJourneyStarted = async (schedule, instance) => {
  const journeyId = String(instance?._id || schedule._id);
  const departure = instance?.plannedDepartureTime || schedule.departureDate;
  emitJourneyStatus(schedule, instance, 'IN_TRANSIT');
  const bookings = await Booking.find({
    ...buildJourneyEntitlementScope({ scheduleId: schedule._id,
      journeyInstanceId: schedule.isRecurring ? instance?._id : null, entitlementDate: departure }),
    paymentStatus: 'Completed', bookingStatus: { $in: ['Confirmed', 'Boarded'] },
  }).lean();
  const passengers = new Map();
  for (const booking of bookings) {
    if (canUseBookingJourney(booking, schedule._id, departure)) {
      passengers.set(String(booking.customerId), booking);
    }
  }
  const results = await Promise.allSettled([...passengers].map(([passengerId, booking]) => {
    const direction = bookingJourneyDirection(booking, schedule._id);
    const returning = direction === COMMUTE_DIRECTIONS.RETURN;
    return createPassengerNotification({
      passengerId, type: NOTIFICATION_TYPES.TRIP_STARTED,
      dedupeKey: `trip-start:${journeyId}:${new Date(departure).toISOString()}:${passengerId}`,
      title: returning ? 'Your return bus has started' : 'Your bus has started',
      message: returning ? 'Your return journey is now live. Tap to track your bus.' : 'Your outbound journey is now live. Tap to track your bus.',
      data: { alertKind: NOTIFICATION_TYPES.TRIP_STARTED, scheduleId: journeyId,
        masterScheduleId: String(schedule._id), bookingId: String(booking._id), direction },
    });
  }));
  results.forEach((result) => {
    if (result.status === 'rejected') console.warn('Trip-start notification failed:', result.reason?.message);
  });
};

module.exports = { notifyJourneyStarted, emitJourneyStatus };
