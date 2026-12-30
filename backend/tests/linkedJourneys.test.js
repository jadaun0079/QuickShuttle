const test = require('node:test');
const assert = require('node:assert/strict');
const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const Booking = require('../models/Booking');
const { pairedOccurrenceKey, resolvePairedJourney } = require('../utils/pairedJourney');
const { selectMonthlyJourneyPair } = require('../utils/passengerJourneySummary');
const { canUseBookingJourney } = require('../utils/bookingJourneyEligibility');

const query = (value) => {
  let executed = false;
  const result = {
    exec() {
      if (executed) return Promise.reject(new Error('Query was already executed'));
      executed = true;
      return Promise.resolve(value);
    },
    then(resolve, reject) { return result.exec().then(resolve, reject); },
  };
  for (const method of ['select', 'populate', 'sort', 'lean']) result[method] = () => result;
  return result;
};
const outbound = { _id: 'out', departureDate: '2026-10-01T03:30:00Z', isRecurring: true, pairedScheduleId: 'back' };
const returning = { _id: 'back', departureDate: '2026-10-01T12:30:00Z', arrivalDate: '2026-10-01T13:30:00Z' };
const booking = { scheduleId: outbound, returnScheduleId: returning, paymentStatus: 'Completed',
  bookingStatus: 'Confirmed', seatNumbers: [{ status: 'Confirmed' }], commuteDirection: 'BOTH',
  planType: 'MONTHLY', validFrom: '2026-10-01T00:00:00Z', validUntil: '2026-11-01T00:00:00Z',
  runningDaysSnapshot: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] };

test('pairing uses original occurrence after a one-day timing override, in both directions', () => {
  const overnight = { ...returning, departureDate: '2026-10-01T19:30:00Z' };
  const instance = { recurrenceDateKey: '2026-10-05', serviceDateKey: '2026-10-06' };
  assert.equal(pairedOccurrenceKey(outbound, overnight, instance), '2026-10-06');
  assert.equal(pairedOccurrenceKey(overnight, outbound, { recurrenceDateKey: '2026-10-06' }), '2026-10-05');
});

test('cancelled return keeps its own timing and cannot be replaced by tomorrow; other driver is read-only', async (t) => {
  t.mock.method(Schedule, 'findById', () => query(returning));
  let filter;
  t.mock.method(JourneyInstance, 'findOne', (value) => {
    filter = value;
    return query({ _id: 'return-instance', status: 'CANCELLED', driverId: { _id: 'other', name: 'Other' },
      plannedDepartureTime: '2026-10-05T12:30:00Z', plannedArrivalTime: '2026-10-05T13:30:00Z' });
  });
  const result = await resolvePairedJourney(outbound, { recurrenceDateKey: '2026-10-05', driverId: 'driver' });
  assert.equal(filter.$or[0].recurrenceDateKey, '2026-10-05');
  assert.equal(filter.status, undefined);
  assert.equal(result.status, 'CANCELLED');
  assert.equal(result.assignedToDriver, false);
});

test('missing return instance shows planned timing without a fake startable trip ID', async (t) => {
  t.mock.method(Schedule, 'findById', () => query(returning));
  t.mock.method(JourneyInstance, 'findOne', () => query(null));
  const result = await resolvePairedJourney(outbound, { recurrenceDateKey: '2026-10-05' });
  assert.equal(result._id, null);
  assert.equal(result.departureDate.toISOString(), '2026-10-05T12:30:00.000Z');
});

test('recurring journeys share one paired schedule query across concurrent and later lookups', async (t) => {
  const lookup = t.mock.method(Schedule, 'findById', () => query(returning));
  t.mock.method(JourneyInstance, 'findOne', ({ $or }) => query({
    _id: `return-${$or[0].recurrenceDateKey}`,
    plannedDepartureTime: `${$or[0].recurrenceDateKey}T12:30:00Z`,
    plannedArrivalTime: `${$or[0].recurrenceDateKey}T13:30:00Z`,
  }));
  const cache = new Map();
  const resolve = (date) => resolvePairedJourney(outbound, { recurrenceDateKey: date }, cache);
  const journeys = await Promise.all([resolve('2026-10-05'), resolve('2026-10-06')]);
  journeys.push(await resolve('2026-10-07'));
  assert.deepEqual(journeys.map((journey) => journey._id), [
    'return-2026-10-05', 'return-2026-10-06', 'return-2026-10-07',
  ]);
  assert.equal(lookup.mock.callCount(), 1);
});

test('missing paired schedule is cached without re-executing the query', async (t) => {
  const lookup = t.mock.method(Schedule, 'findById', () => query(null));
  const instances = t.mock.method(JourneyInstance, 'findOne', () => query(null));
  const cache = new Map();
  const resolve = () => resolvePairedJourney(outbound, null, cache);
  assert.deepEqual(await Promise.all([resolve(), resolve()]), [null, null]);
  assert.equal(await resolve(), null);
  assert.equal(lookup.mock.callCount(), 1);
  assert.equal(instances.mock.callCount(), 0);
});

test('monthly pass shows current return after outbound completes, not purchase-day return', () => {
  const rows = [
    { _id: 'out-today', scheduleId: 'out', recurrenceDateKey: '2026-10-05', plannedDepartureTime: '2026-10-05T03:30:00Z', status: 'COMPLETED' },
    { _id: 'back-today', scheduleId: 'back', recurrenceDateKey: '2026-10-05', plannedDepartureTime: '2026-10-05T12:30:00Z', status: 'SCHEDULED' },
    { _id: 'out-tomorrow', scheduleId: 'out', recurrenceDateKey: '2026-10-06', plannedDepartureTime: '2026-10-06T03:30:00Z', status: 'SCHEDULED' },
  ];
  const pair = selectMonthlyJourneyPair(booking, rows, new Date('2026-10-05T10:30:00Z'));
  assert.equal(pair.outbound._id, 'out-today');
  assert.equal(pair.returning._id, 'back-today');
});

test('one-sided, cancelled, unpaid, expired and non-running-day passengers cannot use return', () => {
  const departure = '2026-10-05T12:30:00Z';
  assert.equal(canUseBookingJourney(booking, 'back', departure), true);
  for (const patch of [ { commuteDirection: 'OUTBOUND' }, { bookingStatus: 'Cancelled' },
    { paymentStatus: 'Pending' }, { seatNumbers: [{ status: 'Cancelled' }] },
    { validUntil: '2026-10-04T00:00:00Z' }, { returnRunningDaysSnapshot: ['Tue'] } ]) {
    assert.equal(canUseBookingJourney({ ...booking, ...patch }, 'back', departure), false);
  }
});

test('starting return notifies only entitled passengers, once per passenger with return tracking ID', async (t) => {
  const helper = require('../utils/passengerNotificationHelper');
  const socket = require('../utils/socket');
  const sent = [], events = [];
  t.mock.method(helper, 'createPassengerNotification', async (payload) => sent.push(payload));
  t.mock.method(socket, 'getIO', () => ({ to: (rooms) => ({ emit: (event, payload) => events.push({ rooms, event, payload }) }) }));
  t.mock.method(Booking, 'find', () => query([
    { ...booking, _id: 'b1', customerId: 'person1' }, { ...booking, _id: 'b2', customerId: 'person1' },
    { ...booking, _id: 'b3', customerId: 'person2', commuteDirection: 'OUTBOUND' },
  ]));
  const path = require.resolve('../utils/notifyJourneyStarted');
  delete require.cache[path];
  t.after(() => delete require.cache[path]);
  await require(path).notifyJourneyStarted({ ...returning, isRecurring: true, tripDirection: 'RETURN' },
    { _id: 'return-today', plannedDepartureTime: '2026-10-05T12:30:00Z' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].title, 'Your return bus has started');
  assert.equal(sent[0].data.scheduleId, 'return-today');
  assert.equal(sent[0].data.direction, 'RETURN');
  assert.match(sent[0].dedupeKey, /return-today/);
  assert.deepEqual(events[0].rooms, ['journey_return-today', 'trip_return-today', 'journey_back', 'trip_back']);
});

for (const scenario of [
  { name: 'return starts independently after accepted duty at departure time', duty: 'ACCEPTED', departure: '2026-10-05T12:30:00Z', code: 200 },
  { name: 'return cannot bypass duty acceptance', duty: 'PENDING', departure: '2026-10-05T12:30:00Z', code: 403 },
  { name: 'return cannot start before its own departure time', duty: 'ACCEPTED', departure: '2026-10-05T13:30:00Z', code: 403 },
  { name: 'return cannot start while its driver or bus has an ongoing trip', duty: 'ACCEPTED', departure: '2026-10-05T12:30:00Z', code: 409, outboundOngoing: true },
]) test(scenario.name, async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-05T12:30:00Z') });
  t.mock.method(require('../utils/completeOverdueJourneys'), 'completeOverdueJourneys', async () => 0);
  const notifications = require('../utils/notifyJourneyStarted');
  const started = [];
  t.mock.method(notifications, 'notifyJourneyStarted', async (schedule, instance) => started.push(instance._id));
  const schedule = { ...returning, driverId: 'driver', isRecurring: true, status: 'ACTIVE',
    tripDirection: 'RETURN', pairedScheduleId: 'out', save: async () => {} };
  const instance = { _id: 'return-today', driverId: 'driver', scheduleId: schedule, status: 'SCHEDULED',
    dutyStatus: scenario.duty, plannedDepartureTime: new Date(scenario.departure), recurrenceDateKey: '2026-10-05' };
  const outboundInstance = scenario.outboundOngoing
    ? { _id: 'outbound-today', scheduleId: 'out', status: 'ONGOING', plannedDepartureTime: new Date('2026-10-05T03:30:00Z') }
    : null;
  t.mock.method(JourneyInstance, 'findOne', (filter) =>
    query(String(filter?.scheduleId || '') === 'out' ? outboundInstance : instance));
  t.mock.method(JourneyInstance, 'exists', async () => outboundInstance);
  t.mock.method(Schedule, 'findById', (id) => query(String(id) === 'out' ? outbound : schedule));
  let transitionFilter;
  t.mock.method(JourneyInstance, 'updateOne', async (filter) => {
    transitionFilter = filter;
    return { modifiedCount: 1 };
  });
  const path = require.resolve('../controllers/driverController');
  delete require.cache[path];
  t.after(() => delete require.cache[path]);
  const res = { code: 200, status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } };
  await require(path).startJourney({ params: { id: 'return-today' }, user: { _id: 'driver' } }, res);
  assert.equal(res.code, scenario.code, JSON.stringify(res.body));
  if (scenario.code === 200) {
    assert.equal(transitionFilter._id, 'return-today');
    assert.equal(transitionFilter.dutyStatus, 'ACCEPTED');
    assert.equal(instance.status, 'ONGOING');
    assert.deepEqual(started, ['return-today']);
  } else {
    assert.equal(transitionFilter, undefined);
    assert.equal(started.length, 0);
  }
});

test('an ongoing outbound assigned to a different driver and bus does not block return', async (t) => {
  t.mock.method(require('../utils/completeOverdueJourneys'), 'completeOverdueJourneys', async () => 0);
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-05T12:30:00Z') });
  t.mock.method(require('../utils/notifyJourneyStarted'), 'notifyJourneyStarted', async () => {});
  const schedule = { ...returning, driverId: 'driver', isRecurring: true, status: 'ACTIVE',
    tripDirection: 'RETURN', pairedScheduleId: 'out', save: async () => {} };
  const returnInstance = { _id: 'return-today', driverId: 'driver', scheduleId: schedule, status: 'SCHEDULED',
    dutyStatus: 'ACCEPTED', plannedDepartureTime: new Date('2026-10-05T12:30:00Z'), recurrenceDateKey: '2026-10-05' };
  const unrelatedOutbound = { _id: 'outbound-yesterday', scheduleId: 'out', status: 'ONGOING',
    driverId: 'other-driver', busId: 'other-bus',
    plannedDepartureTime: new Date('2026-10-04T03:30:00Z'), recurrenceDateKey: '2026-10-04' };
  t.mock.method(JourneyInstance, 'findOne', (filter) => {
    if (String(filter?.scheduleId || '') !== 'out') return query(returnInstance);
    const requestedKey = filter?.$or?.[0]?.recurrenceDateKey;
    return query(requestedKey === unrelatedOutbound.recurrenceDateKey ? unrelatedOutbound : null);
  });
  t.mock.method(Schedule, 'findById', (id) => query(String(id) === 'out' ? outbound : schedule));
  t.mock.method(JourneyInstance, 'updateOne', async () => ({ modifiedCount: 1 }));
  t.mock.method(JourneyInstance, 'exists', async () => null);
  const path = require.resolve('../controllers/driverController');
  delete require.cache[path];
  t.after(() => delete require.cache[path]);
  const res = { code: 200, status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } };
  await require(path).startJourney({ params: { id: 'return-today' }, user: { _id: 'driver' } }, res);
  assert.equal(res.code, 200, JSON.stringify(res.body));
});
