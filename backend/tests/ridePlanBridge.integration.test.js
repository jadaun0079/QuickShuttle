const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const JourneyInstance = require('../models/JourneyInstance');
const Schedule = require('../models/Schedule');
const Route = require('../models/Route');
const Bus = require('../models/Bus');
const Driver = require('../models/Driver');
const Passenger = require('../models/Passenger');
const bridge = require('../utils/ridePlanBridge');
const { strictTransaction } = require('../ridePlans/transaction');
const { migrate: reportLegacy, checksum: identityDigest } = require('../ridePlans/scripts/migrateLegacy');
const uri = process.env.RIDE_PLANS_OPERATIONS_TEST_URI;
const integration = (name, fn) => test(name, { skip: !uri }, fn);
const id = () => new mongoose.Types.ObjectId();
let fixture;

test.before(async () => {
  if (!uri) return;
  if (!uri.includes('/rideplans_operations_test?')) throw new Error('Only the isolated rideplans_operations_test database is allowed.');
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await Promise.all([Booking.init(), JourneyInstance.init()]);
  process.env.RIDE_PLANS_REDEMPTION = 'true';
});
test.after(async () => {
  if (!uri) return;
  await mongoose.connection.dropDatabase(); await mongoose.disconnect();
  delete process.env.RIDE_PLANS_REDEMPTION;
});
test.beforeEach(async () => {
  if (!uri) return;
  await Promise.all([Booking.deleteMany({}), JourneyInstance.deleteMany({}), Schedule.deleteMany({}), Route.deleteMany({}),
    Bus.deleteMany({}), Driver.deleteMany({}), Passenger.deleteMany({})]);
  const routeId = id(), busId = id(), driverId = id(), scheduleId = id(), journeyInstanceId = id(), ownerId = id();
  const points = [{ stopKey: 'A', stopName: 'Start', displayStopName: 'Start', lat: 28, lng: 77,
    time_from_prev_mins: 0, price_from_prev: 0 }, { stopKey: 'B', stopName: 'End', displayStopName: 'End', lat: 29, lng: 78,
    time_from_prev_mins: 60, price_from_prev: 150 }];
  const departure = new Date(Date.now() + 86400000), arrival = new Date(departure.getTime() + 3600000);
  await Route.collection.insertOne({ _id: routeId, source: { ...points[0], name: 'Start' }, destination: { ...points[1], name: 'End' },
    stops: points, baseFare: 150, ridePlanEligible: true });
  await Bus.collection.insertOne({ _id: busId, totalCapacity: 2, isShuttle: false, seatLayout: [{ seatNumber: 'A1' }, { seatNumber: 'A2' }] });
  await Driver.collection.insertOne({ _id: driverId, name: 'Driver' });
  await Passenger.collection.insertOne({ _id: ownerId, name: 'Passenger' });
  await Schedule.collection.insertOne({ _id: scheduleId, routeId, busId, driverId, isRecurring: true, isEnabled: true,
    tripDirection: 'OUTBOUND', status: 'ACTIVE', departureDate: departure, arrivalDate: arrival,
    ridePlanService: { enabled: true, cityId: 'test-city', serviceCategory: 'COMMUTE', shiftKey: 'AM', timezone: 'Asia/Kolkata' } });
  await JourneyInstance.collection.insertOne({ _id: journeyInstanceId, scheduleId, routeId, busId, driverId,
    date: departure, plannedDepartureTime: departure, plannedArrivalTime: arrival, status: 'SCHEDULED', inventoryVersion: 0, assignmentVersion: 1 });
  fixture = { routeId, busId, driverId, scheduleId, journeyInstanceId, ownerId, departure, arrival,
    input: { journeyInstanceId, pickupStopKey: 'A', dropStopKey: 'B', seatId: 'A1' } };
});
const reservation = async (patch = {}) => ({ _id: id(), ownerId: fixture.ownerId, fundingType: 'ENTITLEMENT',
  state: 'HELD', pnrNumber: `TEST${id()}`, qrCodeHash: String(id()), leg: await bridge.inspectLeg(fixture.input), ...patch });
const legacy = (patch = {}) => ({ _id: id(), customerId: fixture.ownerId, scheduleId: fixture.scheduleId,
  journeyInstanceId: fixture.journeyInstanceId, planType: 'ONE_WAY', commuteDirection: 'OUTBOUND',
  paymentStatus: 'Completed', bookingStatus: 'Confirmed', pnrNumber: `LEGACY${id()}`, totalAmount: 150,
  seatNumbers: [{ seatNumber: 'A1', status: 'Confirmed' }],
  boardingStop: { name: 'Start', lat: 28, lng: 77 }, dropStop: { name: 'End', lat: 29, lng: 78 }, ...patch });

integration('actual transaction contention permits exactly one exclusive seat owner across legacy and V2', async () => {
  const r = await reservation(), old = legacy();
  const outcomes = await Promise.allSettled([
    strictTransaction(async (session) => { await bridge.acquireProjection(r, { session, expiresAt: new Date(Date.now() + 300000) }); await bridge.confirmProjection(r, { session }); }),
    strictTransaction(async (session) => { await bridge.assertLegacyInventory(old, session); await Booking.create([old], { session }); }),
  ]);
  assert.equal(outcomes.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(await Booking.countDocuments({ bookingStatus: 'Confirmed' }), 1);
});

integration('a paid legacy monthly seat blocks a new V2 reservation without changing legacy identity or expiry', async () => {
  const old = legacy({ planType: 'MONTHLY', validFrom: new Date(Date.now() - 86400000), validUntil: new Date(Date.now() + 25 * 86400000),
    runningDaysSnapshot: ['All Days'], qrCodeHash: 'unchanged-legacy-qr' });
  await Booking.create(old);
  const before = identityDigest(await Booking.findById(old._id).lean());
  const r = await reservation();
  await assert.rejects(strictTransaction((session) => bridge.acquireProjection(r, { session, expiresAt: new Date(Date.now() + 300000) })), { code: 'SEAT_UNAVAILABLE' });
  assert.equal(identityDigest(await Booking.findById(old._id).lean()), before);
  const report = await reportLegacy();
  assert.equal(report.dryRun, true); assert.equal(report.applied, 0);
  assert.equal((await Booking.findById(old._id).lean()).legacyPolicyDesignation, null);
});

integration('V2 projection hold blocks legacy checkout but an expired hold does not', async () => {
  const r = await reservation();
  const booking = await strictTransaction((session) => bridge.acquireProjection(r, { session, expiresAt: new Date(Date.now() + 300000) }));
  await assert.rejects(strictTransaction((session) => bridge.assertLegacyInventory(legacy(), session)), { code: 'SEAT_UNAVAILABLE' });
  await Booking.updateOne({ _id: booking._id }, { $set: { lockedUntil: new Date(Date.now() - 1) } });
  await strictTransaction((session) => bridge.assertLegacyInventory(legacy(), session));
});

integration('projection retries retain one inventory owner and all V2 funds stay unallocated', async () => {
  const r = await reservation({ fundingType: 'CASH', amountPaise: 15000 });
  const booking = await strictTransaction(async (session) => {
    const first = await bridge.acquireProjection(r, { session, expiresAt: new Date(Date.now() + 300000) });
    const second = await bridge.acquireProjection(r, { session, expiresAt: new Date(Date.now() + 300000) });
    assert.equal(String(first._id), String(second._id));
    return bridge.confirmProjection(r, { session });
  });
  assert.equal(await Booking.countDocuments(), 1);
  assert.equal(booking.earningDriverId, null); assert.equal(booking.earningRecognizedAt, null);
});

integration('one-off legacy tickets without a dated instance reference still protect their seat from V2', async () => {
  await Schedule.updateOne({ _id: fixture.scheduleId }, { $set: { isRecurring: false } });
  await Booking.create(legacy({ journeyInstanceId: null }));
  const r = await reservation();
  await assert.rejects(strictTransaction((session) => bridge.acquireProjection(r,
    { session, expiresAt: new Date(Date.now() + 300000) })), { code: 'SEAT_UNAVAILABLE' });
  assert.equal(await Booking.countDocuments(), 1);
});

integration('shared open-seating counter accepts two tokens then rejects overselling capacity', async () => {
  await Bus.updateOne({ _id: fixture.busId }, { $set: { isShuttle: true } });
  const rows = await Promise.all([reservation(), reservation(), reservation()]);
  const results = await Promise.allSettled(rows.map((r) => strictTransaction((session) =>
    bridge.acquireProjection(r, { session, expiresAt: new Date(Date.now() + 300000) }))));
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 2);
  assert.equal(await Booking.countDocuments(), 2);
});

integration('failed replacement preserves original dated seat and QR', async () => {
  const r = await reservation();
  await strictTransaction(async (session) => { await bridge.acquireProjection(r, { session, expiresAt: new Date(Date.now() + 300000) }); await bridge.confirmProjection(r, { session }); });
  const occupied = legacy({ seatNumbers: [{ seatNumber: 'A2', status: 'Confirmed' }] });
  await Booking.create(occupied);
  await assert.rejects(strictTransaction((session) => bridge.moveProjection(r, { ...r.leg, seatId: 'A2' }, { session })), { code: 'SEAT_UNAVAILABLE' });
  const booking = await Booking.findOne({ rideReservationId: r._id }).lean();
  assert.equal(booking.seatNumbers[0].seatNumber, 'A1'); assert.equal(booking.qrCodeHash, r.qrCodeHash);
});

integration('metadata application is idempotent and preserves original QR, dates and driver snapshots', async () => {
  const old = legacy({ planType: 'MONTHLY', validFrom: new Date('2027-01-30T18:30:00Z'),
    validUntil: new Date('2027-02-27T18:29:59.999Z'), runningDaysSnapshot: ['All Days'],
    qrCodeHash: 'legacy-fixed-qr', earningDriverId: fixture.driverId, earningRecognizedAt: new Date('2026-11-01T07:00:00Z') });
  await Booking.create(old);
  const before = await Booking.findById(old._id).lean();
  const first = await reportLegacy({ apply: true }), second = await reportLegacy({ apply: true });
  const after = await Booking.findById(old._id).lean();
  assert.equal(first.applied, 1); assert.equal(second.applied, 0);
  assert.equal(identityDigest(before), identityDigest(after));
  assert.equal(String(before.earningDriverId), String(after.earningDriverId));
  assert.equal(before.earningRecognizedAt.getTime(), after.earningRecognizedAt.getTime());
});

integration('versioned daily changes persist an outbox and reject incompatible buses without partial assignment', async () => {
  const r = await reservation();
  await strictTransaction(async (session) => { await bridge.acquireProjection(r, { session, expiresAt: new Date(Date.now() + 300000) }); await bridge.confirmProjection(r, { session }); });
  const { persistJourneyOperation } = require('../utils/journeyOperationalEvents');
  const before = await JourneyInstance.findById(fixture.journeyInstanceId);
  before.plannedDepartureTime = new Date(before.plannedDepartureTime.getTime() + 15 * 60000);
  before.plannedArrivalTime = new Date(before.plannedArrivalTime.getTime() + 15 * 60000);
  await persistJourneyOperation(before, { assignmentVersion: 1 });
  const event = await require('../ridePlans/models').Outbox.findOne({ businessKey: `journey:${before._id}:2` }).lean();
  assert.equal(event.payload.materialChange, true);
  assert.equal((await JourneyInstance.findById(before._id)).assignmentVersion, 2);
  const busId = id();
  await Bus.collection.insertOne({ _id: busId, totalCapacity: 2, isShuttle: false, seatLayout: [{ seatNumber: 'B1' }] });
  const changed = await JourneyInstance.findById(before._id); changed.busId = busId;
  await assert.rejects(persistJourneyOperation(changed, { assignmentVersion: 2 }), { code: 'INCOMPATIBLE_ASSIGNMENT' });
  assert.equal(String((await JourneyInstance.findById(before._id)).busId), String(fixture.busId));
});

integration('rollback sales flags keep shared legacy/V2 inventory serialization active for already sold rides', async () => {
  const r = await reservation();
  await strictTransaction((session) => bridge.acquireProjection(r, { session, expiresAt: new Date(Date.now() + 300000) }));
  delete process.env.RIDE_PLANS_REDEMPTION;
  try {
    assert.equal(await bridge.hasV2Inventory(), true);
    await assert.rejects(require('../utils/mongoTransaction').runMongoTransaction((session) => bridge.assertLegacyInventory(legacy(), session)), { code: 'SEAT_UNAVAILABLE' });
  } finally { process.env.RIDE_PLANS_REDEMPTION = 'true'; }
});

integration('Flexi uses the explicitly chosen overnight reverse service and requires accepted dated seat alternatives', async () => {
  const flags = ['SALES', 'FLEXI', 'GATEWAY_READY', 'DRIVER_READY', 'DRIVER_SCAN', 'JOBS_READY'];
  flags.forEach((flag) => { process.env[`RIDE_PLANS_${flag}`] = 'true'; });
  try {
    const M = require('../ridePlans/models'), { flexiQuote } = require('../ridePlans/services/flexi');
    const startKey = require('../utils/serviceDate').getServiceDateKey(new Date(Date.now() + 86400000));
    const departure = require('../utils/serviceDate').combineServiceDateAndClock(startKey, '2026-11-03T20:00:00+05:30');
    const returnDeparture = new Date(departure.getTime() + 6 * 3600000);
    const reverseRouteId = id(), defaultBackId = id(), chosenBackId = id(), backBusId = id();
    const route = await Route.findById(fixture.routeId).lean();
    await Route.updateOne({ _id: fixture.routeId }, { $set: { reverseRouteId } });
    await Route.collection.insertOne({ _id: reverseRouteId, source: route.destination, destination: route.source,
      stops: [...route.stops].reverse().map((stop, index) => ({ ...stop,
        time_from_prev_mins: index ? 60 : 0, price_from_prev: index ? 150 : 0 })),
      baseFare: 150, ridePlanEligible: true, reverseRouteId: fixture.routeId });
    await Bus.collection.insertOne({ _id: backBusId, totalCapacity: 1, isShuttle: false, seatLayout: [{ seatNumber: 'B1' }] });
    await JourneyInstance.deleteMany({});
    const operating = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    await Schedule.updateOne({ _id: fixture.scheduleId }, { $set: { departureDate: departure,
      arrivalDate: new Date(departure.getTime() + 3600000), validFrom: departure, isRecurring: true,
      recurringDays: operating, pairedScheduleId: defaultBackId } });
    const source = await Schedule.findById(fixture.scheduleId).lean();
    const back = { ...source, _id: chosenBackId, routeId: reverseRouteId, busId: backBusId, tripDirection: 'RETURN',
      pairedScheduleId: fixture.scheduleId, departureDate: returnDeparture,
      arrivalDate: new Date(returnDeparture.getTime() + 3600000), validFrom: returnDeparture,
      ridePlanService: { ...source.ridePlanService, shiftKey: 'RETURN_NIGHT' } };
    await Schedule.collection.insertMany([{ ...back, _id: defaultBackId }, back]);
    const policy = await M.Policy.create({ type: 'flexi', version: 'operations-test', title: 'Test Terms', body: 'Test terms',
      contentHash: 'test-flexi-hash', status: 'PUBLISHED', legalConfigured: true });
    const product = await M.ProductVersion.create({ code: `FLEXI_TEST_${id()}`, version: 1, name: 'Weekly Up & Down',
      productFamily: 'FLEXI', entitlementKind: 'SCHEDULED_FLEXI', journeyMode: 'ROUND_TRIP', operatingDateCount: 5,
      creditCap: 10, validityDays: 30, status: 'PUBLISHED', policyIds: [policy._id],
      scope: { type: 'ALL_ELIGIBLE', includeReverse: true }, rules: { activationMode: 'ON_PURCHASE', extensionDays: 30 } });
    await M.PriceVersion.create({ productVersionId: product._id, amountPaise: 120000, status: 'PUBLISHED',
      scope: { type: 'ALL_ELIGIBLE' }, tax: { configured: true, inclusive: true, rateBps: 0, code: 'TEST' } });
    const input = { productVersionId: product._id, startDate: startKey, weekdays: ['Mon', 'Wed', 'Fri'],
      outbound: { scheduleId: fixture.scheduleId, pickupStopKey: 'A', dropStopKey: 'B', seatId: 'A1' },
      returnLeg: { scheduleId: chosenBackId, pickupStopKey: 'B', dropStopKey: 'A', seatId: 'A1' } };
    const preview = await flexiQuote(fixture.ownerId, input);
    assert.equal(preview.requiresAlternatives, true);
    assert.equal(preview.alternatives.length, 5);
    assert.ok(preview.alternatives.every((row) => row.direction === 'RETURN' && row.seatIds.includes('B1')));
    const accepted = await flexiQuote(fixture.ownerId, { ...input,
      acceptedAlternatives: preview.alternatives.map((row) => ({ journeyInstanceId: row.journeyInstanceId, seatId: 'B1', accepted: true })) });
    assert.equal(accepted.legs.length, 10);
    const outs = accepted.legs.filter((leg) => String(leg.scheduleId) === String(fixture.scheduleId));
    const backs = accepted.legs.filter((leg) => String(leg.scheduleId) === String(chosenBackId));
    assert.equal(outs.length, 5); assert.equal(backs.length, 5);
    assert.ok(backs.every((leg) => leg.seatId === 'B1'));
    assert.ok(accepted.legs.every((leg) => String(leg.scheduleId) !== String(defaultBackId)));
    for (let index = 0; index < 5; index += 1) {
      const nextDay = new Date(`${outs[index].serviceDateKey}T00:00:00Z`); nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      assert.equal(backs[index].serviceDateKey, nextDay.toISOString().slice(0, 10));
      assert.ok(new Date(backs[index].pickupAt) > new Date(outs[index].dropAt));
    }
    assert.equal(accepted.allocations.reduce((sum, value) => sum + value, 0), accepted.amountPaise);
  } finally { flags.forEach((flag) => delete process.env[`RIDE_PLANS_${flag}`]); }
});
