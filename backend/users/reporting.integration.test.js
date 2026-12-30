const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const WalletTransaction = require('../models/WalletTransaction');
const PlanSettlement = require('./planSettlementModel');
const { Purchase } = require('../ridePlans/models');
const { loadSettlementReport, loadPlanPurchaseSummaries } = require('./reporting');
const uri = process.env.USER_REPORT_TEST_MONGO_URI;
const oid = () => new mongoose.Types.ObjectId();

test('passenger reporting reads real ledgers with exact Indian month boundaries and no writes', { skip: !uri }, async t => {
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:27188\/user_report_test_[a-z0-9_]+$/);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  t.after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
  await Promise.all([WalletTransaction.init(), PlanSettlement.init(), Purchase.init()]);
  const alice = oid(), bob = oid(), charu = oid();
  const start = new Date('2026-10-31T18:30:00Z'), end = new Date('2026-11-30T18:30:00Z');
  const wallet = (amount, createdAt = start, extra = {}) => ({ userId: alice, amount, createdAt,
    type: 'DEBIT', reason: 'ADMIN_SETTLEMENT', status: 'SUCCESS', balanceBefore: 500, balanceAfter: 500 - amount, ...extra });
  await WalletTransaction.collection.insertMany([
    wallet(0.1), wallet(0.2), wallet(59.99), wallet(5, new Date(start.getTime() - 1)), wallet(7, end),
    wallet(500, start, { reason: 'REFUND', type: 'CREDIT' }), wallet(110, start, { reason: 'BOOKING' }),
    wallet(300, start, { status: 'FAILED' }), wallet(200, start, { status: 'PENDING' }),
    wallet(10.01, start, { userId: bob }),
  ]);
  const settlement = (ownerId, amountPaise, createdAt) => ({ ownerId, amountPaise, createdAt, entitlementId: oid(), operationId: `test-${oid()}` });
  await PlanSettlement.collection.insertMany([
    settlement(alice, 150000, start), settlement(bob, 0, start), settlement(charu, 40000, end),
    settlement(alice, 10000, new Date(start.getTime() - 1)),
  ]);
  const purchase = (ownerId, amountPaise, extra = {}) => ({ ownerId, amountPaise, kind: 'PRODUCT_PURCHASE', state: 'FULFILLED',
    createdAt: new Date('2026-10-01'), paidAt: new Date('2026-11-15'), providerOrderId: `test-${oid()}`, ...extra });
  await Purchase.collection.insertMany([
    purchase(alice, 200000, { capturedPaise: 180000 }), purchase(alice, 550000, { state: 'REFUNDED', paidAt: new Date('2026-11-20') }),
    purchase(alice, 900000, { state: 'PAYMENT_PENDING' }), purchase(alice, 999999, { kind: 'RIDE_ORDER' }),
    purchase(bob, 100000, { paidAt: null }), purchase(charu, 777777),
  ]);
  const snapshot = async () => JSON.stringify(await Promise.all([WalletTransaction, PlanSettlement, Purchase].map(model => model.collection.find({}).sort({ _id: 1 }).toArray())));
  const before = await snapshot();
  const report = await loadSettlementReport('2026-11'), rows = new Map(report.passengers.map(row => [row.userId, row]));
  assert.equal(rows.size, 2);
  assert.equal(rows.get(String(alice)).wallet.amountPaise, 6029); assert.equal(rows.get(String(alice)).wallet.count, 3);
  assert.equal(rows.get(String(alice)).plan.amountPaise, 150000); assert.equal(rows.get(String(alice)).plan.count, 1);
  assert.equal(rows.get(String(bob)).wallet.amountPaise, 1001); assert.equal(rows.get(String(bob)).plan.count, 1);
  assert.equal(rows.get(String(bob)).plan.amountPaise, 0);
  const all = await loadSettlementReport('all'), allRows = new Map(all.passengers.map(row => [row.userId, row]));
  assert.equal(allRows.get(String(alice)).wallet.amountPaise, 7229);
  assert.equal(allRows.get(String(alice)).plan.amountPaise, 160000);
  assert.equal(allRows.get(String(charu)).plan.amountPaise, 40000);
  const plans = await loadPlanPurchaseSummaries([alice, bob]);
  assert.equal(plans.size, 2); assert.equal(plans.get(String(alice)).count, 2);
  assert.equal(plans.get(String(alice)).highestAmountPaise, 550000);
  assert.equal(plans.get(String(alice)).latestPurchasedAt.toISOString(), '2026-11-20T00:00:00.000Z');
  assert.equal(plans.get(String(bob)).latestPurchasedAt.toISOString(), '2026-10-01T00:00:00.000Z');
  assert.equal(await snapshot(), before);
});
