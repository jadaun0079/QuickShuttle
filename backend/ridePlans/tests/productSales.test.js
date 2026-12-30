const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../models');
const { PRODUCT } = require('../constants');
const { isOnSale, lockProductSale } = require('../services/productSales');

test('sales predicates support legacy products and exclude every off/deleted state for both plan families', () => {
  for (const productFamily of ['RIDE_PACK', 'FLEXI']) {
    assert.equal(isOnSale({ productFamily, status: PRODUCT.PUBLISHED }), true);
    for (const status of [PRODUCT.DRAFT, PRODUCT.PAUSED, PRODUCT.ARCHIVED]) assert.equal(isOnSale({ productFamily, status }), false);
    assert.equal(isOnSale({ productFamily, status: PRODUCT.PUBLISHED, deletedAt: new Date() }), false);
  }
  assert.equal(isOnSale(null), false);
});

test('checkout atomically locks the published undeleted version in its existing transaction', async (t) => {
  const session = {}, product = { _id: 'product', status: PRODUCT.PUBLISHED };
  const update = t.mock.method(M.ProductVersion, 'findOneAndUpdate', async (filter, changes, options) => {
    assert.deepEqual(filter, { _id: 'product', status: PRODUCT.PUBLISHED, deletedAt: null });
    assert.deepEqual(changes, { $inc: { __v: 1 } }); assert.equal(options.session, session);
    return product;
  });
  assert.equal(await lockProductSale('product', session), product);
  update.mock.mockImplementation(async () => null);
  await assert.rejects(lockProductSale('product', session), { code: 'PRODUCT_PAUSED' });
});

test('off or deleted versions reject both quote entry points before inventory or payment work', async (t) => {
  for (const key of ['SALES', 'FLEXI', 'DRIVER_READY', 'DRIVER_SCAN', 'JOBS_READY']) {
    const name = `RIDE_PLANS_${key}`, previous = process.env[name]; process.env[name] = 'true';
    t.after(() => { if (previous === undefined) delete process.env[name]; else process.env[name] = previous; });
  }
  for (const status of [PRODUCT.PAUSED, PRODUCT.ARCHIVED]) {
    const find = t.mock.method(M.ProductVersion, 'findById', () => ({ lean: async () => ({ status, productFamily: 'FLEXI' }) }));
    await assert.rejects(require('../services/quotes').purchaseQuote('owner', { productVersionId: 'product' }), { code: 'PRODUCT_PAUSED' });
    await assert.rejects(require('../services/flexi').flexiQuote('owner', { productVersionId: 'product' }), { code: 'PRODUCT_PAUSED' });
    find.mock.restore();
  }
});

test('resume and delete require publication permission and public catalogue responses cannot be cached', () => {
  const router = require('../routes/admin');
  for (const [path, method] of [['/ride-products/:id', 'delete'], ['/ride-products/:id/resume', 'post']]) {
    const route = router.stack.find((layer) => layer.route?.path === path && layer.route.methods[method]).route;
    const middleware = route.stack[0].handle;
    let code, allowed = 0;
    middleware({ user: { ridePlanPermissions: ['ride_catalogue_read', 'ride_catalogue_edit'] } },
      { status(value) { code = value; return this; }, json() {} }, () => { allowed++; });
    assert.equal(code, 403); assert.equal(allowed, 0);
    middleware({ user: { adminRole: 'superadmin' } }, {}, () => { allowed++; });
    assert.equal(allowed, 1);
  }
  const passenger = require('../routes/passenger');
  const headers = {};
  passenger.stack[0].handle({}, { set: (key, value) => { headers[key] = value; } }, () => {});
  assert.equal(headers['Cache-Control'], 'no-store');
});
