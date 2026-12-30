const JourneyInstance = require('../models/JourneyInstance');
const Schedule = require('../models/Schedule');
const { withSession } = require('./mongoTransaction');

const TERMINAL_SCHEDULE_STATUSES = new Set(['CANCELLED', 'COMPLETED', 'INACTIVE']);
const TERMINAL_INSTANCE_STATUSES = new Set(['CANCELLED', 'COMPLETED']);

const isTripUnavailableForPayment = ({ schedule, instance, requiresInstance = false }) => {
  if (!schedule) return true;
  if (TERMINAL_SCHEDULE_STATUSES.has(String(schedule.status || '').toUpperCase())) return true;
  if (requiresInstance && !instance) return true;
  return Boolean(
    instance && TERMINAL_INSTANCE_STATUSES.has(String(instance.status || '').toUpperCase()),
  );
};

async function resolveTripLegAvailability({ scheduleId, journeyInstanceId }, session = null, requireEnabled = false) {
  const schedule = await withSession(
    Schedule.findById(scheduleId).select('status isRecurring departureDate isEnabled'),
    session,
  );
  const requiresInstance = Boolean(schedule?.isRecurring);
  let instance = null;
  if (journeyInstanceId) {
    instance = await withSession(
      JourneyInstance.findOne({
        _id: journeyInstanceId,
        scheduleId,
      }).select('status plannedDepartureTime'),
      session,
    );
  } else if (schedule && !schedule.isRecurring) {
    instance = await withSession(
      JourneyInstance.findOne({ scheduleId })
        .sort({ createdAt: -1 })
        .select('status plannedDepartureTime'),
      session,
    );
  }

  return {
    available: !(requireEnabled && schedule?.isEnabled === false) && !isTripUnavailableForPayment({ schedule, instance, requiresInstance }),
    schedule,
    instance,
  };
}

async function resolveBookingTripAvailability(booking, session = null, { requireEnabled = false } = {}) {
  const outbound = await resolveTripLegAvailability({
    scheduleId: booking.scheduleId,
    journeyInstanceId: booking.journeyInstanceId,
  }, session, requireEnabled);

  let returnTrip = null;
  const requiresReturn =
    String(booking.planType || '').toUpperCase() === 'RETURN' ||
    String(booking.commuteDirection || '').toUpperCase() === 'BOTH';
  if (requiresReturn) {
    if (!booking.returnScheduleId) {
      return { ...outbound, available: false, outbound, returnTrip };
    }
    returnTrip = await resolveTripLegAvailability({
      scheduleId: booking.returnScheduleId,
      journeyInstanceId: booking.returnJourneyInstanceId,
    }, session, requireEnabled);
  }

  return {
    ...outbound,
    available: outbound.available && (!returnTrip || returnTrip.available),
    outbound,
    returnTrip,
  };
}

module.exports = {
  isTripUnavailableForPayment,
  resolveBookingTripAvailability,
};
