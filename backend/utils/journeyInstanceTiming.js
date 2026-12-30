const {
  combineServiceDateAndClock,
  getServiceDateKey,
  startOfServiceDay,
} = require('./serviceDate');

const invalidTiming = (message) => Object.assign(new Error(message), { status: 400 });

const buildJourneyInstanceTimingPatch = (instance, changes, isRecurring) => {
  const { date, plannedDepartureTime, plannedArrivalTime } = changes;
  if (!date && !plannedDepartureTime && !plannedArrivalTime) return {};

  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(`${date}T00:00:00Z`)) ||
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date)) {
    throw invalidTiming('Invalid date provided.');
  }

  const previousDeparture = new Date(instance.plannedDepartureTime);
  const previousArrival = new Date(instance.plannedArrivalTime);
  const departure = plannedDepartureTime
    ? new Date(plannedDepartureTime)
    : date ? combineServiceDateAndClock(date, previousDeparture) : previousDeparture;
  if (!Number.isFinite(departure.getTime())) {
    throw invalidTiming('Invalid plannedDepartureTime provided.');
  }

  const serviceDateKey = getServiceDateKey(departure);
  if (date && serviceDateKey !== date) {
    throw invalidTiming('Departure time must fall on the selected journey date.');
  }
  const previousDateKey = getServiceDateKey(previousDeparture);
  const dateChanged = serviceDateKey !== previousDateKey;
  const arrival = plannedArrivalTime
    ? new Date(plannedArrivalTime)
    : new Date(previousArrival.getTime() + (dateChanged ? departure - previousDeparture : 0));
  if (!Number.isFinite(arrival.getTime())) {
    throw invalidTiming('Invalid plannedArrivalTime provided.');
  }
  if (arrival <= departure) {
    throw invalidTiming('plannedArrivalTime must be later than plannedDepartureTime.');
  }

  const timingChanged = departure.getTime() !== previousDeparture.getTime() ||
    arrival.getTime() !== previousArrival.getTime();
  return {
    date: isRecurring
      ? startOfServiceDay(departure)
      : date ? new Date(`${date}T00:00:00`) : new Date(instance.date),
    serviceDateKey,
    plannedDepartureTime: departure,
    plannedArrivalTime: arrival,
    ...(isRecurring && timingChanged ? { hasCustomScheduleTime: true } : {}),
    ...(isRecurring && dateChanged
      ? { recurrenceDateKey: instance.recurrenceDateKey || previousDateKey }
      : {}),
  };
};

module.exports = { buildJourneyInstanceTimingPatch };
