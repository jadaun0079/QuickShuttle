const { fingerprint } = require('../ridePlans/transaction');
const { normalizeRunningDays } = require('../constants/commutePlans');
const { validateScheduleWindow, buildReturnScheduleConfig } = require('../constants/scheduleTrip');
const { fail } = require('../ridePlans/errors');
const { combineServiceDateAndClock, getServiceDateKey } = require('./serviceDate');

const idOf = (value) => String(value?._id || value || '');
const fields = ['departureDate', 'arrivalDate'];
const equivalent = (before, key, value) => {
  if (['routeId', 'busId', 'driverId'].includes(key)) return idOf(before[key]) === idOf(value);
  if (key === 'recurringDays') return fingerprint(normalizeRunningDays(before[key]).sort()) === fingerprint(normalizeRunningDays(value).sort());
  if (key === 'isCancellationAllowed') return (before[key] !== false) === value;
  if (key === 'ridePlanService') {
    const defaults = { enabled: false, timezone: 'Asia/Kolkata' };
    return fingerprint({ ...defaults, ...before[key] }) === fingerprint({ ...defaults, ...value });
  }
  return fingerprint(before[key] ?? null) === fingerprint(value ?? null);
};
const timingOnly = (before, input) => before && input && Object.keys(input).every((key) => fields.includes(key) || equivalent(before, key, input[key]));
const changed = (before, after) => fields.some((key) => new Date(before[key]).getTime() !== new Date(after[key]).getTime());

function scheduleTimingPlan(before, payload, paired, returnInput, returnEnabled) {
  if (!timingOnly(before, payload) || returnEnabled !== undefined && returnEnabled !== Boolean(paired)) return null;
  if (returnInput && !timingOnly(paired, returnInput)) return null;
  const changes = [{ before, after: { ...before, ...payload } }, ...(paired ? [{ before: paired, after: { ...paired, ...returnInput } }] : [])];
  if (!changes.some((row) => changed(row.before, row.after))) return null;
  for (const row of changes) {
    const invalid = validateScheduleWindow(row.after.departureDate, row.after.arrivalDate).error;
    if (invalid) fail('INVALID_TIMING', invalid, 400);
    if (getServiceDateKey(row.before.departureDate) !== getServiceDateKey(row.after.departureDate)) return null;
  }
  if (paired) {
    const invalid = buildReturnScheduleConfig({ outbound: { ...changes[0].after, reverseRouteId: paired.routeId },
      returnSchedule: changes[1].after, recurringConfig: { isRecurring: before.isRecurring, recurringDays: before.recurringDays } }).error;
    if (invalid) fail('INVALID_TIMING', invalid, 400);
  }
  return changes.filter((row) => changed(row.before, row.after));
}

function instanceTiming(instance, schedule) {
  const departure = schedule.isRecurring ? combineServiceDateAndClock(getServiceDateKey(instance.plannedDepartureTime), schedule.departureDate) : new Date(schedule.departureDate);
  return { plannedDepartureTime: departure, plannedArrivalTime: new Date(departure.getTime() +
    new Date(schedule.arrivalDate).getTime() - new Date(schedule.departureDate).getTime()) };
}

module.exports = { scheduleTimingPlan, instanceTiming, idOf };
