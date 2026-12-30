const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { refundFixture } = require('./helpers/refundFixture');

test('admin refund uses the clicked payment even when a newer payment exists for the booking', async (t) => {
  const f = refundFixture(t);
  f.booking.amountPaid = 200;
  f.transactions.push({ ...f.transactions[0], _id: 'newer', phonePeMerchantTransactionId: 'ORDER-LATEST', createdAt: new Date() });
  const result = await f.request();
  assert.equal(f.requests[0].originalTransactionId, 'ORDER-SELECTED');
  assert.equal(f.requests[0].amountPaise, 10000);
  assert.equal(result.refund.transactionId, 'selected');
  assert.equal(f.reservationWrites, 1);
});

test('already-cancelled paid tickets can be refunded from Payments', async (t) => {
  const f = refundFixture(t);
  f.booking.bookingStatus = 'Cancelled';
  f.booking.seatNumbers[0].status = 'Cancelled';
  const result = await f.request({ seatNumbers: [] });
  assert.equal(result.refund.amount, 100);
  assert.equal(f.requests.length, 1);
  assert.equal(f.booking.tripCancelRefundPending, false);
});

test('gateway confirmation updates refund, original transaction, and ticket payment status', async (t) => {
  const f = refundFixture(t);
  f.initiate = async () => ({ state: 'COMPLETED', amount: 10000, providerTransactionId: 'BANK-REFUND' });
  const result = await f.request();
  assert.equal(result.refund.status, 'PROCESSED');
  assert.equal(f.transactions[0].status, 'refunded');
  assert.equal(f.transactions[0].refundAmount, 100);
  assert.equal(f.booking.paymentStatus, 'Refunded');
  assert.equal(result.refund.phonePeRefundProviderTransactionId, 'BANK-REFUND');
});

test('pending requests do not claim that the payment was refunded', async (t) => {
  const f = refundFixture(t);
  const result = await f.request();
  assert.equal(result.refund.status, 'PENDING');
  assert.equal(f.transactions[0].status, 'success');
  assert.equal(f.booking.paymentStatus, 'Completed');
});

test('repeated confirmation checks the pending refund without initiating a duplicate', async (t) => {
  const f = refundFixture(t);
  await f.request();
  f.status = async () => ({ state: 'COMPLETED', amount: 10000 });
  const result = await f.request();
  assert.equal(f.requests.length, 1);
  assert.equal(f.statusRequests.length, 1);
  assert.equal(f.refunds.length, 1);
  assert.equal(result.refund.status, 'PROCESSED');
});

test('transport timeouts retain the same refund ID on retry', async (t) => {
  const f = refundFixture(t);
  f.initiate = async () => { throw new Error('Gateway timed out'); };
  await f.request();
  assert.equal(f.refunds[0].lastError, 'Gateway timed out');
  f.status = async () => { throw new Error('Status unavailable'); };
  f.initiate = async () => ({ state: 'PENDING', amount: 10000 });
  await f.request();
  assert.equal(f.requests.length, 2);
  assert.equal(f.requests[0].refundTransactionId, f.requests[1].refundTransactionId);
  assert.equal(f.refunds[0].processingToken, null);
});

test('a pending fifth attempt still completes through reconciliation without a new debit', async (t) => {
  const f = refundFixture(t);
  const refund = f.addRefund({ status: 'PENDING', attempts: 5 });
  f.status = async () => ({ state: 'COMPLETED', amount: 10000 });
  await f.service.reconcileRefund(refund);
  assert.equal(refund.status, 'PROCESSED');
  assert.equal(f.requests.length, 0);
});

test('an exhausted timeout can recover a gateway completion through status-only reconciliation', async (t) => {
  const f = refundFixture(t);
  const refund = f.addRefund({ status: 'FAILED', attempts: 5, lastError: 'Timeout' });
  f.status = async () => ({ state: 'COMPLETED', amount: 10000 });
  await f.service.reconcileRefund(refund);
  assert.equal(refund.status, 'PROCESSED');
  assert.equal(f.requests.length, 0);
});

test('only a confirmed gateway failure rotates the merchant refund ID on manual retry', async (t) => {
  const f = refundFixture(t);
  const refund = f.addRefund({ status: 'FAILED', attempts: 5, phonePeStatus: 'FAILED' });
  f.status = async () => ({ state: 'FAILED', amount: 10000 });
  await f.request();
  assert.equal(f.requests.length, 1);
  assert.notEqual(f.requests[0].refundTransactionId, 'REFUND-EXISTING');
  assert.deepEqual(refund.phonePeAttemptIds, ['REFUND-EXISTING']);
});

test('confirmed failures beyond the automatic limit do not initiate new refund requests', async (t) => {
  const f = refundFixture(t);
  const refund = f.addRefund({ status: 'FAILED', attempts: 5 });
  f.status = async () => ({ state: 'FAILED', amount: 10000, message: 'Refund declined' });
  await f.service.reconcileRefund(refund);
  assert.equal(f.requests.length, 0);
  assert.equal(refund.status, 'FAILED');
  assert.equal(refund.lastError, 'Refund declined');
});

test('concurrent confirmations submit one gateway request', async (t) => {
  const f = refundFixture(t);
  await Promise.all([f.request(), f.request()]);
  assert.equal(f.requests.length, 1);
  assert.equal(f.refunds.length, 1);
});

test('completed refunds are idempotent on repeated confirmation', async (t) => {
  const f = refundFixture(t);
  f.initiate = async () => ({ state: 'COMPLETED', amount: 10000 });
  await f.request();
  await f.request();
  assert.equal(f.requests.length, 1);
  assert.equal(f.transactions[0].refundAmount, 100);
});

test('old booking/seat operation keys reuse the existing pending refund', async (t) => {
  const f = refundFixture(t);
  const operationKey = crypto.createHash('sha256').update('booking|1').digest('hex');
  f.addRefund({ operationKey, status: 'PENDING', attempts: 1 });
  await f.request();
  assert.equal(f.refunds.length, 1);
  assert.equal(f.requests.length, 0);
});

test('the refund cannot exceed the transaction amount after a partial refund', async (t) => {
  const f = refundFixture(t);
  f.transactions[0].status = 'partial_refund';
  f.transactions[0].refundAmount = 40;
  f.addRefund({ operationKey: 'old-partial', status: 'PROCESSED', amount: 40 });
  f.initiate = async () => ({ state: 'COMPLETED', amount: 6000 });
  const result = await f.request();
  assert.equal(result.refund.amount, 60);
  assert.equal(f.transactions[0].refundAmount, 100);
});

test('a historical refund of all seats can still refund the genuinely remaining balance', async (t) => {
  const f = refundFixture(t);
  const operationKey = crypto.createHash('sha256').update('booking|1').digest('hex');
  f.addRefund({ operationKey, status: 'PROCESSED', amount: 40 });
  f.transactions[0].refundAmount = 40;
  f.initiate = async () => ({ state: 'COMPLETED', amount: 6000 });
  const result = await f.request();
  assert.equal(result.refund.amount, 60);
  await f.request();
  assert.equal(f.requests.length, 1);
});

test('a transaction belonging to another booking is rejected without sending money', async (t) => {
  const f = refundFixture(t);
  f.transactions[0].bookingId = 'other-booking';
  await assert.rejects(f.request(), /original transaction for this booking/);
  assert.equal(f.requests.length, 0);
});

test('missing selected merchant order cannot fall back to an unrelated booking payment', async (t) => {
  const f = refundFixture(t);
  delete f.transactions[0].phonePeMerchantTransactionId;
  await assert.rejects(f.request(), /Original PhonePe merchant order ID is missing/);
  assert.equal(f.requests.length, 0);
});

test('a delayed completion for a previous refund ID is reconciled without another initiation', async (t) => {
  const f = refundFixture(t);
  const refund = f.addRefund({ status: 'REQUESTED', attempts: 2, phonePeAttemptIds: ['OLD-ID'] });
  f.status = async () => ({ state: 'COMPLETED', amount: 10000 });
  await f.service.reconcileRefund(refund, { refundTransactionId: 'OLD-ID' });
  assert.equal(f.statusRequests[0], 'OLD-ID');
  assert.equal(refund.status, 'PROCESSED');
  assert.equal(f.requests.length, 0);
});

test('a delayed failed callback never downgrades an already-completed refund', async (t) => {
  const f = refundFixture(t);
  const refund = f.addRefund({ status: 'PROCESSED', attempts: 2, phonePeAttemptIds: ['OLD-ID'] });
  f.status = async () => ({ state: 'FAILED', amount: 10000 });
  await f.service.reconcileRefund(refund, { refundTransactionId: 'OLD-ID' });
  assert.equal(refund.status, 'PROCESSED');
  assert.equal(f.requests.length, 0);
});

test('an amount mismatch from the gateway is never recorded as completed', async (t) => {
  const f = refundFixture(t);
  f.initiate = async () => ({ state: 'COMPLETED', amount: 999 });
  const result = await f.request();
  assert.notEqual(result.refund.status, 'PROCESSED');
  assert.match(result.refund.lastError, /does not match/);
  assert.equal(f.transactions[0].status, 'success');
});

test('legacy transactions marked refunded cannot be paid out again without a refund ledger', async (t) => {
  const f = refundFixture(t);
  f.transactions[0].status = 'refunded';
  await assert.rejects(f.request(), /No refundable amount remains/);
  assert.equal(f.requests.length, 0);
});

test('invalid zero original payment never falls back to the booking fare', async (t) => {
  const f = refundFixture(t);
  f.transactions[0].amount = 0;
  await assert.rejects(f.request(), /Original payment amount is invalid/);
  assert.equal(f.requests.length, 0);
});

test('failed refunds cannot consume money already committed to another pending refund', async (t) => {
  const f = refundFixture(t);
  f.addRefund({ status: 'FAILED', amount: 100 });
  f.addRefund({ operationKey: 'other-pending', status: 'PENDING', amount: 50, attempts: 1 });
  f.status = async () => ({ state: 'PENDING', amount: 5000 });
  const result = await f.request();
  assert.equal(result.refund.amount, 50);
  assert.equal(f.requests.length, 0);
});

test('a failed retry that exceeds the unrefunded balance is blocked', async (t) => {
  const f = refundFixture(t);
  f.transactions[0].refundAmount = 40;
  f.addRefund({ status: 'FAILED', amount: 100 });
  await assert.rejects(f.request(), /exceeds the remaining original payment/);
  assert.equal(f.requests.length, 0);
});

test('passenger partial seat cancellation retains proportional refund behaviour', async (t) => {
  const f = refundFixture(t);
  f.booking.seatNumbers.push({ seatNumber: '2', status: 'Booked' });
  const result = await f.request({ transactionId: null, source: 'PASSENGER', seatNumbers: ['1'], allowAlreadyCancelled: false });
  assert.equal(result.refund.amount, 50);
  assert.equal(f.booking.seatNumbers[1].status, 'Booked');
});

test('a timed-out retry clears the old terminal failure so background reconciliation can recover it', async (t) => {
  const f = refundFixture(t);
  const refund = f.addRefund({ status: 'FAILED', attempts: 5, phonePeStatus: 'FAILED' });
  f.status = async () => ({ state: 'FAILED', amount: 10000 });
  f.initiate = async () => { throw new Error('New request timed out'); };
  await f.request();
  assert.equal(refund.phonePeStatus, null);
  f.status = async () => ({ state: 'COMPLETED', amount: 10000 });
  await f.service.reconcileRefund(refund);
  assert.equal(refund.status, 'PROCESSED');
  assert.equal(f.requests.length, 1);
});

test('a processed partial refund cannot mark another pending refund as completed', async (t) => {
  const f = refundFixture(t);
  f.booking.seatNumbers.push({ seatNumber: '2', status: 'Cancelled' });
  f.addRefund({ operationKey: 'pending-other-seat', status: 'PENDING', amount: 50, cancelledSeats: ['2'], attempts: 1 });
  f.initiate = async () => ({ state: 'COMPLETED', amount: 5000 });
  await f.request({ transactionId: null, source: 'PASSENGER', seatNumbers: ['1'], allowAlreadyCancelled: false });
  assert.equal(f.transactions[0].status, 'partial_refund');
  assert.equal(f.transactions[0].refundAmount, 50);
  assert.equal(f.booking.paymentStatus, 'Completed');
});

test('separate paid transactions on the same booking each retain their own original payment destination', async (t) => {
  const f = refundFixture(t);
  f.transactions.push({ ...f.transactions[0], _id: 'second', phonePeMerchantTransactionId: 'ORDER-SECOND' });
  await f.request();
  await f.request({ transactionId: 'second' });
  assert.deepEqual(f.requests.map((request) => request.originalTransactionId), ['ORDER-SELECTED', 'ORDER-SECOND']);
  assert.equal(f.refunds.length, 2);
});

test('wallet payments retain an idempotent wallet refund without sending money through PhonePe', async (t) => {
  const f = refundFixture(t);
  f.transactions.length = 0;
  f.booking.paymentMethod = 'WALLET';
  delete f.booking.phonePeMerchantTransactionId;
  const passenger = { walletBalance: 250, async save() {} };
  t.mock.method(require('../models/Passenger'), 'findById', () => ({ select: async () => passenger }));
  t.mock.method(require('../models/WalletTransaction'), 'findOne', async () => null);
  let credits = 0;
  t.mock.method(require('../models/WalletTransaction'), 'create', async () => { credits += 1; });
  const result = await f.request({ transactionId: null });
  await f.request({ transactionId: null });
  assert.equal(result.refund.provider, 'WALLET');
  assert.equal(result.refund.status, 'PROCESSED');
  assert.equal(passenger.walletBalance, 350);
  assert.equal(credits, 1);
  assert.equal(f.requests.length, 0);
});

test('a legacy refund linked by original order is attached to the selected transaction before completion', async (t) => {
  const f = refundFixture(t);
  const refund = f.addRefund({ transactionId: null, status: 'PENDING', attempts: 1 });
  f.status = async () => ({ state: 'COMPLETED', amount: 10000 });
  await f.request();
  assert.equal(refund.transactionId, 'selected');
  assert.equal(f.transactions[0].status, 'refunded');
  assert.equal(f.requests.length, 0);
});
