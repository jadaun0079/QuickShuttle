const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { Outbox } = require('../models');
const Passenger = require('../../models/Passenger');
const PassengerNotification = require('../../models/PassengerNotification');
const notificationHelper = require('../../utils/passengerNotificationHelper');
const pushService = require('../../utils/fcmService');
const { deliverOutbox } = require('../services/outboxDelivery');
const uri = process.env.RIDE_PLANS_OUTBOX_TEST_MONGO_URI;

test('outbox delivery persists retries, fences stale workers and reuses the existing inbox', { skip: !uri }, async (t) => {
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:27173\/rideplans_test_[a-z0-9_]+\?replicaSet=rideplansTest$/);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  t.after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
  await Promise.all([Outbox.init(), PassengerNotification.init()]);
  const ownerId = new mongoose.Types.ObjectId();
  await Passenger.collection.insertOne({ _id: ownerId, name: 'Notification Test', phone: '9999999920',
    isActive: true, fcmToken: 'local-test-token', offerPushEnabled: false });
  let pushCalls = 0;
  let provider = async () => ({ sent: true });
  t.mock.method(pushService, 'sendPushToPassenger', async (...args) => { pushCalls += 1; return provider(...args); });
  t.mock.method(notificationHelper, 'createPassengerNotification', async ({ passengerId, push, ...input }) => {
    assert.equal(push, false);
    try { return await PassengerNotification.create({ passengerId, ...input }); }
    catch (error) { if (error.code === 11000) return null; throw error; }
  });
  const createEvent = (type = 'RIDES_CONFIRMED', extra = {}) => Outbox.create({
    businessKey: `test:${new mongoose.Types.ObjectId()}`, ownerId, type, payload: { reservationId: 'local-reservation' }, ...extra,
  });
  const due = (id) => Outbox.updateOne({ _id: id }, { $set: { nextAttemptAt: new Date(0) } });
  const reset = async () => { await Promise.all([Outbox.deleteMany({}), PassengerNotification.deleteMany({})]); pushCalls = 0; };

  await t.test('a false provider result retries push without creating a second inbox row', async () => {
    await reset();
    const event = await createEvent();
    provider = async () => ({ sent: false, reason: 'temporary-provider-failure' });
    assert.equal(await deliverOutbox(1), 0);
    const retry = await Outbox.findById(event._id);
    assert.equal(retry.state, 'RETRY'); assert.equal(retry.lastError, 'PUSH_RETRY_REQUIRED');
    assert.ok(retry.delivery.notificationId); assert.equal(retry.claimToken, null);
    assert.equal(await PassengerNotification.countDocuments({}), 1);
    provider = async (_token, payload) => {
      assert.equal(payload.data.ridePlanEventId, String(event._id));
      assert.equal(payload.data.notificationId, String(retry.delivery.notificationId));
      return { sent: true };
    };
    await due(event._id); assert.equal(await deliverOutbox(1), 1);
    assert.equal((await Outbox.findById(event._id)).delivery.pushState, 'ACCEPTED');
    assert.equal(await PassengerNotification.countDocuments({}), 1); assert.equal(pushCalls, 2);
  });
  await t.test('concurrent workers claim one event and a stolen claim cannot overwrite its successor', async () => {
    await reset(); const event = await createEvent();
    let release, started;
    const waiting = new Promise((resolve) => { started = resolve; });
    provider = () => { started(); return new Promise((resolve) => { release = resolve; }); };
    const first = deliverOutbox(1); await waiting;
    assert.equal(await deliverOutbox(1), 0);
    await Outbox.updateOne({ _id: event._id }, { $set: { claimToken: 'successor', leaseUntil: new Date(Date.now() + 120000),
      state: 'DELIVERED', 'delivery.pushState': 'SUCCESSOR_ACCEPTED' } });
    release({ sent: true }); assert.equal(await first, 0);
    const current = await Outbox.findById(event._id);
    assert.equal(current.claimToken, 'successor'); assert.equal(current.delivery.pushState, 'SUCCESSOR_ACCEPTED');
    assert.equal(pushCalls, 1);
  });
  await t.test('expired claims recover and supported boarding events are delivered explicitly', async () => {
    await reset(); provider = async () => ({ sent: true });
    const event = await createEvent('RIDE_BOARDED', { claimToken: 'abandoned', leaseUntil: new Date(0) });
    assert.equal(await deliverOutbox(1), 1);
    const current = await Outbox.findById(event._id);
    assert.equal(current.state, 'DELIVERED'); assert.equal(current.claimToken, null);
    assert.equal((await PassengerNotification.findOne({})).title, 'Boarding confirmed');
  });
  await t.test('missing tokens complete the inbox channel with an explicit no-device outcome', async () => {
    await reset(); await Passenger.updateOne({ _id: ownerId }, { $unset: { fcmToken: '' } });
    const event = await createEvent('RIDES_HELD');
    assert.equal(await deliverOutbox(1), 1);
    assert.equal((await Outbox.findById(event._id)).delivery.pushState, 'NO_TOKEN');
    assert.equal(pushCalls, 0); assert.equal(await PassengerNotification.countDocuments({}), 1);
  });
  await t.test('unknown events remain visible for recovery rather than being silently discarded', async () => {
    await reset(); const event = await createEvent('UNSUPPORTED_NEW_EVENT', { attempts: 7 });
    assert.equal(await deliverOutbox(1), 0);
    const current = await Outbox.findById(event._id);
    assert.equal(current.state, 'DEAD_LETTER'); assert.equal(current.lastError, 'UNSUPPORTED_NOTIFICATION_EVENT');
    assert.equal(await PassengerNotification.countDocuments({}), 0);
  });
  await t.test('balance, expiry, fee and fulfilment lifecycle notices have supported truthful copy', async () => {
    await reset(); provider = async () => ({ sent: true });
    for (const type of ['LOW_BALANCE', 'EXPIRY_WARNING', 'FEE_PAID', 'FEE_OUTSTANDING', 'FLEXI_FULFILMENT_FAILED', 'RIDE_FULFILMENT_FAILED', 'REFUND_FAILED']) {
      const event = await createEvent(type);
      assert.equal(await deliverOutbox(1), 1);
      assert.equal((await Outbox.findById(event._id)).state, 'DELIVERED');
      const notice = await PassengerNotification.findOne({ dedupeKey: `rideplan:${event._id}` });
      assert.ok(notice.title && notice.message);
    }
  });
});
