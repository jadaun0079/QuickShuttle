const express = require('express');
const { verifyAdmin } = require('../../middlewares/authMiddleware');
const { handle, fail } = require('../errors');
const { requirePermission } = require('../rbac');
const { command } = require('../transaction');
const M = require('../models'), admin = require('../services/admin'), read = require('../services/read');
const router = express.Router(); router.use(verifyAdmin);
router.get('/ride-plan-capabilities', handle((req) => ({ permissions: require('../rbac').permissions(req.user), capabilities: require('../config').capabilities() })));
router.get('/ride-plan-lookups', handle((req) => require('../services/adminLookups').lookups(req)));
const get = (path, permission, fn) => router.get(path, requirePermission(permission), handle(fn));
const post = (path, permission, fn) => router.post(path, requirePermission(permission), handle(fn));
const put = (path, permission, fn) => router.put(path, requirePermission(permission), handle(fn));
get('/ride-products', 'ride_catalogue_read', admin.productList);
post('/ride-products', 'ride_catalogue_edit', admin.saveProduct);
post('/ride-products/seed-drafts', 'ride_catalogue_edit', (req) => command(req.user._id, 'ADMIN_SEED', req.body.idempotencyKey, req.body,
  async (session) => { admin.reason(req.body); return require('../seed').seedDrafts(req.user._id, session); }));
get('/ride-products/:id', 'ride_catalogue_read', async (req) => {
  const product = await M.ProductVersion.findById(req.params.id).lean(); if (!product || product.deletedAt) fail('NOT_FOUND', 'Product not found.', 404);
  return require('../services/catalogue').detail(product, req.query, true);
});
put('/ride-products/:id', 'ride_catalogue_edit', admin.saveProduct);
put('/ride-products/:id/sale-expiry', 'ride_catalogue_publish', admin.updateSaleExpiry);
for (const action of ['duplicate', 'publish', 'resume', 'pause', 'archive']) post(`/ride-products/:id/${action}`,
  action === 'duplicate' ? 'ride_catalogue_edit' : 'ride_catalogue_publish', (req) => admin.productAction(req, action));
router.delete('/ride-products/:id', requirePermission('ride_catalogue_publish'), handle((req) => admin.productAction(req, 'delete')));
post('/ride-products/:id/preview', 'ride_catalogue_read', async (req) => {
  const product = await M.ProductVersion.findById(req.params.id).lean(); if (!product || product.deletedAt) fail('NOT_FOUND', 'Product not found.', 404);
  const result = await require('../services/catalogue').detail(product, req.body.context || {}, true);
  return { ...result.readiness, product: result.product };
});
get('/product-prices', 'ride_catalogue_read', (req) => read.page(M.PriceVersion, req.query.productVersionId ? { productVersionId: req.query.productVersionId } : {}, req.query));
post('/product-prices', 'ride_catalogue_edit', admin.savePrice); put('/product-prices/:id', 'ride_catalogue_edit', admin.savePrice);
const collections = [['product-purchases', M.Purchase], ['entitlements', M.Entitlement], ['ride-reservations', M.Reservation], ['fee-obligations', M.Fee]];
for (const [path, Model] of collections) {
  get(`/${path}`, 'ride_operations', (req) => read.adminPage(Model, req.query));
  get(`/${path}/:id`, 'ride_operations', (req) => read.adminDetail(Model, req.params.id, req.query));
}
post('/entitlements/:id/adjustments/preview', 'ride_credit_adjust', (req) => admin.adjustmentPreview(req.params.id, req.body));
post('/entitlements/:id/adjustments', 'ride_credit_adjust', admin.adjust);
post('/entitlements/:id/compensation/preview', 'ride_credit_adjust', async (req) => {
  admin.reason(req.body); const units = Number(req.body.units), days = Number(req.body.validityDays || 7);
  if (!Number.isSafeInteger(units) || units < 1 || units > 300 || !Number.isSafeInteger(days) || days < 1 || days > 180) fail('INVALID_ADJUSTMENT', 'Use positive units and a validity of at most 180 days.', 400);
  return { units, validityDays: days, ...require('../rules').validity(new Date(), days) };
});
post('/entitlements/:id/compensation', 'ride_credit_adjust', (req) => command(req.user._id, 'ADMIN_COMPENSATION', req.body.idempotencyKey,
  { id: req.params.id, ...req.body }, async (session) => {
    admin.reason(req.body); const source = await M.Entitlement.findById(req.params.id).session(session);
    if (!source) fail('NOT_FOUND', 'Source entitlement not found.', 404);
    const units = Number(req.body.units), days = Number(req.body.validityDays || 7);
    if (!Number.isSafeInteger(units) || units < 1 || units > 300 || !Number.isSafeInteger(days) || days < 1 || days > 180) fail('INVALID_ADJUSTMENT', 'Invalid compensation amount or validity.', 400);
    const [e] = await M.Entitlement.create([{ ownerId: source.ownerId, kind: 'COMPENSATION', status: 'ACTIVE', sourceEntitlementId: source._id,
      scope: source.scope, rules: source.rules, creditCap: units, productSnapshot: { name: 'Support replacement rides', validityDays: days }, ...require('../rules').validity(new Date(), days) }], { session });
    await require('../services/ledger').move(e._id, { available: units }, { session, businessKey: `admin-compensation:${e._id}`, event: 'SUPPORT_COMPENSATION', grantedDelta: units,
      actorId: req.user._id, reason: req.body.reason });
    await admin.audit(req, 'COMPENSATION_GRANTED', e._id, null, { sourceId: source._id, units, days }, session); return e;
  }));
post('/fee-obligations/:id/waive/preview', 'ride_fee_waive', async (req) => {
  admin.reason(req.body); const fee = await M.Fee.findById(req.params.id); if (!fee) fail('NOT_FOUND', 'Fee not found.', 404);
  return { feeId: fee._id, outstandingPaise: fee.grossPaise - fee.paidPaise, state: fee.state };
});
post('/fee-obligations/:id/waive', 'ride_fee_waive', admin.waive);
get('/ride-policies', 'ride_catalogue_read', async (req) => {
  const search = require('../services/adminLookups').escape(req.query.q);
  const result = await read.page(M.Policy, { ...(req.query.status ? { status: req.query.status } : {}),
    ...(req.query.type ? { type: req.query.type } : {}), ...(req.query.locale ? { locale: req.query.locale } : {}),
    ...(search ? { $or: [{ title: { $regex: search, $options: 'i' } }, { type: { $regex: search, $options: 'i' } }, { version: { $regex: search, $options: 'i' } }] } : {}) }, req.query);
  const counts = await M.Acceptance.aggregate([{ $match: { policyId: { $in: result.items.map((p) => p._id) } } }, { $group: { _id: '$policyId', count: { $sum: 1 } } }]);
  const byId = new Map(counts.map((row) => [String(row._id), row.count]));
  return { ...result, items: result.items.map((p) => ({ ...p, acceptanceCount: byId.get(String(p._id)) || 0 })) };
});
const savePolicy = (req) => command(req.user._id, 'ADMIN_POLICY', req.body.idempotencyKey, { id: req.params.id, ...req.body }, async (session) => {
  admin.reason(req.body); let policy = req.params.id ? await M.Policy.findById(req.params.id).session(session) : null;
  if (policy && policy.status !== 'DRAFT') fail('IMMUTABLE_VERSION', 'Create a new policy version to change published terms.');
  const fields = admin.pick(req.body, ['type', 'version', 'locale', 'title', 'body', 'rules', 'legalConfigured', 'effectiveAt']);
  if (fields.body) fields.body = require('../services/policies').sanitize(fields.body);
  if (policy) { Object.assign(policy, fields); await policy.save({ session }); }
  else [policy] = await M.Policy.create([fields], { session });
  await admin.audit(req, 'POLICY_DRAFT_SAVED', policy._id, null, { type: policy.type, version: policy.version }, session); return policy;
});
post('/ride-policies', 'ride_catalogue_edit', savePolicy); put('/ride-policies/:id', 'ride_catalogue_edit', savePolicy);
router.delete('/ride-policies/:id', requirePermission('ride_catalogue_edit'), handle((req) => command(req.user._id, 'ADMIN_POLICY_DELETE', req.body.idempotencyKey,
  { id: req.params.id, ...req.body }, async (session) => {
    admin.reason(req.body);
    const policy = await M.Policy.findById(req.params.id).session(session);
    if (!policy) fail('NOT_FOUND', 'Policy not found.', 404);
    if (policy.status !== 'DRAFT') fail('IMMUTABLE_VERSION', 'Published or archived policies cannot be deleted.');
    if (await M.ProductVersion.exists({ policyIds: policy._id }).session(session)) fail('POLICY_IN_USE', 'Remove this policy from draft products before deleting it.');
    if (await M.Acceptance.exists({ policyId: policy._id }).session(session)) fail('POLICY_IN_USE', 'A policy with customer acceptances cannot be deleted.');
    const before = policy.toObject();
    await M.Policy.deleteOne({ _id: policy._id }).session(session);
    await M.Audit.create([{ actorId: req.user._id, role: req.user.adminRole, action: 'POLICY_DRAFT_DELETED',
      targetId: policy._id, before, after: null, reason: admin.reason(req.body), correlationId: req.id }], { session });
    return { _id: policy._id, deleted: true };
  })));
post('/ride-policies/:id/archive', 'ride_catalogue_edit', (req) => command(req.user._id, 'ADMIN_POLICY_ARCHIVE', req.body.idempotencyKey,
  { id: req.params.id, ...req.body }, async (session) => {
    admin.reason(req.body);
    const policy = await M.Policy.findById(req.params.id).session(session);
    if (!policy) fail('NOT_FOUND', 'Policy not found.', 404);
    if (policy.status !== 'PUBLISHED') fail('INVALID_POLICY_STATE', 'Only a published policy can be archived.');
    if (await M.ProductVersion.exists({ policyIds: policy._id, status: { $in: ['DRAFT', 'PUBLISHED'] } }).session(session))
      fail('POLICY_IN_USE', 'Create and publish a replacement product revision before archiving this policy.');
    policy.status = 'ARCHIVED';
    await policy.save({ session });
    await M.Audit.create([{ actorId: req.user._id, role: req.user.adminRole, action: 'POLICY_ARCHIVED',
      targetId: policy._id, before: { status: 'PUBLISHED' }, after: { status: 'ARCHIVED' },
      reason: admin.reason(req.body), correlationId: req.id }], { session });
    return policy;
  }));
post('/ride-policies/:id/publish', 'ride_policy_publish', (req) => command(req.user._id, 'ADMIN_POLICY_PUBLISH', req.body.idempotencyKey,
  { id: req.params.id, ...req.body }, async (session) => {
    const policy = await M.Policy.findById(req.params.id).session(session); if (!policy) fail('NOT_FOUND', 'Policy not found.', 404);
    await require('../services/policies').publish(policy, req.user._id, session);
    await admin.audit(req, 'POLICY_PUBLISHED', policy._id, null, { type: policy.type, version: policy.version, contentHash: policy.contentHash }, session); return policy;
  }));
get('/ride-plan-reports/readiness', 'ride_reports_read', () => require('../services/reports').readiness());
get('/ride-plan-reports/export', 'ride_reports_read', (req) => require('../services/reports').report(req.query));
get('/ride-plan-reports', 'ride_reports_read', (req) => require('../services/reports').report(req.query));
get('/ride-plan-finance-policies', 'ride_reports_read', (req) => read.page(M.FinancePolicy, {}, req.query));
post('/ride-plan-finance-policies/preview', 'ride_finance_refund', async (req) => ({
  mode: req.body.mode, supportedModes: ['UNALLOCATED', 'PURCHASE_ATTRIBUTED', 'FULFILLED_RIDE'],
  impact: await require('../services/reports').summary(), automatedPayoutsReady: false,
  missing: req.body.mode === 'UNALLOCATED' ? [] : ['An explicitly approved driver/value attribution rule and payout integration are required.'],
}));
post('/ride-plan-finance-policies', 'ride_finance_refund', (req) => command(req.user._id, 'ADMIN_FINANCE_POLICY', req.body.idempotencyKey,
  req.body, async (session) => {
    admin.reason(req.body);
    if (req.body.automatedPayouts) fail('PAYOUT_INTEGRATION_NOT_READY', 'Automated new-product payouts require a separately enabled verified allocation integration.');
    if (req.body.status === 'PUBLISHED' && req.body.mode !== 'UNALLOCATED') fail('ATTRIBUTION_NOT_CONFIGURED', 'This allocation mode remains a draft until its driver and amount rules are implemented and verified.');
    const latest = await M.FinancePolicy.findOne().sort({ version: -1 }).session(session);
    const [policy] = await M.FinancePolicy.create([{ ...admin.pick(req.body, ['mode', 'status', 'rules', 'reason', 'ownerConfigured', 'effectiveAt']),
      version: (latest?.version || 0) + 1, automatedPayouts: false, createdBy: req.user._id }], { session });
    await admin.audit(req, 'FINANCE_POLICY_CREATED', policy._id, null, policy.toObject(), session); return policy;
  }));
post('/ride-plan-reports/refunds/:id/retry', 'ride_finance_refund', (req) => { admin.reason(req.body); return require('../services/refunds').reconcileRefund(req.params.id); });
post('/ride-plan-reports/jobs', 'ride_operations', (req) => require('../jobs').runJobs({ limit: req.body.limit }));
get('/ride-service-calendars', 'ride_catalogue_read', (req) => read.page(M.Calendar, {
  ...(req.query.status ? { status: req.query.status } : {}),
  ...(req.query.q ? { code: { $regex: require('../services/adminLookups').escape(req.query.q), $options: 'i' } } : {}),
}, req.query));
const saveCalendar = (req) => command(req.user._id, 'ADMIN_CALENDAR', req.body.idempotencyKey, { id: req.params.id, ...req.body }, async (session) => {
  admin.reason(req.body); const fields = admin.pick(req.body, ['code', 'version', 'timezone', 'shifts', 'holidays', 'status']);
  if (fields.timezone !== 'Asia/Kolkata' || !Array.isArray(fields.shifts) || !fields.shifts.length || fields.shifts.some((s) => !s.key)) fail('INVALID_CALENDAR', 'Configure timezone and named service shifts.', 400);
  const previous = req.params.id ? await M.Calendar.findById(req.params.id).session(session) : null;
  if (previous?.status === 'PUBLISHED') fail('IMMUTABLE_VERSION', 'Create a new calendar revision.');
  const calendar = previous || new M.Calendar(fields); Object.assign(calendar, fields); await calendar.save({ session });
  await admin.audit(req, 'CALENDAR_SAVED', calendar._id, null, fields, session); return calendar;
});
post('/ride-service-calendars', 'ride_operations', saveCalendar); put('/ride-service-calendars/:id', 'ride_operations', saveCalendar);
module.exports = router;
