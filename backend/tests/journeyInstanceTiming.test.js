const test = require('node:test');
const assert = require('node:assert/strict');
const JourneyInstance = require('../models/JourneyInstance');
const {
  buildJourneyInstanceTimingPatch,
} = require('../utils/journeyInstanceTiming');
const {
  buildRecurringInstancePatch,
  generateInstancesForSchedule,
} = require('../utils/generateInstancesForSchedule');

const schedule = {
  _id: 'master', routeId: 'route', busId: 'bus', driverId: 'driver',
  isRecurring: true, status: 'ACTIVE',
  departureDate: new Date('2026-09-28T04:30:00Z'),
  arrivalDate: new Date('2026-09-28T05:30:00Z'),
  recurringDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
  validFrom: new Date('2026-09-27T18:30:00Z'),
};
const original = () => ({
  _id: 'edited-day', scheduleId: schedule._id,
  routeId: schedule.routeId, busId: schedule.busId, driverId: schedule.driverId,
  status: 'SCHEDULED', dutyStatus: 'PENDING',
  date: new Date('2026-09-27T18:30:00Z'), serviceDateKey: '2026-09-28',
  plannedDepartureTime: schedule.departureDate,
  plannedArrivalTime: schedule.arrivalDate,
});
const newTimes = {
  plannedDepartureTime: '2026-09-28T06:00:00Z',
  plannedArrivalTime: '2026-09-28T08:30:00Z',
};

test('10–11 AM day edit becomes 11:30 AM–2 PM without changing its master', () => {
  const instance = original();
  const patch = buildJourneyInstanceTimingPatch(instance, newTimes, true);
  assert.equal(patch.hasCustomScheduleTime, true);
  assert.equal(patch.serviceDateKey, '2026-09-28');
  assert.equal(patch.date.toISOString(), '2026-09-27T18:30:00.000Z');
  assert.equal(patch.plannedDepartureTime.toISOString(), new Date(newTimes.plannedDepartureTime).toISOString());
  assert.equal(patch.plannedArrivalTime.toISOString(), new Date(newTimes.plannedArrivalTime).toISOString());
  assert.equal(instance.plannedDepartureTime, schedule.departureDate);
  assert.equal(schedule.departureDate.toISOString(), '2026-09-28T04:30:00.000Z');
});

test('date-only edits move both clocks and keep the original recurrence slot across further edits', () => {
  const instance = original();
  Object.assign(instance, buildJourneyInstanceTimingPatch(instance, { date: '2026-10-04' }, true));
  assert.equal(instance.plannedDepartureTime.toISOString(), '2026-10-04T04:30:00.000Z');
  assert.equal(instance.plannedArrivalTime.toISOString(), '2026-10-04T05:30:00.000Z');
  assert.equal(instance.recurrenceDateKey, '2026-09-28');
  Object.assign(instance, buildJourneyInstanceTimingPatch(instance, { date: '2026-10-11' }, true));
  assert.equal(instance.serviceDateKey, '2026-10-11');
  assert.equal(instance.recurrenceDateKey, '2026-09-28');
});

test('overnight arrivals retain their next-day date', () => {
  const patch = buildJourneyInstanceTimingPatch(original(), {
    date: '2026-10-04',
    plannedDepartureTime: '2026-10-04T23:30:00+05:30',
    plannedArrivalTime: '2026-10-05T02:00:00+05:30',
  }, true);
  assert.equal(patch.serviceDateKey, '2026-10-04');
  assert.equal(patch.plannedArrivalTime - patch.plannedDepartureTime, 150 * 60000);
});

test('one-off time edits retain their existing day identity and do not become recurring overrides', () => {
  const instance = { ...original(), date: new Date('2026-09-28T00:00:00Z') };
  const patch = buildJourneyInstanceTimingPatch(instance, newTimes, false);
  assert.equal(patch.date.getTime(), instance.date.getTime());
  assert.equal(patch.hasCustomScheduleTime, undefined);
  assert.equal(patch.recurrenceDateKey, undefined);
});

test('invalid dates, date/clock mismatches and backwards arrivals reject with 400', () => {
  for (const body of [
    { date: '2026-02-30' },
    { date: '2026-09-31' },
    { date: 'tomorrow' },
    { plannedDepartureTime: 'invalid' },
    { plannedArrivalTime: 'invalid' },
    { date: '2026-10-04', ...newTimes },
    { plannedArrivalTime: '2026-09-28T04:00:00Z' },
  ]) {
    assert.throws(() => buildJourneyInstanceTimingPatch(original(), body, true), { status: 400 });
  }
  assert.deepEqual(buildJourneyInstanceTimingPatch(original(), { dutyStatus: 'ACCEPTED' }, true), {});
});

test('generator refresh preserves the moved day and clock even after bus reassignment', () => {
  const instance = original();
  Object.assign(instance, buildJourneyInstanceTimingPatch(instance, { date: '2026-10-04' }, true));
  const patch = buildRecurringInstancePatch({
    existing: instance, schedule: { ...schedule, busId: 'new-bus' },
    previousSchedule: schedule,
    dateOnly: original().date, serviceDateKey: '2026-09-28',
    plannedDepartureTime: schedule.departureDate, plannedArrivalTime: schedule.arrivalDate,
  });
  assert.equal(patch.busId, 'new-bus');
  for (const key of ['date', 'serviceDateKey', 'plannedDepartureTime', 'plannedArrivalTime']) {
    assert.equal(patch[key], undefined, key);
  }
});

const matches = (row, query) => Object.entries(query).every(([key, value]) => {
  if (key === '$or') return value.some((part) => matches(row, part));
  const actual = row[key];
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.entries(value).every(([operator, expected]) => {
      if (operator === '$gte') return actual >= expected;
      if (operator === '$lt') return actual < expected;
      if (operator === '$lte') return actual <= expected;
      if (operator === '$ne') return actual !== expected;
      if (operator === '$in') return expected.some((item) => item == actual);
      assert.fail(`Unexpected operator: ${operator}`);
    });
  }
  return actual instanceof Date ? actual.getTime() === value.getTime() : actual === value;
});

test('generation never recreates the original day or deletes an explicitly moved off-day', async (t) => {
  const edited = original();
  Object.assign(edited, buildJourneyInstanceTimingPatch(edited, { date: '2026-10-04' }, true));
  const rows = [edited];
  t.mock.method(JourneyInstance, 'findOne', (query) => ({ select: async () => rows.find((row) => matches(row, query)) }));
  t.mock.method(JourneyInstance, 'find', (query) => ({
    select: async () => rows.filter((row) => matches(row, query)),
    sort: async () => rows.filter((row) => matches(row, query)),
  }));
  t.mock.method(JourneyInstance, 'updateOne', async (query, update, options) => {
    const row = rows.find((item) => matches(item, query));
    if (row) { Object.assign(row, update.$set); return { upsertedCount: 0 }; }
    assert.equal(options?.upsert, true);
    rows.push({ _id: `day-${rows.length}`, ...update.$setOnInsert, ...update.$set });
    return { upsertedCount: 1 };
  });
  t.mock.method(JourneyInstance, 'deleteMany', async () => assert.fail('must not remove the custom off-day'));
  const options = { windowDays: 8, referenceDate: schedule.departureDate };
  await generateInstancesForSchedule(schedule, options);
  const again = await generateInstancesForSchedule(schedule, options);
  assert.equal(again.createdCount, 0);
  assert.equal(rows.length, 6);
  assert.equal(rows.filter((row) => row.serviceDateKey === '2026-09-28').length, 0);
  assert.equal(edited.serviceDateKey, '2026-10-04');
  const nextDay = rows.find((row) => row.serviceDateKey === '2026-09-29');
  assert.equal(nextDay.plannedDepartureTime.toISOString(), '2026-09-29T04:30:00.000Z');
  assert.equal(nextDay.plannedArrivalTime.toISOString(), '2026-09-29T05:30:00.000Z');
});

test('legacy UTC-midnight instance is reused, not duplicated by service-day normalization', async (t) => {
  const row = { ...original(), date: new Date('2026-09-28T00:00:00Z'), serviceDateKey: null };
  t.mock.method(JourneyInstance, 'findOne', (query) => ({ select: async () => matches(row, query) ? row : null }));
  t.mock.method(JourneyInstance, 'find', () => ({ select: async () => [row] }));
  t.mock.method(JourneyInstance, 'updateOne', async (query, update, options) => {
    assert.equal(options?.upsert, undefined);
    Object.assign(row, update.$set);
  });
  const result = await generateInstancesForSchedule(schedule, { windowDays: 1, referenceDate: schedule.departureDate });
  assert.equal(result.createdCount, 0);
  assert.equal(row.serviceDateKey, '2026-09-28');
});

test('legacy epoch validUntil does not block a recurring return occurrence', async (t) => {
  let inserted = null;
  t.mock.method(JourneyInstance, 'findOne', () => ({ select: async () => null }));
  t.mock.method(JourneyInstance, 'find', () => ({
    select: async () => [],
    sort: async () => inserted ? [inserted] : [],
  }));
  t.mock.method(JourneyInstance, 'updateOne', async (_query, update, options) => {
    assert.equal(options?.upsert, true);
    inserted = { ...update.$setOnInsert, ...update.$set };
    return { upsertedCount: 1 };
  });

  const result = await generateInstancesForSchedule({
    ...schedule,
    validUntil: new Date(0),
  }, {
    windowDays: 1,
    referenceDate: new Date('2026-10-05T02:30:00.000Z'),
  });

  assert.equal(result.createdCount, 1);
  assert.equal(inserted.serviceDateKey, '2026-10-05');
});
