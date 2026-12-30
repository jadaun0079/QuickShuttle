const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const gps = require('../utils/journeyLocation');
const query = (value) => ({ select() { return this; }, lean: async () => value });
const sample = (extra = {}) => ({ lat: 28.47648, lng: 77.06117, accuracy: 5, timestamp: Date.now(), source: 'driver_gps', ...extra });
test.afterEach(() => gps.clearJourneyLocations());

test('GPS parsing preserves device capture time and rejects missing, mocked, inaccurate or future fixes', () => {
  const captured = Date.now() - 10000;
  assert.equal(gps.parseDriverLocation(sample({ timestamp: captured })).timestamp.getTime(), captured);
  for (const extra of [{ lat: null }, { lng: '' }, { accuracy: 500 }, { accuracy: -1 }, { accuracy: undefined }, { source: 'legacy' }, { source: undefined }, { timestamp: undefined }, { timestamp: null }, { mocked: true }, { lat: 91 }, { timestamp: Date.now() + 60000 }]) {
    assert.equal(gps.parseDriverLocation(sample(extra)), null);
  }
  assert.equal(gps.parseDriverLocation({ lat: 0, lng: 0 }), null);
  assert.equal(gps.parseDriverLocation(sample({ lat: 0, lng: 0 })).lat, 0);
});

test('legacy database defaults are never exposed as last known GPS even with a recent update time', () => {
  const master = { _id: 'master', current_location: { lat: 37.4219983, lng: -122.084 }, last_location_updated_at: new Date(), last_location_journey_id: 'day' };
  const instance = { ...master, _id: 'day' };
  assert.equal(gps.getPassengerJourneyLocation(master).current_location, null);
  assert.equal(gps.getPassengerJourneyLocation(master, instance).current_location, null);
});

test('offline snapshots retain verified coordinates and capture time until a newer GPS sample arrives', () => {
  const fix = gps.parseDriverLocation(sample({ timestamp: Date.now() - 1000 }));
  gps.rememberJourneyLocation('day', 'master', fix);
  gps.markJourneyLocationOffline('day');
  let snapshot = gps.getPassengerJourneyLocation({ _id: 'master' }, { _id: 'day' });
  assert.equal(snapshot.current_location.lat, fix.lat);
  assert.equal(snapshot.last_location_updated_at.getTime(), fix.timestamp.getTime());
  assert.equal(snapshot.location_is_live, false);
  gps.rememberJourneyLocation('day', 'master', fix);
  assert.equal(gps.getCachedJourneyLocation('day').isLive, false, 'duplicate REST sample must not reactivate offline history');
  gps.rememberJourneyLocation('day', 'master', gps.parseDriverLocation(sample()));
  snapshot = gps.getPassengerJourneyLocation({ _id: 'master' }, { _id: 'day' });
  assert.equal(snapshot.location_is_live, true);
});

test('recurring journeys retain their own last GPS and never borrow coordinates from another service date', () => {
  const stamp = new Date(Date.now() - 60000);
  const master = { _id: 'master', current_location: { lat: 37, lng: -122 }, last_location_updated_at: stamp, last_location_journey_id: 'yesterday' };
  const today = { _id: 'today', status: 'SCHEDULED', plannedDepartureTime: new Date() };
  assert.equal(gps.getPassengerJourneyLocation(master, today).current_location, null);
  today.current_location = { lat: 28, lng: 77 };
  today.last_location_updated_at = stamp;
  today.last_location_accuracy = 5;
  today.last_location_source = 'driver_gps';
  const result = gps.getPassengerJourneyLocation(master, today);
  assert.equal(result.current_location.lat, 28);
  assert.equal(result.last_location_updated_at.getTime(), stamp.getTime());
  assert.equal(result.location_is_live, false);
});

test('fresh socket cache reaches passenger snapshots before throttled persistence and keeps capture timestamps', () => {
  const fix = gps.parseDriverLocation(sample());
  gps.rememberJourneyLocation('day', 'master', fix);
  gps.rememberJourneyLocation('day', 'master', gps.parseDriverLocation(sample({ lat: 37, timestamp: fix.timestamp.getTime() - 1000 })));
  const result = gps.getPassengerJourneyLocation({ _id: 'master' }, { _id: 'day' });
  assert.equal(result.current_location.lat, 28.47648);
  assert.equal(result.last_location_updated_at.getTime(), fix.timestamp.getTime());
  assert.equal(result.location_accuracy, 5);
  assert.equal(result.location_is_live, true);
  assert.equal(gps.getPassengerJourneyLocation({ _id: 'master' }, { _id: 'other-day' }).current_location, null);
});

test('persistence uses an atomic capture-time guard, stores daily GPS and mirrors the master with its daily identity', async (t) => {
  const calls = [];
  t.mock.method(JourneyInstance, 'findOneAndUpdate', (filter, update) => { calls.push({ filter, update }); return query({}); });
  t.mock.method(Schedule, 'updateOne', async (filter, update) => { calls.push({ filter, update }); });
  const fix = gps.parseDriverLocation(sample());
  const result = await gps.persistJourneyLocation({ schedule: { _id: 'master' }, instance: { _id: 'day' }, fix });
  assert.equal(result.accepted, true);
  assert.equal(calls[0].filter._id, 'day');
  assert.equal(calls[0].filter.$or[1].last_location_updated_at.$lt, fix.timestamp);
  assert.equal(calls[0].update.$set.last_location_updated_at, fix.timestamp);
  assert.equal(calls[1].update.$set.last_location_journey_id, 'day');
  assert.equal(calls[1].update.$set.last_location_source, 'driver_gps');
});

test('late REST updates cannot rewind a newer socket snapshot or issue a database mutation', async (t) => {
  const fix = gps.parseDriverLocation(sample());
  gps.rememberJourneyLocation('day', 'master', fix);
  const write = t.mock.method(JourneyInstance, 'findOneAndUpdate', () => { throw new Error('Unexpected mutation'); });
  const result = await gps.persistJourneyLocation({ schedule: { _id: 'master' }, instance: { _id: 'day' }, fix: gps.parseDriverLocation(sample({ lat: 37, timestamp: fix.timestamp.getTime() - 1000 })) });
  assert.equal(result.accepted, false);
  assert.equal(result.fix.lat, 28.47648);
  assert.equal(write.mock.callCount(), 0);
});

test('after a worker restart the database guard returns its newer persisted fix instead of accepting an old packet', async (t) => {
  const current = { current_location: { lat: 28, lng: 77 }, last_location_updated_at: new Date(), last_location_accuracy: 5, last_location_source: 'driver_gps' };
  t.mock.method(Schedule, 'findOneAndUpdate', () => query(null));
  t.mock.method(Schedule, 'findById', () => query(current));
  const result = await gps.persistJourneyLocation({ schedule: { _id: 'master' }, fix: gps.parseDriverLocation(sample({ lat: 37, timestamp: Date.now() - 10000 })) });
  assert.equal(result.accepted, false);
  assert.equal(result.fix.lat, 28);
  assert.equal(gps.getCachedJourneyLocation('master').lat, 28);
});

test('both authorized passenger tracking endpoints return the same daily GPS metadata and deny unbooked users', async () => {
  const source = fs.readFileSync(require.resolve('../controllers/customerController'), 'utf8');
  const captured = new Date(Date.now() - 1000);
  const instance = { _id: 'day', status: 'ONGOING', plannedDepartureTime: captured, current_location: { lat: 28, lng: 77 }, last_location_updated_at: captured, last_location_accuracy: 5, last_location_source: 'driver_gps' };
  const journey = { _id: 'master', routeId: { source: { stopName: 'Origin' }, stops: [] }, current_location: { lat: 37, lng: -122 } };
  let authorized = true;
  for (const name of ['trackJourney', 'getTripRouteData']) {
    const start = source.indexOf(`const ${name} = `);
    const next = source.indexOf('\nconst ', start + 1);
    const code = source.slice(start, next === -1 ? source.length : next);
    const handler = vm.runInNewContext(`${code}\n${name}`, {
      loadTrackingJourneyContext: async () => ({ instance, journey }),
      findPassengerTrackingBooking: async () => authorized ? {} : null,
      getPassengerJourneyProgress: () => ({ scheduleStatus: 'Ongoing', current_stop_index: 0 }),
      getPassengerJourneyLocation: gps.getPassengerJourneyLocation,
    });
    const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
    const req = { params: { tripId: 'day', journey_id: 'day' }, query: { bookingId: 'booking' }, user: { _id: 'passenger' } };
    authorized = true;
    await handler(req, res);
    assert.equal(res.code, 200);
    assert.equal(res.body.data.current_location.lat, 28);
    assert.equal(res.body.data.last_location_updated_at.getTime(), captured.getTime());
    assert.equal(res.body.data.location_accuracy, 5);
    assert.equal(res.body.data.location_source, 'driver_gps');
    authorized = false;
    await handler(req, res);
    assert.equal(res.code, 403);
    assert.equal(res.body.data, undefined);
  }
});

test('socket reconnect replays the latest accepted GPS; heartbeat retains capture time and rejected fixes never broadcast', async () => {
  const emissions = [], timers = [], serverEvents = {}, events = {};
  const writes = [], alerts = [];
  let peers = [];
  const instance = { _id: 'day', scheduleId: 'master', driverId: 'driver', status: 'ONGOING' };
  class Server {
    use() {}
    on(event, callback) { serverEvents[event] = callback; }
    to(room) { return { emit: (event, payload) => emissions.push({ room, event, payload }) }; }
    in() { return { fetchSockets: async () => peers }; }
  }
  const mocks = {
    'socket.io': { Server }, mongoose: { Types: { ObjectId: { isValid: () => true } } },
    '../models/JourneyInstance': { findById: () => query(instance) },
    './journeyLocation': { ...gps, persistJourneyLocation: async (args) => { writes.push(args); return { accepted: true }; } },
    './corsConfig': { buildSocketCorsOptions: () => ({}) },
    './dutyAlertWindow': { getDutyAlertResponseWindowSecs: () => 90 },
    '../constants/journeyStatus': require('../constants/journeyStatus'),
    './passengerTripAlertService': { sendPickupApproachAlerts: async () => { alerts.push(true); } },
  };
  const context = vm.createContext({ module: { exports: {} }, require: (name) => mocks[name] || {}, process: { env: {} }, console,
    setInterval: (callback) => { timers.push(callback); return { unref() {} }; } });
  vm.runInContext(fs.readFileSync(require.resolve('../utils/socketService'), 'utf8'), context);
  context.module.exports.initSocket({});
  const socket = { data: { userType: 'driver', userId: 'driver' }, on: (event, callback) => { events[event] = callback; }, join() {}, leave() {}, emit: (event, payload) => emissions.push({ direct: true, event, payload }) };
  serverEvents.connection(socket);
  await events.join_trip_room({ tripId: 'day' });
  const capture = Date.now() - 10000;
  await events.driver_location_update({ ...sample({ timestamp: capture }), tripId: 'day' });
  assert.equal(emissions.filter((entry) => entry.event === 'bus_location_moved').length, 4);
  await events.driver_location_update({ ...sample({ lat: 28.48, timestamp: capture + 1000 }), tripId: 'day' });
  assert.equal(emissions.filter((entry) => entry.event === 'bus_location_moved').length, 8, 'every GPS sample is broadcast immediately within the old 3-second throttle');
  assert.equal(alerts.length, 1, 'approach notification throttle remains unchanged');
  instance.status = 'COMPLETED';
  const beforeEnd = emissions.length;
  await events.driver_location_update({ ...sample({ timestamp: capture + 2000 }), tripId: 'day' });
  assert.equal(emissions.length, beforeEnd, 'completed journeys cannot publish more GPS');
  instance.status = 'ONGOING';
  assert.equal(writes.length, 1, 'regular persistence throttle remains unchanged');
  await events.join_trip_room({ tripId: 'day' });
  assert.equal(emissions.at(-1).direct, true);
  assert.equal(emissions.at(-1).payload.timestamp.getTime(), capture + 1000);
  const count = emissions.length;
  await events.driver_location_update({ ...sample({ mocked: true }), tripId: 'day' });
  await events.driver_location_update({ ...sample({ accuracy: 500 }), tripId: 'day' });
  await events.driver_location_update({ lat: 37.4219983, lng: -122.084, timestamp: Date.now(), tripId: 'day' });
  assert.equal(emissions.length, count);
  vm.runInContext("lastBroadcastAtByTrip.set('day', Date.now() - 6000)", context);
  timers[0]();
  assert.equal(emissions.at(-1).payload.timestamp.getTime(), capture + 1000);
  assert.equal(emissions.at(-1).payload.accuracy, 5);
  await events.disconnect();
  assert.equal(writes.length, 2, 'disconnect persists the final fix despite the regular write throttle');
  assert.equal(writes.at(-1).fix.lat, 28.48);
  assert.equal(writes.at(-1).fix.timestamp.getTime(), capture + 1000);
  assert.equal(emissions.filter((entry) => entry.event === 'driver_location_status').length, 2);
  assert.equal(emissions.at(-1).payload.location_is_live, false);
  assert.equal(gps.getPassengerJourneyLocation({ _id: 'master' }, { _id: 'day' }).location_is_live, false);
  await events.join_trip_room({ tripId: 'day' });
  assert.equal(emissions.at(-1).payload.location_is_live, false);
  assert.equal(emissions.at(-1).payload.lat, 28.48);
  await events.driver_location_update({ ...sample({ lat: 28.481, timestamp: capture + 2000 }), tripId: 'day' });
  assert.equal(emissions.at(-1).payload.location_is_live, true);
  const statuses = emissions.filter((entry) => entry.event === 'driver_location_status').length;
  peers = [{ data: { userType: 'driver', userId: 'driver', liveJourneys: { day: 'master' } } }];
  await events.disconnect();
  assert.equal(emissions.filter((entry) => entry.event === 'driver_location_status').length, statuses, 'another active driver socket prevents a false offline status');
});
