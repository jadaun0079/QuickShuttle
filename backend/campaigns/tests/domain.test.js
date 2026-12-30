const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const v = require('../validation');
const credentials = require('../credentials');
const transport = require('../transport');
const webhook = require('../webhook');
const { message, links, personalize } = require('../content');
const { counters } = require('../reports');
const { RECIPIENT } = require('../constants');

test('campaign HTML removes executable markup while preserving email formatting', () => {
  const safe = v.html('<h2 style="color:red">Update</h2><p><strong>Hello</strong></p><script>alert(1)</script><a href="javascript:alert(1)">bad</a><img src="https://example.com/bus.png" onerror="alert(1)">');
  assert.match(safe, /<strong>Hello<\/strong>/); assert.match(safe, /style="color:red;"/);
  assert.doesNotMatch(safe, /<script|javascript:|onerror|alert\(1\)/);
});
test('campaign inputs reject malformed IDs, impossible dates, invalid filters and excessive lists', () => {
  assert.throws(() => v.objectId({ $ne: null })); assert.throws(() => v.dateKey('2026-02-30'));
  assert.throws(() => v.audience({ segment: 'TRIP' })); assert.throws(() => v.audience({ segment: 'UNKNOWN' }));
  assert.throws(() => v.ids(Array(20001).fill('aaaaaaaaaaaaaaaaaaaaaaaa')));
  assert.equal(v.email('  Passenger@Example.com '), 'passenger@example.com');
  for (const address of ['foo,bar@example.com', 'foo;bar@example.com', 'Other <bar@example.com>', 'bad\r\nBcc:evil@example.com']) assert.throws(() => v.email(address));
  assert.equal(v.escapeRegex('a+b@example.com'), 'a\\+b@example\\.com');
});
test('credentials use randomized authenticated encryption and fail closed on key changes', () => {
  const old = process.env.CAMPAIGN_ENCRYPTION_KEY;
  try {
    delete process.env.CAMPAIGN_ENCRYPTION_KEY; assert.throws(() => credentials.encrypt('secret'), /Configure/);
    process.env.CAMPAIGN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    const first = credentials.encrypt('test-password'), second = credentials.encrypt('test-password');
    assert.notEqual(first, second); assert.equal(credentials.decrypt(first), 'test-password');
    process.env.CAMPAIGN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex'); assert.throws(() => credentials.decrypt(first));
  } finally { if (old == null) delete process.env.CAMPAIGN_ENCRYPTION_KEY; else process.env.CAMPAIGN_ENCRYPTION_KEY = old; }
});
test('messages contain one recipient, safe personalization, indexed click links and one-click unsubscribe headers', () => {
  const recipient = { email: 'passenger@example.com', name: '<img onerror=x>', token: 'a'.repeat(64) };
  const result = message({ subject: 'Hello {{name}}', html: '<p>Hi {{name}}</p><a href="https://example.com/a?x=1&amp;y=2">Read</a>', previewText: 'New update' }, recipient,
    { email: 'updates@example.com', name: 'QuickShuttle', publicUrl: 'https://api.example.com' });
  assert.equal(result.to, recipient.email); assert.equal(result.cc, undefined); assert.equal(result.bcc, undefined);
  assert.doesNotMatch(result.html, /<img onerror/); assert.match(result.html, /\/click\/[a-f0-9]{64}\/0/);
  assert.match(result.headers['List-Unsubscribe'], /\/unsubscribe\//); assert.equal(result.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.deepEqual(links('<a href="https://example.com/a?x=1&amp;y=2">Read</a>'), ['https://example.com/a?x=1&y=2']);
  assert.equal(personalize('Hi {{firstName}}', { name: 'Monty Thakur' }), 'Hi Monty');
});
test('webhook signatures require exact raw bytes, trusted signing secret and a fresh timestamp', () => {
  const secret = crypto.randomBytes(32), timestamp = String(Math.floor(Date.now() / 1000)), id = 'msg-test';
  const raw = Buffer.from('{"type":"email.delivered"}');
  const signature = crypto.createHmac('sha256', secret).update(`${id}.${timestamp}.${raw}`).digest('base64');
  const headers = { 'svix-id': id, 'svix-timestamp': timestamp, 'svix-signature': `v1,${signature}` };
  assert.equal(webhook.verify(raw, headers, `whsec_${secret.toString('base64')}`), true);
  assert.equal(webhook.verify(Buffer.from('{}'), headers, secret.toString('base64')), false);
  assert.equal(webhook.verify(raw, headers, secret.toString('base64'), Date.now() + 600000), false);
});
test('SMTP uncertainty is never automatically retried; temporary API failures back off', () => {
  assert.equal(transport.failure({ code: 'ETIMEDOUT', command: 'DATA' }, 'smtp', 1).status, RECIPIENT.UNKNOWN);
  assert.equal(transport.failure({ responseCode: 550 }, 'smtp', 1).status, RECIPIENT.FAILED);
  assert.equal(transport.failure({ status: 429, retryAfter: 90 }, 'resend', 1).delay, 90000);
  assert.equal(transport.failure({ status: 500 }, 'resend', 2).status, RECIPIENT.QUEUED);
  assert.equal(transport.failure({ status: 500 }, 'resend', 5).status, RECIPIENT.FAILED);
});
test('SMTP verification rejects private, link-local and mapped private addresses', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '::1', '::ffff:127.0.0.1', 'fc00::1']) assert.equal(transport.safeAddress(ip), false, ip);
  assert.equal(transport.safeAddress('8.8.8.8'), true);
});
test('delivery counters keep accepted sends, verified delivery, opens and uncertain sends distinct', () => {
  const stats = counters([{ _id: { status: RECIPIENT.SENT }, count: 2, sent: 2, delivered: 0, opened: 1 }, { _id: { status: RECIPIENT.UNKNOWN }, count: 1 }]);
  assert.equal(stats.sent, 2); assert.equal(stats.delivered, 0); assert.equal(stats.opened, 1); assert.equal(stats.unknown, 1);
});
test('Resend adapter uses exactly one To address and a stable provider idempotency key', async (t) => {
  const old = process.env.CAMPAIGN_ENCRYPTION_KEY; process.env.CAMPAIGN_ENCRYPTION_KEY = 'a'.repeat(64);
  try {
    const calls = [];
    t.mock.method(global, 'fetch', async (url, options) => { calls.push({ url, options }); return new Response(JSON.stringify({ id: 'mail-test' }), { status: 200 }); });
    const id = await transport.send({ provider: 'resend', name: 'QuickShuttle', email: 'updates@example.com', secret: credentials.encrypt('test-key') },
      { to: 'passenger@example.com', subject: 'Update', html: '<p>Hello</p>', text: 'Hello', headers: {} }, 'qs-campaign-test');
    assert.equal(id, 'mail-test'); const body = JSON.parse(calls[0].options.body);
    assert.deepEqual(body.to, ['passenger@example.com']); assert.equal(body.cc, undefined); assert.equal(body.bcc, undefined);
    assert.equal(calls[0].options.headers['Idempotency-Key'], 'qs-campaign-test');
  } finally { if (old == null) delete process.env.CAMPAIGN_ENCRYPTION_KEY; else process.env.CAMPAIGN_ENCRYPTION_KEY = old; }
});
test('provider authentication errors never masquerade as an expired admin login', async (t) => {
  const { Sender } = require('../models'), senders = require('../senders');
  const sender = { active: true, verifiedAt: new Date() };
  t.mock.method(Sender, 'findById', () => ({ select: async () => sender }));
  const providerError = () => { const error = new Error('Provider credential rejected'); error.status = 401; throw error; };
  t.mock.method(transport, 'verify', providerError); t.mock.method(transport, 'send', providerError);
  await assert.rejects(senders.verify('a'.repeat(24)), (error) => error.status === 400);
  await assert.rejects(senders.testEmail('a'.repeat(24), 'admin@example.com'), (error) => error.status === 400);
});

test('verification reports an encryption-key mismatch before making a Resend request', async (t) => {
  const { Sender } = require('../models'), senders = require('../senders');
  const old = process.env.CAMPAIGN_ENCRYPTION_KEY;
  try {
    process.env.CAMPAIGN_ENCRYPTION_KEY = 'a'.repeat(64);
    const secret = credentials.encrypt('re_test_secret');
    process.env.CAMPAIGN_ENCRYPTION_KEY = 'b'.repeat(64);
    const sender = { provider: 'resend', email: 'support@quickshuttle.in', secret };
    t.mock.method(Sender, 'findById', () => ({ select: async () => sender }));
    const request = t.mock.method(global, 'fetch', async () => { throw new Error('Must not reach the provider'); });
    await assert.rejects(senders.verify('a'.repeat(24)), (error) => {
      assert.equal(error.status, 400); assert.match(error.message, /cannot decrypt.*CAMPAIGN_ENCRYPTION_KEY/);
      assert.doesNotMatch(error.message, /re_test_secret|SMTP access/); return true;
    });
    assert.equal(request.mock.callCount(), 0);
    try { credentials.decrypt(secret); assert.fail('Wrong key must fail'); }
    catch (error) {
      assert.equal(error.campaignCredentialFailure, true); assert.equal(error.status, undefined);
      assert.equal(transport.failure(error, 'resend', 1).status, RECIPIENT.QUEUED, 'delivery retry classification must stay unchanged');
    }
  } finally { if (old == null) delete process.env.CAMPAIGN_ENCRYPTION_KEY; else process.env.CAMPAIGN_ENCRYPTION_KEY = old; }
});

test('verification distinguishes missing encryption configuration from unreadable saved credentials', async (t) => {
  const { Sender } = require('../models'), senders = require('../senders');
  const old = process.env.CAMPAIGN_ENCRYPTION_KEY;
  try {
    process.env.CAMPAIGN_ENCRYPTION_KEY = 'a'.repeat(64);
    const sender = { provider: 'resend', email: 'support@quickshuttle.in', secret: credentials.encrypt('test-key') };
    t.mock.method(Sender, 'findById', () => ({ select: async () => sender }));
    delete process.env.CAMPAIGN_ENCRYPTION_KEY;
    await assert.rejects(senders.verify('a'.repeat(24)), (error) => error.status === 400 && /Configure a valid CAMPAIGN_ENCRYPTION_KEY/.test(error.message));
    process.env.CAMPAIGN_ENCRYPTION_KEY = 'a'.repeat(64); sender.secret = 'invalid-ciphertext';
    await assert.rejects(senders.verify('a'.repeat(24)), (error) => error.status === 400 && /cannot decrypt/.test(error.message));
  } finally { if (old == null) delete process.env.CAMPAIGN_ENCRYPTION_KEY; else process.env.CAMPAIGN_ENCRYPTION_KEY = old; }
});

test('verification separates Resend DNS, TLS, timeout and upstream failures without exposing secrets', async (t) => {
  const { Sender } = require('../models'), senders = require('../senders');
  const sender = { provider: 'resend' };
  t.mock.method(Sender, 'findById', () => ({ select: async () => sender }));
  let failure;
  t.mock.method(transport, 'verify', async () => { throw failure; });
  const cases = [
    [{ cause: { code: 'ENOTFOUND' } }, /cannot resolve api\.resend\.com/],
    [{ cause: { code: 'EAI_AGAIN' } }, /Check DNS/],
    [{ cause: { code: 'CERT_HAS_EXPIRED' } }, /server clock and trusted CA/],
    [{ cause: { code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' } }, /HTTPS certificate/],
    [{ name: 'TimeoutError' }, /timed out/],
    [{ cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } }, /outbound port 443/],
    [{ status: 503 }, /Resend returned HTTP 503/],
    [{ name: 'ReferenceError' }, /Node\.js runtime \(22 or newer\)/],
    [{}, /connect to Resend over HTTPS/],
  ];
  for (const [properties, expected] of cases) {
    failure = Object.assign(new Error('sensitive-provider-text re_never_expose'), properties);
    await assert.rejects(senders.verify('a'.repeat(24)), (error) => {
      assert.equal(error.status, 400); assert.match(error.message, expected);
      assert.doesNotMatch(error.message, /sensitive-provider-text|re_never_expose|SMTP access/); return true;
    });
  }
  failure = Object.assign(new Error('Provider rate limit'), { status: 429 });
  await assert.rejects(senders.verify('a'.repeat(24)), (error) => error === failure);
  sender.provider = 'smtp'; failure = Object.assign(new Error('SMTP timeout'), { code: 'ETIMEDOUT' });
  await assert.rejects(senders.verify('a'.repeat(24)), /SMTP access and server outbound connectivity/);
});

test('successful Resend verification still saves and returns only the public sender fields', async (t) => {
  const { Sender } = require('../models'), senders = require('../senders');
  const old = process.env.CAMPAIGN_ENCRYPTION_KEY;
  process.env.CAMPAIGN_ENCRYPTION_KEY = 'a'.repeat(64);
  try {
    let saved = 0;
    const sender = { _id: 'a'.repeat(24), provider: 'resend', email: 'support@quickshuttle.in',
      secret: credentials.encrypt('re_test_only'), save: async () => { saved += 1; } };
    t.mock.method(Sender, 'findById', () => ({ select: async () => sender }));
    const request = t.mock.method(global, 'fetch', async () => new Response(JSON.stringify({ data: [{ name: 'quickshuttle.in', status: 'verified' }], has_more: false }), { status: 200 }));
    const result = await senders.verify(sender._id);
    assert.equal(saved, 1); assert.ok(result.verifiedAt instanceof Date);
    assert.equal(result.hasSecret, true); assert.equal(result.secret, undefined);
    assert.equal(request.mock.calls[0].arguments[0], 'https://api.resend.com/domains?limit=100');
    assert.equal(request.mock.callCount(), 1);
  } finally { if (old == null) delete process.env.CAMPAIGN_ENCRYPTION_KEY; else process.env.CAMPAIGN_ENCRYPTION_KEY = old; }
});
