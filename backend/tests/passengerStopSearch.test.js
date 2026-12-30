const test = require('node:test');
const assert = require('node:assert/strict');
const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const Route = require('../models/Route');
const Booking = require('../models/Booking');
const { activePassengerRouteIds } = require('../utils/activePassengerRoutes');
const { searchPoint, matchesSearchPoint } = require('../utils/stopSearchPoint');
const query = (value) => {
  const result = { then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
  for (const method of ['select', 'lean', 'sort', 'limit', 'populate']) result[method] = () => result;
  result.distinct = (field) => Promise.resolve(value.map((item) => item[field]));
  return result;
};
const response = () => ({ code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } });

test('stop coordinates reject partial or invalid input and match numeric aliases exactly', () => {
  assert.deepEqual(searchPoint({ sourceLat: '28.5', sourceLng: '77.2' }, 'source'), { lat: 28.5, lng: 77.2 });
  assert.equal(searchPoint({}, 'source'), null);
  for (const input of [{ sourceLat: 28 }, { sourceLat: '', sourceLng: 77 }, { sourceLat: 91, sourceLng: 77 }]) assert.throws(() => searchPoint(input, 'source'));
  assert.equal(matchesSearchPoint({ lat: '28.5', lng: '77.2' }, { lat: 28.5, lng: 77.2 }), true);
  assert.equal(matchesSearchPoint({ lat: 28.6, lng: 77.2 }, { lat: 28.5, lng: 77.2 }), false);
});

test('active catalogue includes running, future and recurring routes while excluding expired or completed one-offs', async (t) => {
  t.mock.method(Schedule, 'find', (filter) => {
    assert.deepEqual(filter.isEnabled, { $ne: false });
    assert.ok(filter.status.$nin.includes('CANCELLED'));
    return query([
      { _id: 'recurring', routeId: 'recurring-route', isRecurring: true },
      { _id: 'expired', routeId: 'expired-route', isRecurring: true, validUntil: '2025-01-01' },
      { _id: 'one-off', routeId: 'one-off-route', arrivalDate: '2030-11-13T10:00:00Z' },
      { _id: 'completed', routeId: 'completed-route', dutyStatus: 'COMPLETED', arrivalDate: '2030-11-13T10:00:00Z' },
    ]);
  });
  t.mock.method(JourneyInstance, 'find', (filter) => {
    assert.deepEqual(filter.status.$in, ['SCHEDULED', 'ONGOING']);
    return query([{ routeId: 'daily-override' }, { routeId: 'recurring-route' }]);
  });
  assert.deepEqual((await activePassengerRouteIds(new Date('2030-11-13T00:00:00Z'))).sort(), ['daily-override', 'one-off-route', 'recurring-route']);
});

test('active-only route catalogue is opt-in and normal route consumers retain their existing data scope', async (t) => {
  t.mock.method(Schedule, 'find', () => query([]));
  t.mock.method(JourneyInstance, 'find', () => query([]));
  const filters = [];
  t.mock.method(Route, 'find', (filter) => { filters.push(filter); return query([]); });
  const controller = require('../controllers/customerController');
  for (const activeTripsOnly of [undefined, 'true']) {
    const res = response(); await controller.getAvailableRoutes({ query: { activeTripsOnly } }, res);
    assert.equal(res.code, 200);
    assert.equal(res.body.data.activeTripsOnly, activeTripsOnly === 'true' ? true : undefined);
  }
  assert.deepEqual(filters, [{ isActive: true }, { isActive: true, _id: { $in: [] } }]);
});

test('Trip Off removes its route and dated overrides, while another enabled schedule can keep a shared route visible', async (t) => {
  const schedules = [
    { _id: 'enabled', routeId: 'shared', isEnabled: true, isRecurring: true, dutyStatus: 'COMPLETED' },
    { _id: 'disabled', routeId: 'off-only', isEnabled: false, isRecurring: true },
    { _id: 'disabled-shared', routeId: 'shared', isEnabled: false, isRecurring: true },
  ];
  t.mock.method(Schedule, 'find', (filter) => {
    assert.deepEqual(filter.isEnabled, { $ne: false });
    return query(schedules.filter((schedule) => schedule.isEnabled !== false));
  });
  t.mock.method(JourneyInstance, 'find', (filter) => {
    assert.deepEqual(filter.scheduleId.$in, schedules.filter((schedule) => schedule.isEnabled !== false).map((schedule) => schedule._id));
    return query([{ scheduleId: 'disabled', routeId: 'off-override' }]
      .filter((journey) => filter.scheduleId.$in.includes(journey.scheduleId)));
  });
  assert.deepEqual(await activePassengerRouteIds(), ['shared']);
  schedules[0].isEnabled = false;
  assert.deepEqual(await activePassengerRouteIds(), []);
});

test('active stop catalogues bypass route caches so Trip On/Off changes are never cached by a browser or CDN', async () => {
  const router = require('../routes/customerRoutes');
  const middleware = router.stack.find((layer) => layer.route?.path === '/routes').route.stack[0].handle;
  const headers = {};
  let calls = 0;
  const res = { set: (key, value) => { headers[key] = value; } };
  for (let i = 0; i < 2; i += 1) {
    await middleware({ query: { activeTripsOnly: 'true' }, originalUrl: '/api/app/routes?activeTripsOnly=true' }, res, () => { calls += 1; });
  }
  assert.equal(calls, 2);
  assert.equal(headers['Cache-Control'], 'no-store');
});

test('all timings include one-off schedules alongside dated journeys and coordinate search respects stop order', async (t) => {
  const start = { name: 'Same pickup alias', displayStopName: 'Route A pickup', lat: 28, lng: 77 };
  const finish = { name: 'Destination', displayStopName: 'Destination', lat: 29, lng: 78 };
  const route = { _id: 'route', source: start, destination: finish, stops: [start, finish], isActive: true };
  const master = { _id: 'master', isEnabled: true };
  const journey = { _id: 'instance', scheduleId: master, routeId: route, status: 'SCHEDULED', busId: { totalCapacity: 10 },
    plannedDepartureTime: new Date('2030-11-13T03:00:00Z'), plannedArrivalTime: new Date('2030-11-13T04:00:00Z') };
  const oneOff = { _id: 'one-off', routeId: route, status: 'ACTIVE', busId: { totalCapacity: 10 },
    departureDate: new Date('2030-11-13T05:00:00Z'), arrivalDate: new Date('2030-11-13T06:00:00Z') };
  t.mock.method(Schedule, 'find', (filter) => query(filter.isRecurring === true ? [] : filter.isRecurring?.$ne === true ? [oneOff, { ...oneOff, _id: 'master' }] : [master]));
  t.mock.method(JourneyInstance, 'find', () => query([journey]));
  t.mock.method(Booking, 'find', () => query([]));
  const { getScheduledTrips } = require('../controllers/customerController');
  const params = { date: '2030-11-13', allTimings: 'true', source: 'Different route label', dest: 'Destination', sourceLat: '28', sourceLng: '77', destLat: '29', destLng: '78' };
  const res = response(); await getScheduledTrips({ query: params }, res);
  assert.equal(res.code, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.data.trips.map((item) => item._id), ['instance', 'one-off']);
  const reversed = response(); await getScheduledTrips({ query: { ...params, sourceLat: '29', sourceLng: '78', destLat: '28', destLng: '77' } }, reversed);
  assert.equal(reversed.body.data.trips.length, 0);
});
