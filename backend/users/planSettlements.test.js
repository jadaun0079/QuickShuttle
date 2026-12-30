const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const service = require('./planSettlements');
const Settlement = require('./planSettlementModel');
const actor = { _id: new mongoose.Types.ObjectId(), name: 'Finance', adminRole: 'superadmin' };
const owner = String(new mongoose.Types.ObjectId()), entitlementId = String(new mongoose.Types.ObjectId());
const input = { entitlementId, amountPaise: 10000, method: 'UPI', paymentReference: 'UTR-TEST', note: 'Manual refund paid',
  previewVersion: 'a'.repeat(64), idempotencyKey: 'plan-payment-test' };
test('plan history, preview and settlement reject non-finance roles', async () => {
  for (const user of [null, { _id: actor._id, ridePlanPermissions: ['ride_operations'] }]) {
    await assert.rejects(service.history(user, owner), { code: 'PERMISSION_DENIED', status: 403 });
    await assert.rejects(service.preview(user, owner, entitlementId), { code: 'PERMISSION_DENIED' });
    await assert.rejects(service.recordPayment(user, owner, input), { code: 'PERMISSION_DENIED' });
  }
});
test('invalid money, IDs, references and missing preview/reason never reach settlement persistence', async t => {
  const db = t.mock.method(Settlement, 'init', async () => assert.fail('Unexpected persistence'));
  for (const amountPaise of [-1, 1.5, NaN, Infinity, '100', Number.MAX_SAFE_INTEGER + 1])
    await assert.rejects(service.recordPayment(actor, owner, { ...input, amountPaise }), { code: 'INVALID_AMOUNT' });
  for (const paymentReference of ['', '<script>', 'bad ref', ['UTR']])
    await assert.rejects(service.recordPayment(actor, owner, { ...input, paymentReference }), { code: 'INVALID_PAYMENT_REFERENCE' });
  await assert.rejects(service.recordPayment(actor, owner, { ...input, entitlementId: { $ne: null } }), { code: 'INVALID_PLAN' });
  await assert.rejects(service.preview(actor, owner), { code: 'INVALID_PLAN' });
  await assert.rejects(service.recordPayment(actor, owner, { ...input, method: 'FAKE' }), { code: 'INVALID_PAYMENT_METHOD' });
  await assert.rejects(service.recordPayment(actor, owner, { ...input, note: '' }), { code: 'REASON_REQUIRED' });
  await assert.rejects(service.recordPayment(actor, owner, { ...input, previewVersion: '' }), { code: 'PREVIEW_REQUIRED' });
  assert.equal(db.mock.callCount(), 0);
});
test('plan and payment reference uniqueness protect independent requests', () => {
  for (const field of ['entitlementId', 'operationId', 'paymentReferenceKey'])
    assert.equal(Settlement.schema.indexes().find(([keys]) => keys[field] === 1)[1].unique, true);
});
test('plan endpoints retain authentication and finance permission middleware', () => {
  const router = require('../routes/adminRoutes');
  const authIndex = router.stack.findIndex(layer => layer.handle === require('../middlewares/authMiddleware').verifyAdmin);
  for (const [path, method] of [['/passengers/:id/plan-settlements', 'get'], ['/passengers/:id/plan-settlements', 'post'], ['/passengers/:id/plan-settlements/preview', 'post']]) {
    const index = router.stack.findIndex(layer => layer.route?.path === path && layer.route.methods[method]);
    assert.ok(index > authIndex);
    let code, next = false;
    router.stack[index].route.stack[0].handle({ user: { adminRole: 'staff' } }, { status(value) { code = value; return this; }, json() {} }, () => { next = true; });
    assert.equal(code, 403); assert.equal(next, false);
  }
});
