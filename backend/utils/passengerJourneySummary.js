const JourneyInstance = require('../models/JourneyInstance');
const { pairedOccurrenceKey } = require('./pairedJourney');
const { canUseBookingJourney } = require('./bookingJourneyEligibility');
const { getServiceDateKey, startOfServiceDay } = require('./serviceDate');
const { COMMUTE_DIRECTIONS, COMMUTE_PLAN_TYPES } = require('../constants/commutePlans');

const idOf = (value) => String(value?._id || value || '');
const liveStatuses = ['ONGOING', 'IN_TRANSIT', 'HALTED_AT_STOP', 'EMERGENCY'];
const keyOf = (instance) => instance.recurrenceDateKey || instance.serviceDateKey || getServiceDateKey(instance.plannedDepartureTime);

const selectMonthlyJourneyPair = (booking, instances, now = new Date()) => {
  const outbound = booking.scheduleId;
  const returning = booking.returnScheduleId;
  const today = getServiceDateKey(now);
  const eligible = (schedule) => instances.filter((item) => idOf(item.scheduleId) === idOf(schedule) &&
    canUseBookingJourney(booking, idOf(schedule), item.plannedDepartureTime));
  const returns = returning ? eligible(returning) : [];
  if (booking.commuteDirection === COMMUTE_DIRECTIONS.RETURN) {
    return { returning: returns.find((item) => liveStatuses.includes(item.status)) ||
      returns.find((item) => getServiceDateKey(item.plannedDepartureTime) >= today) || null };
  }
  const pairs = eligible(outbound).map((item) => ({
    outbound: item,
    returning: returning ? returns.find((other) => keyOf(other) === pairedOccurrenceKey(outbound, returning, item)) : null,
  }));
  const rank = (pair) => {
    if ([pair.outbound, pair.returning].some((item) => item && liveStatuses.includes(item.status))) return 0;
    if (pair.returning?.status === 'SCHEDULED' && new Date(pair.returning.plannedDepartureTime) >= now &&
      getServiceDateKey(pair.returning.plannedDepartureTime) === today) return 1;
    if (getServiceDateKey(pair.outbound.plannedDepartureTime) === today) return 2;
    if (new Date(pair.outbound.plannedDepartureTime) > now) return 3;
    return 4;
  };
  return pairs.filter((pair) => rank(pair) < 4).sort((a, b) => rank(a) - rank(b) ||
    new Date(a.outbound.plannedDepartureTime) - new Date(b.outbound.plannedDepartureTime))[0] || {};
};

const summarizeLeg = (schedule, instance, direction, monthly) => ({
  direction,
  journeyId: instance?._id || (!monthly ? schedule?._id : null),
  scheduleId: schedule?._id,
  departureDate: instance?.plannedDepartureTime || (!monthly ? schedule?.departureDate : null),
  arrivalDate: instance?.plannedArrivalTime || (!monthly ? schedule?.arrivalDate : null),
  status: instance?.status || (!monthly ? schedule?.status : null),
  actualDepartureTime: instance?.actualDepartureTime || null,
  source: instance?.routeId?.source || schedule?.routeId?.source,
  destination: instance?.routeId?.destination || schedule?.routeId?.destination,
  bus: instance?.busId || schedule?.busId,
  driver: instance?.driverId || schedule?.driverId,
});

const attachPassengerJourneySummaries = async (bookings, now = new Date()) => {
  const monthly = bookings.filter((booking) => booking.planType === COMMUTE_PLAN_TYPES.MONTHLY);
  const ids = [...new Set(monthly.flatMap((booking) => [idOf(booking.scheduleId), idOf(booking.returnScheduleId)]).filter(Boolean))];
  const instances = ids.length ? await JourneyInstance.find({
    scheduleId: { $in: ids }, plannedDepartureTime: {
      $gte: new Date(startOfServiceDay(now).getTime() - 2 * 86400000),
      $lt: new Date(startOfServiceDay(now).getTime() + 16 * 86400000),
    },
  }).select('scheduleId recurrenceDateKey serviceDateKey plannedDepartureTime plannedArrivalTime status actualDepartureTime busId driverId routeId')
    .populate('busId', 'busName busNumber busType totalCapacity amenities isShuttle')
    .populate('driverId', 'name phone')
    .populate('routeId', 'source destination routeName')
    .sort({ plannedDepartureTime: 1, updatedAt: -1 }).lean() : [];
  return bookings.map((booking) => {
    const plain = booking.toObject ? booking.toObject() : { ...booking };
    const isMonthly = plain.planType === COMMUTE_PLAN_TYPES.MONTHLY;
    const selected = isMonthly ? selectMonthlyJourneyPair(plain, instances, now) : {
      outbound: plain.journeyInstanceId, returning: plain.returnJourneyInstanceId,
    };
    const direction = plain.commuteDirection || COMMUTE_DIRECTIONS.OUTBOUND;
    const effectiveSchedule = (schedule, instance) => !schedule || typeof schedule !== 'object'
      ? schedule : { ...schedule, busId: instance?.busId || schedule.busId,
        driverId: instance?.driverId || schedule.driverId, routeId: instance?.routeId || schedule.routeId };
    plain.scheduleId = effectiveSchedule(plain.scheduleId, selected.outbound);
    plain.returnScheduleId = effectiveSchedule(plain.returnScheduleId, selected.returning);
    plain.journeyLegs = [];
    if (direction !== COMMUTE_DIRECTIONS.RETURN) plain.journeyLegs.push(
      summarizeLeg(plain.scheduleId, selected.outbound,
        plain.entitlementVersion === 2 ? plain.scheduleId?.tripDirection || COMMUTE_DIRECTIONS.OUTBOUND : COMMUTE_DIRECTIONS.OUTBOUND,
        isMonthly));
    if (direction !== COMMUTE_DIRECTIONS.OUTBOUND && plain.returnScheduleId) plain.journeyLegs.push(
      summarizeLeg(plain.returnScheduleId, selected.returning, COMMUTE_DIRECTIONS.RETURN, isMonthly));
    plain.journeyLegs = plain.journeyLegs.map((leg) => ({ ...leg,
      ...((plain.cancelledDirections || []).includes(leg.direction) ? { status: 'CANCELLED' } : {}),
    }));
    return plain;
  });
};

module.exports = { attachPassengerJourneySummaries, selectMonthlyJourneyPair };
