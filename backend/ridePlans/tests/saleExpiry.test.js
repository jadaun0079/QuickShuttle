const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const M = require('../models');
const admin = require('../services/admin');
const catalogue = require('../services/catalogue');
const uri = process.env.SALE_EXPIRY_TEST_MONGO_URI;
const oid = () => new mongoose.Types.ObjectId();

test('sale-expiry edits require publication permission', () => {
  const router = require('../routes/admin');
  const route = router.stack.find((layer) => layer.route?.path === '/ride-products/:id/sale-expiry' && layer.route.methods.put).route;
  let code, next = 0;
  route.stack[0].handle({ user: { ridePlanPermissions: ['ride_catalogue_read', 'ride_catalogue_edit'] } },
    { status(value) { code = value; return this; }, json() {} }, () => { next++; });
  assert.equal(code, 403); assert.equal(next, 0);
  route.stack[0].handle({ user: { ridePlanPermissions: ['ride_catalogue_publish'] } }, {}, () => { next++; });
  assert.equal(next, 1);
});

test('sale-expiry transactions update only future sales on an existing plan version', { skip: !uri }, async (t) => {
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:27185\/sale_expiry_test_[a-z0-9_]+\?replicaSet=saleExpiryTest$/);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  t.after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
  await Promise.all(Object.values(M).map((Model) => Model.init()));
  const actor = oid(), expired = new Date(Date.now() - 86400000), future = () => new Date(Date.now() + 7 * 86400000).toISOString();
  const policy = await M.Policy.create({ type: 'ride-pack', version: 'expiry-test', body: 'Test policy', contentHash: 'test-hash', status: 'PUBLISHED', legalConfigured: true });
  const product = async (productFamily = 'RIDE_PACK', extra = {}) => {
    const p = await M.ProductVersion.create({ code: `EXPIRY_${oid()}`, name: '20-Day Commute · 40 Rides', version: 1,
      status: 'PUBLISHED', productFamily, entitlementKind: productFamily === 'FLEXI' ? 'SCHEDULED_FLEXI' : 'FLEXIBLE_PACK',
      saleFrom: new Date(Date.now() - 30 * 86400000), saleUntil: expired, creditCap: 40, validityDays: 30,
      operatingDateCount: 20, scope: { type: 'ALL_ELIGIBLE' }, policyIds: [policy._id], ...extra });
    await M.PriceVersion.create({ productVersionId: p._id, status: 'PUBLISHED', amountPaise: 350000,
      tax: { configured: true, inclusive: true, rateBps: 0, code: 'TEST' } });
    return p;
  };
  const request = (p, saleUntil, extra = {}) => ({ user: { _id: actor, adminRole: 'superadmin' }, params: { id: p._id },
    body: { saleUntil, expectedSaleUntil: p.saleUntil?.toISOString() || null, reason: 'Extend the sale window', idempotencyKey: `expiry-${oid()}`, ...extra } });
  const visible = async (p) => (await catalogue.list()).products.some((row) => String(row._id) === String(p._id));

  await t.test('expired Ride Packs and Flexi Passes return to the catalogue after extension or no expiry', async () => {
    for (const family of ['RIDE_PACK', 'FLEXI']) for (const end of [future(), null]) {
      const p = await product(family), before = JSON.parse(JSON.stringify(p));
      assert.equal(await visible(p), false);
      const updated = await admin.updateSaleExpiry(request(p, end));
      assert.equal(updated.saleUntil?.toISOString() || null, end);
      assert.equal(updated.version, 1); assert.equal(updated.status, 'PUBLISHED'); assert.equal(String(updated._id), String(p._id));
      const after = JSON.parse(JSON.stringify(updated));
      for (const field of ['code', 'name', 'creditCap', 'validityDays', 'productFamily', 'entitlementKind', 'saleFrom', 'rules', 'scope', 'policyIds'])
        assert.deepEqual(after[field], before[field]);
      assert.equal(await visible(p), true);
      assert.equal(await M.ProductVersion.countDocuments({ code: p.code }), 1);
      assert.equal((await M.PriceVersion.findOne({ productVersionId: p._id })).amountPaise, 350000);
    }
  });
  await t.test('owned balances, pack expiry, purchase snapshots and booked tickets remain untouched', async () => {
    const p = await product(), owner = oid(), snapshot = p.toObject();
    const purchase = await M.Purchase.create({ ownerId: owner, productVersionId: p._id, kind: 'PRODUCT_PURCHASE', state: 'FULFILLED',
      amountPaise: 350000, providerOrderId: `paid-${oid()}`, snapshot: { product: snapshot } });
    const entitlement = await M.Entitlement.create({ ownerId: owner, purchaseId: purchase._id, kind: 'FLEXIBLE_PACK', status: 'ACTIVE',
      productSnapshot: snapshot, creditCap: 40, balances: { available: 30, used: 10 }, granted: 40, expiresAt: new Date(Date.now() + 86400000) });
    const reservation = await M.Reservation.create({ ownerId: owner, entitlementId: entitlement._id, purchaseId: purchase._id,
      state: 'CONFIRMED', fundingType: 'ENTITLEMENT', leg: { serviceDateKey: '2026-11-24', pickupStopKey: 'A', dropStopKey: 'B' } });
    const before = await Promise.all([M.Purchase.findById(purchase._id).lean(), M.Entitlement.findById(entitlement._id).lean(), M.Reservation.findById(reservation._id).lean()]);
    await admin.updateSaleExpiry(request(p, null, { creditCap: 999, validityDays: 999, status: 'PAUSED' }));
    const after = await Promise.all([M.Purchase.findById(purchase._id).lean(), M.Entitlement.findById(entitlement._id).lean(), M.Reservation.findById(reservation._id).lean()]);
    assert.deepEqual(after, before);
    const saved = await M.ProductVersion.findById(p._id);
    assert.equal(saved.creditCap, 40); assert.equal(saved.validityDays, 30); assert.equal(saved.status, 'PUBLISHED');
  });
  await t.test('paused sales stay off, and draft/archived/deleted versions cannot use the expiry action', async () => {
    const paused = await product('RIDE_PACK', { status: 'PAUSED' });
    assert.equal((await admin.updateSaleExpiry(request(paused, null))).status, 'PAUSED');
    assert.equal(await visible(paused), false);
    for (const status of ['DRAFT', 'ARCHIVED']) {
      const p = await product('RIDE_PACK', { status });
      await assert.rejects(admin.updateSaleExpiry(request(p, null)), { code: 'INVALID_PRODUCT_STATE' });
    }
    const deleted = await product('RIDE_PACK', { deletedAt: new Date() });
    await assert.rejects(admin.updateSaleExpiry(request(deleted, null)), { code: 'NOT_FOUND' });
  });
  await t.test('future dates can also be set on a plan that currently has no expiry', async () => {
    const p = await product('RIDE_PACK', { saleUntil: null }), end = future();
    assert.equal((await admin.updateSaleExpiry(request(p, end))).saleUntil.toISOString(), end);
  });
  await t.test('invalid, past, missing, impossible and pre-start dates are rejected without changes', async () => {
    const p = await product();
    for (const value of [undefined, '', 'invalid', 123, {}, [], '2099-02-30T10:00:00Z', '2099-03-01', expired.toISOString()])
      await assert.rejects(admin.updateSaleExpiry(request(p, value)), { code: 'INVALID_SALE_EXPIRY' });
    const later = await product('RIDE_PACK', { saleFrom: new Date(Date.now() + 10 * 86400000) });
    await assert.rejects(admin.updateSaleExpiry(request(later, future())), { code: 'INVALID_SALE_EXPIRY' });
    assert.equal((await M.ProductVersion.findById(p._id)).saleUntil.toISOString(), expired.toISOString());
    assert.equal(await M.Audit.countDocuments({ targetId: p._id }), 0);
  });
  await t.test('stale edits and missing reasons fail, while retries keep one audit event', async () => {
    const p = await product(), req = request(p, null);
    await admin.updateSaleExpiry(req); await admin.updateSaleExpiry(req);
    assert.equal(await M.Audit.countDocuments({ targetId: p._id, action: 'PRODUCT_SALE_EXPIRY_UPDATED' }), 1);
    const audit = await M.Audit.findOne({ targetId: p._id });
    assert.equal(audit.before.saleUntil.toISOString(), expired.toISOString()); assert.equal(audit.after.saleUntil, null);
    await assert.rejects(admin.updateSaleExpiry(request(p, future())), { code: 'VERSION_CONFLICT' });
    const noReason = await product();
    await assert.rejects(admin.updateSaleExpiry(request(noReason, null, { reason: '' })), { code: 'REASON_REQUIRED' });
    await assert.rejects(admin.updateSaleExpiry(request(noReason, null, { expectedSaleUntil: undefined })), { code: 'INVALID_SALE_EXPIRY' });
  });
  await t.test('audit failure rolls back the product edit', async (sub) => {
    const p = await product();
    sub.mock.method(M.Audit, 'create', async () => { throw new Error('Audit unavailable'); });
    await assert.rejects(admin.updateSaleExpiry(request(p, null)), /Audit unavailable/);
    assert.equal((await M.ProductVersion.findById(p._id)).saleUntil.toISOString(), expired.toISOString());
  });
});
