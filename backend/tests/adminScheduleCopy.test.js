const test = require('node:test');
const assert = require('node:assert/strict');
const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const Route = require('../models/Route');
const generators = require('../utils/generateInstancesForSchedule');
const notifications = require('../utils/driverNotificationHelper');
const socket = require('../utils/socket');

const id = (number) => number.toString(16).padStart(24, '0');
const outbound = {
  _id: id(1), routeId: id(2), driverId: id(3), busId: id(4),
  departureDate: new Date('2026-10-05T03:30:00Z'), arrivalDate: new Date('2026-10-05T05:30:00Z'),
  validFrom: new Date('2026-10-05T03:30:00Z'), validUntil: new Date('2026-11-30T18:29:59Z'),
  isRecurring: true, recurringDays: ['Mon', 'Tue'], isCancellationAllowed: false,
  commutePlansEnabled: true, commuteFares: { oneWay: 120, returnTrip: 190, monthly: 5000 },
  tripType: 'ROUND_TRIP', tripDirection: 'OUTBOUND', pairedScheduleId: id(5),
  status: 'CANCELLED', dutyStatus: 'ACCEPTED', attemptCount: 3,
  bookedSeats: ['A1'], current_location: { lat: 28, lng: 77 }, current_stop_index: 7,
  actualStartTime: new Date(), lastAlertSentAt: new Date(), crossedStops: [{ stop_index: 1 }],
};
const returning = {
  ...outbound, _id: id(5), routeId: id(6), driverId: id(7), pairedScheduleId: id(1),
  departureDate: new Date('2026-10-05T20:00:00Z'), arrivalDate: new Date('2026-10-05T22:00:00Z'),
  validFrom: new Date('2026-10-05T20:00:00Z'), validUntil: new Date('2026-12-01T18:29:59Z'),
  recurringDays: ['Tue', 'Wed'], tripDirection: 'RETURN',
};
const query = (data) => ({ lean: async () => data, populate() { return this; },
  then(resolve, reject) { return Promise.resolve(data).then(resolve, reject); } });
const response = () => ({ code: 200, status(code) { this.code = code; return this; },
  json(body) { this.body = body; return this; } });

const setup = (t, sources = [outbound, returning]) => {
  const saved = [], provisioned = [], events = [], removed = [];
  t.mock.method(Schedule, 'findById', (key) => query(sources.find((row) => String(row._id) === String(key)) ||
    saved.find((row) => String(row._id) === String(key)) || null));
  t.mock.method(Schedule.prototype, 'save', async function () {
    await this.validate();
    saved.push(this);
    return this;
  });
  t.mock.method(generators, 'generateInstancesForSchedule', async (row) => provisioned.push({ kind: 'recurring', id: row._id }));
  t.mock.method(generators, 'ensureOneOffJourneyInstanceForSchedule', async (row) => provisioned.push({ kind: 'one-off', id: row._id }));
  const notify = t.mock.method(notifications, 'notifyTripAssigned', async () => {});
  t.mock.method(socket, 'getIO', () => ({
    to() { return this; }, emit(event, data) { events.push({ event, data }); },
  }));
  t.mock.method(socket, 'emitToDriver', () => {});
  t.mock.method(Schedule, 'deleteMany', async (filter) => removed.push({ model: 'schedule', filter }));
  t.mock.method(JourneyInstance, 'deleteMany', async (filter) => removed.push({ model: 'instance', filter }));
  const path = require.resolve('../controllers/adminController');
  delete require.cache[path];
  t.after(() => delete require.cache[path]);
  return { ...require(path), saved, provisioned, events, removed, notify };
};

test('two-sided schedule copies retain dates, recurrence, fares and assignments, with independent clean legs', async (t) => {
  const state = setup(t);
  const original = structuredClone([outbound, returning]);
  const res = response();
  await state.copySchedule({ params: { id: outbound._id } }, res);
  assert.equal(res.code, 201, JSON.stringify(res.body));
  assert.equal(state.saved.length, 2);
  for (let i = 0; i < 2; i += 1) {
    const row = state.saved[i], source = original[i];
    assert.notEqual(String(row._id), source._id);
    for (const key of ['routeId', 'busId', 'driverId']) assert.equal(String(row[key]), source[key]);
    for (const key of ['departureDate', 'arrivalDate', 'validFrom', 'validUntil']) assert.deepEqual(row[key], source[key]);
    assert.deepEqual([...row.recurringDays], source.recurringDays);
    assert.equal(row.isCancellationAllowed, false);
    assert.equal(row.commutePlansEnabled, true);
    assert.deepEqual(row.commuteFares.toObject(), source.commuteFares);
    assert.equal(row.tripType, source.tripType);
    assert.equal(row.tripDirection, source.tripDirection);
    assert.equal(row.status, 'ACTIVE');
    assert.equal(row.dutyStatus, 'PENDING');
    assert.equal(row.attemptCount, 0);
    assert.equal(row.lastAlertSentAt, null);
    assert.deepEqual([...row.bookedSeats], []);
    assert.deepEqual([...row.crossedStops], []);
    assert.equal(row.current_stop_index, 0);
    assert.equal(row.current_location.lat, undefined);
    assert.equal(row.actualStartTime, undefined);
  }
  assert.equal(String(state.saved[0].pairedScheduleId), String(state.saved[1]._id));
  assert.equal(String(state.saved[1].pairedScheduleId), String(state.saved[0]._id));
  assert.equal(state.provisioned.length, 2);
  assert.ok(state.provisioned.every((row) => row.kind === 'recurring'));
  assert.equal(state.notify.mock.callCount(), 2);
  assert.equal(state.events.filter((row) => row.event === 'schedule:data_updated').length, 4);
  assert.deepEqual([outbound, returning], original);
});

test('one-way one-off copy creates one fresh journey without copying an obsolete pairing', async (t) => {
  const source = { ...outbound, isRecurring: false, recurringDays: [], tripType: 'ONE_WAY' };
  const state = setup(t, [source]);
  const res = response();
  await state.copySchedule({ params: { id: source._id } }, res);
  assert.equal(res.code, 201);
  assert.equal(state.saved.length, 1);
  assert.equal(state.saved[0].pairedScheduleId, null);
  assert.equal(state.provisioned[0].kind, 'one-off');
  assert.equal(state.notify.mock.callCount(), 1);
});

for (const [name, sources, requestId, code] of [
  ['missing source', [], id(1), 404],
  ['missing linked return', [outbound], id(1), 409],
  ['return points at an unrelated trip', [outbound, { ...returning, pairedScheduleId: id(99) }], id(1), 409],
  ['internal return selected directly', [returning], id(5), 400],
  ['invalid source timing', [{ ...outbound, arrivalDate: outbound.departureDate }, returning], id(1), 400],
]) test(`${name} does not create partial copies`, async (t) => {
  const state = setup(t, sources);
  const res = response();
  await state.copySchedule({ params: { id: requestId } }, res);
  assert.equal(res.code, code);
  assert.equal(state.saved.length, 0);
  assert.equal(state.notify.mock.callCount(), 0);
});

test('instance generation failure removes only the new copies, without notifying drivers', async (t) => {
  const state = setup(t);
  t.mock.method(generators, 'generateInstancesForSchedule', async () => { throw new Error('Instance write failed'); });
  const path = require.resolve('../controllers/adminController');
  delete require.cache[path];
  const res = response();
  await require(path).copySchedule({ params: { id: outbound._id } }, res);
  assert.equal(res.code, 500);
  assert.equal(state.removed.length, 2);
  for (const { filter } of state.removed) {
    const ids = (filter._id || filter.scheduleId).$in.map(String);
    assert.deepEqual(ids, state.saved.map((row) => String(row._id)));
    assert.ok(!ids.includes(outbound._id) && !ids.includes(returning._id));
  }
  assert.equal(state.notify.mock.callCount(), 0);
});

test('route copy endpoint rejects missing and hidden source routes', async (t) => {
  const { copyRoute } = setup(t);
  for (const [route, expected] of [[null, 404], [{ isSystemGeneratedReverse: true }, 400]]) {
    t.mock.method(Route, 'findById', () => query(route));
    const res = response();
    await copyRoute({ params: { id: id(1) } }, res);
    assert.equal(res.code, expected);
  }
});

test('a failed return save removes the new outbound only and leaves original schedules intact', async (t) => {
  const state = setup(t);
  t.mock.method(Schedule.prototype, 'save', async function () {
    if (this.tripDirection === 'RETURN') throw new Error('Write failed');
    state.saved.push(this);
    return this;
  });
  const res = response();
  await state.copySchedule({ params: { id: outbound._id } }, res);
  assert.equal(res.code, 500);
  assert.equal(state.saved.length, 1);
  assert.deepEqual(state.removed[1].filter._id.$in.map(String), [String(state.saved[0]._id)]);
  assert.equal(state.provisioned.length, 0);
  assert.equal(state.notify.mock.callCount(), 0);
});

test('one-off instance failure also rolls back the newly copied schedule', async (t) => {
  const state = setup(t, [{ ...outbound, isRecurring: false, recurringDays: [], tripType: 'ONE_WAY' }]);
  t.mock.method(generators, 'ensureOneOffJourneyInstanceForSchedule', async () => { throw new Error('Write failed'); });
  const path = require.resolve('../controllers/adminController');
  delete require.cache[path];
  const res = response();
  await require(path).copySchedule({ params: { id: outbound._id } }, res);
  assert.equal(res.code, 500);
  assert.equal(state.removed.length, 2);
  assert.equal(state.notify.mock.callCount(), 0);
});
