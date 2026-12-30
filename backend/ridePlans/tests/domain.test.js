const test = require('node:test');
const assert = require('node:assert/strict');
const { allocate, taxInclusive, taxBreakdown, paise } = require('../money');
const { cancellation, validity, conservation, exhausted, scopeEligible, validateEntitlementLeg } = require('../rules');
const { capabilities } = require('../config');
test('integer allocation conserves every paise with deterministic unequal leg weights', () => {
  assert.deepEqual(allocate(25001, [150, 100]), [15001, 10000]);
  assert.deepEqual(allocate(1, [1, 1, 1]), [1, 0, 0]);
  for (let total = 0; total < 1000; total += 7) assert.equal(allocate(total, [11, 17, 23]).reduce((a, b) => a + b), total);
  assert.throws(() => paise(1.25), { code: 'INVALID_AMOUNT' });
});
test('fee GST is inclusive and capped without applying fare GST defaults', () => {
  assert.deepEqual(taxInclusive(5900, 1800), { grossPaise: 5900, basePaise: 5000, taxPaise: 900, rateBps: 1800 });
  assert.equal(taxInclusive(4000, 1800).basePaise + taxInclusive(4000, 1800).taxPaise, 4000);
  assert.throws(() => taxBreakdown(20000, {}), { code: 'TAX_NOT_CONFIGURED' });
});
test('exact pickup T minus 30 boundary and permanent reschedule refund lock', () => {
  const r = { fundingType: 'CASH', amountPaise: 20000, supplementPaise: 0, leg: { pickupAt: '2027-01-01T10:00:00Z' } };
  assert.equal(cancellation(r, new Date('2027-01-01T09:30:00Z')).refundablePaise, 14100);
  assert.equal(cancellation(r, new Date('2027-01-01T09:30:00.001Z')).refundablePaise, 0);
  assert.equal(cancellation({ ...r, amountPaise: 4000 }, new Date('2027-01-01T09:00:00Z')).feePaise, 4000);
  assert.equal(cancellation({ ...r, passengerRefundLockedAt: new Date() }, new Date('2027-01-01T08:00:00Z')).early, false);
  assert.equal(cancellation({ ...r, passengerRefundLockedAt: new Date() }, new Date('2027-01-01T09:59:00Z'), true).refundablePaise, 20000);
});
test('pack benefit creates a fee receivable while Super Saver has no fictitious refund', () => {
  const r = { fundingType: 'ENTITLEMENT', amountPaise: 16800, leg: { pickupAt: '2027-01-01T10:00:00Z' } };
  const p = cancellation(r, new Date('2027-01-01T08:00:00Z'));
  assert.equal(p.restoreUnits, 1); assert.equal(p.feePayablePaise, 0); assert.equal(p.refundablePaise, 0);
  assert.equal(cancellation({ ...r, fundingType: 'FLEXI', sourceSnapshot: { refundable: false } }, new Date('2027-01-01T08:00:00Z')).feePaise, 0);
});
test('fixed-day V2 validity is exclusive, including month-end and leap boundaries', () => {
  const interval = validity('2026-11-03T12:00:00+05:30', 30);
  assert.equal(interval.validFrom.toISOString(), '2026-11-02T18:30:00.000Z');
  assert.equal(interval.expiresAt.toISOString(), '2026-12-02T18:30:00.000Z');
  assert.equal(validity('2028-01-31T00:00:00+05:30', 30).expiresAt.toISOString(), '2028-02-29T18:30:00.000Z');
});
test('reserved credits do not exhaust a pack and scope stays independent of first route', () => {
  const e = { status: 'ACTIVE', granted: 10, netAdjustments: 0, balances: { available: 0, held: 0, reserved: 10, used: 0, forfeited: 0, expired: 0 } };
  assert.equal(conservation(e), true); assert.equal(exhausted(e), false);
  assert.equal(scopeEligible({ type: 'ALL_ELIGIBLE' }, { routeId: 'unrelated' }), true);
  assert.equal(scopeEligible({ type: 'ROUTE_SET', routeIds: ['A'] }, { routeId: 'B' }), false);
});
test('a paid pack does not authorize rides after expiry or from a queued successor', () => {
  const e = { status: 'ACTIVE', validFrom: '2027-01-01', expiresAt: '2027-02-01', scope: { type: 'ALL_ELIGIBLE' }, rules: {} };
  assert.throws(() => validateEntitlementLeg(e, { pickupAt: '2027-02-01' }, new Date('2027-01-30')), { code: 'PACK_EXPIRED' });
  assert.throws(() => validateEntitlementLeg({ ...e, status: 'QUEUED' }, { pickupAt: '2027-01-02' }), { code: 'PACK_QUEUED' });
});
