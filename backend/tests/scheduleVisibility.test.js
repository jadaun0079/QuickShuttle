const test = require('node:test');
const assert = require('node:assert/strict');
const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const Booking = require('../models/Booking');
const { isScheduleEnabled } = require('../utils/scheduleVisibility');
const response = () => ({ code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, set() {} });
const query = (value) => {
  const result = { then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
  for (const name of ['select', 'populate', 'lean', 'sort', 'exec', 'session']) result[name] = () => result;
  result.limit = (limit) => query(Array.isArray(value) ? value.slice(0, limit) : value);
  result.distinct = (field) => Promise.resolve(value.map((row) => row[field]));
  return result;
};
const load = (t, name) => {
  const filename = require.resolve(`../controllers/${name}`);
  delete require.cache[filename];
  t.after(() => { delete require.cache[filename]; });
  return require(filename);
};

test('legacy schedules stay On by default and explicit Off stays separate from journey status', () => {
  assert.equal(new Schedule().isEnabled, true);
  assert.equal(isScheduleEnabled({ status: 'ACTIVE' }), true);
  assert.equal(isScheduleEnabled({ status: 'IN_TRANSIT', isEnabled: false }), false);
  assert.equal(isScheduleEnabled(null), false);
});

test('adding or editing a linked return service inherits the outbound On/Off setting', () => {
  const { buildReturnScheduleConfig } = require('../constants/scheduleTrip');
  const result = buildReturnScheduleConfig({
    outbound: { reverseRouteId: 'reverse', busId: 'bus', isEnabled: false,
      departureDate: '2026-10-16T08:00:00Z', arrivalDate: '2026-10-16T09:00:00Z' },
    returnSchedule: { driverId: 'driver', departureDate: '2026-10-16T10:00:00Z', arrivalDate: '2026-10-16T11:00:00Z' },
    recurringConfig: { isRecurring: false, recurringDays: [] },
  });
  assert.equal(result.data.isEnabled, false);
  assert.equal(result.data.status, 'ACTIVE');
});

test('the admin toggle updates outbound and linked return visibility without altering bookings or progress', async (t) => {
  const first = '507f1f77bcf86cd799439011', second = '507f1f77bcf86cd799439012';
  const records = [{ _id: first, tripType: 'ROUND_TRIP', pairedScheduleId: second, status: 'ACTIVE', current_stop_index: 2 },
    { _id: second, status: 'HALTED_AT_STOP', current_stop_index: 1 }];
  const writes = [], events = [];
  t.mock.method(Schedule, 'findById', () => query(records[0]));
  t.mock.method(Schedule, 'updateMany', async (filter, patch) => {
    writes.push(patch);
    records.filter((record) => filter._id.$in.includes(record._id)).forEach((record) => Object.assign(record, patch.$set));
    return { modifiedCount: 2 };
  });
  t.mock.method(require('../utils/mongoTransaction'), 'runMongoTransaction', async (work) => work(null));
  t.mock.method(require('../utils/socket'), 'getIO', () => ({ emit: (event, payload) => events.push({ event, payload }) }));
  t.mock.method(Booking, 'updateMany', async () => assert.fail('Visibility must not cancel bookings.'));
  t.mock.method(JourneyInstance, 'updateMany', async () => assert.fail('Visibility must not reset instance progress.'));
  const { updateScheduleVisibility } = load(t, 'scheduleVisibilityController');
  for (const isEnabled of [false, true]) {
    const res = response();
    await updateScheduleVisibility({ params: { id: first }, body: { isEnabled, status: 'CANCELLED' } }, res);
    assert.equal(res.code, 200);
    assert.deepEqual(res.body.data.affectedScheduleIds, [first, second]);
    assert.ok(records.every((record) => record.isEnabled === isEnabled));
  }
  assert.deepEqual(writes, [{ $set: { isEnabled: false } }, { $set: { isEnabled: true } }]);
  assert.deepEqual(records.map((record) => [record.status, record.current_stop_index]), [['ACTIVE', 2], ['HALTED_AT_STOP', 1]]);
  assert.equal(events.length, 4);
  assert.ok(events.every(({ event }) => event === 'schedule:data_updated'));
});

test('malformed toggle values cannot reach the database and an unknown schedule returns 404', async (t) => {
  let reads = 0;
  t.mock.method(Schedule, 'findById', () => { reads++; return query(null); });
  t.mock.method(require('../utils/mongoTransaction'), 'runMongoTransaction', async (work) => work(null));
  const { updateScheduleVisibility } = load(t, 'scheduleVisibilityController');
  for (const isEnabled of ['false', 0, null, { $ne: true }]) {
    const res = response();
    await updateScheduleVisibility({ params: { id: '507f1f77bcf86cd799439011' }, body: { isEnabled } }, res);
    assert.equal(res.code, 400);
  }
  assert.equal(reads, 0);
  const res = response();
  await updateScheduleVisibility({ params: { id: '507f1f77bcf86cd799439011' }, body: { isEnabled: true } }, res);
  assert.equal(res.code, 404);
});

test('Off schedules reject direct public layout and new booking requests before any payment creation', async (t) => {
  t.mock.method(Schedule, 'findById', () => query({ _id: 'hidden', isEnabled: false, status: 'ACTIVE' }));
  t.mock.method(Booking, 'create', async () => assert.fail('Hidden schedule must not create a new checkout.'));
  const controller = load(t, 'customerController');
  const layout = response();
  await controller.getBusLayoutAndAvailability({ params: { id: 'hidden' }, query: {} }, layout);
  assert.equal(layout.code, 404);
  const booking = response();
  await controller.createBooking({ user: { _id: 'passenger' }, body: { scheduleId: 'hidden', ticketCount: 1 } }, booking);
  assert.equal(booking.code, 404);
});

test('new checkout rechecks On/Off while existing booking payment settlement remains available', async (t) => {
  t.mock.method(Schedule, 'findById', () => query({ _id: 'trip', isEnabled: false, status: 'ACTIVE', isRecurring: false }));
  t.mock.method(JourneyInstance, 'findOne', () => query(null));
  const { resolveBookingTripAvailability } = require('../utils/bookingTripAvailability');
  assert.equal((await resolveBookingTripAvailability({ scheduleId: 'trip' })).available, true);
  assert.equal((await resolveBookingTripAvailability({ scheduleId: 'trip' }, null, { requireEnabled: true })).available, false);
});

test('driver duty engine ignores Off trips without changing their status or sending reminders', async (t) => {
  t.mock.method(JourneyInstance, 'findOneAndUpdate', () => assert.fail('Disabled duty must not advance or cancel.'));
  const { processInstance } = require('../utils/cronJobs');
  const instance = { _id: 'day', scheduleId: { _id: 'master', isEnabled: false }, status: 'SCHEDULED', dutyStatus: 'PENDING', plannedDepartureTime: new Date(Date.now() - 3600000) };
  await processInstance(instance, new Date());
  assert.equal(instance.status, 'SCHEDULED');
  assert.equal(instance.dutyStatus, 'PENDING');
});

test('public discovery filters Off parents before pagination for both one-off and recurring instances', async (t) => {
  const day = new Date(Date.now() + 3600000);
  const schedules = [{ _id: 'visible', isEnabled: true }, { _id: 'off', isEnabled: false }, { _id: 'legacy' }];
  const instances = schedules.map((schedule, index) => ({
    _id: `day-${index}`, scheduleId: schedule, status: 'SCHEDULED', plannedDepartureTime: day, date: day,
    routeId: { _id: `route-${index}` }, busId: { totalCapacity: 41 },
  }));
  const filters = [];
  t.mock.method(Schedule, 'find', (filter) => query(filter.isRecurring === true ? [] : schedules.filter(isScheduleEnabled)));
  t.mock.method(JourneyInstance, 'find', (filter) => {
    filters.push(filter);
    return query(instances.filter((instance) => filter.scheduleId.$in.includes(instance.scheduleId._id)));
  });
  t.mock.method(Booking, 'find', () => query([]));
  const controller = load(t, 'customerController');
  const res = response();
  await controller.getScheduledTrips({ query: { limit: '1' } }, res);
  assert.equal(res.code, 200, JSON.stringify(res.body));
  assert.deepEqual(filters[0].scheduleId.$in, ['visible', 'legacy']);
  assert.equal(res.body.data.pagination.total, 2);
  assert.equal(res.body.count, 1);
});
