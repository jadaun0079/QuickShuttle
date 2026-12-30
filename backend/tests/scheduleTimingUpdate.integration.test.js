const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const M = require('../ridePlans/models');
const Schedule = require('../models/Schedule');
const Journey = require('../models/JourneyInstance');
const Booking = require('../models/Booking');
const bridge = require('../utils/ridePlanBridge');
const { strictTransaction, fingerprint } = require('../ridePlans/transaction');
const { fixture, oid, day } = require('./helpers/scheduleTimingFixture');
const uri = process.env.SCHEDULE_TIMING_TEST_MONGO_URI;

test('booked series time edits update dated reservations atomically', { skip: !uri }, async (t) => {
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:27173\/rideplans_test_timing_[a-z0-9_]+\?replicaSet=rideplansTest$/);
  process.env.RIDE_PLANS_REDEMPTION = 'true';
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  t.after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); delete process.env.RIDE_PLANS_REDEMPTION; });
  await Promise.all([...Object.values(M), Booking, Journey, Schedule].map((Model) => Model.init()));
  const driverNotifications = t.mock.method(require('../utils/driverNotificationHelper'), 'handleScheduleUpdateNotifications', async () => null);
  const push = t.mock.method(require('../utils/fcmService'), 'sendPushToPassenger', async () => ({ sent: true }));
  const { updateSchedule } = require('../controllers/adminController');
  const actor = oid();
  const update = async (f, payload = f.payload, user = { _id: actor, adminRole: 'superadmin' }) => {
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await updateSchedule({ params: { id: String(f.schedule._id) }, body: payload, user }, res);
    return res;
  };
  const assertSuccess = (res) => { assert.equal(res.statusCode, 200, JSON.stringify(res.body)); assert.equal(res.body.success, true); };

  await t.test('full edit form retimes bookings beyond 14 days, preserves identity/money and notifies once per passenger', async () => {
    const f = await fixture(), originals = await M.Reservation.find({}).select('+qrCodeHash').lean();
    const protectedBefore = [f.custom, f.running, f.completed, f.cancelled].map((row) => fingerprint(row.toObject()));
    const entitlementBefore = fingerprint(await M.Entitlement.findById(f.entitlement._id).lean());
    const claimsBefore = fingerprint(await M.InventoryClaim.find({}).sort('_id').lean());
    const slotsBefore = fingerprint(await M.SlotClaim.find({}).sort('_id').lean());
    const ledgerBefore = fingerprint(await M.Ledger.find({}).sort('_id').lean());
    const response = await update(f); assertSuccess(response);
    assert.equal(response.body.meta.timingUpdate.updatedReservations, 2);
    assert.equal(response.body.meta.timingUpdate.notificationCount, 1);
    for (const original of originals) {
      const after = await M.Reservation.findById(original._id).select('+qrCodeHash').lean();
      const projection = await Booking.findById(after.bookingId).lean();
      assert.equal(new Date(after.leg.pickupAt) - new Date(original.leg.pickupAt), -25 * 60000);
      assert.equal(new Date(after.leg.dropAt) - new Date(original.leg.dropAt), -25 * 60000);
      assert.equal(after.leg.assignmentVersion, 2); assert.equal(after.operatorRemedy.eligible, true);
      for (const key of ['pnrNumber', 'qrCodeHash', 'amountPaise', 'supplementPaise', 'state']) assert.equal(after[key], original[key]);
      for (const key of ['seatId', 'journeyInstanceId', 'serviceDateKey', 'inventoryKey']) assert.equal(String(after.leg[key]), String(original.leg[key]));
      assert.equal(fingerprint(after.sourceSnapshot), fingerprint(original.sourceSnapshot));
      assert.equal(projection.passengerPickupAt.getTime(), new Date(after.leg.pickupAt).getTime());
      assert.equal(projection.passengerDropAt.getTime(), new Date(after.leg.dropAt).getTime());
      assert.equal(projection.qrCodeHash, original.qrCodeHash); assert.equal(projection.amountPaid, 100);
    }
    for (const [index, original] of [f.custom, f.running, f.completed, f.cancelled].entries())
      assert.equal(fingerprint((await Journey.findById(original._id)).toObject()), protectedBefore[index]);
    assert.equal((await Journey.findById(f.accepted._id)).dutyStatus, 'ACCEPTED');
    assert.equal((await Journey.findById(f.far._id)).plannedDepartureTime.getTime(), day(35, '17:20').getTime());
    assert.equal(fingerprint(await M.Entitlement.findById(f.entitlement._id).lean()), entitlementBefore);
    assert.equal(fingerprint(await M.InventoryClaim.find({}).sort('_id').lean()), claimsBefore);
    assert.equal(fingerprint(await M.SlotClaim.find({}).sort('_id').lean()), slotsBefore);
    assert.equal(fingerprint(await M.Ledger.find({}).sort('_id').lean()), ledgerBefore);
    assert.equal(await M.Audit.countDocuments({ action: 'SCHEDULE_TIMING_UPDATED' }), 1);
    assert.equal(driverNotifications.mock.callCount(), 1);
    await require('../utils/generateInstancesForSchedule').generateInstancesForSchedule(f.schedule, { windowDays: 14 });
    assert.equal((await Journey.findById(f.first._id)).plannedDepartureTime.getTime(), day(1, '17:20').getTime());
    assertSuccess(await update(f));
    assert.equal(await M.Outbox.countDocuments({ type: 'TRIP_TIME_CHANGED' }), 1);
    const { deliverOutbox } = require('../ridePlans/services/outboxDelivery');
    assert.equal(await deliverOutbox(), 1); assert.equal(await deliverOutbox(), 0);
    assert.equal(push.mock.callCount(), 1);
    const call = push.mock.calls[0].arguments;
    assert.equal(call[0], 'test-android'); assert.equal(call[1].expoPushToken, 'test-ios');
    assert.equal(call[1].data.channelId, 'passenger-notifications');
    assert.equal(await require('../models/PassengerNotification').countDocuments({ passengerId: f.ownerId }), 1);
  });

  await t.test('a newly introduced passenger overlap rolls back masters, journeys, reservations and notifications', async () => {
    const f = await fixture(), original = f.rows[0].toObject();
    await M.Reservation.create({ ownerId: f.ownerId, fundingType: 'CASH', state: 'CONFIRMED', pnrNumber: `OTHER${oid()}`,
      leg: { ...original.leg, journeyInstanceId: oid(), pickupAt: day(1, '17:00'), dropAt: day(1, '17:35') } });
    const before = await Promise.all([Schedule.find({}).lean(), Journey.find({}).lean(), M.Reservation.find({}).lean()]);
    const response = await update(f);
    assert.equal(response.statusCode, 409); assert.equal(response.body.code, 'TRAVEL_OVERLAP');
    const after = await Promise.all([Schedule.find({}).lean(), Journey.find({}).lean(), M.Reservation.find({}).lean()]);
    assert.equal(fingerprint(after), fingerprint(before));
    assert.equal(await M.Outbox.countDocuments(), 0); assert.equal(await M.Audit.countDocuments(), 0);
  });

  await t.test('a payment-pending hold can still confirm after the timing update and stale quotes require refresh', async () => {
    const f = await fixture(), pendingDay = await f.makeJourney(2);
    const pending = await f.reserve(pendingDay, { ownerId: oid(), state: 'HELD', fundingType: 'CASH', entitlementId: null,
      holdExpiresAt: new Date(Date.now() + 600000) });
    const stale = { ...pending.toObject(), _id: oid(), pnrNumber: `STALE${oid()}` };
    const response = await update(f); assertSuccess(response);
    assert.equal(response.body.meta.timingUpdate.notificationCount, 2);
    const moved = await M.Reservation.findById(pending._id).select('+qrCodeHash');
    assert.equal(moved.leg.assignmentVersion, 2); assert.equal(moved.state, 'HELD');
    await strictTransaction((session) => require('../ridePlans/services/reservations').confirmReservation(moved, session));
    assert.equal((await Booking.findById(pending.bookingId)).bookingStatus, 'Confirmed');
    await assert.rejects(strictTransaction((session) => bridge.acquireProjection(stale, { session,
      expiresAt: new Date(Date.now() + 300000) })), { code: 'VERSION_CONFLICT' });
  });

  await t.test('assignment/weekday edits keep dated review and unauthorized edits never mutate the schedule', async () => {
    const f = await fixture();
    for (const patch of [{ busId: oid() }, { recurringDays: ['Mon'] }, { driverId: oid() }]) {
      const res = await update(f, { ...f.payload, ...patch });
      assert.equal(res.statusCode, 409); assert.equal(res.body.code, 'DATED_OPERATION_REQUIRED');
    }
    const denied = await update(f, { departureDate: f.payload.departureDate, arrivalDate: f.payload.arrivalDate }, { _id: actor, adminRole: 'admin' });
    assert.equal(denied.statusCode, 403); assert.equal(denied.body.code, 'PERMISSION_DENIED');
    assert.equal((await Schedule.findById(f.schedule._id)).timingVersion, 0);
  });

  await t.test('legacy GET defaults and the UI SCHEDULED status permit the same time-only PUT payload', async () => {
    for (const field of ['ridePlanService', 'ridePlanService.timezone']) {
      const f = await fixture();
      await Schedule.collection.updateOne({ _id: f.schedule._id }, { $unset: { [field]: '' } });
      const displayed = (await Schedule.findById(f.schedule._id)).toObject();
      const response = await update(f, { ...f.payload, status: 'SCHEDULED', ridePlanService: displayed.ridePlanService });
      assertSuccess(response);
      assert.equal(response.body.meta.timingUpdate.updatedReservations, 2);
      assert.equal((await Journey.findById(f.first._id)).plannedDepartureTime.getTime(), day(1, '17:20').getTime());
      assert.equal((await M.Reservation.findById(f.rows[0]._id)).leg.assignmentVersion, 2);
    }
  });

  await t.test('purchased validity and boarded journeys stay protected without partial updates', async () => {
    const f = await fixture();
    await M.Entitlement.updateOne({ _id: f.entitlement._id }, { validFrom: day(1, '17:30') });
    const invalid = await update(f);
    assert.equal(invalid.statusCode, 409); assert.equal(invalid.body.code, 'PURCHASED_VALIDITY_CONFLICT');
    assert.equal((await Schedule.findById(f.schedule._id)).timingVersion, 0);
    await M.Entitlement.updateOne({ _id: f.entitlement._id }, { validFrom: day(-1) });
    await M.Reservation.updateOne({ _id: f.rows[0]._id }, { state: 'BOARDED' });
    const boarded = await update(f);
    assert.equal(boarded.statusCode, 409); assert.equal(boarded.body.code, 'JOURNEY_ALREADY_BOARDED');
    assert.equal((await Schedule.findById(f.schedule._id)).timingVersion, 0);
    assert.equal(await M.Outbox.countDocuments(), 0);
  });

  await t.test('linked outbound/return timings commit together and return-only edits use the same safe path', async () => {
    const f = await fixture();
    const back = await Schedule.create({ ...f.schedule.toObject(), _id: oid(), tripDirection: 'RETURN', tripType: 'ROUND_TRIP',
      pairedScheduleId: f.schedule._id, departureDate: day(1, '20:30'), arrivalDate: day(1, '22:30'),
      ridePlanService: { ...f.schedule.toObject().ridePlanService, shiftKey: 'RETURN_NIGHT' } });
    await Schedule.updateOne({ _id: f.schedule._id }, { pairedScheduleId: back._id, tripType: 'ROUND_TRIP' });
    const backDay = await Journey.create({ ...f.first.toObject(), _id: oid(), scheduleId: back._id,
      plannedDepartureTime: day(1, '20:30'), plannedArrivalTime: day(1, '22:30') });
    await f.reserve(backDay);
    const returnSchedule = { busId: back.busId, driverId: back.driverId, ridePlanService: back.toObject().ridePlanService,
      departureDate: day(1, '20:05').toISOString(), arrivalDate: day(1, '22:05').toISOString() };
    const response = await update(f, { ...f.payload, returnTripEnabled: true, returnSchedule }); assertSuccess(response);
    assert.equal((await Journey.findById(backDay._id)).plannedDepartureTime.getTime(), day(1, '20:05').getTime());
    assert.equal(await M.Outbox.countDocuments({ type: 'TRIP_TIME_CHANGED' }), 1);
    const next = await update(f, { ...f.payload, returnTripEnabled: true, returnSchedule: { ...returnSchedule,
      departureDate: day(1, '20:00').toISOString(), arrivalDate: day(1, '22:00').toISOString() } }); assertSuccess(next);
    assert.equal((await Schedule.findById(back._id)).timingVersion, 2);
    const invalid = await update(f, { ...f.payload, returnTripEnabled: true, returnSchedule: { ...returnSchedule, departureDate: day(1, '18:00').toISOString() } });
    assert.equal(invalid.statusCode, 400); assert.equal(invalid.body.code, 'INVALID_TIMING');
    const source = await Schedule.findById(f.schedule._id).lean(), paired = await Schedule.findById(back._id).lean();
    const { updateScheduleTiming } = require('../utils/updateScheduleTiming');
    const request = { user: { _id: actor, adminRole: 'superadmin' } };
    const concurrent = await Promise.allSettled([
      updateScheduleTiming(request, source, { arrivalDate: day(1, '19:50') }, paired, null, true),
      updateScheduleTiming(request, source, {}, paired, { departureDate: day(1, '19:40'), arrivalDate: day(1, '21:40') }, true),
    ]);
    assert.equal(concurrent.filter((row) => row.status === 'fulfilled').length, 1);
    assert.equal(concurrent.find((row) => row.status === 'rejected').reason.code, 'VERSION_CONFLICT');
    assert.ok((await Schedule.findById(source._id)).arrivalDate < (await Schedule.findById(paired._id)).departureDate);
  });
});
