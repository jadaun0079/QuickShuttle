const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const S = require('../wallet/settlementConstants');

function fixture(data = {}, error = null) {
  const calls = [], module = { exports: {} };
  const model = name => ({ aggregate: async pipeline => { calls.push({ name, pipeline }); if (error) throw error; return data[name] || []; } });
  vm.runInNewContext(fs.readFileSync(require.resolve('./reporting'), 'utf8'), {
    module, exports: module.exports, Date, Intl, console: { error() {} }, require: name => ({
      '../ridePlans/models': { Purchase: model('purchase') }, '../models/WalletTransaction': model('wallet'),
      './planSettlementModel': model('plan'), '../wallet/settlementConstants': S,
    })[name],
  });
  return { ...module.exports, calls };
}

test('Indian month ranges include local midnight and exclude the next month across years and leap days', () => {
  const f = fixture();
  for (const [month, start, end] of [
    ['2026-11', '2026-10-31T18:30:00.000Z', '2026-11-30T18:30:00.000Z'],
    ['2026-12', '2026-11-30T18:30:00.000Z', '2026-12-31T18:30:00.000Z'],
    ['2028-02', '2028-01-31T18:30:00.000Z', '2028-02-29T18:30:00.000Z'],
  ]) { assert.equal(f.monthRange(month).$gte.toISOString(), start); assert.equal(f.monthRange(month).$lt.toISOString(), end); }
  for (const month of ['', '2026-00', '2026-13', '26-01', '2026-1', {}, ['2026-11'], '2026-11-01', '$gt']) assert.equal(f.monthRange(month), null);
  assert.equal(Object.keys(f.monthRange('all')).length, 0);
});

test('manual report batches separate ledgers and merges owners without exposing references or counting automatic refunds', async () => {
  const f = fixture({ wallet: [{ _id: 'one', amountPaise: 12345, count: 2 }], plan: [
    { _id: 'one', amountPaise: 150000, count: 1 }, { _id: 'two', amountPaise: 0, count: 1 },
  ] });
  const report = await f.loadSettlementReport('2026-11');
  assert.equal(report.passengers.length, 2);
  assert.equal(report.passengers[0].wallet.amountPaise + report.passengers[0].plan.amountPaise, 162345);
  assert.equal(report.passengers[1].plan.count, 1); assert.equal(report.passengers[1].plan.amountPaise, 0);
  const wallet = f.calls.find(row => row.name === 'wallet').pipeline[0].$match;
  assert.equal(wallet.reason, S.REASON); assert.equal(wallet.type, S.TYPE); assert.equal(wallet.status, S.STATUS);
  assert.equal(wallet.createdAt.$gte.toISOString(), '2026-10-31T18:30:00.000Z');
  const sum = f.calls.find(row => row.name === 'wallet').pipeline[1].$group.amountPaise.$sum;
  assert.equal(sum.$round[0].$multiply[1], 100);
  assert.equal(JSON.stringify(report).includes('reference'), false);
  f.calls.length = 0;
  await f.loadSettlementReport('all');
  assert.ok(f.calls.every(call => !call.pipeline[0].$match.createdAt));
  f.calls.length = 0;
  assert.equal(await f.loadSettlementReport('invalid'), null); assert.equal(f.calls.length, 0);
});

test('paid plan purchase summaries exclude unpaid orders, keep captured price and payment date', async () => {
  const f = fixture({ purchase: [{ _id: 'one', count: 2, highestAmountPaise: 200000, latestPurchasedAt: new Date('2026-11-21') }] });
  assert.equal((await f.loadPlanPurchaseSummaries([])).size, 0); assert.equal(f.calls.length, 0);
  const result = await f.loadPlanPurchaseSummaries(['one']);
  assert.equal(result.get('one').highestAmountPaise, 200000);
  const match = f.calls[0].pipeline[0].$match;
  assert.equal(match.kind, 'PRODUCT_PURCHASE'); assert.ok(!match.state.$in.includes('PAYMENT_PENDING'));
  assert.ok(match.state.$in.includes('REFUNDED'));
  assert.equal(f.calls[0].pipeline[1].$group.highestAmountPaise.$max.$ifNull[0], '$capturedPaise');
});

test('report controller validates input, disables caching and returns a friendly failure without database details', async () => {
  const response = () => ({ set(key, value) { this.headers = [key, value]; return this; }, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } });
  let res = response();
  await fixture().settlementReport({ query: { month: '2026-00' } }, res); assert.equal(res.code, 400);
  res = response(); await fixture().settlementReport({ query: { month: 'all' } }, res);
  assert.equal(res.body.success, true); assert.deepEqual(res.headers, ['Cache-Control', 'no-store']);
  res = response(); await fixture({}, new Error('mongodb secret details')).settlementReport({ query: { month: '2026-11' } }, res);
  assert.equal(res.code, 503); assert.equal(res.body.message.includes('mongodb'), false);
});
