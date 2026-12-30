const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const mongoose = require('mongoose');
const { PriceVersion } = require('../models');
const { dto } = require('../services/catalogue');

test('admin discount metadata preserves the final amount and appears in the selected price', async () => {
  const { pricePayload } = await import(pathToFileURL(path.resolve(__dirname, '../../../frontend/src/pages/admin/ridePlans/ridePlanAdapters.js')));
  const draft = { amountRupees: '1500', discountPercent: '25', scope: '{"type":"ALL_ELIGIBLE"}', priority: 0, taxConfigured: false, inclusive: true, taxCode: '' };
  const payload = pricePayload(draft, new mongoose.Types.ObjectId());
  assert.equal(payload.amountPaise, 150000);
  assert.equal(payload.discountBps, 2500);
  const model = new PriceVersion(payload);
  await model.validate();
  const product = dto({ creditCap: 50, status: 'DRAFT' }, model.toObject(), []);
  assert.equal(product.price.discountBps, 2500);
  assert.equal(product.price.amountPaise, 150000);
  assert.throws(() => pricePayload({ ...draft, discountPercent: '100' }, payload.productVersionId));
  assert.throws(() => pricePayload({ ...draft, discountPercent: '20.001' }, payload.productVersionId));
  assert.equal(pricePayload({ ...draft, discountPercent: '' }, payload.productVersionId).discountBps, 0);
  model.discountBps = 10000;
  await assert.rejects(model.validate());
});
