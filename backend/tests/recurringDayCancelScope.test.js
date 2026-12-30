const test = require('node:test');
const assert = require('node:assert/strict');
const JourneyInstance = require('../models/JourneyInstance');
const Schedule = require('../models/Schedule');

const query = (value) => {
  const result = { then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
  for (const method of ['select', 'populate', 'sort', 'limit', 'lean', 'exec']) {
    result[method] = () => result;
  }
  return result;
};
const response = () => ({
  code: 200,
  status(code) { this.code = code; return this; },
  json(body) { this.body = body; return this; },
});
const loadController = (t, name) => {
  const path = require.resolve(`../controllers/${name}`);
  delete require.cache[path];
  t.after(() => { delete require.cache[path]; });
  return require(path);
};

// One recurring instance on 29th; DB also holds sibling instances for 30th and 31st.
const buildTarget = () => ({
  _id: 'day29',
  scheduleId: 'master',
  routeId: 'route',
  busId: 'bus',
  driverId: 'driver',
  status: 'SCHEDULED',
  dutyStatus: 'PENDING',
  attemptCount: 0,
  serviceDateKey: '2026-09-29',
  plannedDepartureTime: new Date('2026-09-29T08:58:00Z'), // 14:28 IST
  plannedArrivalTime: new Date('2026-09-29T09:58:00Z'),
  date: new Date('2026-09-28T18:30:00Z'),
  async save() {},
  async populate() { return this; },
});

test('cancelling one recurring day only targets that day (no cascade to future days)', async (t) => {
  const target = buildTarget();
  let findFilter = null;
  let cancelledIds = null;

  t.mock.method(JourneyInstance, 'findOne', () => query(target));
  // cancelSameDayScheduleInstances uses .find() with the selected service day.
  t.mock.method(JourneyInstance, 'find', (filter) => {
    findFilter = filter;
    return query([{ _id: 'day29', scheduleId: 'master', driverId: 'driver', status: 'SCHEDULED' }]);
  });
  t.mock.method(JourneyInstance, 'updateMany', async (filter) => {
    cancelledIds = filter?._id?.$in || null;
    return { modifiedCount: (filter?._id?.$in || []).length };
  });
  // Recurring schedule with no paired return trip.
  t.mock.method(Schedule, 'findById', () => query({ _id: 'master', isRecurring: true, pairedScheduleId: null }));

  t.mock.method(require('../utils/tripCancellationRefunds'), 'refundConfirmedBookingsForCancelledTrip', async () => []);
  t.mock.method(require('../utils/driverNotificationHelper'), 'createDriverNotification', async () => {});
  const socket = require('../utils/socket');
  t.mock.method(socket, 'getIO', () => ({ to: () => ({ emit() {} }), emit() {} }));
  t.mock.method(socket, 'emitToDriver', () => {});

  const { updateScheduleInstanceStatus } = loadController(t, 'adminController');
  const res = response();
  await updateScheduleInstanceStatus(
    { params: { id: 'master', instanceId: 'day29' }, body: { status: 'CANCELLED' }, user: { _id: 'admin' } },
    res,
  );

  assert.equal(res.code, 200, JSON.stringify(res.body));

  assert.ok(
    findFilter?.$or?.some((clause) => clause.serviceDateKey === '2026-09-29'),
    'expected the selected service-date key',
  );
  assert.equal(
    findFilter?.$or?.some((clause) => clause.date),
    false,
    'raw stored date must not be used because the next IST date shares its UTC calendar day',
  );

  const range = findFilter?.$or?.find(
    (clause) => clause.plannedDepartureTime,
  )?.plannedDepartureTime;
  assert.ok(range?.$gte && range?.$lt, 'expected a bounded [$gte,$lt) day range');
  const spanMs = new Date(range.$lt).getTime() - new Date(range.$gte).getTime();
  assert.equal(spanMs, 24 * 60 * 60 * 1000, 'cancel range must be exactly one service day');
  assert.equal(new Date(range.$gte).toISOString(), '2026-09-28T18:30:00.000Z');
  assert.equal(new Date(range.$lt).toISOString(), '2026-09-29T18:30:00.000Z');

  // Only the target day may be cancelled.
  assert.deepEqual(cancelledIds, ['day29']);
});

test('changing one recurring day duty status does not target the next IST service date', async (t) => {
  const target = buildTarget();
  let findFilter = null;
  let syncedIds = null;

  t.mock.method(JourneyInstance, 'findOne', () => query(target));
  t.mock.method(JourneyInstance, 'find', (filter) => {
    findFilter = filter;
    return query([{ _id: 'day29', scheduleId: 'master', driverId: 'driver', status: 'SCHEDULED' }]);
  });
  t.mock.method(JourneyInstance, 'updateMany', async (filter) => {
    syncedIds = filter?._id?.$in || null;
    return { modifiedCount: (filter?._id?.$in || []).length };
  });
  t.mock.method(Schedule, 'findById', () => query({ _id: 'master', isRecurring: true }));

  t.mock.method(require('../utils/driverNotificationHelper'), 'createDriverNotification', async () => {});
  const socket = require('../utils/socket');
  t.mock.method(socket, 'getIO', () => ({ to: () => ({ emit() {} }), emit() {} }));
  t.mock.method(socket, 'emitToDriver', () => {});

  const { updateScheduleInstance } = loadController(t, 'adminController');
  const res = response();
  await updateScheduleInstance(
    {
      params: { id: 'master', instanceId: 'day29' },
      body: { dutyStatus: 'CANCELLED_BY_SYSTEM' },
      user: { _id: 'admin' },
    },
    res,
  );

  assert.equal(res.code, 200, JSON.stringify(res.body));
  assert.ok(findFilter?.$or?.some((clause) => clause.serviceDateKey === '2026-09-29'));
  assert.equal(findFilter?.$or?.some((clause) => clause.date), false);
  assert.deepEqual(syncedIds, ['day29']);
});
