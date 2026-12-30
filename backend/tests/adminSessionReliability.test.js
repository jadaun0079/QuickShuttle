const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const Admin = require('../models/Admin');
const { verifyAdmin, verifyAny } = require('../middlewares/authMiddleware');
const { adminLogin } = require('../controllers/adminAuthController');

const response = () => ({ statusCode: 200, status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } });

test('admin JWT has a minimum one-day lifetime while longer configured lifetimes are preserved', async (t) => {
  const oldSecret = process.env.JWT_SECRET, oldExpiry = process.env.JWT_EXPIRE;
  process.env.JWT_SECRET = 'admin-session-test-secret';
  t.after(() => { if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret; if (oldExpiry === undefined) delete process.env.JWT_EXPIRE; else process.env.JWT_EXPIRE = oldExpiry; });
  t.mock.method(Admin, 'findOne', () => ({ select: async () => ({ _id: 'admin1', isActive: true, adminRole: 'superadmin', password: 'hash', sessionVersion: 2 }) }));
  t.mock.method(bcrypt, 'compare', async () => true);
  for (const [expiry, minimum] of [['15m', 86400], ['1d', 86400], ['10d', 864000]]) {
    process.env.JWT_EXPIRE = expiry;
    const res = response();
    await adminLogin({ body: { phone: '9876543210', password: 'test' } }, res);
    assert.equal(res.statusCode, 200);
    const token = jwt.verify(res.body.data.token, process.env.JWT_SECRET);
    assert.equal(token.exp - token.iat, minimum);
    assert.equal(token.sv, 2);
  }
});

test('temporary database errors do not claim that an admin token expired', async (t) => {
  const oldSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'admin-session-test-secret';
  t.after(() => { if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret; });
  const token = jwt.sign({ id: 'admin1', type: 'admin', sv: 0 }, process.env.JWT_SECRET, { expiresIn: '1d' });
  t.mock.method(Admin, 'findById', () => ({ select: async () => { throw new Error('database unavailable'); } }));
  const res = response();
  await verifyAdmin({ headers: { authorization: `Bearer ${token}` } }, res, () => assert.fail('must not authenticate when database is unavailable'));
  assert.equal(res.statusCode, 503);
  assert.match(res.body.message, /try again/i);
  const shared = response();
  await verifyAny({ headers: { authorization: `Bearer ${token}` } }, shared, () => assert.fail('database unavailable'));
  assert.equal(shared.statusCode, 503);
  const invalid = response();
  await verifyAdmin({ headers: { authorization: 'Bearer invalid' } }, invalid, () => assert.fail('invalid token'));
  assert.equal(invalid.statusCode, 401);
});

test('revoked or missing admin sessions remain unauthorized', async (t) => {
  const oldSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'admin-session-test-secret';
  t.after(() => { if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret; });
  const token = jwt.sign({ id: 'admin1', type: 'admin', sv: 0 }, process.env.JWT_SECRET, { expiresIn: '1d' });
  t.mock.method(Admin, 'findById', () => ({ select: async () => ({ isActive: true, sessionVersion: 1 }) }));
  const res = response();
  await verifyAdmin({ headers: { authorization: `Bearer ${token}` } }, res, () => assert.fail('revoked token'));
  assert.equal(res.statusCode, 401);
  const missing = response();
  await verifyAdmin({ headers: {} }, missing, () => assert.fail('missing token'));
  assert.equal(missing.statusCode, 401);
});
