const test = require('node:test');
const assert = require('node:assert/strict');
const JourneyInstance = require('../models/JourneyInstance');
const Schedule = require('../models/Schedule');
const Passenger = require('../models/Passenger');
const Booking = require('../models/Booking');
const bridge = require('../utils/ridePlanBridge');
const { inspectLegs } = require('../ridePlans/services/quotes');
const { validateEntitlementLeg } = require('../ridePlans/rules');
const { getPassengerJourneyProgress, getCrossedStopIndexSet } = require('../utils/passengerJourneyProgress');

const query = (value) => {
  const result = { then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
  for (const method of ['lean', 'populate', 'select', 'sort', 'limit', 'session']) result[method] = () => result;
  result.distinct = (key) => Promise.resolve(value.map((item) => item[key]));
  return result;
};
const fixture = (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-13T12:00:00Z') });
  const points = ['A', 'B', 'C', 'D'].map((name, i) => ({ stopKey: name, name, displayStopName: name,
    lat: 28 + i / 10, lng: 77, time_from_prev_mins: i ? 10 : 0, price_from_prev: i ? 100 : 0 }));
  const route = { _id: 'route', source: points[0], destination: points[3], stops: points, baseFare: 300,
    ridePlanEligible: true, isActive: true };
  const bus = { _id: 'bus', isShuttle: true, totalCapacity: 10, seatLayout: [] };
  const master = { _id: 'master', routeId: route, busId: bus, isRecurring: true, status: 'IN_TRANSIT', isEnabled: true,
    crossedStops: [{ stop_index: 0 }], current_stop_index: 1,
    departureDate: new Date('2026-11-13T11:00:00Z'), arrivalDate: new Date('2026-11-13T11:30:00Z'),
    ridePlanService: { enabled: true, shiftKey: 'EVENING' } };
  const instance = { _id: 'instance', scheduleId: master, routeId: route, busId: bus, driverId: 'driver',
    status: 'ONGOING', assignmentVersion: 1, plannedDepartureTime: master.departureDate, plannedArrivalTime: master.arrivalDate };
  t.mock.method(JourneyInstance, 'findById', () => query(instance));
  const input = { journeyInstanceId: 'instance', pickupStopKey: 'B', dropStopKey: 'D' };
  return { route, points, master, instance, input };
};

test('running journeys accept uncrossed pickup/drop after their timetable, including quotes and owned-plan validation', async (t) => {
  const f = fixture(t);
  const [leg] = await inspectLegs('passenger', [f.input]);
  assert.ok(leg.pickupAt < new Date());
  assert.equal(leg.pickupAvailable, true);
  assert.equal(String(leg.journeyInstanceId), 'instance');
  assert.equal(leg.pickupStopKey, 'B');
  validateEntitlementLeg({ status: 'ACTIVE', validFrom: '2026-11-01', expiresAt: '2026-12-01',
    scope: { type: 'ALL_ELIGIBLE' }, rules: {} }, leg);
});

test('client flags cannot authorize crossed pickup/drop, and terminal or disabled journeys stay unavailable', async (t) => {
  const f = fixture(t);
  await assert.rejects(bridge.inspectLeg({ ...f.input, pickupStopKey: 'A', pickupAvailable: true }), { code: 'PICKUP_CUTOFF_PASSED' });
  f.master.crossedStops.push({ stop_index: 3 });
  await assert.rejects(bridge.inspectLeg(f.input), { code: 'PICKUP_CUTOFF_PASSED' });
  f.master.crossedStops = [];
  for (const status of ['COMPLETED', 'CANCELLED']) {
    f.instance.status = status;
    await assert.rejects(bridge.inspectLeg(f.input), { code: 'JOURNEY_UNAVAILABLE' });
  }
  f.instance.status = 'ONGOING'; f.master.isEnabled = false;
  await assert.rejects(bridge.inspectLeg(f.input), { code: 'JOURNEY_UNAVAILABLE' });
});

test('driver target blocks earlier stops while scheduled dated instances never inherit an earlier journey progress', async (t) => {
  const f = fixture(t);
  f.master.crossedStops = []; f.master.current_stop_index = 2;
  await assert.rejects(bridge.inspectLeg(f.input), { code: 'PICKUP_CUTOFF_PASSED' });
  f.instance.status = 'SCHEDULED';
  const leg = await bridge.inspectLeg({ ...f.input, pickupStopKey: 'A' });
  assert.equal(leg.pickupAvailable, true);
  const progress = getPassengerJourneyProgress(f.master, f.instance);
  assert.equal(progress.current_stop_index, 0);
  assert.deepEqual([...getCrossedStopIndexSet(progress)], []);
});

test('payment fulfilment rechecks driver progress: an uncrossed running pickup succeeds and a newly crossed one cannot confirm', async (t) => {
  const f = fixture(t);
  const leg = await bridge.inspectLeg(f.input);
  let saves = 0;
  const booking = { _id: 'hold', bookingStatus: 'Pending', lockedUntil: new Date(Date.now() + 300000),
    seatNumbers: [{ status: 'Pending' }], async save() { saves += 1; } };
  t.mock.method(JourneyInstance, 'updateOne', async () => ({ matchedCount: 1 }));
  t.mock.method(Booking, 'findOne', () => query(booking));
  t.mock.method(Booking, 'find', () => query([]));
  const session = { inTransaction: () => true };
  const reservation = { _id: 'reservation', leg, amountPaise: 20000 };
  await bridge.confirmProjection(reservation, { session });
  assert.equal(booking.bookingStatus, 'Confirmed');
  assert.equal(saves, 1);
  booking.bookingStatus = 'Pending'; booking.lockedUntil = new Date(Date.now() + 300000);
  f.master.crossedStops.push({ stop_index: 1 });
  await assert.rejects(bridge.confirmProjection(reservation, { session }), { code: 'FULFILMENT_FAILED' });
  assert.equal(saves, 1);
});

test('public trip results include running stop progress and reset it for a later recurring occurrence', async (t) => {
  const f = fixture(t);
  const later = { ...f.instance, _id: 'later', status: 'SCHEDULED', plannedDepartureTime: new Date('2026-11-14T11:00:00Z') };
  t.mock.method(Schedule, 'find', () => query([]));
  t.mock.method(JourneyInstance, 'find', () => query([f.instance, later]));
  t.mock.method(Booking, 'find', () => query([]));
  const { getScheduledTrips } = require('../controllers/customerController');
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await getScheduledTrips({ query: { allTimings: 'true' } }, res);
  assert.equal(res.code, 200, JSON.stringify(res.body));
  const [running, scheduled] = res.body.data.trips;
  assert.equal(running.current_stop_index, 1);
  assert.deepEqual(running.crossedStops, [{ stop_index: 0 }]);
  assert.equal(running.scheduleStatus, 'IN_TRANSIT');
  assert.equal(scheduled.current_stop_index, 0);
  assert.deepEqual(scheduled.crossedStops, []);
});

test('UPI ticket creation rejects crossed pickup/drop before creating a booking or payment', async (t) => {
  const f = fixture(t);
  f.master.isRecurring = false;
  t.mock.method(Schedule, 'findById', () => query(f.master));
  t.mock.method(Passenger, 'findById', () => query({ _id: 'passenger', name: 'Passenger', phone: '9876543210' }));
  t.mock.method(Booking, 'create', () => assert.fail('No payment hold may be created for a crossed stop.'));
  const { createBooking } = require('../controllers/customerController');
  for (const crossed of [0, 3]) {
    f.master.crossedStops = [{ stop_index: crossed }];
    const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await createBooking({ user: { _id: 'passenger' }, body: { scheduleId: 'master', ticketCount: 1,
      boardingStop: f.points[crossed === 0 ? 0 : 1], dropStop: f.points[3] } }, res);
    assert.equal(res.code, 409, JSON.stringify(res.body));
  }
});
