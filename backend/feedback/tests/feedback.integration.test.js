const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const Passenger = require('../../models/Passenger');
const Admin = require('../../models/Admin');
const Driver = require('../../models/Driver');
const Notification = require('../../models/PassengerNotification');
const Feedback = require('../model');
const { retryReplies } = require('../notifications');
const routes = require('../routes');
const uri = process.env.FEEDBACK_TEST_MONGO_URI;
const integration = (name, fn) => test(name, { skip: !uri }, fn);
let server, base, owner, other, admin, feedbackId;
const oldSecret = process.env.JWT_SECRET;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNYQAAAAASUVORK5CYII=', 'base64');
const submission = (patch = {}, file = png) => {
  const data = new FormData();
  for (const [key, value] of Object.entries({ category: 'SUGGESTION', subject: 'Improve the map [view]', message: 'Please make the bus marker easier to see.',
    submissionKey: 'feedback-test-0001', rating: '4', allowContact: 'true', ...patch })) data.append(key, value);
  if (file) data.append('screenshot', new Blob([file], { type: 'image/png' }), 'feedback.png');
  return data;
};
const token = (account, type = 'passenger') => jwt.sign({ id: account._id, type, sv: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
const request = async (path, auth, options = {}) => {
  const response = await fetch(`${base}${path}`, { ...options, headers: { ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...options.headers } });
  return { status: response.status, headers: response.headers, ...await response.json() };
};
const postJson = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const eventually = async (work) => {
  for (let attempt = 0; attempt < 50; attempt++) { if (await work()) return; await new Promise((resolve) => setTimeout(resolve, 20)); }
  assert.fail('Notification did not become available');
};

test.before(async () => {
  if (!uri) return;
  if (!/^mongodb:\/\/127\.0\.0\.1:\d+\/quickshuttle_feedback_test(?:\?|$)/.test(uri)) throw new Error('Use the isolated local quickshuttle_feedback_test database only.');
  process.env.JWT_SECRET = 'isolated-feedback-tests-only';
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await Promise.all([Feedback.init(), Notification.init(), Passenger.init(), Admin.init()]);
  [owner, other] = await Passenger.create([
    { name: 'Test Passenger', phone: '9000000001', email: 'rider@example.com', city: 'Gurugram' },
    { name: 'Other Passenger', phone: '9000000002' },
  ]);
  admin = await Admin.create({ name: 'Test Admin', phone: '9000000003', email: 'admin@example.com', password: 'test-password' });
  const app = express();
  app.use(express.json()); app.use('/api/feedback', routes);
  server = await new Promise((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  base = `http://127.0.0.1:${server.address().port}/api/feedback`;
});
test.after(async () => {
  if (!uri) return;
  if (server) await new Promise((resolve) => server.close(resolve));
  if (mongoose.connection.readyState) { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); }
  if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret;
});

integration('submission uses the authenticated profile, keeps the screenshot private and retries safely', async () => {
  const result = await request('', token(owner), { method: 'POST', body: submission({ passengerId: String(other._id) }) });
  assert.equal(result.status, 201); feedbackId = result.data._id;
  const saved = await Feedback.findById(feedbackId);
  assert.equal(String(saved.passengerId), String(owner._id));
  assert.equal(saved.passenger.name, owner.name); assert.equal(saved.passenger.phone, owner.phone);
  assert.equal(saved.passenger.email, owner.email); assert.equal(saved.passenger.city, owner.city);
  assert.equal(saved.attachmentData, undefined); assert.equal(result.data.passenger, undefined);
  assert.equal(result.data.hasAttachment, true); assert.equal(result.data.rating, 4);
  const retry = await request('', token(owner), { method: 'POST', body: submission() });
  assert.equal(retry.data._id, feedbackId); assert.equal(await Feedback.countDocuments({}), 1);
  const image = await request(`/${feedbackId}/attachment`, token(owner));
  assert.equal(image.status, 200); assert.match(image.headers.get('cache-control'), /no-store/);
  assert.equal(image.data.dataUrl, `data:image/png;base64,${png.toString('base64')}`);
  const list = await request('', token(owner));
  assert.equal(list.data.items[0].attachmentData, undefined); assert.equal(list.data.items[0].submissionKey, undefined);
});

integration('unauthenticated, cross-passenger and driver access is denied for every private operation', async () => {
  assert.equal((await request('', null)).status, 401);
  assert.equal((await request('/admin', token(owner))).status, 403);
  for (const suffix of ['', '/attachment']) assert.equal((await request(`/${feedbackId}${suffix}`, token(other))).status, 404);
  const denied = await request(`/${feedbackId}/messages`, token(other), postJson({ message: 'I do not own this.', clientId: 'reply-test-denied' }));
  assert.equal(denied.status, 404);
  const driverId = new mongoose.Types.ObjectId();
  await Driver.collection.insertOne({ _id: driverId, isActive: true, sessionVersion: 0 });
  assert.equal((await request(`/${feedbackId}/attachment`, token({ _id: driverId }, 'driver'))).status, 403);
  assert.equal((await request('/admin', token({ _id: driverId }, 'driver'))).status, 403);
  assert.equal((await request('/not-valid', token(owner))).status, 404);
  assert.equal((await request('', token(other))).data.items.length, 0);
  assert.equal((await Feedback.findById(feedbackId)).messages.length, 0);
});

integration('admin search treats regex characters literally and exposes only the account snapshot', async () => {
  const result = await request('/admin?q=%5Bview%5D', token(admin, 'admin'));
  assert.equal(result.status, 200); assert.equal(result.data.items.length, 1);
  assert.equal(result.data.items[0].passenger.name, owner.name);
  assert.equal(result.data.items[0].attachmentData, undefined);
  assert.equal((await request('/admin?q=%28', token(admin, 'admin'))).status, 200);
  assert.equal((await request('/admin?status=BAD', token(admin, 'admin'))).status, 400);
  assert.equal((await request('/admin?category=BAD', token(admin, 'admin'))).status, 400);
  assert.equal((await request(`/${feedbackId}/attachment`, token(admin, 'admin'))).status, 200);
});

integration('concurrent retries save one admin reply and one notification for the correct passenger', async () => {
  const body = { message: 'Thanks! We are improving the live map.', clientId: 'admin-reply-test-001', status: 'RESOLVED' };
  const results = await Promise.all([1,2,3].map(() => request(`/admin/${feedbackId}/replies`, token(admin, 'admin'), postJson(body))));
  assert.ok(results.every((result) => result.status === 200));
  const saved = await Feedback.findById(feedbackId);
  assert.equal(saved.messages.length, 1); assert.equal(saved.messages[0].sender, 'ADMIN'); assert.equal(saved.status, 'RESOLVED');
  await eventually(async () => (await Feedback.findById(feedbackId)).messages[0].notificationPending === false);
  const notifications = await Notification.find({ 'data.feedbackId': feedbackId });
  assert.equal(notifications.length, 1); assert.equal(String(notifications[0].passengerId), String(owner._id));
  assert.equal(notifications[0].type, 'FEEDBACK_REPLY'); assert.equal(notifications[0].message, body.message);
  assert.equal(notifications[0].data.feedbackId, feedbackId); assert.equal(notifications[0].data.phone, undefined);
  assert.equal(await Notification.countDocuments({ passengerId: other._id }), 0);
  const passengerView = await request(`/${feedbackId}`, token(owner));
  assert.equal(passengerView.data.messages[0].body, body.message);
  assert.equal(passengerView.data.messages[0].clientId, undefined); assert.equal(passengerView.data.messages[0].authorId, undefined);
});

integration('resolved chats reject passenger messages; an admin can reopen the chat and follow-up stays idempotent', async () => {
  const body = { message: 'Thank you, here is another useful detail.', clientId: 'passenger-reply-test-001', sender: 'ADMIN', status: 'RESOLVED' };
  const closed = await request(`/${feedbackId}/messages`, token(owner), postJson(body));
  assert.equal(closed.status, 409); assert.match(closed.message, /chat has ended/);
  assert.equal((await Feedback.findById(feedbackId)).messages.length, 1);
  await request(`/admin/${feedbackId}/status`, token(admin, 'admin'), { ...postJson({ status: 'IN_PROGRESS' }), method: 'PATCH' });
  for (let i = 0; i < 2; i++) assert.equal((await request(`/${feedbackId}/messages`, token(owner), postJson(body))).status, 200);
  const saved = await Feedback.findById(feedbackId);
  assert.equal(saved.status, 'IN_PROGRESS'); assert.equal(saved.messages.length, 2);
  assert.equal(saved.messages[1].sender, 'PASSENGER'); assert.equal(saved.messages[1].notificationPending, false);
  const status = await request(`/admin/${feedbackId}/status`, token(admin, 'admin'), { ...postJson({ status: 'IN_PROGRESS' }), method: 'PATCH' });
  assert.equal(status.data.status, 'IN_PROGRESS');
  assert.equal(await Notification.countDocuments({ 'data.feedbackId': feedbackId }), 1);
});

integration('validation rejects bad input and disguised or oversized uploads before saving', async () => {
  for (const patch of [{ rating: '6' }, { message: 'short' }, { category: 'UNKNOWN' }]) {
    assert.equal((await request('', token(other), { method: 'POST', body: submission(patch, null) })).status, 400);
  }
  assert.equal((await request('', token(other), { method: 'POST', body: submission({}, Buffer.from('<script>alert(1)</script>')) })).status, 400);
  assert.equal((await request('', token(other), { method: 'POST', body: submission({}, Buffer.alloc(4 * 1024 * 1024 + 1)) })).status, 400);
  assert.equal(await Feedback.countDocuments({ passengerId: other._id }), 0);
});

integration('pending replies recover after restart without duplicating already persisted inbox entries', async () => {
  const saved = await Feedback.findById(feedbackId);
  await Feedback.updateOne({ _id: feedbackId, 'messages._id': saved.messages[0]._id }, { $set: { 'messages.$.notificationPending': true } });
  await retryReplies();
  assert.equal((await Feedback.findById(feedbackId)).messages[0].notificationPending, false);
  assert.equal(await Notification.countDocuments({ 'data.feedbackId': feedbackId }), 1);
});

integration('rating and screenshot are optional, and history pagination returns only the owner records', async () => {
  const result = await request('', token(owner), postJson({ category: 'BUG', subject: 'A small app issue',
    message: 'The search box did not update after changing my points.', submissionKey: 'feedback-test-optional', name: 'Untrusted name' }));
  assert.equal(result.status, 201); assert.equal(result.data.rating, undefined); assert.equal(result.data.hasAttachment, false);
  assert.equal((await Feedback.findById(result.data._id)).passenger.name, owner.name);
  const first = await request('?limit=1', token(owner)), second = await request('?limit=1&page=2', token(owner));
  assert.equal(first.data.pagination.total, 2); assert.equal(first.data.pagination.hasMore, true);
  assert.equal(second.data.items.length, 1); assert.notEqual(first.data.items[0]._id, second.data.items[0]._id);
  assert.equal((await request('', token(other))).data.items.length, 0);
});

integration('unread reply counts belong to the passenger and reading older messages cannot clear newer replies', async () => {
  assert.equal((await request('/unread-count', token(owner))).data.unreadCount, 1);
  assert.equal((await request('/unread-count', token(other))).data.unreadCount, 0);
  const before = await Feedback.findById(feedbackId), oldId = String(before.messages[0]._id);
  assert.equal((await request(`/${feedbackId}/read`, token(other), postJson({ messageIds: [oldId] }))).status, 404);
  assert.equal((await request(`/${feedbackId}/read`, token(owner), postJson({ messageIds: ['invalid'] }))).status, 400);
  assert.equal((await request(`/${feedbackId}/read`, token(owner), postJson({ messageIds: [oldId] }))).status, 200);
  assert.equal((await request('/unread-count', token(owner))).data.unreadCount, 0);
  const next = await request(`/admin/${feedbackId}/replies`, token(admin, 'admin'), postJson({ message: 'One more update for you.', clientId: 'admin-reply-unread-002', status: 'IN_PROGRESS' }));
  const latestId = next.data.messages.at(-1)._id;
  await eventually(async () => (await Feedback.findById(feedbackId)).messages.at(-1).notificationPending === false);
  assert.equal((await request('/unread-count', token(owner))).data.unreadCount, 1);
  await request(`/${feedbackId}/read`, token(owner), postJson({ messageIds: [oldId] }));
  assert.equal((await request('/unread-count', token(owner))).data.unreadCount, 1);
  await request(`/${feedbackId}/read`, token(owner), postJson({ messageIds: [latestId] }));
  assert.equal((await request('/unread-count', token(owner))).data.unreadCount, 0);
  assert.equal(await Notification.countDocuments({ passengerId: owner._id, type: 'FEEDBACK_REPLY', isRead: false }), 0);
});
