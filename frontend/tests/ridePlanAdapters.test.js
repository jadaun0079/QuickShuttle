import test from 'node:test';
import assert from 'node:assert/strict';
import { pricePayload, rupeesForInput, money, parseObject, hasPermission, listItems, errorText } from '../src/pages/admin/ridePlans/ridePlanAdapters.js';
import { isRidePlanTransaction, canRefundTransaction } from '../src/pages/admin/payments/paymentConstants.js';

const draft = { amountRupees: '925', priority: '10', scope: '{"type":"ROUTE_SET","routeIds":["route-a"]}',
  rateBps: '0', taxConfigured: true, inclusive: true, taxCode: 'VERIFIED', effectiveFrom: '', effectiveUntil: '' };
test('admin rupee price input preserves exact API paise, tax configuration and restricted scope', () => {
  const payload = pricePayload(draft, 'version-2');
  assert.equal(payload.amountPaise, 92500);
  assert.equal(payload.tax.rateBps, 0);
  assert.equal(payload.tax.configured, true);
  assert.equal(payload.productVersionId, 'version-2');
  assert.deepEqual(payload.scope.routeIds, ['route-a']);
});
test('rupee prices convert exactly without floating-point rounding', () => {
  for (const [amountRupees, amountPaise] of [
    ['1680', 168000], ['925.50', 92550], ['0.01', 1], ['0.29', 29],
    ['1.1', 110], ['.50', 50], [' 10.20 ', 1020], ['90071992547409.91', Number.MAX_SAFE_INTEGER],
  ]) assert.equal(pricePayload({ ...draft, amountRupees }, 'id').amountPaise, amountPaise);
});
test('unverified draft tax remains unknown instead of inventing a zero rate', () => {
  const payload = pricePayload({ ...draft, taxConfigured: false, rateBps: '', taxCode: '' }, 'id');
  assert.equal(payload.tax.configured, false);
  assert.equal(Object.hasOwn(payload.tax, 'rateBps'), false);
});
test('editing and resaving existing prices retains every stored paise', () => {
  assert.equal(rupeesForInput(undefined), '');
  assert.equal(rupeesForInput(92550), '925.50');
  for (const amountPaise of [1, 29, 100, 92500, 92550, Number.MAX_SAFE_INTEGER]) {
    assert.equal(pricePayload({ ...draft, amountRupees: rupeesForInput(amountPaise) }, 'id').amountPaise, amountPaise);
  }
});
test('zero, excess decimals and invalid rupee prices cannot become unintended amounts', () => {
  for (const amountRupees of ['', '0', '0.00', '-1', '2.505', 'NaN', 'Infinity', '1e3', '1,680', '.', '90071992547409.92']) {
    assert.throws(() => pricePayload({ ...draft, amountRupees }, 'id'), /positive price in rupees/);
  }
  assert.throws(() => pricePayload({ ...draft, rateBps: '18001' }, 'id'), /basis points/);
  assert.throws(() => parseObject('[]', 'Coverage'), /object/);
  assert.throws(() => parseObject('{oops}', 'Coverage'), /valid JSON/);
});
test('catalogue and access adapters fail closed and preserve useful error references', () => {
  assert.equal(hasPermission([], 'ride_credit_adjust'), false);
  assert.equal(hasPermission(['ride_fee_waive'], 'ride_credit_adjust'), false);
  assert.equal(hasPermission(['*'], 'ride_policy_publish'), true);
  assert.deepEqual(listItems({ items: [{ _id: 'pack' }] }), [{ _id: 'pack' }]);
  assert.match(errorText({ message: 'Requote', code: 'PRICE_CHANGED', correlationId: 'safe-reference' }), /safe-reference/);
  assert.equal(money(5900), '₹59.00');
});
test('V2 financial targets cannot fall through to legacy blanket refunds', () => {
  const legacy = { status: 'success', amount: 200 };
  assert.equal(canRefundTransaction(legacy), true);
  for (const targetType of ['PRODUCT_PURCHASE', 'RIDE_RESERVATION', 'CANCELLATION_FEE']) {
    assert.equal(isRidePlanTransaction({ ...legacy, targetType }), true);
    assert.equal(canRefundTransaction({ ...legacy, targetType }), false);
  }
});
