const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { normalizeBookingContact } = require('../utils/bookingContact');
const { verifyPassenger } = require('../middlewares/authMiddleware');
const Booking = require('../models/Booking');
const response = () => ({ status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } });

test('older clients may omit contactDetails without changing their booking flow', () => {
  assert.equal(normalizeBookingContact(undefined), undefined);
  assert.equal(normalizeBookingContact({ email: '', phone: '' }), undefined);
});

test('booking contacts normalize formatting and discard identity or pricing fields', () => {
  assert.deepEqual(normalizeBookingContact({ email: ' guest@example.test ', phone: '+91 98765 43210',
    customerId: 'other-passenger', totalAmount: 1, role: 'admin' }), { email: 'guest@example.test', phone: '9876543210' });
});

test('malformed or oversized booking contact input is rejected', () => {
  for (const contact of [[], 'email', { email: { $ne: '' } }, { phone: 9876543210 }, { email: 'a\r\nb@example.test' },
    { email: `${'a'.repeat(255)}@example.test` }, { phone: '123' }, { phone: '9876543210<script>' }]) {
    assert.throws(() => normalizeBookingContact(contact));
  }
});

test('a guest request cannot create bookings by supplying another passenger ID in its body', async () => {
  let allowed = false;
  const res = response();
  await verifyPassenger({ headers: {}, body: { customerId: 'passenger', totalAmount: 1 } }, res, () => { allowed = true; });
  assert.equal(res.code, 401);
  assert.equal(allowed, false);
});

test('forged, expired and wrong-role tokens cannot authorize guest checkout', async (t) => {
  const previous = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'checkout-test-secret';
  t.after(() => { if (previous == null) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previous; });
  const tokens = [jwt.sign({ id: 'passenger', type: 'passenger' }, 'wrong-secret'),
    jwt.sign({ id: 'passenger', type: 'passenger' }, process.env.JWT_SECRET, { expiresIn: -1 }),
    jwt.sign({ id: 'driver', type: 'driver' }, process.env.JWT_SECRET)];
  for (const token of tokens) {
    const res = response(); let allowed = false;
    await verifyPassenger({ headers: { authorization: `Bearer ${token}` } }, res, () => { allowed = true; });
    assert.ok([401, 403].includes(res.code));
    assert.equal(allowed, false);
  }
});

test('a signed-in passenger cannot create an order for another passenger booking', async (t) => {
  t.mock.method(Booking, 'findById', () => ({ populate: async () => ({ _id: 'booking-a', customerId: { _id: 'account-a' } }) }));
  const { createOrder } = require('../controllers/paymentOrderController');
  const res = response();
  await createOrder({ user: { _id: 'account-b' }, userType: 'passenger', body: { bookingId: 'booking-a', userId: 'account-b', amount: 100 } }, res);
  assert.equal(res.code, 403);
  assert.match(res.body.message, /does not belong/);
});
