const test = require('node:test');
const assert = require('node:assert/strict');
const provider = require('../utils/phonePeClient');
const WebhookEvent = require('../models/WebhookEvent');
const Booking = require('../models/Booking');
const Transaction = require('../models/Transaction');
const { buildDriverEarningDays } = require('../utils/driverEarnings');
const response = () => ({ status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } });
const load = (t, callback) => {
  t.mock.method(provider, 'verifyPhonePeCallback', () => callback);
  const path = require.resolve('../controllers/phonePeWebhookController');
  delete require.cache[path]; t.after(() => delete require.cache[path]);
  return require(path).paymentWebhook;
};

for (const pending of [false, true]) test(`authenticated V2 payment callback dispatches canonical reconciliation${pending ? ' and acknowledges pending state' : ''}`, async (t) => {
  const saved = [], orders = [];
  t.mock.method(WebhookEvent, 'create', async () => ({ _id: 'event', async save() { saved.push(this.status); } }));
  t.mock.method(require('../ridePlans/services/purchases'), 'settleVerifiedOrder', async (id) => {
    orders.push(id);
    if (pending) throw Object.assign(new Error('Pending'), { code: 'PAYMENT_PENDING' });
    return {};
  });
  t.mock.method(Booking, 'findOne', () => assert.fail('V2 must not run legacy booking fulfilment'));
  const run = load(t, { valid: true, type: 'PG_ORDER_COMPLETED', payload: { merchantOrderId: 'QSRP_TEST' } });
  const res = response(); await run({ headers: { authorization: 'verified-by-existing-adapter' }, body: { event: 'test' } }, res);
  assert.equal(res.code, 200, JSON.stringify(res.body)); assert.deepEqual(orders, ['QSRP_TEST']);
  assert.deepEqual(saved, ['PROCESSED']);
});

test('unsigned callback cannot reach canonical payments or webhook persistence', async (t) => {
  t.mock.method(WebhookEvent, 'create', async () => assert.fail('must authenticate before persisting'));
  t.mock.method(require('../ridePlans/services/purchases'), 'settleVerifiedOrder', async () => assert.fail('must not fulfil'));
  const run = load(t, { valid: false });
  const res = response(); await run({ headers: {}, body: { merchantOrderId: 'QSRP_FORGED' } }, res);
  assert.equal(res.code, 400);
});

test('canonical refund callback reconciles its original operation rather than legacy Booking refund', async (t) => {
  const M = require('../ridePlans/models'), ids = [];
  t.mock.method(WebhookEvent, 'create', async () => ({ async save() {} }));
  t.mock.method(M.RefundOperation, 'findOne', async () => ({ _id: 'refund-operation' }));
  t.mock.method(require('../ridePlans/services/refunds'), 'reconcileRefund', async (id) => ids.push(id));
  const run = load(t, { valid: true, type: 'PG_REFUND_COMPLETED', payload: { merchantRefundId: 'QSRF_TEST' } });
  const res = response(); await run({ headers: {}, body: { event: 'refund' } }, res);
  assert.equal(res.code, 200); assert.deepEqual(ids, ['refund-operation']);
});

test('legacy refund endpoint cannot bypass canonical reservation cancellation policy', async (t) => {
  t.mock.method(Booking, 'findById', async () => ({ _id: 'projection', entitlementVersion: 2 }));
  t.mock.method(Transaction, 'findOne', () => assert.fail('must not issue an unrelated legacy refund'));
  await assert.rejects(require('../utils/refundService').requestBookingRefund({ bookingId: 'projection' }), { code: 'VERSIONED_REFUND_REQUIRED' });
});

test('V2 cash, pack, Flexi and compensation projections are not payable driver revenue', () => {
  for (const fundingType of ['CASH', 'ENTITLEMENT', 'FLEXI', 'COMPENSATION']) {
    assert.deepEqual(buildDriverEarningDays({ driverId: 'driver', bookings: [{ _id: fundingType,
      entitlementVersion: 2, fundingType, amountPaid: 3000, scheduleId: { _id: 'schedule', driverId: 'driver' },
      journeyInstanceId: { _id: 'journey', driverId: 'driver' }, createdAt: new Date() }] }), []);
  }
});
