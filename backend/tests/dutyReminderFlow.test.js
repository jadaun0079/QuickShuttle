const test = require('node:test');
const assert = require('node:assert/strict');
const JourneyInstance = require('../models/JourneyInstance');
const Schedule = require('../models/Schedule');
const notifications = require('../utils/driverNotificationHelper');
const socket = require('../utils/socket');

test('offline drivers receive three reminders; an acceptance racing the next reminder wins', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-09-10T09:30:00Z') });
  const alerts = [];
  const record = {
    _id: 'instance', scheduleId: 'master', status: 'SCHEDULED',
    dutyStatus: 'PENDING', attemptCount: 0,
    plannedDepartureTime: new Date('2026-09-10T10:00:00Z'),
    driverId: { _id: 'driver', isOnline: false },
  };
  const query = (value) => ({
    exec: async () => value, lean: async () => value,
    select() { return this; },
  });
  t.mock.method(notifications, 'createDriverNotification', async (data) => { alerts.push(data); });
  t.mock.method(socket, 'getIO', () => ({ to() { return this; }, emit() {} }));
  t.mock.method(Schedule, 'findById', () => query({ isRecurring: true }));
  t.mock.method(Schedule, 'updateOne', () => query(null));
  t.mock.method(JourneyInstance, 'findById', () => query({ ...record }));
  t.mock.method(JourneyInstance, 'findOneAndUpdate', (filter, patch) => {
    if (filter.dutyStatus !== record.dutyStatus) return query(null);
    Object.assign(record, patch.$set);
    return query({ ...record });
  });
  const { processInstance } = require('../utils/cronJobs');
  for (const clock of ['09:30:00', '09:32:00', '09:34:00']) {
    const now = new Date('2026-09-10T' + clock + 'Z');
    t.mock.timers.setTime(now.getTime());
    await processInstance({ ...record }, now);
  }
  assert.deepEqual(alerts.map((alert) => alert.meta.attempt), [1, 2, 3]);
  assert.equal(record.dutyStatus, 'ALERT_3');

  record.dutyStatus = 'ALERT_1';
  const staleSnapshot = { ...record };
  record.dutyStatus = 'ACCEPTED';
  const before = alerts.length;
  await processInstance(staleSnapshot, new Date('2026-09-10T09:40:00Z'));
  assert.equal(record.dutyStatus, 'ACCEPTED');
  assert.equal(alerts.length, before);
  await processInstance({ ...record }, new Date('2026-09-10T09:46:00Z'));
  assert.equal(alerts.length, before);
});
