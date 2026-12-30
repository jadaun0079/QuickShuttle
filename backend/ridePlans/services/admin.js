const M = require('../models');
const { command } = require('../transaction');
const { fail } = require('../errors');
const { capabilities } = require('../config');
const { permissions } = require('../rbac');
const { move } = require('./ledger');
const { owned } = require('./quotes');
const { conservation, validity } = require('../rules');
const { page } = require('./read');
const catalogue = require('./catalogue');
const { PRODUCT } = require('../constants');
const reason = (input) => { if (typeof input.reason !== 'string' || input.reason.trim().length < 4) fail('REASON_REQUIRED', 'Provide a clear reason for this change.', 400); return input.reason.trim().slice(0, 1000); };
const audit = (req, action, targetId, before, after, session) => M.Audit.create([{ actorId: req.user._id, role: req.user.adminRole, action,
  targetId, before, after, reason: reason(req.body), correlationId: req.id }], { session });
const productFields = ['code', 'name', 'description', 'localizations', 'productFamily', 'entitlementKind', 'journeyMode', 'creditCap', 'validityDays',
  'operatingDateCount', 'refundable', 'scope', 'rules', 'policyIds', 'marketing', 'saleFrom', 'saleUntil', 'displayOrder'];
const pick = (input, fields) => Object.fromEntries(fields.filter((key) => Object.hasOwn(input, key)).map((key) => [key, input[key]]));
const productList = async (req) => {
  const search = require('./adminLookups').escape(req.query.q), clauses = [];
  if (req.query.cityId) clauses.push({ $or: [{ 'scope.type': 'ALL_ELIGIBLE' }, { 'scope.cityIds': req.query.cityId }] });
  if (search) clauses.push({ $or: [{ name: { $regex: search, $options: 'i' } }, { code: { $regex: search, $options: 'i' } }] });
  const result = await page(M.ProductVersion, { deletedAt: null, ...(req.query.status ? { status: req.query.status } : {}),
    ...(req.query.family ? { productFamily: req.query.family } : {}), ...(clauses.length ? { $and: clauses } : {}) }, req.query);
  const [prices, policies] = await Promise.all([
    M.PriceVersion.find({ productVersionId: { $in: result.items.map((p) => p._id) } }).lean(),
    M.Policy.find({ _id: { $in: result.items.flatMap((p) => p.policyIds || []) } }).lean(),
  ]);
  const decorated = await Promise.all(result.items.map(async (product) => {
    const productPrices = prices.filter((price) => String(price.productVersionId) === String(product._id));
    const ids = new Set((product.policyIds || []).map(String)), productPolicies = policies.filter((policy) => ids.has(String(policy._id)));
    const ready = await catalogue.readiness(product, productPrices, productPolicies);
    let price = null;
    try { price = catalogue.priceFor(productPrices, {}); } catch (error) { ready.ready = false; ready.missing.push(error.message); }
    return { ...catalogue.dto(product, price, productPolicies, ready), readiness: ready, configuredPrices: productPrices };
  }));
  return { ...result, items: decorated, capabilities: capabilities(), permissions: permissions(req.user) };
};
const saveProduct = (req) => command(req.user._id, 'ADMIN_PRODUCT', req.body.idempotencyKey, { id: req.params.id, ...req.body }, async (session) => {
  reason(req.body); let product = req.params.id ? await M.ProductVersion.findById(req.params.id).session(session) : null;
  if (req.params.id && (!product || product.deletedAt)) fail('NOT_FOUND', 'Product not found.', 404);
  if (product?.status !== 'DRAFT' && product) fail('IMMUTABLE_VERSION', 'Duplicate the published product to edit a new version.');
  const before = product?.toObject();
  if (!product) {
    const latest = await M.ProductVersion.findOne({ code: req.body.code }).sort({ version: -1 }).session(session);
    [product] = await M.ProductVersion.create([{ ...pick(req.body, productFields), version: (latest?.version || 0) + 1,
      status: 'DRAFT', createdBy: req.user._id }], { session });
  } else { Object.assign(product, pick(req.body, productFields)); await product.save({ session }); }
  await audit(req, 'PRODUCT_DRAFT_SAVED', product._id, before, product.toObject(), session); return product;
});
const productAction = (req, action) => command(req.user._id, `ADMIN_PRODUCT_${action}`, req.body.idempotencyKey, { id: req.params.id, ...req.body }, async (session) => {
  reason(req.body); const product = await M.ProductVersion.findById(req.params.id).session(session);
  if (!product || product.deletedAt) fail('NOT_FOUND', 'Product not found.', 404); const before = product.toObject();
  if (!['duplicate', 'publish', 'resume', 'pause', 'archive', 'delete'].includes(action)) fail('INVALID_PRODUCT_ACTION', 'Choose a valid product action.', 400);
  if (action === 'duplicate') {
    const latest = await M.ProductVersion.findOne({ code: product.code }).sort({ version: -1 }).session(session);
    const clone = { ...before, _id: undefined, __v: undefined, createdAt: undefined, updatedAt: undefined, version: latest.version + 1,
      status: 'DRAFT', deletedAt: null, publishedAt: null, publishedBy: null, createdBy: req.user._id };
    const [next] = await M.ProductVersion.create([clone], { session });
    const prices = await M.PriceVersion.find({ productVersionId: product._id }).session(session).lean();
    if (prices.length) await M.PriceVersion.create(prices.map((p) => ({ ...p, _id: undefined, productVersionId: next._id, status: 'DRAFT', createdAt: undefined, updatedAt: undefined })), { session });
    await audit(req, 'PRODUCT_DUPLICATED', next._id, null, next.toObject(), session); return next;
  }
  if (action === 'publish' || action === 'resume') {
    if (product.status !== (action === 'publish' ? PRODUCT.DRAFT : PRODUCT.PAUSED))
      fail('IMMUTABLE_VERSION', action === 'publish' ? 'Only a draft version can be published.' : 'Only a paused sales version can be turned on.');
    const prices = await M.PriceVersion.find({ productVersionId: product._id }).session(session).lean();
    const policies = await M.Policy.find({ _id: { $in: product.policyIds } }).session(session).lean();
    const ready = await catalogue.readiness(product, prices, policies);
    if (!ready.ready) fail('PRODUCT_NOT_READY', ready.missing.join(' '));
    await M.ProductVersion.updateMany({ code: product.code, status: 'PUBLISHED' }, { $set: { status: 'PAUSED' } }, { session });
    product.status = PRODUCT.PUBLISHED;
    if (action === 'publish') { product.publishedAt = new Date(); product.publishedBy = req.user._id; }
    await M.PriceVersion.updateMany({ productVersionId: product._id, status: 'DRAFT' }, { $set: { status: 'PUBLISHED' } }, { session });
  } else {
    if (action === 'pause' && product.status !== PRODUCT.PUBLISHED) fail('INVALID_PRODUCT_STATE', 'Only an on-sale version can be turned off.');
    product.status = action === 'pause' ? PRODUCT.PAUSED : PRODUCT.ARCHIVED;
    if (action === 'delete') product.deletedAt = new Date();
  }
  product.reason = req.body.reason; await product.save({ session });
  await audit(req, `PRODUCT_${action.toUpperCase()}`, product._id, before, product.toObject(), session); return product;
});
const updateSaleExpiry = (req) => command(req.user._id, 'ADMIN_PRODUCT_SALE_EXPIRY', req.body.idempotencyKey,
  { id: req.params.id, ...req.body }, async (session) => {
    reason(req.body);
    const product = await M.ProductVersion.findById(req.params.id).session(session);
    if (!product || product.deletedAt) fail('NOT_FOUND', 'Product not found.', 404);
    if (![PRODUCT.PUBLISHED, PRODUCT.PAUSED].includes(product.status)) fail('INVALID_PRODUCT_STATE', 'Sale expiry can be changed for published or paused plans.');
    const parse = (value) => {
      if (value === null) return null;
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))
        || Number(value.slice(8, 10)) > new Date(Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5, 7)), 0)).getUTCDate())
        fail('INVALID_SALE_EXPIRY', 'Choose a valid sale end date or no expiry.', 400);
      return new Date(value);
    };
    const expected = parse(req.body.expectedSaleUntil), saleUntil = parse(req.body.saleUntil);
    if ((product.saleUntil?.getTime() ?? null) !== (expected?.getTime() ?? null)) fail('VERSION_CONFLICT', 'Sale expiry changed. Refresh the plans and try again.');
    if (saleUntil && (saleUntil <= new Date() || (product.saleFrom && saleUntil <= product.saleFrom)))
      fail('INVALID_SALE_EXPIRY', 'Sale end must be in the future and after the sale start.', 400);
    const before = { saleUntil: product.saleUntil || null };
    product.saleUntil = saleUntil; await product.save({ session });
    await audit(req, 'PRODUCT_SALE_EXPIRY_UPDATED', product._id, before, { saleUntil }, session);
    return product;
  });
const savePrice = (req) => command(req.user._id, 'ADMIN_PRICE', req.body.idempotencyKey, { id: req.params.id, ...req.body }, async (session) => {
  reason(req.body);
  const existing = req.params.id ? await M.PriceVersion.findById(req.params.id).session(session) : null;
  const product = await M.ProductVersion.findById(existing?.productVersionId || req.body.productVersionId).session(session);
  if (!product || !['DRAFT', 'PUBLISHED', 'PAUSED'].includes(product.status)) fail('IMMUTABLE_VERSION', 'Price changes require an active or draft product version.');
  const fields = ['productVersionId', 'scope', 'priority', 'amountPaise', 'discountBps', 'currency', 'tax', 'effectiveFrom', 'effectiveUntil'];
  let price = existing;
  if (price) {
    Object.assign(price, pick(req.body, fields));
    if (product.status === 'PUBLISHED') price.status = 'PUBLISHED';
    await price.save({ session });
  }
  else [price] = await M.PriceVersion.create([{ ...pick(req.body, fields), status: product.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT', createdBy: req.user._id }], { session });
  await audit(req, product.status === 'PUBLISHED' ? 'PRICE_PUBLISHED_SAVED' : 'PRICE_DRAFT_SAVED', price._id, existing?.toObject(), price.toObject(), session); return price;
});
const adjustmentPreview = async (id, input) => {
  const e = await M.Entitlement.findById(id); if (!e) fail('NOT_FOUND', 'Entitlement not found.', 404);
  reason(input); const units = Number(input.units || 0);
  if (!Number.isSafeInteger(units) || units < -e.balances.available) fail('INVALID_ADJUSTMENT', 'Only uncommitted available rides may be removed.', 400);
  const expiresAt = input.expiresAt ? new Date(input.expiresAt) : e.expiresAt;
  if (input.expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date() || expiresAt < new Date(e.expiresAt))) fail('INVALID_EXPIRY', 'Expiry adjustments must extend purchased validity.', 400);
  return { entitlementId: e._id, currentAvailable: e.balances.available, units, resultingAvailable: e.balances.available + units,
    currentExpiry: e.expiresAt, expiresAt, version: e.version };
};
const adjust = (req) => command(req.user._id, 'ADMIN_ADJUST', req.body.idempotencyKey, { id: req.params.id, ...req.body }, async (session) => {
  const e = await M.Entitlement.findById(req.params.id).session(session), preview = await adjustmentPreview(req.params.id, req.body);
  if (!e) fail('NOT_FOUND', 'Entitlement not found.', 404);
  await require('../transaction').lockAccount(e.ownerId, session);
  const before = e.toObject();
  if (preview.units) await move(e._id, { available: preview.units }, { session, businessKey: `adjust:${req.user._id}:${req.body.idempotencyKey}`,
    event: 'AUTHORIZED_ADJUSTMENT', adjustmentDelta: preview.units, actorId: req.user._id, reason: req.body.reason });
  if (req.body.expiresAt) await M.Entitlement.updateOne({ _id: e._id }, { $set: { expiresAt: preview.expiresAt }, $inc: { version: 1 } }, { session });
  const after = await M.Entitlement.findById(e._id).session(session); await audit(req, 'ENTITLEMENT_ADJUSTED', e._id, before, after.toObject(), session); return after;
});
const waive = (req) => command(req.user._id, 'ADMIN_WAIVE', req.body.idempotencyKey, { id: req.params.id, ...req.body }, async (session) => {
  reason(req.body); const fee = await M.Fee.findById(req.params.id).session(session);
  if (!fee) fail('NOT_FOUND', 'Fee not found.', 404);
  if (!['ASSESSED', 'PARTIALLY_PAID'].includes(fee.state)) fail('VERSION_CONFLICT', 'Only an outstanding fee can be waived.');
  const before = fee.toObject(); fee.state = 'WAIVED'; fee.waiverReason = req.body.reason; fee.waivedBy = req.user._id; await fee.save({ session });
  await audit(req, 'FEE_WAIVED', fee._id, before, fee.toObject(), session); return fee;
});
module.exports = { reason, audit, pick, productList, saveProduct, productAction, updateSaleExpiry, savePrice, adjustmentPreview, adjust, waive };
