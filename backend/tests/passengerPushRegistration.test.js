const test = require('node:test');
const assert = require('node:assert/strict');
const Passenger = require('../models/Passenger');
const { registerFcmToken } = require('../controllers/passengerController');
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

test('Android registration replaces the paired tokens and never retains an old device Expo token', async (t) => {
  let saved;
  t.mock.method(Passenger, 'findByIdAndUpdate', async (id, update) => { saved = { id, update }; return update; });
  const res = response();
  await registerFcmToken({ user: { _id: 'owner' }, body: { platform: 'android', fcmToken: 'native-fcm-token', expoPushToken: '' } }, res);
  assert.equal(res.statusCode, 200); assert.equal(saved.id, 'owner');
  assert.equal(saved.update.fcmToken, 'native-fcm-token'); assert.equal(saved.update.expoPushToken, '');
});

test('iOS native APNs tokens are not treated as Firebase registration tokens', async (t) => {
  let saved;
  t.mock.method(Passenger, 'findByIdAndUpdate', async (_id, update) => { saved = update; return update; });
  const res = response();
  await registerFcmToken({ user: { _id: 'owner' }, body: { platform: 'ios', fcmToken: 'a'.repeat(64), expoPushToken: 'ExpoPushToken[ios-device]' } }, res);
  assert.equal(res.statusCode, 200); assert.equal(saved.fcmToken, ''); assert.equal(saved.expoPushToken, 'ExpoPushToken[ios-device]');
  const invalid = response();
  await registerFcmToken({ user: { _id: 'owner' }, body: { platform: 'ios', fcmToken: 'a'.repeat(64) } }, invalid);
  assert.equal(invalid.statusCode, 400);
});

test('legacy Expo token submissions retain compatibility', async (t) => {
  let saved;
  t.mock.method(Passenger, 'findByIdAndUpdate', async (_id, update) => { saved = update; return update; });
  const res = response();
  await registerFcmToken({ user: { _id: 'owner' }, body: { fcmToken: 'ExponentPushToken[legacy-device]' } }, res);
  assert.equal(res.statusCode, 200); assert.equal(saved.expoPushToken, 'ExponentPushToken[legacy-device]'); assert.equal(saved.fcmToken, '');
});
