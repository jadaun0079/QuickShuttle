const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const { getServiceDateKey, combineServiceDateAndClock, startOfServiceDay } = require('./serviceDate');

const DAY_MS = 86400000;
const idOf = (value) => String(value?._id || value || '');

const pairedOccurrenceKey = (schedule, pairedSchedule, instance) => {
  const origin = getServiceDateKey(schedule.departureDate);
  const target = getServiceDateKey(pairedSchedule.departureDate);
  const occurrence = instance?.recurrenceDateKey || instance?.serviceDateKey ||
    getServiceDateKey(instance?.plannedDepartureTime || schedule.departureDate);
  const offset = Date.parse(target) - Date.parse(origin);
  const result = Date.parse(occurrence) + offset;
  return Number.isFinite(result) ? new Date(result).toISOString().slice(0, 10) : '';
};

const resolvePairedJourney = async (schedule, instance = null, cache = new Map()) => {
  const pairedId = idOf(schedule?.pairedScheduleId);
  if (!pairedId) return null;
  if (!cache.has(pairedId)) {
    cache.set(pairedId, Schedule.findById(pairedId)
      .populate('routeId', 'routeName source destination')
      .populate('busId', 'busName busNumber')
      .populate('driverId', 'name').lean().exec());
  }
  const pairedSchedule = await cache.get(pairedId);
  if (!pairedSchedule) return null;
  const dateKey = pairedOccurrenceKey(schedule, pairedSchedule, instance);
  if (!dateKey) return null;
  const dayStart = startOfServiceDay(combineServiceDateAndClock(dateKey, pairedSchedule.departureDate));
  const identity = schedule.isRecurring === true ? { $or: [
    { recurrenceDateKey: dateKey },
    { recurrenceDateKey: { $in: [null, ''] }, serviceDateKey: dateKey },
    { recurrenceDateKey: { $in: [null, ''] }, serviceDateKey: { $in: [null, ''] },
      plannedDepartureTime: { $gte: dayStart, $lt: new Date(dayStart.getTime() + DAY_MS) } },
  ] } : {};
  const paired = await JourneyInstance.findOne({ scheduleId: pairedId, ...identity })
    .populate('routeId', 'routeName source destination')
    .populate('busId', 'busName busNumber')
    .populate('driverId', 'name')
    .sort({ updatedAt: -1 }).lean();
  const departureDate = paired?.plannedDepartureTime ||
    combineServiceDateAndClock(dateKey, pairedSchedule.departureDate);
  const arrivalDate = paired?.plannedArrivalTime || new Date(new Date(departureDate).getTime() +
    (new Date(pairedSchedule.arrivalDate) - new Date(pairedSchedule.departureDate)));
  return {
    _id: paired?._id || null,
    masterScheduleId: pairedSchedule._id,
    routeId: paired?.routeId || pairedSchedule.routeId,
    busId: paired?.busId || pairedSchedule.busId,
    driverId: paired?.driverId || pairedSchedule.driverId,
    assignedToDriver: Boolean(paired && idOf(paired.driverId) === idOf(instance?.driverId || schedule.driverId)),
    departureDate, arrivalDate,
    status: paired?.status || null,
    dutyStatus: paired?.dutyStatus || null,
    tripDirection: pairedSchedule.tripDirection,
  };
};

module.exports = { pairedOccurrenceKey, resolvePairedJourney };
