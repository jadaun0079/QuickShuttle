const test = require('node:test');
const assert = require('node:assert/strict');
const JourneyInstance = require('../models/JourneyInstance');
const Schedule = require('../models/Schedule');
const Booking = require('../models/Booking');

const query = (value) => {
  const result = { then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
  result.distinct = (field) => Promise.resolve(value.map((item) => item[field]));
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
const route = {
  _id: 'route', routeName: 'Test route', baseFare: 120,
  stops: [
    { stopName: 'Start', lat: 28.4, lng: 77.1, time_from_prev_mins: 0 },
    { stopName: 'Middle', lat: 28.5, lng: 77.2, time_from_prev_mins: 30 },
    { stopName: 'End', lat: 28.6, lng: 77.3, time_from_prev_mins: 30 },
  ],
};
const master = {
  _id: 'master', isRecurring: true, status: 'ACTIVE', recurringDays: ['Mon'],
  routeId: route, busId: { _id: 'bus', busName: 'Shuttle', totalCapacity: 41 },
  driverId: 'driver', departureDate: new Date('2026-09-28T04:30:00Z'),
  arrivalDate: new Date('2026-09-28T05:30:00Z'),
};
const makeInstance = () => ({
  _id: 'day', scheduleId: master, routeId: route, busId: master.busId, driverId: 'driver',
  status: 'SCHEDULED', dutyStatus: 'PENDING', serviceDateKey: '2026-09-28',
  date: new Date('2026-09-27T18:30:00Z'),
  plannedDepartureTime: new Date('2026-09-28T06:00:00Z'),
  plannedArrivalTime: new Date('2026-09-28T08:30:00Z'),
  hasCustomScheduleTime: true,
});

async function setupAdmin(t, conflict = false) {
  const instance = {
    ...makeInstance(), scheduleId: 'master',
    plannedDepartureTime: master.departureDate, plannedArrivalTime: master.arrivalDate,
    hasCustomScheduleTime: false,
    async save() { saves += 1; },
    async populate() { return this; },
  };
  let saves = 0;
  const events = [];
  const emails = [];
  t.mock.method(JourneyInstance, 'findOne', (filter) => query(
    filter._id === 'day' && filter.scheduleId === 'master' ? instance : conflict ? { _id: 'occupied' } : null,
  ));
  t.mock.method(JourneyInstance, 'find', () => query([]));
  t.mock.method(Schedule, 'findById', () => query(master));
  t.mock.method(Schedule, 'updateOne', async () => assert.fail('must not edit the master'));
  t.mock.method(Booking, 'find', () => query([]));
  t.mock.method(require('../models/Bus'), 'find', () => query([master.busId]));
  t.mock.method(require('../models/Driver'), 'find', () => query([{ _id: 'driver' }]));
  t.mock.method(require('../models/Route'), 'find', () => query([route]));
  t.mock.method(require('../utils/tripCancellationRefunds'), 'clearDeferredTripCancellationRefunds', async () => {});
  t.mock.method(require('../utils/driverNotificationHelper'), 'createDriverNotification', async () => {});
  t.mock.method(require('../utils/tripStatusEmailService'), 'sendTripStatusEmailsForBookings', async (payload) => { emails.push(payload); });
  const socket = require('../utils/socket');
  t.mock.method(socket, 'getIO', () => ({
    to: () => ({ emit: (event, payload) => events.push({ event, payload }) }),
    emit: (event, payload) => events.push({ event, payload }),
  }));
  t.mock.method(socket, 'emitToDriver', () => {});
  const { updateScheduleInstance } = loadController(t, 'adminController');
  const res = response();
  return {
    instance, res, events, emails, saves: () => saves,
    run: (body) => updateScheduleInstance({
      params: { id: 'master', instanceId: 'day' }, body, user: { _id: 'admin' },
    }, res),
  };
}

test('Edit Day endpoint persists both clocks and broadcasts only the edited occurrence', async (t) => {
  const flow = await setupAdmin(t);
  await flow.run({
    plannedDepartureTime: '2026-09-28T06:00:00Z',
    plannedArrivalTime: '2026-09-28T08:30:00Z', status: 'SCHEDULED',
  });
  assert.equal(flow.res.code, 200, JSON.stringify(flow.res.body));
  assert.equal(flow.saves(), 1);
  assert.equal(flow.instance.hasCustomScheduleTime, true);
  assert.equal(flow.instance.plannedDepartureTime.toISOString(), '2026-09-28T06:00:00.000Z');
  assert.equal(flow.instance.plannedArrivalTime.toISOString(), '2026-09-28T08:30:00.000Z');
  assert.equal(flow.emails[0].journeyInstanceId, 'day');
  assert.equal(flow.emails[0].includeUnscopedBookings, false);
  assert.ok(flow.events.some(({ event, payload }) => event === 'schedule:data_updated' && payload.journeyInstanceId === 'day'));
});

test('date-only override updates persisted clocks and remembers its original day', async (t) => {
  const flow = await setupAdmin(t);
  await flow.run({ date: '2026-10-04' });
  assert.equal(flow.res.code, 200, JSON.stringify(flow.res.body));
  assert.equal(flow.instance.serviceDateKey, '2026-10-04');
  assert.equal(flow.instance.recurrenceDateKey, '2026-09-28');
  assert.equal(flow.instance.plannedDepartureTime.toISOString(), '2026-10-04T04:30:00.000Z');
});

test('moving onto an existing daily trip returns 409 without saving', async (t) => {
  const flow = await setupAdmin(t, true);
  await flow.run({ date: '2026-10-04' });
  assert.equal(flow.res.code, 409);
  assert.equal(flow.saves(), 0);
});

test('invalid timing returns a validation error without saving', async (t) => {
  const flow = await setupAdmin(t);
  await flow.run({ date: '2026-09-31' });
  assert.equal(flow.res.code, 400);
  assert.equal(flow.saves(), 0);
});

test('driver detail and stop clocks use the edited occurrence rather than next master departure', async (t) => {
  const instance = makeInstance();
  t.mock.method(JourneyInstance, 'findOne', () => query(instance));
  t.mock.method(Schedule, 'findById', () => query(master));
  t.mock.method(Booking, 'find', () => query([]));
  const { getJourneyDetails } = loadController(t, 'driverController');
  const res = response();
  await getJourneyDetails({ params: { journey_id: 'day' }, user: { _id: 'driver' } }, res);
  assert.equal(res.code, 200, JSON.stringify(res.body));
  const { journey } = res.body.data;
  assert.equal(journey.departureDate.toISOString(), '2026-09-28T06:00:00.000Z');
  assert.equal(journey.arrivalDate.toISOString(), '2026-09-28T08:30:00.000Z');
  assert.deepEqual(journey.stops.map((stop) => stop.scheduledTime), [
    '2026-09-28T06:00:00.000Z', '2026-09-28T06:30:00.000Z', '2026-09-28T08:30:00.000Z',
  ]);
});

test('an ongoing recurring occurrence preserves its third-stop target after two arrivals', async (t) => {
  const ongoingMaster = {
    ...master, current_stop_index: 2,
    crossedStops: [{ stop_index: 0 }, { stop_index: 1 }],
    current_location: { lat: 28.5, lng: 77.2 },
  };
  const instance = { ...makeInstance(), status: 'ONGOING', scheduleId: ongoingMaster };
  t.mock.method(JourneyInstance, 'findOne', () => query(instance));
  t.mock.method(Schedule, 'findById', () => query(ongoingMaster));
  t.mock.method(Booking, 'find', () => query([]));
  const { getJourneyDetails } = loadController(t, 'driverController');
  const res = response();
  await getJourneyDetails({ params: { journey_id: 'day' }, user: { _id: 'driver' } }, res);
  assert.equal(res.code, 200, JSON.stringify(res.body));
  const { journey } = res.body.data;
  assert.equal(journey.status, 'IN_TRANSIT');
  assert.equal(journey.current_stop_index, 2);
  assert.deepEqual(journey.crossedStops, ongoingMaster.crossedStops);
  assert.deepEqual(journey.current_location, ongoingMaster.current_location);
  assert.deepEqual(journey.stops.map((stop) => stop.isCrossed), [true, true, false]);
  assert.deepEqual(journey.stops.map((stop) => stop.isCurrent), [false, false, true]);
});

test('a scheduled recurring occurrence keeps preview progress separate from an earlier trip', async (t) => {
  const priorMaster = { ...master, current_stop_index: 2, crossedStops: [{ stop_index: 0 }, { stop_index: 1 }] };
  t.mock.method(JourneyInstance, 'findOne', () => query(makeInstance()));
  t.mock.method(Schedule, 'findById', () => query(priorMaster));
  t.mock.method(Booking, 'find', () => query([]));
  const { getJourneyDetails } = loadController(t, 'driverController');
  const res = response();
  await getJourneyDetails({ params: { journey_id: 'day' }, user: { _id: 'driver' } }, res);
  assert.equal(res.code, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.journey.current_stop_index, 0);
  assert.deepEqual(res.body.data.journey.crossedStops, []);
});

async function passengerQuery(t, instances, queryParams = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-09-28T00:30:00Z') });
  let tripQuery;
  let fallbackQuery;
  t.mock.method(Schedule, 'find', (filter) => {
    if (filter.isRecurring !== true) fallbackQuery = filter;
    return query([]);
  });
  t.mock.method(JourneyInstance, 'find', (filter) => { tripQuery = filter; return query(instances); });
  t.mock.method(Booking, 'find', () => query([]));
  const { getScheduledTrips } = loadController(t, 'customerController');
  const res = response();
  await getScheduledTrips({ query: { date: '2026-09-28', ...queryParams } }, res);
  assert.equal(res.code, 200, JSON.stringify(res.body));
  return { res, tripQuery, fallbackQuery };
}

test('passenger date search returns the updated clocks using IST day boundaries', async (t) => {
  const { res, tripQuery } = await passengerQuery(t, [makeInstance()]);
  assert.equal(tripQuery.plannedDepartureTime.$gte.toISOString(), '2026-09-27T18:30:00.000Z');
  assert.equal(tripQuery.plannedDepartureTime.$lte.toISOString(), '2026-09-28T18:29:59.999Z');
  assert.equal(res.body.data.trips[0].plannedDepartureTime.toISOString(), '2026-09-28T06:00:00.000Z');
  assert.equal(res.body.data.trips[0].plannedArrivalTime.toISOString(), '2026-09-28T08:30:00.000Z');
});

test('upcoming homepage range includes multiple dated instances of the same route in departure order', async (t) => {
  const instances = Array.from({ length: 10 }, (_, index) => ({
    ...makeInstance(), _id: `upcoming-${index}`,
    plannedDepartureTime: new Date(Date.UTC(2026, 8, 28 + index, 6)),
  })).reverse();
  const { res, tripQuery } = await passengerQuery(t, instances, { upcomingDays: '30', limit: '10' });
  assert.equal(tripQuery.plannedDepartureTime.$gte.toISOString(), '2026-09-27T18:30:00.000Z');
  assert.equal(tripQuery.plannedDepartureTime.$lte.toISOString(), '2026-10-27T18:29:59.999Z');
  assert.equal(res.body.data.trips.length, 10);
  assert.equal(res.body.data.trips[0]._id, 'upcoming-0');
  assert.equal(res.body.data.trips[9]._id, 'upcoming-9');
});

test('empty passenger day cannot fall back to the recurring master at its old time', async (t) => {
  const { res, fallbackQuery } = await passengerQuery(t, []);
  assert.deepEqual(fallbackQuery.isRecurring, { $ne: true });
  assert.deepEqual(res.body.data.trips, []);
});

test('passenger trip search paginates results before seat availability enrichment', async (t) => {
  const instances = Array.from({ length: 20 }, (_, index) => ({
    ...makeInstance(),
    _id: `day-${index + 1}`,
    plannedDepartureTime: new Date(`2026-09-28T${String(6 + Math.floor(index / 6)).padStart(2, '0')}:${String((index % 6) * 10).padStart(2, '0')}:00Z`),
  }));
  const { res } = await passengerQuery(t, instances, { page: '2', limit: '15' });
  assert.equal(res.body.data.trips.length, 5);
  assert.equal(res.body.data.trips[0]._id, 'day-16');
  assert.deepEqual(res.body.data.pagination, {
    page: 2,
    limit: 15,
    total: 20,
    hasMore: false,
  });
});
