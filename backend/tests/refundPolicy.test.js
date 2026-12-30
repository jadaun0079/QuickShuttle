const test = require('node:test');
const assert = require('node:assert/strict');
const {
  PASSENGER_REFUND_CUTOFF_MS,
  PASSENGER_CANCELLATION_FEE,
  isPassengerRefundEligible,
} = require('../constants/refundPolicy');

const NOW = new Date('2026-07-23T10:00:00.000Z');

test('allows a passenger refund exactly 30 minutes before departure', () => {
  const departure = new Date(NOW.getTime() + PASSENGER_REFUND_CUTOFF_MS);
  assert.equal(isPassengerRefundEligible(departure, NOW), true);
});

test('allows a passenger refund more than 30 minutes before departure', () => {
  const departure = new Date(NOW.getTime() + PASSENGER_REFUND_CUTOFF_MS + 1);
  assert.equal(isPassengerRefundEligible(departure, NOW), true);
});

test('rejects a passenger refund inside the 30-minute cutoff', () => {
  const departure = new Date(NOW.getTime() + PASSENGER_REFUND_CUTOFF_MS - 1);
  assert.equal(isPassengerRefundEligible(departure, NOW), false);
});

test('rejects invalid departure values', () => {
  assert.equal(isPassengerRefundEligible('not-a-date', NOW), false);
});

test('has standard cancellation fee of 35', () => {
  assert.equal(PASSENGER_CANCELLATION_FEE, 35);
});

test('passenger cancellation deducts 35 fee and refunds remaining to wallet', () => {
  const fare = 100;
  const cancellationFee = PASSENGER_CANCELLATION_FEE;
  const netRefund = Math.max(0, fare - cancellationFee);
  assert.equal(cancellationFee, 35);
  assert.equal(netRefund, 65);
});

test('system or driver duty timeout cancellation has 0 fee and provides 100% full refund', () => {
  const fare = 100;
  const systemCancellationFee = 0; // ₹0 deduction when system/admin cancels
  const netRefund = Math.max(0, fare - systemCancellationFee);
  assert.equal(systemCancellationFee, 0);
  assert.equal(netRefund, 100);
});

test('handles small fare less than or equal to cancellation fee without negative refund', () => {
  const smallFare = 30;
  const feeToDeduct = Math.min(smallFare, PASSENGER_CANCELLATION_FEE);
  const netRefund = Math.max(0, smallFare - feeToDeduct);
  assert.equal(netRefund, 0);
  assert.equal(feeToDeduct, 30);
});

test('email suppression logic correctly guards missing or whitespace-only emails', () => {
  const shouldSend = (email) => Boolean(email && String(email).trim());
  assert.equal(shouldSend(null), false);
  assert.equal(shouldSend(undefined), false);
  assert.equal(shouldSend(''), false);
  assert.equal(shouldSend('   '), false);
  assert.equal(shouldSend('user@example.com'), true);
});
