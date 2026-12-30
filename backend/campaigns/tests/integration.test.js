const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const express = require('express');
const jwt = require('jsonwebtoken');
const Passenger = require('../../models/Passenger');
const Booking = require('../../models/Booking');
const Journey = require('../../models/JourneyInstance');
const Schedule = require('../../models/Schedule');
const Admin = require('../../models/Admin');
const { Entitlement } = require('../../ridePlans/models');
const M = require('../models');
const { CAMPAIGN, RECIPIENT, DAY } = require('../constants');
const audience = require('../audience');
const { prepare } = require('../preparation');
const { dispatch, reserveQuota } = require('../dispatch');
const transport = require('../transport');
const credentials = require('../credentials');
const reports = require('../reports');
const webhook = require('../webhook');
const oid = () => new mongoose.Types.ObjectId();
const uri = process.env.CAMPAIGN_TEST_MONGO_URI;

test('campaign database and HTTP flows', { skip: !uri }, async (t) => {
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:27175\/campaigns_test_[a-z\d_]+$/);
  const oldKey = process.env.CAMPAIGN_ENCRYPTION_KEY, oldJwt = process.env.JWT_SECRET;
  process.env.CAMPAIGN_ENCRYPTION_KEY = 'a'.repeat(64); process.env.JWT_SECRET = 'campaign-tests-only-secret';
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  const collections = [...Object.values(M), Passenger, Booking, Journey, Schedule, Entitlement, Admin];
  await Promise.all(collections.map((model) => model.init()));
  t.after(async () => {
    await mongoose.connection.dropDatabase(); await mongoose.disconnect();
    if (oldKey == null) delete process.env.CAMPAIGN_ENCRYPTION_KEY; else process.env.CAMPAIGN_ENCRYPTION_KEY = oldKey;
    if (oldJwt == null) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldJwt;
  });
  const reset = async () => { await Promise.all(collections.map((model) => model.deleteMany({}))); };
  let phone = 0;
  const passenger = async (fields = {}) => {
    const row = { _id: oid(), name: 'Passenger', email: `user${phone}@example.com`, phone: String(++phone).padStart(10, '0'), isActive: true, createdAt: new Date(Date.now() - 40 * DAY), ...fields };
    await Passenger.collection.insertOne(row); return row;
  };
  const booking = async (owner, fields = {}) => Booking.collection.insertOne({ _id: oid(), pnrNumber: `TEST-${crypto.randomUUID()}`, customerId: owner._id, scheduleId: oid(), bookingStatus: 'Confirmed', paymentStatus: 'Completed', createdAt: new Date(Date.now() - 20 * DAY), ...fields });
  const sender = () => M.Sender.create({ name: 'QuickShuttle', email: 'updates@example.com', provider: 'resend', publicUrl: 'https://api.example.com', secret: credentials.encrypt('test-only-key'), verifiedAt: new Date(), perMinute: 120, perDay: 50000 });
  const campaign = async (s, fields = {}) => M.Campaign.create({ name: 'Test campaign', subject: 'Update {{firstName}}', html: '<p>Hello</p>', senderId: s._id, audience: { segment: 'ALL' }, status: CAMPAIGN.SCHEDULED, scheduledAt: new Date(Date.now() - 1000), snapshotAt: new Date(), ...fields });
  const matching = async (segment, options = {}) => (await audience.preview({ segment }, {}, options)).items.map((row) => row.email).sort();

  await t.test('audiences exclude invalid/inactive/unsubscribed emails and deduplicate before selection', async () => {
    await reset();
    const a = await passenger({ email: 'Shared@Example.com' }); await passenger({ email: 'shared@example.com' });
    await passenger({ email: '' }); await passenger({ email: 'invalid' }); await passenger({ email: 'inactive@example.com', isActive: false });
    const unsubscribed = await passenger({ email: 'optout@example.com' }); await M.Suppression.create({ email: unsubscribed.email });
    const all = await audience.preview({ segment: 'ALL' }); assert.equal(all.total, 1); assert.equal(all.items[0].email, 'shared@example.com');
    assert.equal((await audience.preview({ segment: 'ALL' }, {}, { excludedIds: [String(all.items[0]._id)] })).total, 0);
    assert.equal((await audience.preview({ segment: 'ALL' }, {}, { selectionMode: 'MANUAL', selectedIds: [] })).total, 0);
    assert.equal((await audience.preview({ segment: 'ALL' }, {}, { selectionMode: 'MANUAL', selectedIds: [String(a._id)] })).total, String(a._id) === String(all.items[0]._id) ? 1 : 0);
  });
  await t.test('booking segments distinguish never, historic, recent, inactive and cancelled passengers', async () => {
    await reset();
    const never = await passenger({ email: 'never@example.com' }), old = await passenger({ email: 'old@example.com' }), recent = await passenger({ email: 'recent@example.com' }), cancelled = await passenger({ email: 'cancelled@example.com' }), pending = await passenger({ email: 'pending@example.com' });
    await booking(old, { createdAt: new Date(Date.now() - 40 * DAY) }); await booking(recent, { createdAt: new Date(Date.now() - DAY) });
    await booking(cancelled, { bookingStatus: 'Cancelled' }); await booking(pending, { bookingStatus: 'Pending' });
    assert.deepEqual(await matching('BOOKED'), [old.email, recent.email].sort());
    assert.deepEqual(await matching('NEVER_BOOKED'), [never.email, cancelled.email, pending.email].sort());
    assert.deepEqual(await matching('INACTIVE_7'), [old.email]); assert.deepEqual(await matching('INACTIVE_30'), [old.email]);
    assert.deepEqual(await matching('RECENT_7'), [recent.email]); assert.deepEqual(await matching('CANCELLED'), [cancelled.email]);
  });
  await t.test('signup/city and active/expiring plan filters combine correctly', async () => {
    await reset();
    const active = await passenger({ email: 'active@example.com', city: 'Noida', createdAt: new Date(Date.now() - DAY) });
    const later = await passenger({ email: 'later@example.com' }); await passenger({ email: 'none@example.com' });
    await Entitlement.collection.insertMany([{ ownerId: active._id, status: 'ACTIVE', expiresAt: new Date(Date.now() + 3 * DAY) }, { ownerId: later._id, status: 'ACTIVE', expiresAt: new Date(Date.now() + 20 * DAY) }]);
    assert.deepEqual(await matching('NEW_7'), [active.email]); assert.deepEqual(await matching('EXPIRING_PLAN'), [active.email]);
    assert.deepEqual(await matching('ACTIVE_PLAN'), [active.email, later.email].sort());
    assert.equal((await audience.preview({ segment: 'ALL', city: 'noida' })).total, 1);
    assert.equal((await audience.preview({ segment: 'ALL', city: 'Noida.*' })).total, 0);
  });
  await t.test('trip audience covers outbound and return journeys with a specific date', async () => {
    await reset(); const trip = oid(), other = oid(), journey = oid(), day = '2026-11-17';
    await Journey.collection.insertOne({ _id: journey, scheduleId: trip, date: new Date(`${day}T05:00:00+05:30`) });
    const outbound = await passenger({ email: 'outbound@example.com' }), returning = await passenger({ email: 'return@example.com' }), wrong = await passenger({ email: 'wrong@example.com' });
    await booking(outbound, { scheduleId: trip, journeyInstanceId: journey });
    await booking(returning, { scheduleId: other, returnScheduleId: trip, returnJourneyInstanceId: journey });
    await booking(wrong, { scheduleId: trip, serviceDateKey: '2026-11-18' });
    const result = await audience.preview({ segment: 'TRIP', tripId: String(trip), travelDate: day });
    assert.deepEqual(result.items.map((row) => row.email).sort(), [outbound.email, returning.email].sort());
  });
  await t.test('dated one-off trips work without a journey instance and cancelled return legs stay excluded', async () => {
    await reset(); const trip = oid(), p = await passenger(), cancelled = await passenger();
    await Schedule.collection.insertOne({ _id: trip, isRecurring: false, departureDate: new Date('2026-11-17T10:00:00+05:30') });
    await booking(p, { scheduleId: trip }); await booking(cancelled, { returnScheduleId: trip, cancelledDirections: ['RETURN'] });
    assert.equal((await audience.preview({ segment: 'TRIP', tripId: String(trip), travelDate: '2026-11-17' })).total, 1);
    assert.equal((await audience.preview({ segment: 'TRIP', tripId: String(trip), travelDate: '2026-11-18' })).total, 0);
  });
  await t.test('10,050 recipients survive preparation and restart without truncation or duplicates', async () => {
    await reset(); const rows = Array.from({ length: 10050 }, (_value, index) => ({ _id: oid(), name: `Passenger ${index}`, email: `scale-${index}@example.com`, phone: String(++phone).padStart(10, '0'), isActive: true, createdAt: new Date(Date.now() - DAY) }));
    await Passenger.collection.insertMany(rows); const s = await sender(), c = await campaign(s);
    await prepare(); assert.equal(await M.Recipient.countDocuments({ campaignId: c._id }), rows.length);
    assert.equal((await M.Campaign.findById(c._id)).total, rows.length);
    await M.Campaign.updateOne({ _id: c._id }, { $set: { status: CAMPAIGN.SCHEDULED, preparedAt: null } }); await prepare();
    assert.equal(await M.Recipient.countDocuments({ campaignId: c._id }), rows.length);
  });
  await t.test('concurrent workers send one private email and never assume delivery', async (sub) => {
    await reset(); const p = await passenger(), s = await sender(), c = await campaign(s); await prepare();
    const calls = []; sub.mock.method(transport, 'send', async (_sender, mail, key) => { calls.push({ mail, key }); await new Promise((resolve) => setTimeout(resolve, 15)); return 'mail-one'; });
    await Promise.all([dispatch(c._id), dispatch(c._id)]); assert.equal(calls.length, 1); assert.equal(calls[0].mail.to, p.email);
    assert.equal(calls[0].mail.cc, undefined); assert.equal(calls[0].mail.bcc, undefined);
    const row = await M.Recipient.findOne({ campaignId: c._id }); assert.equal(row.status, RECIPIENT.SENT); assert.equal(row.deliveredAt, undefined);
    const stats = (await reports.detail(c._id)).stats; assert.equal(stats.sent, 1); assert.equal(stats.delivered, 0);
  });
  await t.test('persistent quota reservation remains atomic across concurrent senders and waits for next day', async () => {
    await reset(); const s = await sender(); await M.Sender.updateOne({ _id: s._id }, { $set: { perDay: 1 } }); s.perDay = 1;
    const now = new Date(); const results = await Promise.all(Array.from({ length: 5 }, () => reserveQuota(s, now)));
    assert.equal(results.filter(Boolean).length, 1); assert.equal((await M.Sender.findById(s._id)).quotaUsed, 1);
    assert.equal(await reserveQuota(s, new Date(now.getTime() + 60000)), null);
    assert.ok(await reserveQuota(s, new Date(now.getTime() + DAY)));
  });
  await t.test('suppression added after preparation prevents a send', async (sub) => {
    await reset(); const p = await passenger(), s = await sender(), c = await campaign(s); await prepare();
    await M.Suppression.create({ email: p.email, reason: 'UNSUBSCRIBED' });
    const send = sub.mock.method(transport, 'send', async () => { throw new Error('Must not send'); }); await dispatch(c._id);
    assert.equal(send.mock.callCount(), 0); assert.equal((await M.Recipient.findOne({ campaignId: c._id })).status, RECIPIENT.SUPPRESSED);
  });
  await t.test('a changed passenger email is rechecked before transmission', async (sub) => {
    await reset(); const p = await passenger(), s = await sender(), c = await campaign(s); await prepare();
    await Passenger.updateOne({ _id: p._id }, { $set: { email: 'changed@example.com' } });
    const send = sub.mock.method(transport, 'send', async () => 'unexpected'); await dispatch(c._id);
    assert.equal(send.mock.callCount(), 0); assert.equal((await M.Recipient.findOne({ campaignId: c._id })).status, RECIPIENT.SUPPRESSED);
  });
  await t.test('temporary failures retry the same recipient using the same idempotency key', async (sub) => {
    await reset(); await passenger(); const s = await sender(), c = await campaign(s); await prepare(); const keys = [];
    sub.mock.method(transport, 'send', async (_sender, _mail, key) => { keys.push(key); if (keys.length === 1) { const error = new Error('Temporary'); error.status = 429; throw error; } return 'mail-retry'; });
    await dispatch(c._id); let row = await M.Recipient.findOne({ campaignId: c._id }); assert.equal(row.status, RECIPIENT.QUEUED);
    await dispatch(c._id, new Date(Date.now() + 120000)); row = await M.Recipient.findById(row._id);
    assert.equal(row.status, RECIPIENT.SENT); assert.deepEqual(keys, [keys[0], keys[0]]);
  });
  await t.test('expired SMTP delivery lease becomes uncertain rather than sending a duplicate', async (sub) => {
    await reset(); await passenger(); const s = await sender(), c = await campaign(s); await prepare();
    await M.Sender.updateOne({ _id: s._id }, { $set: { provider: 'smtp' } });
    await M.Recipient.updateMany({ campaignId: c._id }, { $set: { status: RECIPIENT.SENDING, leaseUntil: new Date(Date.now() - 1000) } });
    const send = sub.mock.method(transport, 'send', async () => 'not-allowed'); await dispatch(c._id);
    assert.equal(send.mock.callCount(), 0); assert.equal((await M.Recipient.findOne({ campaignId: c._id })).status, RECIPIENT.UNKNOWN);
  });
  await t.test('Resend recovery retains its idempotency key after a database failure following acceptance', async (sub) => {
    await reset(); await passenger(); const s = await sender(), c = await campaign(s); await prepare();
    const keys = [], original = M.Recipient.updateOne.bind(M.Recipient); let failed = false;
    sub.mock.method(transport, 'send', async (_sender, _mail, key) => { keys.push(key); return 'accepted-before-db-error'; });
    sub.mock.method(M.Recipient, 'updateOne', (...args) => {
      if (!failed && args[1]?.$set?.status === RECIPIENT.SENT) { failed = true; throw new Error('Simulated database interruption'); }
      return original(...args);
    });
    await assert.rejects(dispatch(c._id), /Simulated/);
    const row = await M.Recipient.findOne({ campaignId: c._id }); assert.equal(row.status, RECIPIENT.SENDING);
    await M.Recipient.updateMany({ campaignId: c._id }, { $set: { leaseUntil: new Date(Date.now() - 1000) } });
    await dispatch(c._id, new Date(Date.now() + 120000)); assert.equal((await M.Recipient.findById(row._id)).status, RECIPIENT.SENT);
    assert.equal(new Set(keys).size, 1); assert.equal(keys.length, 2);
  });
  await t.test('a retry outside the provider deduplication window requires review', async (sub) => {
    await reset(); await passenger(); const s = await sender(), c = await campaign(s); await prepare();
    await M.Recipient.updateMany({ campaignId: c._id }, { $set: { attempts: 1, firstAttemptAt: new Date(Date.now() - 2 * DAY) } });
    const send = sub.mock.method(transport, 'send', async () => 'unexpected'); await dispatch(c._id);
    assert.equal(send.mock.callCount(), 0); assert.equal((await M.Recipient.findOne({ campaignId: c._id })).status, RECIPIENT.UNKNOWN);
  });
  await t.test('provider delivery events are replay safe and hard bounces suppress future campaigns', async () => {
    await reset(); const p = await passenger(), s = await sender(), c = await campaign(s); await prepare();
    await M.Recipient.updateMany({ campaignId: c._id }, { $set: { providerId: 'event-mail', status: RECIPIENT.SENT, sentAt: new Date() } });
    const event = { type: 'email.delivered', created_at: new Date().toISOString(), data: { email_id: 'event-mail' } }; await webhook.apply(event); await webhook.apply(event);
    assert.equal((await reports.detail(c._id)).stats.delivered, 1);
    await webhook.apply({ ...event, type: 'email.bounced' }); assert.ok(await M.Suppression.exists({ email: p.email }));
  });
  await t.test('a verified early delivery cannot be downgraded by a late transport failure', async (sub) => {
    await reset(); await passenger(); const s = await sender(), c = await campaign(s); await prepare();
    sub.mock.method(transport, 'send', async () => {
      const row = await M.Recipient.findOne({ campaignId: c._id });
      await M.Recipient.updateOne({ _id: row._id }, { $set: { status: RECIPIENT.DELIVERED, providerId: 'early-delivered', sentAt: new Date(), deliveredAt: new Date() } });
      const error = new Error('Response connection lost'); error.status = 500; throw error;
    });
    await dispatch(c._id); assert.equal((await M.Recipient.findOne({ campaignId: c._id })).status, RECIPIENT.DELIVERED);
  });
  await t.test('HTTP access control, secret redaction, draft send/pause/cancel and public unsubscribe work end to end', async () => {
    await reset(); const p = await passenger(), s = await sender(), actor = oid();
    await Admin.collection.insertOne({ _id: actor, email: 'admin@example.com', isActive: true, adminRole: 'staff', sessionVersion: 0 });
    const app = express(); app.use('/api/campaigns', require('../publicRoutes'));
    app.use(require('cors')(require('../../utils/corsConfig').buildCorsOptions()));
    app.use(express.json()); app.use('/api/admin/campaigns', require('../routes'));
    const server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`, token = jwt.sign({ id: String(actor), type: 'admin' }, process.env.JWT_SECRET);
    const request = async (path, body, method = 'GET', authenticated = true) => fetch(`${origin}/api/admin/campaigns${path}`, { method, headers: { 'Content-Type': 'application/json', ...(authenticated && { Authorization: `Bearer ${token}` }) }, ...(body && { body: JSON.stringify(body) }) });
    try {
      assert.equal((await request('', null, 'GET', false)).status, 401);
      const senders = await (await request('/senders')).json(); assert.equal(senders.data[0].secret, undefined); assert.equal(senders.data[0].hasSecret, true);
      assert.equal((await request('/senders', {}, 'POST')).status, 403);
      const body = { name: 'HTTP campaign', subject: 'Update', html: '<p>Hello</p>', senderId: String(s._id), audience: { segment: 'ALL' } };
      const created = await (await request('', body, 'POST')).json(); assert.equal(created.success, true); const id = created.data._id;
      assert.equal((await request(`/${id}/send`, {}, 'POST')).status, 200); assert.equal((await request(`/${id}/send`, {}, 'POST')).status, 409);
      assert.equal((await request(`/${id}`, body, 'PUT')).status, 409);
      assert.equal((await request(`/${id}/pause`, {}, 'POST')).status, 200); assert.equal((await request(`/${id}/resume`, {}, 'POST')).status, 200);
      await prepare(); const recipient = await M.Recipient.findOne({ campaignId: id });
      assert.equal((await fetch(`${origin}/api/campaigns/unsubscribe/${recipient.token}`)).status, 200); assert.equal(await M.Suppression.countDocuments(), 0);
      assert.equal((await fetch(`${origin}/api/campaigns/unsubscribe/${recipient.token}`, { method: 'POST', headers: { Origin: 'https://api.example.com', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' })).status, 200); assert.ok(await M.Suppression.exists({ email: p.email }));
      assert.equal((await request(`/${id}/cancel`, {}, 'POST')).status, 200);
      assert.equal((await request(`/${id}/recipients?q=${encodeURIComponent(p.email)}`)).status, 200);
      assert.equal((await fetch(`${origin}/api/campaigns/webhooks/resend/${s._id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
    } finally { await new Promise((resolve) => server.close(resolve)); }
  });
  await t.test('HTTP sender verification accepts an empty body and safely distinguishes backend failures', async (sub) => {
    await reset(); const s = await sender(), actor = oid();
    await M.Sender.updateOne({ _id: s._id }, { $set: { verifiedAt: null } });
    await Admin.collection.insertOne({ _id: actor, email: 'admin@example.com', isActive: true, adminRole: 'superadmin', sessionVersion: 0 });
    let failure;
    sub.mock.method(transport, 'verify', async () => { if (failure) throw failure; });
    const app = express(); app.use(express.json()); app.use('/api/admin/campaigns', require('../routes'));
    const server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve));
    const url = `http://127.0.0.1:${server.address().port}/api/admin/campaigns/senders/${s._id}/verify`;
    const token = jwt.sign({ id: String(actor), type: 'admin' }, process.env.JWT_SECRET);
    const verify = () => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: '{}' });
    try {
      for (const [properties, expected] of [
        [{ campaignCredentialFailure: true }, /cannot decrypt.*CAMPAIGN_ENCRYPTION_KEY/],
        [{ cause: { code: 'ENOTFOUND' } }, /cannot resolve api\.resend\.com/],
        [{ name: 'TimeoutError' }, /HTTPS connection.*timed out/],
      ]) {
        failure = Object.assign(new Error('re_private_provider_detail'), properties);
        const response = await verify(), body = await response.json();
        assert.equal(response.status, 400); assert.equal(body.success, false); assert.match(body.message, expected);
        assert.doesNotMatch(JSON.stringify(body), /re_private_provider_detail|SMTP access/);
        assert.equal((await M.Sender.findById(s._id)).verifiedAt, null);
      }
      failure = null;
      const response = await verify(), body = await response.json();
      assert.equal(response.status, 200); assert.equal(body.success, true); assert.ok(body.data.verifiedAt);
      assert.equal(body.data.secret, undefined); assert.equal(body.data.hasSecret, true);
    } finally { await new Promise((resolve) => server.close(resolve)); }
  });
  await t.test('signed early webhooks correlate recipients before the send response and ignore unrelated emails', async () => {
    await reset(); await passenger(); const s = await sender(), c = await campaign(s); await prepare();
    const row = await M.Recipient.findOne({ campaignId: c._id }), secret = crypto.randomBytes(32);
    await M.Sender.updateOne({ _id: s._id }, { $set: { webhookSecret: credentials.encrypt(`whsec_${secret.toString('base64')}`) } });
    await M.Recipient.updateOne({ _id: row._id }, { $set: { status: RECIPIENT.SENDING } });
    const app = express(); app.use('/api/campaigns', require('../publicRoutes'));
    const server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve));
    const url = `http://127.0.0.1:${server.address().port}/api/campaigns/webhooks/resend/${s._id}`;
    const post = async (event) => {
      const raw = JSON.stringify(event), timestamp = String(Math.floor(Date.now() / 1000)), id = `msg-${crypto.randomUUID()}`;
      const signature = crypto.createHmac('sha256', secret).update(`${id}.${timestamp}.${raw}`).digest('base64');
      return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'svix-id': id, 'svix-timestamp': timestamp, 'svix-signature': `v1,${signature}` }, body: raw });
    };
    try {
      const event = { type: 'email.delivered', created_at: new Date().toISOString(), data: { email_id: 'early-mail', tags: { qs_recipient: String(row._id), qs_campaign: String(c._id) } } };
      assert.equal((await post(event)).status, 200);
      const updated = await M.Recipient.findById(row._id); assert.equal(updated.providerId, 'early-mail'); assert.equal(updated.status, RECIPIENT.DELIVERED); assert.ok(updated.sentAt);
      await post({ ...event, type: 'email.sent' }); assert.equal((await M.Recipient.findById(row._id)).status, RECIPIENT.DELIVERED);
      assert.equal((await post({ ...event, data: { email_id: 'another-app-email' } })).status, 200);
      assert.equal((await reports.detail(c._id)).stats.delivered, 1);
    } finally { await new Promise((resolve) => server.close(resolve)); }
  });
  await t.test('background worker drains an in-flight send before shutdown', async (sub) => {
    await reset(); await passenger(); const s = await sender(), c = await campaign(s), worker = require('../worker');
    let release, entered;
    const started = new Promise((resolve) => { entered = resolve; });
    sub.mock.method(transport, 'send', async () => { entered(); return new Promise((resolve) => { release = resolve; }); });
    await worker.start();
    try {
      await Promise.race([started, new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('Worker did not start')), 5000); timer.unref(); })]);
      let stopped = false; const shutdown = worker.stop().then(() => { stopped = true; });
      await new Promise((resolve) => setImmediate(resolve)); assert.equal(stopped, false);
      release('drained-mail'); await shutdown;
      assert.equal((await M.Recipient.findOne({ campaignId: c._id })).status, RECIPIENT.SENT);
    } finally { release?.('drained-mail'); await worker.stop(); }
  });
});
