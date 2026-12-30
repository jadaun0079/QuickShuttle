const test = require('node:test');
const assert = require('node:assert/strict');
const {
  chooseCanonicalInstance,
  findHistoricalInstanceForLegacyBooking,
  getLocalServiceDateKey,
} = require('../utils/recurringJourneyMaintenance');
const {
  dutyTimeline,
  shouldEscalateOfflineDriverAtFirstAlert,
} = require('../utils/cronJobs');
const {
  combineServiceDateAndClock,
} = require('../utils/serviceDate');
const { parseNotification } = require('../utils/msg91Helper');
const {
  buildRecurringInstancePatch,
} = require('../utils/generateInstancesForSchedule');

test('recurring service date key groups timestamps on the same local day', () => {
  assert.equal(
    getLocalServiceDateKey(new Date(2026, 6, 29, 0, 0, 0)),
    '2026-07-29',
  );
  assert.equal(
    getLocalServiceDateKey(new Date(2026, 6, 29, 15, 55, 0)),
    '2026-07-29',
  );
  assert.equal(getLocalServiceDateKey('2026-07-28T18:30:00.000Z'), '2026-07-29');
  assert.equal(getLocalServiceDateKey('2026-07-29T00:00:00.000Z'), '2026-07-29');
});

test('duplicate repair preserves the operationally strongest daily instance', () => {
  const canonical = chooseCanonicalInstance([
    { _id: 'scheduled', status: 'SCHEDULED', dutyStatus: 'PENDING', createdAt: 1 },
    { _id: 'accepted', status: 'SCHEDULED', dutyStatus: 'ACCEPTED', createdAt: 2 },
    { _id: 'ongoing', status: 'ONGOING', dutyStatus: 'ACCEPTED', createdAt: 3 },
  ]);
  assert.equal(canonical._id, 'ongoing');
});

test('duplicate repair prefers the row linked to bookings when states match', () => {
  const counts = new Map([['with-bookings', 2]]);
  const canonical = chooseCanonicalInstance([
    { _id: 'empty', status: 'SCHEDULED', dutyStatus: 'PENDING', createdAt: 1 },
    { _id: 'with-bookings', status: 'SCHEDULED', dutyStatus: 'PENDING', createdAt: 2 },
  ], counts);
  assert.equal(canonical._id, 'with-bookings');
});

test('duty reminders fit inside the shared 15-minute acceptance window', () => {
  assert.deepEqual(dutyTimeline, {
    alert1MinutesBefore: 30,
    alert2MinutesBefore: 28,
    alert3MinutesBefore: 26,
    escalationResponseWindowSeconds: 20,
  });
});

test('an offline driver escalates on the first duty alert', () => {
  assert.equal(
    shouldEscalateOfflineDriverAtFirstAlert({ driverId: { isOnline: false } }),
    true,
  );
  assert.equal(
    shouldEscalateOfflineDriverAtFirstAlert({ driverId: { isOnline: true } }),
    false,
  );
  assert.equal(shouldEscalateOfflineDriverAtFirstAlert({}), false);
});

test('legacy recurring booking backfill only selects one historical terminal instance', () => {
  const booking = {
    scheduleId: 'schedule-1',
    createdAt: new Date(2026, 4, 29, 12, 0),
  };
  const selected = findHistoricalInstanceForLegacyBooking(
    booking,
    [
      {
        _id: 'instance-1',
        scheduleId: 'schedule-1',
        plannedDepartureTime: new Date(2026, 4, 29, 10, 0),
        status: 'COMPLETED',
      },
      {
        _id: 'future-instance',
        scheduleId: 'schedule-1',
        plannedDepartureTime: new Date(2026, 5, 1, 10, 0),
        status: 'SCHEDULED',
      },
    ],
    new Date(2026, 6, 1),
  );
  assert.equal(selected?._id, 'instance-1');
});

test('recurring clock composition is stable for early India departures', () => {
  const sourceClock = new Date('2026-07-22T19:30:00.000Z');
  assert.equal(
    combineServiceDateAndClock('2026-07-29', sourceClock).toISOString(),
    '2026-07-28T19:30:00.000Z',
  );
});

test('MSG91 call failure notification exposes the provider error', () => {
  assert.deepEqual(
    parseNotification({
      code: 'VOICE_UNREACHABLE',
      failureReason: 'User Unreachable',
    }),
    {
      errorCode: 'VOICE_UNREACHABLE',
      errorMessage: 'User Unreachable',
    },
  );
});

test('recurring master edits refresh only a non-operational daily instance', () => {
  const patch = buildRecurringInstancePatch({
    previousSchedule: { routeId: 'route-old', busId: 'bus-old', driverId: 'driver-old' },
    existing: {
      serviceDateKey: '2026-07-29',
      routeId: 'route-old',
      busId: 'bus-old',
      driverId: 'driver-old',
      status: 'SCHEDULED',
      dutyStatus: 'ALERT_2',
      plannedDepartureTime: new Date('2026-07-29T04:00:00.000Z'),
      plannedArrivalTime: new Date('2026-07-29T05:00:00.000Z'),
    },
    schedule: {
      routeId: 'route-new',
      busId: 'bus-new',
      driverId: 'driver-new',
    },
    dateOnly: new Date('2026-07-28T18:30:00.000Z'),
    serviceDateKey: '2026-07-29',
    plannedDepartureTime: new Date('2026-07-29T04:30:00.000Z'),
    plannedArrivalTime: new Date('2026-07-29T05:30:00.000Z'),
  });

  assert.equal(patch.driverId, 'driver-new');
  assert.equal(patch.dutyStatus, 'PENDING');
  assert.equal(patch.attemptCount, 0);
  assert.equal(patch.escalationCallSid, null);
  assert.equal(patch.plannedDepartureTime.toISOString(), '2026-07-29T04:30:00.000Z');
});

test('a day with a custom time keeps that time when duty is still pending', () => {
  const customDeparture = new Date('2026-07-29T10:25:00.000Z');
  const customArrival = new Date('2026-07-29T11:25:00.000Z');
  const patch = buildRecurringInstancePatch({
    existing: {
      serviceDateKey: '2026-07-29',
      routeId: 'route-old',
      busId: 'bus-old',
      driverId: 'driver-old',
      status: 'SCHEDULED',
      dutyStatus: 'ALERT_2',
      hasCustomScheduleTime: true,
      plannedDepartureTime: customDeparture,
      plannedArrivalTime: customArrival,
    },
    schedule: {
      routeId: 'route-old',
      busId: 'bus-old',
      driverId: 'driver-old',
    },
    dateOnly: new Date('2026-07-28T18:30:00.000Z'),
    serviceDateKey: '2026-07-29',
    plannedDepartureTime: new Date('2026-07-29T04:30:00.000Z'),
    plannedArrivalTime: new Date('2026-07-29T05:30:00.000Z'),
  });

  assert.equal(patch.plannedDepartureTime, undefined);
  assert.equal(patch.plannedArrivalTime, undefined);
  assert.equal(patch.dutyStatus, undefined);
});

test('recurring generation preserves an accepted daily instance', () => {
  const patch = buildRecurringInstancePatch({
    existing: {
      serviceDateKey: '2026-07-29',
      routeId: 'route-old',
      busId: 'bus-old',
      driverId: 'driver-old',
      status: 'SCHEDULED',
      dutyStatus: 'ACCEPTED',
      plannedDepartureTime: new Date('2026-07-29T04:00:00.000Z'),
      plannedArrivalTime: new Date('2026-07-29T05:00:00.000Z'),
    },
    schedule: {
      routeId: 'route-new',
      busId: 'bus-new',
      driverId: 'driver-new',
    },
    dateOnly: new Date('2026-07-28T18:30:00.000Z'),
    serviceDateKey: '2026-07-29',
    plannedDepartureTime: new Date('2026-07-29T04:30:00.000Z'),
    plannedArrivalTime: new Date('2026-07-29T05:30:00.000Z'),
  });

  assert.deepEqual(patch, {});
});
