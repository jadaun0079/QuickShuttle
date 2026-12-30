const test = require('node:test');
const assert = require('node:assert/strict');
const { getAdminDutyPatch, VALID_DUTY_STATUSES } = require('../utils/adminDutyStatus');
const JourneyInstance = require('../models/JourneyInstance');
const Schedule = require('../models/Schedule');

test('accepting cancelled duty reopens the dated trip without modifying its dates', () => {
  const instance = { status: 'CANCELLED', dutyStatus: 'CANCELLED_BY_SYSTEM', attemptCount: 3 };
  const patch = getAdminDutyPatch(instance, 'ACCEPTED');
  assert.equal(patch.status, 'SCHEDULED');
  assert.equal(patch.dutyStatus, 'ACCEPTED');
  assert.equal(patch.attemptCount, 3);
  assert.equal(patch.actualDepartureTime, null);
  assert.equal(patch.actualArrivalTime, null);
  assert.equal(patch.escalationCallNextRetryAt, null);
  assert.equal(patch.plannedDepartureTime, undefined);
  assert.equal(instance.status, 'CANCELLED');
});

test('duty overrides retain ongoing/completed trip state and validate choices', () => {
  for (const status of ['ONGOING', 'COMPLETED', 'SCHEDULED']) {
    for (const duty of VALID_DUTY_STATUSES) {
      assert.equal(getAdminDutyPatch({ status }, duty).status, undefined);
    }
  }
  assert.throws(() => getAdminDutyPatch({}, 'NO_TRIP_TODAY'), /Invalid/);
  assert.equal(getAdminDutyPatch({}, 'PENDING').attemptCount, 0);
});

async function setupController(t, { recurring = true, missing = false } = {}) {
  const refunds = require('../utils/tripCancellationRefunds');
  const notifications = require('../utils/driverNotificationHelper');
  const emails = require('../utils/tripStatusEmailService');
  const socket = require('../utils/socket');
  const cleared = [];
  const emitted = [];
  const masterWrites = [];
  let saves = 0;
  const instance = {
    _id: 'today', scheduleId: 'master', driverId: 'driver',
    routeId: 'route', busId: 'bus', status: 'CANCELLED',
    dutyStatus: 'CANCELLED_BY_SYSTEM', attemptCount: 3,
    date: new Date('2026-09-21T02:15:00Z'),
    plannedDepartureTime: new Date('2026-09-21T02:15:00Z'),
    plannedArrivalTime: new Date('2026-09-21T04:00:00Z'),
    async save() { saves += 1; },
    async populate() { return this; },
  };
  t.mock.method(JourneyInstance, 'findOne', async (filter) => {
    assert.deepEqual(filter, { _id: 'today', scheduleId: 'master' });
    return missing ? null : instance;
  });
  t.mock.method(JourneyInstance, 'find', () => ({ select: async () => [] }));
  t.mock.method(Schedule, 'findById', () => ({ select: () => ({ lean: async () => ({ isRecurring: recurring }) }) }));
  t.mock.method(Schedule, 'updateOne', async (filter, patch) => { masterWrites.push({ filter, patch }); });
  t.mock.method(refunds, 'clearDeferredTripCancellationRefunds', async (args) => { cleared.push(args); });
  t.mock.method(refunds, 'refundConfirmedBookingsForCancelledTrip', async () => assert.fail('must not issue refunds'));
  t.mock.method(notifications, 'createDriverNotification', async () => {});
  t.mock.method(emails, 'sendTripStatusEmailsForBookings', async () => {});
  t.mock.method(socket, 'getIO', () => ({
    to: () => ({ emit: (event, payload) => emitted.push({ event, payload }) }),
    emit: (event, payload) => emitted.push({ event, payload }),
  }));
  t.mock.method(socket, 'emitToDriver', () => {});
  t.mock.method(console, 'info', () => {});
  const controllerPath = require.resolve('../controllers/adminController');
  delete require.cache[controllerPath];
  const { updateScheduleInstance } = require(controllerPath);
  t.after(() => { delete require.cache[controllerPath]; });
  const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  return { instance, cleared, emitted, masterWrites, res, saves: () => saves,
    run: (dutyStatus = 'ACCEPTED') => updateScheduleInstance({
      params: { id: 'master', instanceId: 'today' }, body: { dutyStatus }, user: { _id: 'admin' },
    }, res) };
}

test('admin endpoint restores recurring occurrence and emits dated accepted state only', async (t) => {
  const flow = await setupController(t);
  await flow.run();
  assert.equal(flow.res.code, 200, JSON.stringify(flow.res.body));
  assert.equal(flow.instance.status, 'SCHEDULED');
  assert.equal(flow.instance.dutyStatus, 'ACCEPTED');
  assert.equal(flow.saves(), 1);
  assert.equal(flow.masterWrites.length, 0);
  assert.deepEqual(flow.cleared, [{ journeyInstanceId: 'today', notifyPassengers: true }]);
  assert.ok(flow.emitted.some(({ event, payload }) => event === 'schedule:duty_status_updated' &&
    payload.journeyInstanceId === 'today' && payload.journeyStatus === 'SCHEDULED' && payload.dutyStatus === 'ACCEPTED'));
});

test('one-off override keeps master and instance acceptance consistent', async (t) => {
  const flow = await setupController(t, { recurring: false });
  await flow.run();
  assert.equal(flow.res.code, 200);
  assert.equal(flow.masterWrites[0].patch.$set.status, 'SCHEDULED');
  assert.equal(flow.masterWrites[0].patch.$set.dutyStatus, 'ACCEPTED');
});

test('unknown duty values and mismatched occurrence never save', async (t) => {
  const flow = await setupController(t);
  await flow.run('NO_TRIP_TODAY');
  assert.equal(flow.res.code, 400);
  assert.equal(flow.saves(), 0);
});

test('an occurrence not belonging to the supplied schedule is rejected', async (t) => {
  const flow = await setupController(t, { missing: true });
  await flow.run();
  assert.equal(flow.res.code, 404);
  assert.equal(flow.saves(), 0);
});
