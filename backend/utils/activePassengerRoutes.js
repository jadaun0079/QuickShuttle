const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const { ENABLED_SCHEDULE_FILTER } = require('./scheduleVisibility');
const { capabilities } = require('../ridePlans/config');
const { TRIP_DIRECTIONS } = require('../constants/scheduleTrip');

async function activePassengerRouteIds(now = new Date()) {
  const schedules = await Schedule.find({
    ...ENABLED_SCHEDULE_FILTER,
    status: { $nin: ['INACTIVE', 'CANCELLED', 'COMPLETED'] },
    ...(!capabilities().independentReturn ? { tripDirection: { $ne: TRIP_DIRECTIONS.RETURN } } : {}),
  }).select('_id routeId isRecurring validUntil departureDate arrivalDate dutyStatus').lean();
  const liveRoutes = await JourneyInstance.find({
    scheduleId: { $in: schedules.map((schedule) => schedule._id) },
    status: { $in: ['SCHEDULED', 'ONGOING'] },
    $or: [{ plannedArrivalTime: { $gte: now } }, { status: 'ONGOING' }],
  }).distinct('routeId');
  const routes = new Map(liveRoutes.filter(Boolean).map((id) => [String(id), id]));
  for (const schedule of schedules) {
    const active = schedule.isRecurring
      ? !schedule.validUntil || new Date(schedule.validUntil) >= now
      : !['COMPLETED', 'CANCELLED_BY_SYSTEM'].includes(schedule.dutyStatus) &&
        (new Date(schedule.arrivalDate || schedule.departureDate) >= now || schedule.dutyStatus === 'ACCEPTED');
    if (active && schedule.routeId) routes.set(String(schedule.routeId), schedule.routeId);
  }
  return [...routes.values()];
}

module.exports = { activePassengerRouteIds };
