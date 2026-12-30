const test = require('node:test');
const assert = require('node:assert/strict');
const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const { OVERDUE_GRACE_MS } = require('../utils/completeOverdueJourneys');

const now = new Date('2026-11-04T12:00:00Z');
const cutoff = new Date(now.getTime() - OVERDUE_GRACE_MS);
const valueOf = (value) => value?._id || (value instanceof Date ? value.getTime() : value);
const matches = (row, filter) => Object.entries(filter).every(([key, expected]) => {
  if (key === '$or') return expected.some((part) => matches(row, part));
  const actual = valueOf(row[key]);
  if (expected?.$lte) return actual != null && actual <= valueOf(expected.$lte);
  if (expected?.$in) return expected.$in.includes(actual);
  return actual === valueOf(expected);
});
const query = (rows) => ({ populate() { return this; }, lean: async () => rows });

function setup(t, instances = [], schedules = []) {
  const events = [];
  for (const [model, rows] of [[JourneyInstance, instances], [Schedule, schedules]]) {
    t.mock.method(model, 'find', (filter) => query(rows.filter((row) => matches(row, filter))));
    t.mock.method(model, 'updateOne', async (filter, update) => {
      const row = rows.find((item) => matches(item, filter));
      if (!row) return { modifiedCount: 0 };
      Object.assign(row, update.$set);
      return { modifiedCount: 1 };
    });
  }
  t.mock.method(JourneyInstance, 'exists', async (filter) => instances.some((row) => matches(row, filter)));
  t.mock.method(require('../utils/notifyJourneyStarted'), 'emitJourneyStatus', (...args) => events.push(args));
  t.mock.method(require('../utils/socket'), 'emitDutyStatusUpdated', () => {});
  const path = require.resolve('../utils/completeOverdueJourneys');
  delete require.cache[path];
  t.after(() => delete require.cache[path]);
  return { complete: require(path).completeOverdueJourneys, events };
}

test('auto-end uses scheduled arrival plus exactly ten hours, including emergency masters', async (t) => {
  const schedule = { _id: 'master', status: 'EMERGENCY' };
  const instance = { _id: 'old', scheduleId: schedule, driverId: 'driver', status: 'ONGOING', plannedArrivalTime: cutoff };
  const recent = { _id: 'recent', scheduleId: 'another', status: 'ONGOING', plannedArrivalTime: new Date(cutoff.getTime() + 1) };
  const f = setup(t, [instance, recent], [schedule]);
  assert.equal(await f.complete({ now }), 1);
  assert.equal(instance.status, 'COMPLETED');
  assert.equal(instance.dutyStatus, 'COMPLETED');
  assert.equal(instance.actualArrivalTime, now);
  assert.equal(schedule.status, 'ACTIVE');
  assert.equal(recent.status, 'ONGOING');
  assert.equal(f.events.length, 1);
  assert.equal(await f.complete({ now }), 0);
  assert.equal(f.events.length, 1);
});

test('cleanup releases either the assigned driver or bus and preserves unrelated ongoing trips', async (t) => {
  const rows = [
    { _id: 'driver-trip', driverId: 'driver', busId: 'other', status: 'ONGOING', plannedArrivalTime: cutoff },
    { _id: 'bus-trip', driverId: 'other', busId: 'bus', status: 'ONGOING', plannedArrivalTime: cutoff },
    { _id: 'unrelated', driverId: 'other', busId: 'other', status: 'ONGOING', plannedArrivalTime: cutoff },
    { _id: 'scheduled', driverId: 'driver', status: 'SCHEDULED', plannedArrivalTime: cutoff },
  ];
  const f = setup(t, rows);
  assert.equal(await f.complete({ now, driverId: 'driver', busId: 'bus' }), 2);
  assert.equal(rows[2].status, 'ONGOING');
  assert.equal(rows[3].status, 'SCHEDULED');
});

for (const status of ['IN_TRANSIT', 'HALTED_AT_STOP', 'EMERGENCY']) test(`legacy ${status} trips also auto-end`, async (t) => {
  const schedule = { _id: 'legacy', status, arrivalDate: cutoff };
  const f = setup(t, [], [schedule]);
  assert.equal(await f.complete({ now }), 1);
  assert.equal(schedule.status, 'COMPLETED');
  assert.equal(schedule.actualEndTime, now);
});

test('an old master arrival date cannot end a current dated trip or reset its active master', async (t) => {
  const schedule = { _id: 'master', status: 'IN_TRANSIT', arrivalDate: cutoff };
  const current = { _id: 'today', scheduleId: schedule, status: 'ONGOING', plannedArrivalTime: now };
  const f = setup(t, [current], [schedule]);
  assert.equal(await f.complete({ now }), 0);
  assert.equal(schedule.status, 'IN_TRANSIT');
  assert.equal(current.status, 'ONGOING');
});
