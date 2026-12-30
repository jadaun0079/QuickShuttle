const test = require('node:test');
const assert = require('node:assert/strict');
const JourneyInstance = require('../models/JourneyInstance');
const Schedule = require('../models/Schedule');
const { acceptJourneyDuty } = require('../utils/acceptJourneyDuty');

const now = new Date('2026-09-10T09:39:00Z');
const instance = {
  _id: 'today', scheduleId: 'master', driverId: 'driver',
  plannedDepartureTime: new Date('2026-09-10T10:00:00Z'),
  status: 'SCHEDULED', dutyStatus: 'ALERT_2', attemptCount: 2,
};
const query = (value) => ({ lean: async () => value, sort() { return this; } });

test('manual acceptance between reminders persists the specific daily instance', async (t) => {
  t.mock.method(JourneyInstance, 'findOne', (filter) => {
    assert.deepEqual(filter, { _id: 'today', driverId: 'driver' });
    return query(instance);
  });
  t.mock.method(JourneyInstance, 'findOneAndUpdate', (filter, patch) => {
    assert.equal(filter._id, 'today');
    assert.equal(filter.driverId, 'driver');
    assert.equal(filter.status, 'SCHEDULED');
    assert.equal(filter.plannedDepartureTime, instance.plannedDepartureTime);
    assert.equal(patch.$set.dutyStatus, 'ACCEPTED');
    assert.equal(patch.$set.lastAlertSentAt, undefined);
    return query({ ...instance, dutyStatus: 'ACCEPTED' });
  });
  t.mock.method(Schedule, 'updateOne', async (filter) => {
    assert.equal(filter._id, 'master');
    assert.deepEqual(filter.isRecurring, { $ne: true });
  });
  const result = await acceptJourneyDuty('today', 'driver', now);
  assert.equal(result.status, 200);
  assert.equal(result.data.journeyId, 'today');
  assert.equal(result.data.dutyStatus, 'ACCEPTED');
});

test('repeat acceptance succeeds after the window without a second instance write', async (t) => {
  t.mock.method(JourneyInstance, 'findOne', () => query({ ...instance, dutyStatus: 'ACCEPTED' }));
  t.mock.method(JourneyInstance, 'findOneAndUpdate', () => assert.fail('must be idempotent'));
  t.mock.method(Schedule, 'updateOne', async () => {});
  assert.equal((await acceptJourneyDuty('today', 'driver', new Date('2026-09-10T10:05:00Z'))).status, 200);
});

test('expired duty and cancelled journeys never report successful acceptance', async (t) => {
  t.mock.method(JourneyInstance, 'findOne', () => query(instance));
  t.mock.method(JourneyInstance, 'findOneAndUpdate', () => assert.fail('expired duty cannot write'));
  assert.equal((await acceptJourneyDuty('today', 'driver', new Date('2026-09-10T09:45:00Z'))).status, 409);
  t.mock.method(JourneyInstance, 'findOne', () => query({ ...instance, status: 'CANCELLED', dutyStatus: 'ACCEPTED' }));
  assert.equal((await acceptJourneyDuty('today', 'driver', now)).status, 409);
});

test('cancellation or reassignment winning the database race returns conflict', async (t) => {
  t.mock.method(JourneyInstance, 'findOne', () => query(instance));
  t.mock.method(JourneyInstance, 'findOneAndUpdate', () => query(null));
  t.mock.method(Schedule, 'updateOne', () => assert.fail('must not update master'));
  assert.equal((await acceptJourneyDuty('today', 'driver', now)).status, 409);
});

test('a master reference resolves to the assigned daily instance', async (t) => {
  let reads = 0;
  t.mock.method(JourneyInstance, 'findOne', (filter) => {
    if (++reads === 1) return query(null);
    assert.equal(filter.scheduleId, 'master');
    assert.equal(filter.driverId, 'driver');
    return query(instance);
  });
  t.mock.method(Schedule, 'findOne', () => query({ _id: 'master', isRecurring: true }));
  t.mock.method(JourneyInstance, 'findOneAndUpdate', () => query({ ...instance, dutyStatus: 'ACCEPTED' }));
  t.mock.method(Schedule, 'updateOne', async (filter) => assert.deepEqual(filter.isRecurring, { $ne: true }));
  assert.equal((await acceptJourneyDuty('master', 'driver', now)).data.journeyId, 'today');
});

test('another driver cannot accept the journey', async (t) => {
  t.mock.method(JourneyInstance, 'findOne', (filter) => {
    assert.equal(filter.driverId, 'other-driver');
    return query(null);
  });
  t.mock.method(Schedule, 'findOne', (filter) => {
    assert.equal(filter.driverId, 'other-driver');
    return query(null);
  });
  t.mock.method(JourneyInstance, 'findOneAndUpdate', () => assert.fail('unauthorized write'));
  assert.equal((await acceptJourneyDuty('today', 'other-driver', now)).status, 404);
});
