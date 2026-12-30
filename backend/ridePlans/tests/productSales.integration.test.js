const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const M = require('../models');
const admin = require('../services/admin');
const catalogue = require('../services/catalogue');
const quotes = require('../services/quotes');
const purchases = require('../services/purchases');
const { strictTransaction } = require('../transaction');
const { lockProductSale } = require('../services/productSales');
const { conservation } = require('../rules');
const oid = () => new mongoose.Types.ObjectId();
const uri = process.env.RIDE_PLANS_TEST_MONGO_URI;

test('real transactions stop new pack/flexi sales while sold plans and accepted orders continue', { skip: !uri }, async (t) => {
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:27173\/rideplans_test_[a-z0-9_]+\?replicaSet=rideplansTest$/);
  for (const flag of ['SALES', 'REDEMPTION', 'FLEXI', 'DRIVER_SCAN', 'GATEWAY_READY', 'DRIVER_READY', 'JOBS_READY']) process.env[`RIDE_PLANS_${flag}`] = 'true';
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  t.after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
  const Passenger = require('../../models/Passenger'), Booking = require('../../models/Booking'), Transaction = require('../../models/Transaction');
  await Promise.all([...Object.values(M), Booking, Transaction].map((Model) => Model.init()));
  const actor = oid(), routeId = oid(), busId = oid(), scheduleId = oid(), journeyId = oid(), driverId = oid();
  const start = new Date(Date.now() + 4 * 3600000), end = new Date(start.getTime() + 3600000);
  await require('../../models/Driver').collection.insertOne({ _id: driverId, name: 'Test Driver', phone: '9999999990' });
  await require('../../models/Route').collection.insertOne({ _id: routeId, routeName: 'Sales test route', ridePlanEligible: true,
    source: { name: 'Home', stopKey: 'A', lat: 28, lng: 77 }, destination: { name: 'Office', stopKey: 'B', lat: 29, lng: 78 },
    stops: [{ stopKey: 'A', name: 'Home', lat: 28, lng: 77, price_from_prev: 0, time_from_prev_mins: 0 },
      { stopKey: 'B', name: 'Office', lat: 29, lng: 78, price_from_prev: 100, time_from_prev_mins: 60 }],
    ridePlanFareTax: { configured: true, inclusive: true, rateBps: 0, code: 'TEST_EXEMPT' } });
  await require('../../models/Bus').collection.insertOne({ _id: busId, busName: 'Test Bus', busNumber: 'TEST1', isShuttle: false, totalCapacity: 10,
    seatLayout: Array.from({ length: 10 }, (_, i) => ({ seatNumber: `A${i + 1}`, type: 'Seater' })) });
  await require('../../models/Schedule').collection.insertOne({ _id: scheduleId, routeId, busId, driverId, departureDate: start, arrivalDate: end,
    isRecurring: true, status: 'ACTIVE', isEnabled: true, tripDirection: 'OUTBOUND',
    ridePlanService: { enabled: true, timezone: 'Asia/Kolkata', shiftKey: 'MORNING', serviceCategory: 'COMMUTE' } });
  await require('../../models/JourneyInstance').collection.insertOne({ _id: journeyId, scheduleId, routeId, busId, driverId, date: start,
    plannedDepartureTime: start, plannedArrivalTime: end, status: 'SCHEDULED', assignmentVersion: 1 });
  const policy = await M.Policy.create({ type: 'ride-pack', version: 'test-v1', body: 'Accepted test terms', contentHash: 'sales-test', status: 'PUBLISHED', legalConfigured: true });
  const owner = async () => { const _id = oid(); await Passenger.collection.insertOne({ _id, name: 'Test Buyer', phone: String(Date.now()) }); return _id; };
  const product = async (family = 'RIDE_PACK', extra = {}) => {
    const p = await M.ProductVersion.create({ code: `SALES_${oid()}`, name: `${family} test`, version: 1, status: 'PUBLISHED',
      productFamily: family, entitlementKind: family === 'FLEXI' ? 'SCHEDULED_FLEXI' : 'FLEXIBLE_PACK', creditCap: 5, validityDays: 30,
      operatingDateCount: 1, scope: { type: 'ALL_ELIGIBLE' }, rules: { activationMode: 'ON_PURCHASE', bookingHorizonDays: 5 }, policyIds: [policy._id], ...extra });
    await M.PriceVersion.create({ productVersionId: p._id, status: 'PUBLISHED', amountPaise: 10000,
      tax: { configured: true, inclusive: true, rateBps: 0, code: 'TEST_EXEMPT' } }); return p;
  };
  const req = (p, key = `sales-${oid()}`, reason = 'Reviewed sales availability') => ({ params: { id: p._id }, query: {},
    user: { _id: actor, adminRole: 'superadmin' }, body: { reason, idempotencyKey: key } });
  const provider = require('../../utils/phonePeClient');
  t.mock.method(provider, 'initiatePhonePePayment', async (input) => ({ checkoutMode: 'HOSTED', paymentUrl: 'https://example.test/checkout', merchantTransactionId: input.merchantTransactionId }));
  t.mock.method(provider, 'getPhonePeTransactionStatus', async (id) => ({ state: 'COMPLETED', amount: 10000, merchantTransactionId: id, providerTransactionId: `capture-${id}` }));
  const begin = (buyer, q, flexi = false) => purchases.purchase(buyer, { quoteId: q._id,
    acceptedPolicyVersions: [String(policy._id)], idempotencyKey: `checkout-${oid()}` }, flexi ? 'FLEXI' : 'PURCHASE');
  const publicDetail = async (code) => {
    const route = require('../routes/passenger').stack.find((layer) => layer.route?.path === '/ride-products/:code').route;
    const res = { code: 200, status(value) { this.code = value; return this; }, json(value) { this.body = value; } };
    await route.stack[0].handle({ params: { code }, query: {} }, res);
    return res;
  };

  await t.test('Off hides both families, blocks stale quotes, and On restores the same reviewed version', async () => {
    for (const family of ['RIDE_PACK', 'FLEXI']) {
      const p = await product(family), buyer = await owner();
      const q = await quotes.purchaseQuote(buyer, { productVersionId: p._id });
      await admin.productAction(req(p), 'pause');
      assert.equal((await catalogue.list()).products.some((item) => String(item._id) === String(p._id)), false);
      assert.equal((await publicDetail(p.code)).code, 404);
      await assert.rejects(quotes.purchaseQuote(buyer, { productVersionId: p._id }), { code: 'PRODUCT_PAUSED' });
      await assert.rejects(require('../services/flexi').flexiQuote(buyer, { productVersionId: p._id }), { code: 'PRODUCT_PAUSED' });
      if (family === 'FLEXI') await M.Quote.updateOne({ _id: q._id }, { $set: { kind: 'FLEXI' } });
      await assert.rejects(begin(buyer, q, family === 'FLEXI'), { code: 'PRODUCT_PAUSED' });
      assert.equal(await M.Purchase.countDocuments({ ownerId: buyer }), 0);
      const resumed = await admin.productAction(req(p), 'resume');
      assert.equal(resumed.status, 'PUBLISHED'); assert.equal(resumed.version, 1);
      assert.ok((await catalogue.list()).products.some((item) => String(item._id) === String(p._id)));
      assert.equal((await publicDetail(p.code)).code, 200);
    }
  });
  await t.test('resuming a version keeps only that version on sale for its plan code', async () => {
    const p = await product(); await admin.productAction(req(p), 'pause');
    await product('RIDE_PACK', { code: p.code, version: 2 });
    await admin.productAction(req(p), 'resume');
    const selling = await M.ProductVersion.find({ code: p.code, status: 'PUBLISHED' });
    assert.equal(selling.length, 1); assert.equal(String(selling[0]._id), String(p._id));
  });
  await t.test('resume validates readiness and never enables a draft or archived/deleted version', async () => {
    const p = await product(); await admin.productAction(req(p), 'pause');
    await M.PriceVersion.deleteMany({ productVersionId: p._id });
    await assert.rejects(admin.productAction(req(p), 'resume'), { code: 'PRODUCT_NOT_READY' });
    assert.equal((await M.ProductVersion.findById(p._id)).status, 'PAUSED');
    await admin.productAction(req(p), 'archive');
    await assert.rejects(admin.productAction(req(p), 'resume'), { code: 'IMMUTABLE_VERSION' });
    const draft = await product('RIDE_PACK', { status: 'DRAFT' });
    await assert.rejects(admin.productAction(req(draft), 'resume'), { code: 'IMMUTABLE_VERSION' });
  });
  await t.test('delete is audited/idempotent, hides admin/public listings and retains snapshots and version identity', async () => {
    const p = await product(), request = req(p, 'delete-idempotent-product');
    await admin.productAction(request, 'delete'); await admin.productAction(request, 'delete');
    const saved = await M.ProductVersion.findById(p._id);
    assert.equal(saved.status, 'ARCHIVED'); assert.ok(saved.deletedAt);
    assert.equal(await M.Audit.countDocuments({ targetId: p._id, action: 'PRODUCT_DELETE' }), 1);
    assert.equal((await admin.productList({ query: {}, user: request.user })).items.some((item) => String(item._id) === String(p._id)), false);
    assert.equal((await catalogue.list()).products.some((item) => String(item._id) === String(p._id)), false);
    assert.equal((await publicDetail(p.code)).code, 404);
    await assert.rejects(admin.productAction(req(p), 'resume'), { code: 'NOT_FOUND' });
    await assert.rejects(admin.saveProduct(req(p)), { code: 'NOT_FOUND' });
    const q = await M.Quote.create({ ownerId: await owner(), kind: 'PURCHASE', productVersionId: p._id, quoteExpiresAt: new Date(Date.now() + 60000), snapshot: {} });
    await assert.rejects(begin(q.ownerId, q), { code: 'PRODUCT_PAUSED' });
    assert.equal(await M.PriceVersion.countDocuments({ productVersionId: p._id }), 1);
    const next = await admin.saveProduct({ ...req(p), params: {}, body: { ...p.toObject(), reason: 'Create next reviewed revision', idempotencyKey: `draft-${oid()}` } });
    assert.equal(next.version, 2); assert.equal(next.status, 'DRAFT');
  });
  await t.test('orders accepted before Off/Delete settle once and owned ride packs can still reserve a ride', async () => {
    const p = await product(), buyer = await owner(), q = await quotes.purchaseQuote(buyer, { productVersionId: p._id });
    const checkout = await begin(buyer, q);
    await admin.productAction(req(p), 'pause'); await admin.productAction(req(p), 'delete');
    await purchases.settleVerifiedOrder(checkout.purchase.providerOrderId); await purchases.settleVerifiedOrder(checkout.purchase.providerOrderId);
    const owned = await M.Entitlement.findOne({ ownerId: buyer });
    assert.equal(owned.status, 'ACTIVE'); assert.equal(owned.balances.available, 5);
    const ride = await quotes.rideQuote(buyer, { funding: { type: 'ENTITLEMENT', entitlementId: owned._id },
      legs: [{ journeyInstanceId: journeyId, pickupStopKey: 'A', dropStopKey: 'B', seatId: 'A1' }] });
    await require('../services/reservations').reserve(buyer, { quoteId: ride._id, idempotencyKey: 'owned-pack-after-delete' });
    const after = await M.Entitlement.findById(owned._id);
    assert.equal(after.balances.available, 4); assert.equal(after.balances.reserved, 1); assert.equal(conservation(after), true);
    assert.equal(await M.Ledger.countDocuments({ entitlementId: owned._id, event: 'PURCHASE_ACTIVATED' }), 1);
  });
  await t.test('existing Flexi reservations and purchase terms survive Delete and settle normally', async () => {
    const p = await product('FLEXI'), buyer = await owner();
    const legs = await quotes.inspectLegs(buyer, [{ journeyInstanceId: journeyId, pickupStopKey: 'A', dropStopKey: 'B', seatId: 'A2' }], null, { allowProductScope: true });
    const q = await M.Quote.create({ ownerId: buyer, kind: 'FLEXI', productVersionId: p._id, quoteExpiresAt: new Date(Date.now() + 60000), amountPaise: 10000,
      snapshot: { product: p.toObject(), legs, allocations: [10000], amountPaise: 10000, validFrom: new Date(), expiresAt: new Date(end.getTime() + 86400000),
        policies: [{ id: String(policy._id), contentHash: policy.contentHash }] } });
    const checkout = await begin(buyer, q, true);
    await admin.productAction(req(p), 'delete');
    await purchases.settleVerifiedOrder(checkout.purchase.providerOrderId);
    const owned = await M.Entitlement.findOne({ ownerId: buyer }), booking = await M.Reservation.findOne({ ownerId: buyer });
    assert.equal(owned.kind, 'SCHEDULED_FLEXI'); assert.equal(booking.state, 'CONFIRMED');
    assert.equal(booking.leg.pickupStopKey, 'A'); assert.equal(owned.productSnapshot.name, p.name);
    const detail = await require('../services/read').entitlementDetail(buyer, owned._id);
    assert.equal(detail.reservations.length, 1); assert.equal(detail.reservations[0].state, 'CONFIRMED');
    assert.equal(detail.purchase.state, 'FULFILLED');
  });
  await t.test('concurrent Off waits for an accepted sale lock, and every later sale is rejected', async () => {
    const p = await product(); let signal, release;
    const locked = new Promise((resolve) => { signal = resolve; }), wait = new Promise((resolve) => { release = resolve; });
    const sale = strictTransaction(async (session) => { await lockProductSale(p._id, session); signal(); await wait; });
    await locked;
    const off = admin.productAction(req(p), 'pause');
    release(); await Promise.all([sale, off]);
    await assert.rejects(strictTransaction((session) => lockProductSale(p._id, session)), { code: 'PRODUCT_PAUSED' });
  });
  await t.test('invalid audit reasons leave sales and entitlements untouched', async () => {
    const p = await product();
    await assert.rejects(admin.productAction(req(p, `bad-${oid()}`, ''), 'delete'), { code: 'REASON_REQUIRED' });
    assert.equal((await M.ProductVersion.findById(p._id)).status, 'PUBLISHED');
  });
});
