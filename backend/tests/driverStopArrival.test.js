const test = require('node:test');
const assert = require('node:assert/strict');
const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');

const query = (value) => {
  const result = { then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
  for (const method of ['populate', 'select', 'sort']) result[method] = () => result;
  return result;
};
const response = () => ({
  code: 200,
  status(code) { this.code = code; return this; },
  json(body) { this.body = body; return this; },
});
const atDistance = (metres) => ({ lat: metres / 1000 / 6371 * 180 / Math.PI, lng: 0 });

function setup(t, { status = 'IN_TRANSIT', instanceStatus, stops, saveFails = false, persistLocation } = {}) {
  const events = [];
  let saves = 0;
  const journey = {
    _id: 'master', driverId: 'driver', status, current_stop_index: 0, crossedStops: [],
    routeId: { stops: stops || [
      { stopName: 'Start', lat: 0, lng: 0 },
      { stopName: 'Next', lat: 0.02, lng: 0 },
      { stopName: 'End', lat: 0.04, lng: 0 },
    ] },
    async save() { if (saveFails) throw new Error('Save failed'); saves += 1; },
  };
  const instance = instanceStatus ? {
    _id: 'day', scheduleId: 'master', status: instanceStatus, async save() {},
  } : null;
  t.mock.method(JourneyInstance, 'findOne', () => query(instance));
  t.mock.method(JourneyInstance, 'findById', () => query(null));
  t.mock.method(Schedule, 'findOne', () => query(journey));
  t.mock.method(Schedule, 'findById', () => query(journey));
  t.mock.method(Schedule, 'updateOne', async (filter, update) => {
    if (saveFails) throw new Error('Save failed');
    if (update.$push && (filter.current_stop_index !== journey.current_stop_index ||
        journey.crossedStops.some((entry) => entry.stop_index === update.$push.crossedStops.stop_index))) return { modifiedCount: 0 };
    saves += 1;
    return { modifiedCount: 1 };
  });
  t.mock.method(require('../utils/journeyLocation'), 'persistJourneyLocation', persistLocation || (async ({ fix }) => ({ accepted: true, fix })));
  t.mock.method(require('../utils/passengerTripAlertService'), 'sendPickupApproachAlerts', async () => {});
  t.mock.method(require('../utils/passengerTripAlertService'), 'sendPickupArrivedAlerts', async () => {});
  t.mock.method(require('../utils/driverTripAlertService'), 'maybeNotifyLateForNextStop', async () => {});
  t.mock.method(require('../utils/socket'), 'getIO', () => ({
    to: (room) => ({ emit: (event, payload) => events.push({ room, event, payload }) }),
    emit: (event, payload) => events.push({ event, payload }),
  }));
  const controllerPath = require.resolve('../controllers/driverController');
  delete require.cache[controllerPath];
  const controller = require(controllerPath);
  t.after(() => { delete require.cache[controllerPath]; });
  const run = async (method, body) => {
    const res = response();
    const payload = method === 'updateJourneyLocation' ? { accuracy: 5, timestamp: Date.now(), source: 'driver_gps', ...body } : body;
    await controller[method]({ params: { journey_id: instance ? 'day' : 'master' }, user: { _id: 'driver' }, body: payload }, res);
    return res;
  };
  return { journey, events, saves: () => saves, run, update: (metres) => run('updateJourneyLocation', atDistance(metres)) };
}

for (const metres of [299, 300, 300.001, 301, 304, 1000]) {
  test(`automatic arrival at ${metres} m respects the unrounded 300 m boundary`, async (t) => {
    const flow = setup(t);
    const res = await flow.update(metres);
    const arrived = metres <= 300;
    assert.equal(res.code, 200);
    assert.equal(flow.journey.current_stop_index, arrived ? 1 : 0);
    assert.equal(flow.journey.crossedStops.length, arrived ? 1 : 0);
    assert.equal(flow.journey.status, 'IN_TRANSIT');
    assert.equal(res.body.data.current_stop_index, arrived ? 1 : 0);
    assert.equal(flow.events.filter((event) => event.event === 'journey:stop_arrived').length, arrived ? 2 : 0);
  });
}

test('arrival persists once, advances the navigation target and broadcasts to the daily and master rooms', async (t) => {
  const flow = setup(t, { instanceStatus: 'ONGOING' });
  await flow.update(250);
  await flow.update(250);
  assert.deepEqual(flow.journey.crossedStops.map((entry) => entry.stop_index), [0]);
  assert.equal(flow.journey.current_stop_index, 1);
  const events = flow.events.filter((event) => event.event === 'journey:stop_arrived');
  assert.deepEqual(events.map((event) => event.room).sort(), ['journey_day', 'journey_master', 'trip_day', 'trip_master']);
  assert.ok(events.every(({ payload }) => payload.journeyId === 'day' && payload.current_stop_index === 1));
});

test('the current GPS sample already saved by the socket still performs REST stop arrival', async (t) => {
  const flow = setup(t, { persistLocation: async ({ fix }) => ({ accepted: false, fix }) });
  const res = await flow.update(250);
  assert.equal(res.code, 200);
  assert.equal(flow.journey.current_stop_index, 1);
  assert.equal(flow.saves(), 1);
});

test('a newer verified socket fix still triggers auto-arrival when REST is delayed', async (t) => {
  const flow = setup(t, { persistLocation: async ({ fix }) => ({
    accepted: false, fix: { ...fix, ...atDistance(250), timestamp: new Date(fix.timestamp.getTime() + 1000) },
  }) });
  await flow.update(1000);
  assert.equal(flow.journey.current_stop_index, 1);
  assert.equal(flow.saves(), 1);
});

for (const status of ['SCHEDULED', 'COMPLETED', 'CANCELLED']) {
  test(`${status} journeys stop background uploads without publishing or persisting GPS`, async (t) => {
    const flow = setup(t, { status, persistLocation: async () => assert.fail('inactive trips must not save GPS') });
    const res = await flow.update(250);
    assert.equal(res.code, 200);
    assert.equal(res.body.data.trackingStopped, true);
    assert.equal(flow.events.length, 0);
    assert.equal(flow.saves(), 0);
  });
}

test('a nearer later stop cannot cause automatic arrival to skip the current target', async (t) => {
  const flow = setup(t);
  const res = await flow.run('updateJourneyLocation', { lat: 0.02, lng: 0 });
  assert.equal(res.code, 200);
  assert.equal(flow.journey.current_stop_index, 0);
  assert.deepEqual(flow.journey.crossedStops, []);
});

for (const status of ['HALTED_AT_STOP', 'EMERGENCY', 'SCHEDULED', 'COMPLETED']) {
  test(`${status} GPS updates preserve stop progress`, async (t) => {
    const flow = setup(t, { status });
    await flow.update(100);
    assert.equal(flow.journey.current_stop_index, 0);
    assert.equal(flow.journey.crossedStops.length, 0);
  });
}

test('a scheduled daily instance cannot inherit automatic arrival from an old ongoing master', async (t) => {
  const flow = setup(t, { instanceStatus: 'SCHEDULED' });
  await flow.update(100);
  assert.equal(flow.journey.current_stop_index, 0);
  assert.deepEqual(flow.journey.crossedStops, []);
});

test('an ongoing daily instance advances even when the recurring master has ACTIVE status', async (t) => {
  const flow = setup(t, { status: 'ACTIVE', instanceStatus: 'ONGOING' });
  await flow.update(100);
  assert.equal(flow.journey.current_stop_index, 1);
  const arrived = flow.events.find((event) => event.event === 'journey:stop_arrived');
  assert.equal(arrived.payload.status, 'IN_TRANSIT');
});

test('final-stop arrival is recorded once and preserves the existing End action', async (t) => {
  const flow = setup(t);
  flow.journey.current_stop_index = 2;
  await flow.run('updateJourneyLocation', { lat: 0.04, lng: 0 });
  await flow.run('updateJourneyLocation', { lat: 0.04, lng: 0 });
  assert.equal(flow.journey.current_stop_index, 2);
  assert.deepEqual(flow.journey.crossedStops.map((entry) => entry.stop_index), [2]);
  assert.equal(flow.journey.status, 'IN_TRANSIT');
  assert.equal(flow.events.filter((event) => event.event === 'journey:stop_arrived').length, 2);
});

test('invalid GPS and missing target coordinates never mark a stop crossed', async (t) => {
  const flow = setup(t, { stops: [{ stopName: 'Unknown', lat: null, lng: null }] });
  for (const body of [{ lat: null, lng: null }, { lat: 91, lng: 0 }, { lat: 0, lng: 181 }, { lat: '', lng: 0 }]) {
    assert.equal((await flow.run('updateJourneyLocation', body)).code, 400);
  }
  await flow.update(0);
  assert.deepEqual(flow.journey.crossedStops, []);
  assert.equal(flow.saves(), 0);
});

test('failed persistence never broadcasts an automatic arrival', async (t) => {
  const flow = setup(t, { saveFails: true });
  assert.equal((await flow.update(100)).code, 500);
  assert.deepEqual(flow.events, []);
});

for (const metres of [0, 999, 1001, 20000]) test(`manual Arrived works at ${metres} m without a GPS gate`, async (t) => {
  const flow = setup(t);
  const res = await flow.run('markStopArrived', { ...atDistance(metres), stopIndex: 0 });
  assert.equal(res.code, 200);
  assert.equal(flow.journey.status, 'IN_TRANSIT');
  assert.equal(flow.journey.current_stop_index, 1);
  assert.deepEqual(flow.journey.crossedStops.map((entry) => entry.stop_index), [0]);
});

test('successive manual Arrived taps work without GPS or Resume and finish at the final stop', async (t) => {
  const flow = setup(t, { instanceStatus: 'ONGOING' });
  for (const stopIndex of [0, 1, 2]) {
    const res = await flow.run('markStopArrived', { stopIndex });
    assert.equal(res.code, 200, JSON.stringify(res.body));
    assert.equal(res.body.autoCompleted, stopIndex === 2);
    assert.equal(flow.journey.current_stop_index, Math.min(stopIndex + 1, 2));
  }
  assert.deepEqual(flow.journey.crossedStops.map((entry) => entry.stop_index), [0, 1, 2]);
});

test('offline retries and an automatic/manual race cannot mark the following stop by mistake', async (t) => {
  const flow = setup(t);
  await flow.update(100);
  const saves = flow.saves();
  const retry = await flow.run('markStopArrived', { stopIndex: 0 });
  assert.equal(retry.code, 200);
  assert.equal(flow.saves(), saves);
  assert.equal(flow.journey.current_stop_index, 1);
  assert.deepEqual(flow.journey.crossedStops.map((entry) => entry.stop_index), [0]);
  assert.equal((await flow.run('markStopArrived', { stopIndex: 2 })).code, 409);
  assert.equal(flow.journey.current_stop_index, 1);
});

test('manual arrival never skips a target even when GPS is closer to a later stop', async (t) => {
  const flow = setup(t);
  assert.equal((await flow.run('markStopArrived', { lat: 0.04, lng: 0, stopIndex: 0 })).code, 200);
  assert.equal(flow.journey.current_stop_index, 1);
  assert.deepEqual(flow.journey.crossedStops.map((entry) => entry.stop_index), [0]);
});

test('a legacy halted stop can advance without the removed Resume button', async (t) => {
  const flow = setup(t, { status: 'HALTED_AT_STOP' });
  assert.equal((await flow.run('markStopArrived', { stopIndex: 0 })).code, 200);
  assert.equal(flow.journey.status, 'IN_TRANSIT');
  assert.equal(flow.journey.current_stop_index, 1);
});

test('stale or offline GPS does not auto-arrive', async (t) => {
  const flow = setup(t, { persistLocation: async ({ fix }) => ({ accepted: false, fix: { ...fix, timestamp: new Date(Date.now() - 60000) } }) });
  await flow.update(100);
  assert.equal(flow.journey.current_stop_index, 0);
});
