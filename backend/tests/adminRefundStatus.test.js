const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTransactionRefundSummary } = require('../utils/adminRefundSummary');
const { refundFixture } = require('./helpers/refundFixture');
const Refund = require('../models/Refund');

const transaction = { amount: 100, refundAmount: 0, status: 'success' };

test('admin summary distinguishes an initiated refund from a completed refund', () => {
  const summary = buildTransactionRefundSummary(transaction, [{ status: 'PENDING', amount: 100 }]);
  assert.equal(summary.refundStatus, 'PENDING');
  assert.equal(summary.refundedAmount, 0);
  assert.equal(summary.refundableAmount, 0);
});

test('failed refunds show their actual reason and remaining retry amount', () => {
  const summary = buildTransactionRefundSummary(transaction, [{ status: 'FAILED', amount: 100, lastError: 'Original order not found' }]);
  assert.equal(summary.refundStatus, 'FAILED');
  assert.equal(summary.refund.lastError, 'Original order not found');
  assert.equal(summary.refundActionAmount, 100);
});

test('partial completion exposes only the remaining original payment', () => {
  const summary = buildTransactionRefundSummary(transaction, [{ status: 'PROCESSED', amount: 40 }]);
  assert.equal(summary.refundedAmount, 40);
  assert.equal(summary.refundableAmount, 60);
});

test('a later failed attempt does not hide a fully completed original payment', () => {
  const summary = buildTransactionRefundSummary(transaction, [{ status: 'FAILED', amount: 100 }, { status: 'PROCESSED', amount: 100 }]);
  assert.equal(summary.refundStatus, 'PROCESSED');
  assert.equal(summary.refundableAmount, 0);
});

test('deferred trip cancellation is visible before the gateway refund starts', () => {
  const summary = buildTransactionRefundSummary({ ...transaction, bookingId: { tripCancelRefundPending: true, tripCancelRefundDueAt: '2026-10-15T10:00:00Z' } }, []);
  assert.equal(summary.refundDeferred, true);
  assert.equal(summary.refundDueAt, '2026-10-15T10:00:00Z');
  assert.equal(summary.refundableAmount, 100);
});

const loadAdmin = (t) => {
  const path = require.resolve('../controllers/adminController');
  delete require.cache[path];
  t.after(() => { delete require.cache[path]; });
  return require(path);
};
const response = () => ({ status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } });

test('admin refund forwards the selected transaction and returns a failed outcome honestly', async (t) => {
  const f = refundFixture(t);
  let request;
  t.mock.method(f.service, 'requestBookingRefund', async (options) => {
    request = options;
    return { refund: { status: 'FAILED', lastError: 'Gateway rejected original order' }, refundAmount: 100 };
  });
  t.mock.method(f.service, 'notifyRefundStarted', async () => {});
  t.mock.method(f.service, 'notifyRefundOutcome', async () => {});
  const res = response();
  await loadAdmin(t).processRefund({ params: { id: 'selected' }, user: { _id: 'admin' } }, res);
  assert.equal(request.transactionId, 'selected');
  assert.equal(res.body.success, false);
  assert.equal(res.body.data.refundStatus, 'FAILED');
  assert.match(res.body.message, /Gateway rejected original order/);
});

test('admin errors preserve the actionable original payment failure reason', async (t) => {
  const f = refundFixture(t);
  t.mock.method(f.service, 'requestBookingRefund', async () => { throw new Error('Original merchant order is missing'); });
  const res = response();
  await loadAdmin(t).processRefund({ params: { id: 'selected' }, user: { _id: 'admin' } }, res);
  assert.equal(res.body.success, false);
  assert.equal(res.body.message, 'Original merchant order is missing');
});

test('reconciliation includes pending fifth attempts and uncertain exhausted failures', async (t) => {
  let filter;
  t.mock.method(Refund, 'find', (value) => {
    filter = value;
    return { sort: () => ({ limit: async () => [] }) };
  });
  await require('../utils/paymentOperations').reconcileOpenRefunds();
  assert.ok(filter.$or.some((clause) => clause.status === 'PENDING' && !clause.attempts));
  assert.ok(filter.$or.some((clause) => clause.status === 'FAILED' && clause.phonePeStatus?.$nin));
  assert.ok(filter.$or.some((clause) => clause.attempts?.$lt === 5));
});

test('frontend refund feedback never shows success for failed or pending refunds', async () => {
  const { getRefundFeedback, canRefundTransaction, getRefundDisplay } = await import('../../frontend/src/pages/admin/payments/paymentConstants.js');
  assert.equal(getRefundFeedback({ success: true, data: { refundStatus: 'FAILED' } }).type, 'error');
  assert.equal(getRefundFeedback({ success: true, data: { refundStatus: 'PENDING' } }).type, 'processing');
  assert.equal(getRefundFeedback({ success: true, data: { refundStatus: 'PROCESSED' } }).type, 'success');
  assert.equal(canRefundTransaction({ status: 'success', refundStatus: 'PENDING', amount: 100 }), false);
  assert.equal(canRefundTransaction({ status: 'partial_refund', refundStatus: 'FAILED', refundableAmount: 60 }), true);
  assert.equal(getRefundDisplay({ refundStatus: 'PROCESSED', refundableAmount: 60 }).label, 'Partially refunded');
});
