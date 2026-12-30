const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function fixture(options = {}) {
  const calls = { sent: [], verified: [], created: [], hashes: [], emailProofs: [] };
  const passenger = { exists: async (query) => query.email ? Boolean(options.emailExists) : Boolean(options.phoneExists),
    findOne: () => ({ select: async () => null }), create: async (payload) => {
      calls.created.push(payload); return { ...payload, _id: 'passenger', isActive: true, sessionVersion: 0 };
    } };
  const imports = {
    bcryptjs: { hash: async (password) => { calls.hashes.push(password); return 'hashed-password'; } },
    jsonwebtoken: { sign: () => 'test-session' }, '../models/Passenger': passenger,
    '../utils/smsService': { normalizeIndianMobile: (phone) => /^[6-9]\d{9}$/.test(String(phone)) ? String(phone) : null,
      sendOTP: async (...args) => { calls.sent.push(args); }, verifyOTP: async (...args) => { calls.verified.push(args); return options.approved !== false; } },
    '../utils/passwordResetGrant': {}, '../constants/featureFlags': { isWalletFeatureEnabled: () => false },
    '../constants/otpConstants': { OTP_PURPOSE: { MOBILE_VERIFICATION: 'MOBILE_VERIFICATION' } },
    '../auth/signupEmailVerification': {
      REQUIRED: 'SIGNUP_EMAIL_VERIFICATION_REQUIRED',
      signupEmail: (email) => typeof email === 'string' && email.trim().length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? email.trim().toLowerCase() : null,
      requireProof: async (contact, consume) => {
        calls.emailProofs.push({ ...contact, consume: !!consume });
        if (contact.emailVerificationToken !== 'email-proof') throw Object.assign(new Error('Verify your email address before continuing.'), { code: 'SIGNUP_EMAIL_VERIFICATION_REQUIRED' });
        return { verifiedAt: 'verified-time' };
      },
    },
    '../utils/passwordComparePool': {},
    '../utils/otpSendThrottle': { executeRateLimitedOtpSend: async ({ send }) => { await send(); return { remainingSends: 9, retryAfterSeconds: 60 }; },
      isOtpSendThrottleError: () => false },
  };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../controllers/passengerAuthController.js'), 'utf8'), {
    module, exports: module.exports, process: { env: {} }, require(name) {
      if (!(name in imports)) throw new Error(`Unexpected import: ${name}`);
      return imports[name];
    },
  });
  const body = { phone: '9876543210', name: ' Test Passenger ', email: ' Test@Example.COM ', password: 'Secure123!', otp: '123456', emailVerificationToken: 'email-proof' };
  const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(data) { this.body = data; return this; } });
  return { ...module.exports, body, response, calls };
}

for (const method of ['sendOtp', 'verifyOtp']) {
  test(`${method} requires a valid email before sending or verifying mobile OTP`, async () => {
    for (const email of [undefined, '', ' ', 'invalid', 'name@host', { $ne: '' }]) {
      const f = fixture(), res = f.response();
      await f[method]({ body: { ...f.body, email } }, res);
      assert.equal(res.statusCode, 400); assert.match(res.body.message, /email/);
      assert.equal(f.calls.sent.length, 0); assert.equal(f.calls.verified.length, 0); assert.equal(f.calls.created.length, 0);
    }
  });
  test(`${method} rejects an existing phone or email without issuing an OTP or creating an account`, async () => {
    for (const duplicate of ['emailExists', 'phoneExists']) {
      const f = fixture({ [duplicate]: true }), res = f.response();
      await f[method]({ body: f.body }, res);
      assert.equal(res.statusCode, 409); assert.equal(f.calls.sent.length, 0); assert.equal(f.calls.verified.length, 0);
      assert.equal(f.calls.created.length, 0);
    }
  });
}
test('signup sends the existing SMS OTP and retains its cooldown metadata without creating a passenger', async () => {
  const f = fixture(), res = f.response(); await f.sendOtp({ body: f.body }, res);
  assert.equal(res.statusCode, 200); assert.equal(f.calls.sent[0][0], '9876543210');
  assert.equal(res.body.data.retryAfterSeconds, 60); assert.equal(res.body.data.remainingSends, 9);
  assert.equal(f.calls.created.length, 0);
});
test('successful mobile verification creates the normalized email profile and returns it with a secure session', async () => {
  const f = fixture(), res = f.response(); await f.verifyOtp({ body: f.body }, res);
  assert.equal(res.statusCode, 200); assert.equal(f.calls.created.length, 1);
  assert.equal(f.calls.created[0].email, 'test@example.com'); assert.equal(f.calls.created[0].name, 'Test Passenger');
  assert.equal(f.calls.created[0].password, 'hashed-password'); assert.equal(res.body.data.user.email, 'test@example.com');
  assert.equal(f.calls.created[0].emailVerifiedAt, 'verified-time'); assert.equal(res.body.data.user.emailVerifiedAt, 'verified-time');
  assert.equal(f.calls.emailProofs.filter(proof => proof.consume).length, 1);
  assert.equal(res.body.data.token, 'test-session'); assert.equal('password' in res.body.data.user, false);
});
for (const method of ['sendOtp', 'verifyOtp']) test(`${method} cannot bypass email verification through a direct API request`, async () => {
  const f = fixture(), res = f.response();
  await f[method]({ body: { ...f.body, emailVerificationToken: undefined, emailVerified: true } }, res);
  assert.equal(res.statusCode, 403); assert.equal(res.body.code, 'SIGNUP_EMAIL_VERIFICATION_REQUIRED');
  assert.equal(f.calls.sent.length, 0); assert.equal(f.calls.verified.length, 0); assert.equal(f.calls.created.length, 0);
});
test('invalid OTP and weak passwords cannot create a passenger', async () => {
  const f = fixture({ approved: false }), res = f.response(); await f.verifyOtp({ body: f.body }, res);
  assert.equal(res.statusCode, 400); assert.equal(f.calls.created.length, 0);
  const weak = fixture(), weakRes = weak.response(); await weak.verifyOtp({ body: { ...weak.body, password: 'weak' } }, weakRes);
  assert.equal(weakRes.statusCode, 400); assert.equal(weak.calls.verified.length, 0);
});
