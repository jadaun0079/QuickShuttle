import test from 'node:test';
import assert from 'node:assert/strict';
import { initialProduct, productPayload } from '../src/pages/admin/ridePlans/productFormAdapters.js';
import { fromLocalDateTime, percentToBps, preservedDateTime, toLocalDateTime } from '../src/pages/admin/ridePlans/ridePlanFormAdapters.js';
import { verifyStopPairs } from '../src/pages/admin/ridePlans/coverageValidation.js';

const original = { _id: 'version-a', code: 'PACK_A', name: 'Plan A', productFamily: 'RIDE_PACK', entitlementKind: 'FLEXIBLE_PACK', creditCap: 10, validityDays: 30, scope: { type: 'ROUTE_SET', routeIds: ['route-a'], customRestriction: { retained: true } }, rules: { bookingHorizonDays: 5, customSetting: { retained: true } }, policyIds: ['policy-a'], marketing: { customBadge: 'Retained' }, localizations: { hi: { name: 'Saved copy' } }, saleFrom: '2026-11-03T04:12:34.123Z' };
test('product editing preserves unknown scope/rules metadata and exact dates', () => {
  const payload = productPayload({ ...initialProduct(original), reason: 'Explicit draft revision' });
  assert.deepEqual(payload.rules.customSetting, original.rules.customSetting);
  assert.deepEqual(payload.scope, original.scope);
  assert.deepEqual(payload.policyIds, original.policyIds);
  assert.deepEqual(payload.marketing, original.marketing);
  assert.deepEqual(payload.localizations, original.localizations);
  assert.equal(payload.saleFrom, original.saleFrom);
  assert.equal(payload.creditCap, 10);
});
test('Flexi payload derives compatible kind and coherent 5/20-date leg counts on explicit save', () => {
  const saved = { ...original, productFamily: 'FLEXI', entitlementKind: 'FLEXIBLE_PACK', operatingDateCount: 20, journeyMode: 'ROUND_TRIP' };
  const draft = initialProduct(saved);
  assert.equal(draft.entitlementKind, 'FLEXIBLE_PACK');
  const payload = productPayload({ ...draft, reason: 'Reviewed scheduled plan' });
  assert.equal(payload.entitlementKind, 'SCHEDULED_FLEXI');
  assert.equal(payload.creditCap, 40);
  assert.equal(productPayload({ ...draft, operatingDateCount: 5, journeyMode: 'ONE_WAY', reason: 'Weekly one way' }).creditCap, 5);
  assert.equal(productPayload({ ...draft, operatingDateCount: 22, journeyMode: 'ROUND_TRIP', reason: 'Monthly 22 dates' }).creditCap, 44);
  assert.throws(() => productPayload({ ...draft, operatingDateCount: '', reason: 'Missing dates' }), { field: 'operatingDateCount' });
});
test('draft save allows publication-only omissions but validates required business fields', () => {
  const draft = { ...initialProduct(), name: 'New Pack', code: 'NEW_PACK', creditCap: 5, reason: 'Initial pack draft' };
  assert.deepEqual(productPayload(draft).policyIds, []);
  for (const [key, value] of [['creditCap', 0], ['validityDays', -1], ['name', '   '], ['reason', 'a']]) {
    assert.throws(() => productPayload({ ...draft, [key]: value }), { field: key });
  }
});
test('tax percentage converts exactly to basis points with explicit bounds/precision', () => {
  for (const [input, expected] of [['0', 0], ['5', 500], ['18', 1800], ['0.29', 29], ['12.75', 1275], ['100', 10000]]) assert.equal(percentToBps(input), expected);
  for (const input of ['', '-1', '100.01', '5.555', '1e1', 'NaN']) assert.throws(() => percentToBps(input));
});
test('date/time controls use IST independently of host timezone and preserve unchanged precision', () => {
  assert.equal(toLocalDateTime('2026-11-03T20:15:00Z'), '2026-11-04T01:45:00');
  assert.equal(fromLocalDateTime('2026-11-04T01:45'), '2026-11-03T20:15:00.000Z');
  const original = '2026-11-03T20:15:42.789Z';
  assert.equal(preservedDateTime(toLocalDateTime(original), original), original);
  assert.throws(() => fromLocalDateTime('2026-02-30T10:00'));
  assert.throws(() => fromLocalDateTime('not-a-date'));
});
test('stop-pair validation checks complete canonical route order beyond paginated option lists', async () => {
  const stops = Array.from({ length: 40 }, (_, index) => ({ value: `stop-${index}`, label: `Stop ${index}`, index }));
  let request;
  const lookup = async (query) => { request = query; return { data: { items: [], selected: [{ value: 'route-a', stops }] } }; };
  const scope = { type: 'STOP_PAIR', stopPairs: [{ routeId: 'route-a', pickupStopKey: 'stop-25', dropStopKey: 'stop-35' }] };
  await verifyStopPairs(scope, lookup);
  assert.equal(request.ids, 'route-a'); assert.equal(request.limit, 1);
  await assert.rejects(verifyStopPairs({ ...scope, stopPairs: [{ ...scope.stopPairs[0], dropStopKey: 'stop-5' }] }, lookup), /follow pickup/);
  await assert.rejects(verifyStopPairs({ ...scope, stopPairs: [{ ...scope.stopPairs[0], dropStopKey: 'missing-stop' }] }, lookup), /unavailable/);
  await assert.rejects(verifyStopPairs({ type: 'STOP_PAIR', stopPairs: [] }, lookup), /Choose/);
});
