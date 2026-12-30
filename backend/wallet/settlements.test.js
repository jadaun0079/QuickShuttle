const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const S = require('./settlementConstants');
const service = require('./settlements');
const WalletTransaction = require('../models/WalletTransaction');
const actor = { _id: new mongoose.Types.ObjectId(), name: 'Finance Admin', adminRole: 'superadmin' };
const owner = String(new mongoose.Types.ObjectId());
const input = { amountPaise: 10000, method: 'UPI', paymentReference: 'UTR10001', idempotencyKey: 'settlement-request-1' };

test('non-finance roles cannot read or record wallet settlements', async () => {
  for (const admin of [null, { _id: actor._id, adminRole: 'staff' }, { _id: actor._id, adminRole: 'support', ridePlanPermissions: ['ride_operations'] }]) {
    await assert.rejects(service.recordPayment(admin, owner, input), { code: 'PERMISSION_DENIED', status: 403 });
    await assert.rejects(service.history(admin, owner), { code: 'PERMISSION_DENIED', status: 403 });
  }
});
test('bad amounts, references and request keys reject before any database operation', async t => {
  const init = t.mock.method(WalletTransaction, 'init', async () => { throw new Error('Unexpected database access'); });
  for (const amountPaise of [0, -1, 10.5, '100', NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(service.recordPayment(actor, owner, { ...input, amountPaise }), { code: 'INVALID_AMOUNT', status: 400 });
  }
  for (const paymentReference of ['', 'a', 'UPI reference', '<script>', {}, ['UTR1']]) {
    await assert.rejects(service.recordPayment(actor, owner, { ...input, paymentReference }), { code: 'INVALID_PAYMENT_REFERENCE' });
  }
  await assert.rejects(service.recordPayment(actor, owner, { ...input, method: 'FAKE' }), { code: 'INVALID_PAYMENT_METHOD' });
  await assert.rejects(service.recordPayment(actor, { $ne: null }, input), { code: 'INVALID_PASSENGER' });
  await assert.rejects(service.recordPayment(actor, owner, { ...input, idempotencyKey: 'bad' }), { code: 'IDEMPOTENCY_KEY_REQUIRED' });
  await assert.rejects(service.recordPayment(actor, owner, { ...input, note: 'x'.repeat(501) }), { code: 'INVALID_NOTE' });
  assert.equal(init.mock.callCount(), 0);
});
test('the ledger has unique operation and external reference indexes and hides private audit data', () => {
  const indexes = WalletTransaction.schema.indexes();
  for (const field of ['operationId', 'settlementReference']) {
    const [keys, options] = indexes.find(([keys]) => keys[field] === 1);
    assert.equal(keys[field], 1); assert.equal(options.unique, true);
    assert.equal(options.partialFilterExpression[field].$type, 'string');
  }
  for (const field of ['settlementReference', 'settlement.recordedBy', 'settlement.recordedByName', 'settlement.note']) assert.equal(WalletTransaction.schema.path(field).options.select, false);
  assert.ok(WalletTransaction.schema.path('reason').enumValues.includes(S.REASON));
});
test('both new endpoints retain admin authentication and finance permission middleware', () => {
  const router = require('../routes/adminRoutes');
  const authentication = require('../middlewares/authMiddleware').verifyAdmin;
  const authIndex = router.stack.findIndex(layer => layer.handle === authentication);
  for (const method of ['get', 'post']) {
    const routeIndex = router.stack.findIndex(layer => layer.route?.path === '/passengers/:id/wallet-settlements' && layer.route.methods[method]);
    assert.ok(authIndex >= 0 && routeIndex > authIndex);
    const gate = router.stack[routeIndex].route.stack[0].handle;
    let called = false;
    const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
    gate({ user: { adminRole: 'staff' } }, res, () => { called = true; });
    assert.equal(res.code, 403); assert.equal(called, false);
  }
});
test('empty passenger lists do not require settlement queries', async () => {
  assert.equal((await service.loadWalletSettlementTotals([])).size, 0);
});
