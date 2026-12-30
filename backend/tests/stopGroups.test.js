const test = require('node:test');
const assert = require('node:assert/strict');
const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const Route = require('../models/Route');
const Booking = require('../models/Booking');
const { searchPoint, matchesSearchPoint } = require('../utils/stopSearchPoint');
const { buildReverseRoutePayload } = require('../constants/scheduleTrip');
const query = (value) => {
  const result = { then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
  for (const method of ['select', 'lean', 'sort', 'limit', 'populate']) result[method] = () => result;
  result.distinct = (field) => Promise.resolve(value.map((item) => item[field]));
  return result;
};
const response = () => ({ code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } });
const point = (stopKey, name, lat, lng, extra = {}) => ({ stopKey, name, stopName: name, displayStopName: name, city: 'Gurugram', lat, lng, ...extra });
const a = point('iffco', 'IFFCO Chowk', 28.480057, 77.071976);
const b = point('hyde', 'The Hyde Park', 28.564451, 77.389084);
const returnA = { ...a, lat: 28.480122665, lng: 77.071401975 };
const returnB = { ...b, lat: 28.564600231, lng: 77.389116338 };
const route = (id, points) => ({ _id: id, routeName: id, source: points[0], destination: points.at(-1), stops: points, isActive: true });

test('group selectors match linked opposite-side points and explicit aliases without changing coordinate-only matching', () => {
  const selected = searchPoint({ sourceGroupIds: '["iffco"]', sourceLat: '0', sourceLng: '0' }, 'source');
  assert.equal(matchesSearchPoint(returnA, selected), true);
  assert.equal(matchesSearchPoint({ ...returnA, stopKey: 'alias', stopGroupId: 'iffco' }, selected), true);
  assert.equal(matchesSearchPoint({ ...returnA, stopKey: 'elsewhere' }, selected), false);
  assert.equal(matchesSearchPoint({ ...returnA, stopGroupId: 'unlinked' }, selected), false);
  assert.equal(matchesSearchPoint(returnA, searchPoint({ sourceLat: String(a.lat), sourceLng: String(a.lng) }, 'source')), false);
});

test('invalid group selectors are rejected instead of broadening a search', () => {
  for (const sourceGroupIds of ['bad', '{}', '[]', '[null]', '[1]', '[""]', '["   "]', JSON.stringify(['x'.repeat(129)]), JSON.stringify(Array(101).fill('x'))]) {
    assert.throws(() => searchPoint({ sourceGroupIds }, 'source'), /valid pickup/);
  }
  assert.equal(searchPoint({ sourceGroupIds: '' }, 'source'), null);
});

test('optional group metadata survives schema validation and reversing while physical keys, coordinates and fares stay intact', async () => {
  const original = new Route({ routeName: 'Home to Office', source: a, destination: b,
    stops: [{ ...a, stopGroupId: 'search-location', price_from_prev: 0 }, { ...b, price_from_prev: 60, time_from_prev_mins: 30 }] });
  await original.validate();
  const reversed = buildReverseRoutePayload(original);
  assert.equal(reversed.data.stops[1].stopGroupId, 'search-location');
  assert.equal(reversed.data.destination.stopGroupId, 'search-location');
  assert.equal(reversed.data.destination.stopKey, a.stopKey); assert.equal(reversed.data.destination.lat, a.lat);
  assert.equal(reversed.data.stops[1].price_from_prev, 60); assert.equal(original.stops[0].lat, a.lat);
});

test('legacy admin creation saves independent stop-group mappings without altering map pins or fare inputs', async (t) => {
  let created;
  t.mock.method(Route, 'create', async (payload) => { created = payload; return payload; });
  const controller = require('../controllers/adminController');
  const res = response();
  await controller.createRoute({ body: { routeName: 'Legacy', source: { ...a, stopGroupId: 'iffco' }, destination: b,
    stops: [{ ...returnA, stopGroupId: 'iffco', price_from_prev: 20, time_from_prev_mins: 10 }], baseFare: 60 } }, res);
  assert.equal(res.code, 201, JSON.stringify(res.body)); assert.equal(created.stops[0].stopGroupId, 'iffco');
  assert.equal(created.source.stopGroupId, 'iffco'); assert.equal(created.stops[0].lat, returnA.lat); assert.equal(created.baseFare, 60);
});

test('route copies retain search links and their independent physical stop data', async (t) => {
  const original = { ...route('original', [{ ...a, stopGroupId: 'linked' }, b]), baseFare: 60 };
  t.mock.method(Route, 'find', () => query([]));
  t.mock.method(Route, 'create', async (payload) => payload);
  const copy = await require('../utils/adminCopy').createRouteCopy(original);
  assert.equal(copy.stops[0].stopGroupId, 'linked');
  assert.equal(copy.stops[0].stopKey, a.stopKey); assert.equal(copy.stops[0].lng, a.lng);
  assert.equal(copy.baseFare, 60);
});

function mockTrips(t) {
  const outbound = route('outbound', [a, b]), returning = route('return', [returnB, returnA]);
  const other = route('other-city', [{ ...a, stopKey: 'distant', city: 'Noida' }, b]);
  const masters = ['outbound-master', 'return-master', 'other-master'].map((_id) => ({ _id, isEnabled: true }));
  const journeys = [outbound, returning, other].map((routeId, index) => ({ _id: `${index}-dated`, routeId, scheduleId: masters[index], status: 'SCHEDULED',
    busId: { totalCapacity: 10 }, plannedDepartureTime: new Date('2030-11-18T03:00:00Z'), plannedArrivalTime: new Date('2030-11-18T04:00:00Z') }));
  t.mock.method(Schedule, 'find', (filter) => query(filter.isRecurring ? [] : masters));
  t.mock.method(JourneyInstance, 'find', () => query(journeys));
  t.mock.method(Booking, 'find', () => query([]));
  return { journeys };
}

test('scheduled-trip group search resolves outbound and return in route order and excludes unrelated names', async (t) => {
  mockTrips(t);
  const { getScheduledTrips } = require('../controllers/customerController');
  for (const [sourceGroupIds, destGroupIds, expected] of [
    ['["iffco"]', '["hyde"]', 'outbound'], ['["hyde"]', '["iffco"]', 'return'], ['["iffco"]', '["missing"]', null],
  ]) {
    const res = response();
    await getScheduledTrips({ query: { date: '2030-11-18', allTimings: 'true', source: 'Any display alias', dest: 'Any destination alias', sourceGroupIds, destGroupIds } }, res);
    assert.equal(res.code, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.data.trips.map((trip) => trip.routeId._id), expected ? [expected] : []);
  }
});

test('inactive routes and malformed group selectors cannot bypass scheduled-trip visibility', async (t) => {
  const { journeys } = mockTrips(t); journeys[1].routeId.isActive = false;
  const { getScheduledTrips } = require('../controllers/customerController');
  const res = response(); await getScheduledTrips({ query: { date: '2030-11-18', sourceGroupIds: '["hyde"]', destGroupIds: '["iffco"]' } }, res);
  assert.equal(res.body.data.trips.length, 0);
  const invalid = response(); await getScheduledTrips({ query: { date: '2030-11-18', sourceGroupIds: '[null]' } }, invalid);
  assert.equal(invalid.code, 400);
});
