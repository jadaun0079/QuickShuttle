const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Types } = require('mongoose');
const { RESERVATION } = require('../ridePlans/constants');

const owner = new Types.ObjectId(), other = new Types.ObjectId(), purchaseId = new Types.ObjectId();
const entitlement = (patch = {}) => ({ _id: new Types.ObjectId(), ownerId: owner, purchaseId,
  kind: 'FLEXIBLE_PACK', status: 'ACTIVE', productSnapshot: { name: '40 rides', creditCap: 40 },
  granted: 40, netAdjustments: 0, expiresAt: new Date('2030-01-01'),
  balances: { available: 30, held: 0, reserved: 0, used: 10, forfeited: 0, expired: 0 }, ...patch });
const purchase = (patch = {}) => ({ _id: purchaseId, ownerId: owner, kind: 'PRODUCT_PURCHASE',
  state: 'FULFILLED', amountPaise: 200000, capturedPaise: 200000, refundPaise: 0, ...patch });

function fixture(data = {}) {
  const calls = [];
  const models = Object.fromEntries(['Booking', 'Entitlement', 'Purchase', 'Reservation', 'RefundOperation'].map(name => [name, {
    find(filter) {
      calls.push({ name, filter });
      return { select(fields) { calls.at(-1).fields = fields; return this; }, lean: async () => data[name] || [] };
    },
    aggregate(pipeline) { calls.push({ name, pipeline }); return Promise.resolve(data[name] || []); },
  }]));
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'planBalances.js'), 'utf8'), {
    module, exports: module.exports, require(name) {
      if (name === '../models/Booking') return models.Booking;
      if (name === '../ridePlans/models') return models;
      if (name === '../ridePlans/constants') return { RESERVATION };
      throw new Error(`Unexpected dependency: ${name}`);
    },
  });
  return { ...module.exports, calls };
}
const { planBalance } = fixture();
const now = new Date('2026-11-20');
const value = (e = entitlement(), p = purchase(), r, pending) => planBalance(e, p, r, pending, now);

test('₹2,000 / 40 rides × 30 unused rides = ₹1,500 without mutating purchases or credits', () => {
  const e = entitlement(), p = purchase(), before = JSON.stringify([e, p]);
  const row = value(e, p);
  assert.equal(row.usedRides, 10); assert.equal(row.remainingRides, 30);
  assert.equal(row.remainingValuePaise, 150000); assert.equal(row.reviewRequired, false);
  assert.equal(JSON.stringify([e, p]), before);
});
test('paid discounts, reserved/held rides and fractional paise use actual captured money', () => {
  const e = entitlement({ balances: { available: 20, held: 2, reserved: 8, used: 10 } });
  const row = value(e, purchase({ amountPaise: 200000, capturedPaise: 160000 }));
  assert.equal(row.remainingValuePaise, 120000); assert.equal(row.reservedRides, 10);
  assert.equal(row.remainingRides, 30);
  assert.equal(value(entitlement({ productSnapshot: { creditCap: 3 }, balances: { used: 2, available: 1 } }),
    purchase({ capturedPaise: 10000 })).remainingValuePaise, 3333);
});
test('waiting and pending-activation ungranted packs retain all purchased rides', () => {
  for (const status of ['QUEUED', 'PENDING_ACTIVATION']) {
    const row = value(entitlement({ status, granted: 0, balances: {} }));
    assert.equal(row.remainingRides, 40); assert.equal(row.remainingValuePaise, 200000);
  }
  assert.equal(value(entitlement({ status: 'QUEUED', granted: 0, balances: {}, expiresAt: '2020-01-01' })).remainingValuePaise, 200000);
});
test('forfeited/expired credits are excluded, and elapsed validity has zero current value', () => {
  assert.equal(value(entitlement({ balances: { available: 25, used: 10, forfeited: 3, expired: 2 } })).remainingValuePaise, 125000);
  const row = value(entitlement({ expiresAt: '2026-11-19' }));
  assert.equal(row.remainingValuePaise, 0); assert.equal(row.remainingRides, 0); assert.equal(row.status, 'EXPIRED');
});
test('completed and outstanding refunds are not counted again or allowed to produce a negative value', () => {
  assert.equal(value(entitlement(), purchase({ refundPaise: 10000 }), undefined, 5000).remainingValuePaise, 135000);
  assert.equal(value(entitlement(), purchase({ refundPaise: 150000 }), undefined, 10000).remainingValuePaise, 0);
  assert.equal(value(entitlement(), purchase({ capturedPaise: 0 })).remainingValuePaise, 0);
});
test('Flexi uses dated paid allocations and states rather than the unmaintained pack ledger', () => {
  const e = entitlement({ kind: 'SCHEDULED_FLEXI', balances: {}, granted: 0 });
  const row = value(e, purchase(), { total: 40, used: 10, remaining: 28, forfeited: 1, valuePaise: 141123 });
  assert.equal(row.usedRides, 10); assert.equal(row.remainingRides, 28);
  assert.equal(row.remainingValuePaise, 141123); assert.equal(row.valuation, 'DATED_RIDE_ALLOCATIONS');
});
test('a cancelled and refunded Flexi ride is not subtracted a second time from unused journeys', () => {
  const e = entitlement({ kind: 'SCHEDULED_FLEXI', balances: {}, productSnapshot: { creditCap: 4 } });
  const r = { total: 4, used: 1, remaining: 2, valuePaise: 100000 };
  assert.equal(value(e, purchase({ refundPaise: 50000 }), r).remainingValuePaise, 100000);
  assert.equal(value(e, purchase({ refundPaise: 50000 }), r, 75000).remainingValuePaise, 75000);
});
test('unverifiable records show review required instead of an invented settlement', () => {
  for (const [e, p, r] of [
    [entitlement(), undefined], [entitlement(), purchase({ ownerId: other })],
    [entitlement(), purchase({ state: 'PAYMENT_PENDING' })], [entitlement(), purchase({ capturedPaise: -1 })],
    [entitlement({ netAdjustments: 1 }), purchase()], [entitlement({ productSnapshot: { creditCap: 0 } }), purchase()],
    [entitlement({ balances: { available: 50, used: 10 } }), purchase()],
    [entitlement({ kind: 'SCHEDULED_FLEXI' }), purchase(), { total: 39, used: 10, remaining: 29, valuePaise: 100000 }],
  ]) {
    const row = planBalance(e, p, r, 0, now);
    assert.equal(row.remainingValuePaise, null); assert.equal(row.reviewRequired, true);
  }
});
test('batched loader totals multiple plans per owner, keeps ObjectIds and excludes compensation/terminal plans', async () => {
  const secondPurchase = new Types.ObjectId(), thirdPurchase = new Types.ObjectId();
  const first = entitlement(), second = entitlement({ purchaseId: secondPurchase, kind: 'SCHEDULED_FLEXI', balances: {} });
  const third = entitlement({ ownerId: other, purchaseId: thirdPurchase });
  const f = fixture({ Entitlement: [first, second, third], Purchase: [purchase(), purchase({ _id: secondPurchase }), purchase({ _id: thirdPurchase, ownerId: other })],
    Reservation: [{ _id: second._id, total: 40, used: 20, remaining: 20, valuePaise: 100000 }],
    RefundOperation: [{ _id: purchaseId, amountPaise: 5000 }],
  });
  const result = await f.loadPassengerPlanBalances([owner, other]);
  assert.equal(result.get(String(owner)).remainingValuePaise, 245000);
  assert.equal(result.get(String(owner)).plans.length, 2);
  assert.equal(result.get(String(owner)).pendingRefundPaise, 5000);
  assert.equal(result.get(String(other)).remainingValuePaise, 150000);
  assert.equal(f.calls.length, 5);
  const entitlementQuery = f.calls.find(c => c.name === 'Entitlement').filter;
  assert.deepEqual(Array.from(entitlementQuery.kind.$in), ['FLEXIBLE_PACK', 'SCHEDULED_FLEXI']);
  assert.deepEqual(Array.from(entitlementQuery.status.$in), ['ACTIVE', 'PENDING_ACTIVATION', 'QUEUED', 'SUSPENDED']);
  for (const call of f.calls) {
    const match = call.filter || call.pipeline[0].$match;
    assert.equal((match.ownerId || match.customerId).$in[0], owner);
    if (call.pipeline && match.purchaseId) assert.ok(match.purchaseId.$in[0] instanceof Types.ObjectId);
  }
  const stages = JSON.stringify(f.calls.find(c => c.name === 'Reservation').pipeline);
  for (const state of ['BOARDED', 'COMPLETED', 'HELD', 'CONFIRMED', 'NO_SHOW']) assert.ok(stages.includes(state));
  assert.ok(!stages.includes('supplementPaise'));
  assert.equal(f.calls.find(c => c.name === 'RefundOperation').pipeline[0].$match.state.$ne, 'COMPLETED');
});
test('empty accounts avoid plan detail queries; legacy monthly passes request explicit review', async () => {
  const empty = fixture();
  assert.equal((await empty.loadPassengerPlanBalances([])).size, 0); assert.equal(empty.calls.length, 0);
  assert.equal((await empty.loadPassengerPlanBalances([owner])).get(String(owner)).remainingValuePaise, 0);
  assert.equal(empty.calls.length, 2);
  const f = fixture({ Booking: [{ _id: new Types.ObjectId(), customerId: owner, pnrNumber: 'LEGACY', amountPaid: 2000 }] });
  const result = (await f.loadPassengerPlanBalances([owner])).get(String(owner));
  assert.equal(result.reviewRequired, true); assert.equal(result.plans[0].paidAmountPaise, 200000);
  assert.equal(result.plans[0].remainingValuePaise, null);
  assert.equal(f.calls.find(c => c.name === 'Booking').filter.entitlementVersion.$ne, 2);
});
test('users endpoint preserves profile/count ordering and exposes balances without extra financial data', async () => {
  const passengers = [{ _id: owner, name: 'First', walletBalance: 300 }, { _id: other, name: 'Second' }];
  const summary = { plans: [], remainingValuePaise: 150000 }, calls = [], module = { exports: {} };
  const imports = {
    '../models/Passenger': { find() { return {
      select(fields) { assert.ok(fields.includes('walletBalance')); assert.ok(!fields.includes('password')); return this; },
      sort(order) { assert.equal(order.createdAt, -1); return this; }, lean: async () => passengers,
    }; } },
    '../models/Booking': { aggregate: async () => [{ _id: other, bookingCount: 7 }] },
    '../users/planBalances': { loadPassengerPlanBalances: async ids => { calls.push(ids); return new Map([[String(owner), summary]]); } },
    '../wallet/settlements': { loadWalletSettlementTotals: async () => new Map([[String(owner), { amountPaise: 10000, count: 1 }]]) },
    '../users/planSettlements': { loadPlanSettlementTotals: async () => new Map() },
    '../users/reporting': { loadPlanPurchaseSummaries: async () => new Map([[String(owner), { count: 1, highestAmountPaise: 200000 }]]) },
    '../ridePlans/rbac': { permissions: () => ['ride_finance_refund'] },
    '../wallet/settlementConstants': { PERMISSION: 'ride_finance_refund' },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../controllers/adminController.js'), 'utf8'), {
    module, exports: module.exports, process: { env: {} }, require: name => imports[name] || {},
  });
  const res = { set(name, value) { assert.equal(name, 'Cache-Control'); assert.equal(value, 'no-store'); return this; },
    status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
  await module.exports.getAllPassengers({}, res);
  assert.equal(res.code, 200); assert.equal(res.body.count, 2); assert.equal(calls.length, 1);
  assert.equal(res.body.data[0].walletBalance, 300); assert.equal(res.body.data[0].ridePlanSummary, summary);
  assert.equal(res.body.data[0].bookingCount, 0); assert.equal(res.body.data[1].bookingCount, 7);
  assert.equal(res.body.data[1].walletBalance, 0);
  assert.equal(res.body.data[0].walletSettlementSummary.amountPaise, 10000);
  assert.equal(res.body.data[0].planPurchaseSummary.highestAmountPaise, 200000);
  assert.equal(res.body.data[1].planPurchaseSummary.count, 0);
  assert.equal(res.body.permissions.walletSettlement, true);
});
