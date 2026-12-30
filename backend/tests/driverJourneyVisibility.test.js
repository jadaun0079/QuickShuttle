const test = require('node:test');
const assert = require('node:assert/strict');
const JourneyInstance = require('../models/JourneyInstance');
const Schedule = require('../models/Schedule');
const Booking = require('../models/Booking');
const { acceptJourneyDuty } = require('../utils/acceptJourneyDuty');

const query = (value) => {
  const result = { then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
  for (const method of ['select', 'populate', 'sort', 'limit', 'lean', 'exec']) result[method] = () => result;
  return result;
};
const scalar = (value) => value instanceof Date ? value.getTime() : String(value?._id ?? value);
const matches = (row, filter) => Object.entries(filter).every(([key, value]) => {
  if (key === '$or') return value.some((part) => matches(row, part));
  const actual = row[key];
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.entries(value).every(([op, expected]) => {
      if (op === '$in') return expected.some((item) => scalar(actual) === scalar(item));
      if (op === '$nin') return !expected.some((item) => scalar(actual) === scalar(item));
      if (op === '$gte') return actual >= expected;
      if (op === '$lte') return actual <= expected;
      if (op === '$lt') return actual < expected;
      if (op === '$ne') return scalar(actual) !== scalar(expected);
      assert.fail(`Unexpected query operator ${op}`);
    });
  }
  return scalar(actual) === scalar(value);
});
const makeDay = (id, departure, overrides = {}) => ({
  _id: id, driverId: 'driver',
  scheduleId: { _id: 'master', isRecurring: true, status: 'ACTIVE' },
  status: 'SCHEDULED', dutyStatus: 'PENDING',
  plannedDepartureTime: new Date(departure),
  plannedArrivalTime: new Date(new Date(departure).getTime() + 3600000),
  updatedAt: new Date('2026-09-24T22:30:00Z'),
  ...overrides,
});

function setup(t, rows, now = '2026-09-24T23:13:00Z') {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(now) });
  t.mock.method(JourneyInstance, 'find', (filter) => query(rows.filter((row) => matches(row, filter))));
  t.mock.method(JourneyInstance, 'findOne', (filter) => query(rows.find((row) => matches(row, filter))));
  t.mock.method(JourneyInstance, 'findOneAndUpdate', (filter, patch) => {
    const row = rows.find((item) => matches(item, filter));
    if (row) Object.assign(row, patch.$set);
    return query(row);
  });
  t.mock.method(JourneyInstance, 'updateMany', async () => assert.fail('listing must not cancel these valid journeys'));
  t.mock.method(Schedule, 'find', () => query([]));
  t.mock.method(Schedule, 'updateOne', async () => {});
  t.mock.method(Booking, 'countDocuments', async () => 0);
  t.mock.method(Booking, 'find', () => query([]));
  t.mock.method(Booking, 'aggregate', async () => []);
  const controllerPath = require.resolve('../controllers/driverController');
  delete require.cache[controllerPath];
  const controller = require(controllerPath);
  t.after(() => { delete require.cache[controllerPath]; });
  return async (method = 'getAssignedJourneys', scope = 'upcoming') => {
    const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await controller[method]({ user: { _id: 'driver' }, query: { scope } }, res);
    assert.equal(res.code, 200, JSON.stringify(res.body));
    return res.body.data;
  };
}

test('edited early-morning trip is listed before and after duty acceptance despite yesterday cancellation', async (t) => {
  const edited = makeDay('edited', '2026-09-24T23:38:00Z', {
    dutyStatus: 'ALERT_1', hasCustomScheduleTime: true,
  });
  const yesterday = makeDay('yesterday', '2026-09-24T10:25:00Z', {
    status: 'CANCELLED', dutyStatus: 'CANCELLED_BY_SYSTEM',
  });
  const list = setup(t, [yesterday, edited]);
  for (const endpoint of ['getAssignedJourneys', 'getTodayJourneys']) {
    assert.deepEqual((await list(endpoint)).map((row) => row._id), ['edited']);
  }
  const accepted = await acceptJourneyDuty('edited', 'driver', new Date());
  assert.equal(accepted.status, 200);
  for (const endpoint of ['getAssignedJourneys', 'getTodayJourneys']) {
    const rows = await list(endpoint);
    assert.equal(rows[0]._id, 'edited');
    assert.equal(rows[0].dutyStatus, 'ACCEPTED');
    assert.equal(rows[0].departureDate.toISOString(), '2026-09-24T23:38:00.000Z');
  }
});

test('a cancelled duplicate cannot hide an explicitly rescheduled or accepted daily instance', async (t) => {
  const active = makeDay('restored', '2026-09-25T06:00:00Z', {
    dutyStatus: 'ACCEPTED', hasCustomScheduleTime: true,
  });
  const cancelled = makeDay('old-copy', '2026-09-25T04:30:00Z', { status: 'CANCELLED' });
  const list = setup(t, [cancelled, active]);
  assert.deepEqual((await list()).map((row) => row._id), ['restored']);
});

test('Off recurring trips disappear from driver duty lists and return when switched On', async (t) => {
  const row = makeDay('toggled', '2026-09-25T06:00:00Z');
  row.scheduleId.isEnabled = false;
  const list = setup(t, [row]);
  for (const endpoint of ['getAssignedJourneys', 'getTodayJourneys']) assert.equal((await list(endpoint)).length, 0);
  row.scheduleId.isEnabled = true;
  for (const endpoint of ['getAssignedJourneys', 'getTodayJourneys']) assert.equal((await list(endpoint))[0]._id, 'toggled');
});

test('Off trips remain in driver history instead of deleting completed records', async (t) => {
  const row = makeDay('completed', '2026-09-24T06:00:00Z', { status: 'COMPLETED' });
  row.scheduleId.isEnabled = false;
  const list = setup(t, [row]);
  assert.equal((await list('getAssignedJourneys', 'past'))[0]._id, 'completed');
});

test('different service days sharing one UTC day are not collapsed into one trip', async (t) => {
  const today = makeDay('today', '2026-09-24T10:25:00Z');
  const tomorrow = makeDay('tomorrow', '2026-09-24T23:38:00Z', {
    updatedAt: new Date('2026-09-24T02:00:00Z'),
  });
  const list = setup(t, [today, tomorrow], '2026-09-24T01:00:00Z');
  assert.deepEqual((await list()).map((row) => row._id), ['today', 'tomorrow']);
});

test('fresh pending duplicate does not replace an accepted instance in upcoming list', async (t) => {
  const accepted = makeDay('accepted', '2026-09-25T06:00:00Z', { dutyStatus: 'ACCEPTED' });
  const pending = makeDay('pending-copy', '2026-09-25T06:00:00Z', { updatedAt: new Date('2026-09-25T01:00:00Z') });
  const list = setup(t, [accepted, pending]);
  assert.deepEqual((await list()).map((row) => row._id), ['accepted']);
});

test('real cancelled/completed trips and explicitly inactive masters stay excluded', async (t) => {
  const rows = [
    makeDay('cancelled', '2026-09-25T06:00:00Z', { status: 'CANCELLED' }),
    makeDay('completed', '2026-09-25T06:00:00Z', { status: 'COMPLETED' }),
    makeDay('inactive', '2026-09-25T06:00:00Z', { scheduleId: { _id: 'inactive-master', status: 'INACTIVE', isRecurring: true } }),
  ];
  const list = setup(t, rows);
  assert.deepEqual(await list(), []);
  assert.deepEqual(await list('getTodayJourneys'), []);
});
