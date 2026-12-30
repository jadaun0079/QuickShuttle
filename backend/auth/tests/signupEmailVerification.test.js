const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const mongoose = require('mongoose');
const emailService = require('../../utils/emailService');
const smsService = require('../../utils/smsService');
const Passenger = require('../../models/Passenger');
const Verification = require('../../models/SignupEmailVerification');
const Throttle = require('../../models/OtpSendThrottle');
const limits = require('../../middlewares/rateLimiters');

const uri = process.env.SIGNUP_TEST_MONGO_URI;
test('signup email verification with isolated MongoDB and mocked delivery', { skip: !uri }, async (t) => {
    assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:27175\/signup_test_[a-z\d_]+$/);
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
    const messages = [], sms = [];
    let deliveryFails = false;
    t.mock.method(emailService, 'sendEmailVerificationOTP', async (email, otp) => {
        if (deliveryFails) throw new Error('Simulated delivery outage');
        messages.push({ email, otp });
    });
    t.mock.method(smsService, 'sendOTP', async (phone) => { sms.push(phone); });
    t.mock.method(smsService, 'verifyOTP', async (_phone, otp) => otp === '123456');
    const verification = require('../signupEmailVerification');
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    await mongoose.connection.dropDatabase();
    await Promise.all([Passenger.init(), Verification.init(), Throttle.init()]);
    const app = express(); app.use(express.json()); app.use('/api/auth', require('../../routes/authRoutes'));
    const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        await require('../../utils/passwordComparePool').closePasswordComparePool();
        await mongoose.connection.dropDatabase(); await mongoose.disconnect();
        if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
    });
    const origin = `http://127.0.0.1:${server.address().port}/api/auth`;
    const contact = { email: 'passenger@example.com', phone: '9876543210' };
    const post = async (path, body) => {
        const response = await fetch(`${origin}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        return { status: response.status, body: await response.json() };
    };
    const reset = async () => {
        await Promise.all([Passenger.deleteMany({}), Verification.deleteMany({}), Throttle.deleteMany({})]);
        messages.length = 0; sms.length = 0; deliveryFails = false;
        for (const limiter of Object.values(limits)) limiter.resetKey('127.0.0.1');
    };
    const sent = async () => {
        const result = await post('/passenger/signup/email/send-otp', contact);
        assert.equal(result.status, 200);
        return { ...contact, challengeId: result.body.data.challengeId, otp: messages.at(-1).otp };
    };
    const verified = async () => {
        const input = await sent(), result = await post('/passenger/signup/email/verify-otp', input);
        assert.equal(result.status, 200);
        return { ...contact, emailVerificationToken: result.body.data.emailVerificationToken };
    };

    await t.test('sending normalizes contacts, stores only digests and enforces resend cooldown', async () => {
        await reset();
        const result = await post('/passenger/signup/email/send-otp', { ...contact, email: ' Passenger@Example.COM ' });
        assert.equal(result.status, 200); assert.equal(messages[0].email, contact.email); assert.equal(result.body.data.retryAfterSeconds, 60);
        const row = await Verification.findOne().select('+otpDigest').lean();
        assert.match(row.otpDigest, /^[a-f\d]{32}\.[a-f\d]{64}$/); assert.notEqual(row.otpDigest, messages[0].otp);
        assert.equal(await Passenger.countDocuments(), 0); assert.equal(sms.length, 0);
        const retry = await post('/passenger/signup/email/send-otp', contact);
        assert.equal(retry.status, 429); assert.equal(messages.length, 1);
        assert.doesNotMatch(JSON.stringify(result.body), /otpDigest|proofDigest/);
    });
    await t.test('unverified email cannot send SMS or create an account, even with a client verification flag', async () => {
        await reset();
        for (const path of ['/send-otp', '/verify-otp']) {
            const result = await post(path, { ...contact, name: 'Passenger', password: 'Secure123!', otp: '123456', emailVerified: true });
            assert.equal(result.status, 403); assert.equal(result.body.code, verification.REQUIRED);
        }
        assert.equal(sms.length, 0); assert.equal(await Passenger.countDocuments(), 0);
    });
    await t.test('expired codes fail before TTL cleanup and five wrong attempts lock the challenge', async () => {
        await reset(); const input = await sent();
        await Verification.updateOne({ _id: input.challengeId }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
        assert.equal((await post('/passenger/signup/email/verify-otp', input)).status, 400);
        await Verification.updateOne({ _id: input.challengeId }, { $set: { expiresAt: new Date(Date.now() + 300000) } });
        const wrong = input.otp === '999999' ? '999998' : '999999';
        for (let attempt = 0; attempt < 5; attempt++) assert.equal((await post('/passenger/signup/email/verify-otp', { ...input, otp: wrong })).status, 400);
        assert.equal((await post('/passenger/signup/email/verify-otp', input)).status, 400);
        assert.equal((await Verification.findById(input.challengeId)).attempts, 5);
    });
    await t.test('concurrent verification issues at most one proof and the code is single-use', async () => {
        await reset(); const input = await sent();
        const results = await Promise.all([post('/passenger/signup/email/verify-otp', input), post('/passenger/signup/email/verify-otp', input)]);
        assert.deepEqual(results.map(result => result.status).sort(), [200, 400]);
        assert.equal((await post('/passenger/signup/email/verify-otp', input)).status, 400);
        const row = await Verification.findById(input.challengeId).select('+otpDigest +proofDigest').lean();
        assert.equal(row.otpDigest, undefined); assert.match(row.proofDigest, /^[a-f\d]{64}$/);
    });
    await t.test('verified proof is bound to both contacts and expires independently of database cleanup', async () => {
        await reset(); const proof = await verified();
        for (const changed of [{ email: 'other@example.com' }, { phone: '9876543211' }, { emailVerificationToken: `${proof.emailVerificationToken}broken` }]) {
            await assert.rejects(verification.requireProof({ ...proof, ...changed }), error => error.code === verification.REQUIRED);
        }
        await Verification.updateOne({ email: contact.email }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
        await assert.rejects(verification.requireProof(proof), error => error.code === verification.REQUIRED);
        assert.equal((await post('/send-otp', { ...proof, name: 'Passenger' })).status, 403);
        assert.equal(sms.length, 0);
    });
    await t.test('resending replaces the previous code and invalidates an earlier verified proof', async () => {
        await reset(); const proof = await verified();
        await Throttle.updateMany({}, { $set: { sendTimestamps: [] } });
        const input = await sent();
        await assert.rejects(verification.requireProof(proof), error => error.code === verification.REQUIRED);
        assert.equal((await post('/passenger/signup/email/verify-otp', input)).status, 200);
    });
    await t.test('delivery failure clears the challenge and releases both send reservations', async () => {
        await reset(); deliveryFails = true;
        assert.equal((await post('/passenger/signup/email/send-otp', contact)).status, 503);
        assert.equal(await Verification.countDocuments(), 0);
        assert.ok((await Throttle.find().lean()).every(row => row.sendTimestamps.length === 0));
        deliveryFails = false; assert.equal((await post('/passenger/signup/email/send-otp', contact)).status, 200);
    });
    await t.test('email daily cap applies even when the caller changes phone numbers', async () => {
        await reset();
        await Throttle.create({ phone: `signup-email:${contact.email}`, sendTimestamps: Array.from({ length: 10 }, (_, i) => new Date(Date.now() - (i + 2) * 60000)), revision: 1, expiresAt: new Date(Date.now() + 86400000) });
        const result = await post('/passenger/signup/email/send-otp', { ...contact, phone: '9876543211' });
        assert.equal(result.status, 429); assert.equal(result.body.code, 'OTP_DAILY_LIMIT_EXCEEDED'); assert.equal(messages.length, 0);
    });
    await t.test('account creation requires both OTPs, consumes the email proof and preserves password login', async () => {
        await reset(); const proof = await verified();
        assert.equal((await post('/send-otp', { ...proof, name: 'Passenger' })).status, 200); assert.equal(sms.length, 1);
        const body = { ...proof, name: 'Passenger', password: 'Secure123!', otp: '000000' };
        assert.equal((await post('/verify-otp', body)).status, 400); assert.equal(await Passenger.countDocuments(), 0);
        const result = await post('/verify-otp', { ...body, otp: '123456' });
        assert.equal(result.status, 200); assert.ok(result.body.data.token); assert.ok(result.body.data.user.emailVerifiedAt);
        assert.equal(await Passenger.countDocuments(), 1); assert.equal(await Verification.countDocuments(), 0);
        await assert.rejects(verification.requireProof(proof), error => error.code === verification.REQUIRED);
        assert.equal((await post('/passenger-login', { phone: contact.phone, password: 'Secure123!' })).status, 200);
        assert.doesNotMatch(JSON.stringify(result.body), /otpDigest|proofDigest|emailVerificationToken|Secure123!/);
    });
    await t.test('existing accounts and malformed contacts cannot receive signup email codes', async () => {
        await reset();
        for (const email of ['', 'invalid', { $ne: '' }]) assert.equal((await post('/passenger/signup/email/send-otp', { ...contact, email })).status, 400);
        await Passenger.create({ ...contact, name: 'Existing passenger' });
        assert.equal((await post('/passenger/signup/email/send-otp', contact)).status, 409); assert.equal(messages.length, 0);
    });
});
