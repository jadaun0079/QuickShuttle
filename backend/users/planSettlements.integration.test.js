const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const M = require('../ridePlans/models');
const Passenger = require('../models/Passenger');
const Booking = require('../models/Booking');
const Transaction = require('../models/Transaction');
const WalletTransaction = require('../models/WalletTransaction');
const Settlement = require('./planSettlementModel');
const service = require('./planSettlements');
const { strictTransaction } = require('../ridePlans/transaction');
const { move } = require('../ridePlans/services/ledger');
const { conservation, validateEntitlementLeg } = require('../ridePlans/rules');
const uri = process.env.PLAN_SETTLEMENT_TEST_MONGO_URI;
const oid = () => new mongoose.Types.ObjectId();

test('admin external plan settlements preserve financial and ticket invariants', { skip: !uri }, async t => {
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:27186\/plan_settlement_test_[a-z0-9_]+\?replicaSet=planSettlementTest$/);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  t.after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
  await Promise.all([...Object.values(M), Passenger, Booking, Transaction, WalletTransaction, Settlement].map(model => model.init()));
  const actor = { _id: oid(), name: 'Test finance admin', adminRole: 'superadmin' };
  await M.Account.create({ ownerId: actor._id });
  const fixture = async ({ flexi = false, reserved = 0, extra = {}, refundPaise = 0 } = {}) => {
    const ownerId = oid(), total = flexi ? 4 : 40, amountPaise = flexi ? 40000 : 200000;
    await Passenger.collection.insertOne({ _id: ownerId, name: 'Plan Settlement Test', phone: String(ownerId), walletBalance: 500, isActive: true });
    await M.Account.create({ ownerId });
    const transaction = await Transaction.create({ userId: ownerId, targetType: 'PRODUCT_PURCHASE',
      phonePeMerchantTransactionId: `purchase-${oid()}`, amount: amountPaise / 100, status: 'success' });
    const purchase = await M.Purchase.create({ ownerId, kind: 'PRODUCT_PURCHASE', state: 'FULFILLED', amountPaise, capturedPaise: amountPaise,
      refundPaise, paidAt: new Date(), transactionId: transaction._id, providerOrderId: `order-${oid()}` });
    const e = await M.Entitlement.create({ ownerId, purchaseId: purchase._id, kind: flexi ? 'SCHEDULED_FLEXI' : 'FLEXIBLE_PACK', status: 'ACTIVE',
      creditCap: total, productSnapshot: { name: flexi ? 'Flexi pass' : '20-Day Commute · 40 Rides', creditCap: total, validityDays: 30 },
      granted: flexi ? 0 : total, expiresAt: new Date(Date.now() + 86400000), validFrom: new Date(Date.now() - 86400000),
      balances: flexi ? {} : { available: 30 - reserved, reserved, used: 10 }, ...extra });
    purchase.entitlementId = e._id; await purchase.save();
    const addRide = async (state, value = 0, funding = flexi ? 'FLEXI' : 'ENTITLEMENT') => {
      const r = await M.Reservation.create({ ownerId, entitlementId: e._id, purchaseId: flexi ? purchase._id : null, fundingType: funding,
        state, pnrNumber: `TEST${oid()}`, amountPaise: value, leg: { journeyInstanceId: oid(), pickupAt: new Date(Date.now() + 3600000), dropAt: new Date(Date.now() + 7200000), seatId: 'A1' } });
      const bookingId = oid();
      await Booking.collection.insertOne({ _id: bookingId, customerId: ownerId, entitlementVersion: 2, rideReservationId: r._id,
        pnrNumber: r.pnrNumber,
        bookingStatus: state === 'COMPLETED' ? 'Completed' : state === 'BOARDED' ? 'Boarded' : 'Confirmed', paymentStatus: 'Completed',
        seatNumbers: [{ seatNumber: 'A1', status: 'Confirmed' }] });
      r.bookingId = bookingId; await r.save();
      await M.InventoryClaim.create({ reservationId: r._id, journeyInstanceId: r.leg.journeyInstanceId, inventoryKey: String(r._id), live: true });
      await M.SlotClaim.create({ ownerId, reservationId: r._id, serviceDateKey: String(r._id), shiftKey: 'MORNING', live: true });
      return r;
    };
    for (let i = 0; i < reserved; i++) await addRide('CONFIRMED');
    if (flexi) { await addRide('COMPLETED', 8000); await addRide('NO_SHOW', 8000); await addRide('CONFIRMED', 13000); await addRide('CONFIRMED', 11000); }
    return { ownerId: String(ownerId), e, purchase, transaction, addRide };
  };
  const request = async (f, overrides = {}) => {
    const preview = await service.preview(actor, f.ownerId, String(f.e._id));
    return { entitlementId: String(f.e._id), amountPaise: preview.amountPaise, previewVersion: preview.previewVersion,
      method: 'UPI', paymentReference: `UTR-${oid()}`, note: 'Unused value paid from admin account', idempotencyKey: `payment-${oid()}`, ...overrides };
  };
  const save = async (f, overrides) => service.recordPayment(actor, f.ownerId, await request(f, overrides));
  const wallet = async f => (await Passenger.findById(f.ownerId)).walletBalance;

  await t.test('partly used pack pays only ₹1,500, cancels reserved tickets and retains used rides without changing the wallet', async () => {
    const f = await fixture({ reserved: 3 }), used = await f.addRide('BOARDED'), other = await fixture();
    const output = await save(f), closed = await M.Entitlement.findById(f.e._id);
    assert.equal(output.record.amountPaise, 150000); assert.equal(output.record.usedRides, 10); assert.equal(output.record.remainingRides, 30);
    assert.equal(output.record.cancelledTickets, 3); assert.equal(closed.status, 'CANCELLED'); assert.equal(closed.balances.available, 0);
    assert.equal(closed.balances.reserved, 0); assert.equal(closed.balances.used, 10); assert.equal(closed.balances.expired, 30); assert.ok(conservation(closed));
    assert.equal(await wallet(f), 500); assert.equal(await WalletTransaction.countDocuments({ userId: f.ownerId }), 0);
    assert.equal(output.ridePlanSummary.remainingValuePaise, 0); assert.equal(output.ridePlanSummary.plans.length, 0);
    assert.equal(output.planSettlementSummary.amountPaise, 150000);
    assert.equal((await M.Entitlement.findById(other.e._id)).status, 'ACTIVE');
    const unused = await M.Reservation.find({ entitlementId: f.e._id, _id: { $ne: used._id } });
    assert.ok(unused.every(r => r.state === 'CANCELLED_OPERATOR' && r.cancellation.refundablePaise === 0));
    const ids = unused.map(r => r._id);
    assert.equal(await M.InventoryClaim.countDocuments({ reservationId: { $in: ids }, live: true }), 0);
    assert.equal(await M.SlotClaim.countDocuments({ reservationId: { $in: ids }, live: true }), 0);
    assert.equal(await Booking.countDocuments({ rideReservationId: { $in: ids }, bookingStatus: 'Cancelled' }), 3);
    assert.equal((await M.Reservation.findById(used._id)).state, 'BOARDED');
    assert.equal((await M.Purchase.findById(f.purchase._id)).refundPaise, 150000);
    assert.equal((await Transaction.findById(f.transaction._id)).status, 'partial_refund');
    const refund = await M.RefundOperation.findOne({ purchaseId: f.purchase._id });
    assert.equal(refund.state, 'COMPLETED'); assert.equal(refund.allocations[0].source, 'EXTERNAL');
    assert.equal(await M.Fee.countDocuments({ ownerId: f.ownerId }), 0);
    assert.throws(() => validateEntitlementLeg(closed, {}), { code: 'PACK_EXPIRED' });
  });
  await t.test('Flexi refund follows unused dated allocations and does not change completed/no-show journeys', async () => {
    const f = await fixture({ flexi: true }), output = await save(f);
    assert.equal(output.record.amountPaise, 24000); assert.equal(output.record.cancelledTickets, 2);
    assert.equal((await M.Reservation.findOne({ entitlementId: f.e._id, state: 'COMPLETED' })).amountPaise, 8000);
    assert.equal(await M.Reservation.countDocuments({ entitlementId: f.e._id, state: 'NO_SHOW' }), 1);
    assert.equal(await wallet(f), 500); assert.equal(output.ridePlanSummary.remainingValuePaise, 0);
  });
  await t.test('completed refunds reduce the amount; pending refunds, held payments and supplements require review', async () => {
    const f = await fixture({ refundPaise: 10000 }); assert.equal((await request(f)).amountPaise, 140000);
    const pending = await fixture(), input = await request(pending);
    await M.RefundOperation.create({ ownerId: pending.ownerId, purchaseId: pending.purchase._id, businessKey: `pending-${oid()}`, amountPaise: 10000 });
    await assert.rejects(service.recordPayment(actor, pending.ownerId, input), { code: 'REFUND_IN_PROGRESS' });
    const held = await fixture({ reserved: 1 }); await M.Reservation.updateOne({ entitlementId: held.e._id }, { $set: { state: 'HELD' } });
    await assert.rejects(request(held), { code: 'PAYMENT_IN_PROGRESS' });
    const supplement = await fixture({ reserved: 1 }); await M.Reservation.updateOne({ entitlementId: supplement.e._id }, { $set: { supplementPaise: 100 } });
    await assert.rejects(request(supplement), { code: 'ADDITIONAL_PAYMENT_REVIEW' });
    assert.equal(await Settlement.countDocuments({ ownerId: { $in: [pending.ownerId, held.ownerId, supplement.ownerId] } }), 0);
  });
  await t.test('stale usage, wrong owners and altered preview amounts cannot close the plan', async () => {
    const f = await fixture(), input = await request(f);
    await strictTransaction(session => move(f.e._id, { available: -1, used: 1 }, { session, businessKey: `test-use-${oid()}`, event: 'RIDE_USED' }));
    await assert.rejects(service.recordPayment(actor, f.ownerId, input), { code: 'PLAN_BALANCE_CHANGED' });
    await assert.rejects(save(f, { amountPaise: 1 }), { code: 'PLAN_BALANCE_CHANGED' });
    await assert.rejects(service.preview(actor, String(oid()), String(f.e._id)), { code: 'PLAN_NOT_FOUND' });
    assert.equal((await M.Entitlement.findById(f.e._id)).status, 'ACTIVE');
  });
  await t.test('concurrent and repeated confirmation creates one closure, refund and audit record', async () => {
    const f = await fixture(), input = await request(f);
    await Promise.all(Array.from({ length: 4 }, () => service.recordPayment(actor, f.ownerId, input)));
    assert.equal(await Settlement.countDocuments({ entitlementId: f.e._id }), 1);
    assert.equal(await M.Audit.countDocuments({ targetId: f.e._id, action: 'PLAN_SETTLED_EXTERNALLY' }), 1);
    assert.equal(await M.RefundOperation.countDocuments({ purchaseId: f.purchase._id }), 1);
    assert.equal((await M.Purchase.findById(f.purchase._id)).refundPaise, input.amountPaise);
    await assert.rejects(service.recordPayment(actor, f.ownerId, { ...input, note: 'Different note' }), { code: 'IDEMPOTENCY_CONFLICT' });
  });
  await t.test('duplicate UTRs across passengers fail and roll back the second plan', async () => {
    const first = await fixture(), second = await fixture(), reference = `SAME-${oid()}`;
    await save(first, { paymentReference: reference });
    await assert.rejects(save(second, { paymentReference: reference.toLowerCase() }), { code: 'PAYMENT_ALREADY_RECORDED' });
    assert.equal((await M.Entitlement.findById(second.e._id)).status, 'ACTIVE');
  });
  await t.test('audit failure rolls back closure, ledger, ticket cancellation and refund accounting', async sub => {
    const f = await fixture({ reserved: 1 }), input = await request(f);
    sub.mock.method(M.Audit, 'create', async () => { throw new Error('Audit failure'); });
    await assert.rejects(service.recordPayment(actor, f.ownerId, input), /Audit failure/);
    assert.equal((await M.Entitlement.findById(f.e._id)).status, 'ACTIVE');
    assert.equal((await M.Purchase.findById(f.purchase._id)).refundPaise, 0);
    assert.equal(await M.Reservation.countDocuments({ entitlementId: f.e._id, state: 'CONFIRMED' }), 1);
    assert.equal(await Settlement.countDocuments({ entitlementId: f.e._id }), 0);
    assert.equal(await M.RefundOperation.countDocuments({ purchaseId: f.purchase._id }), 0);
    assert.equal(await M.Ledger.countDocuments({ entitlementId: f.e._id, event: 'ADMIN_PLAN_SETTLED' }), 0);
  });
  await t.test('queued ungranted and zero-value plans can be closed; only an active predecessor advances its waiting pack', async () => {
    const queued = await fixture({ extra: { status: 'QUEUED', granted: 0, balances: {} } });
    assert.equal((await save(queued)).record.amountPaise, 200000);
    assert.ok(conservation(await M.Entitlement.findById(queued.e._id)));
    const expired = await fixture({ extra: { expiresAt: new Date(Date.now() - 86400000) } });
    const result = await save(expired); assert.equal(result.record.amountPaise, 0); assert.equal(result.record.method, 'NONE');
    assert.equal(await M.RefundOperation.countDocuments({ purchaseId: expired.purchase._id }), 0);
    const active = await fixture();
    const next = await M.Entitlement.create({ ownerId: active.ownerId, kind: 'FLEXIBLE_PACK', status: 'QUEUED', predecessorId: active.e._id,
      creditCap: 40, productSnapshot: { name: 'Waiting pack', validityDays: 30 }, granted: 0 });
    await save(active); assert.equal((await M.Entitlement.findById(next._id)).status, 'ACTIVE');
    assert.equal((await M.Entitlement.findById(active.e._id)).status, 'CANCELLED');
  });
  await t.test('later operator reclassification cannot restore credits or refund a settled plan again', async () => {
    const f = await fixture(), cancelled = await f.addRide('CANCELLED_PASSENGER'); await save(f);
    const refunds = await M.RefundOperation.countDocuments({ purchaseId: f.purchase._id });
    const outcome = await strictTransaction(async session => require('../ridePlans/services/remedies').reclassifyCancellation(await M.Reservation.findById(cancelled._id).session(session), 'Later operator event', session));
    assert.equal(outcome.alreadySettled, true);
    assert.equal(await M.RefundOperation.countDocuments({ purchaseId: f.purchase._id }), refunds);
    assert.equal(await M.Entitlement.countDocuments({ sourceEntitlementId: f.e._id }), 0);
  });
  await t.test('owner-scoped history and totals retain the closed plan, exact payment and administrator', async () => {
    const f = await fixture(), result = await save(f), page = await service.history(actor, f.ownerId);
    assert.equal(page.records.length, 1); assert.equal(page.records[0].planName, '20-Day Commute · 40 Rides');
    assert.equal(page.records[0].paymentReference, result.record.paymentReference); assert.equal(page.records[0].recordedByName, actor.name);
    assert.equal(page.records[0].before, undefined); assert.equal(page.records[0].operationId, undefined); assert.equal(page.records[0].paymentReferenceKey, undefined);
    assert.equal(page.planSettlementSummary.count, 1); assert.equal(page.ridePlanSummary.plans.length, 0);
  });
  await t.test('different keys cannot close a plan twice and wallet payment references cannot be reused', async () => {
    const f = await fixture(), first = await request(f), second = await request(f);
    const results = await Promise.allSettled([service.recordPayment(actor, f.ownerId, first), service.recordPayment(actor, f.ownerId, second)]);
    assert.equal(results.filter(row => row.status === 'fulfilled').length, 1);
    assert.equal(await Settlement.countDocuments({ entitlementId: f.e._id }), 1);
    const walletOwner = await fixture(), reference = `WALLET-${oid()}`;
    await WalletTransaction.create({ userId: walletOwner.ownerId, amount: 10, type: 'DEBIT', reason: 'ADMIN_SETTLEMENT',
      balanceBefore: 510, balanceAfter: 500, status: 'SUCCESS', settlementReference: reference.toUpperCase(), operationId: `wallet-settlement:${oid()}` });
    await assert.rejects(save(walletOwner, { paymentReference: reference }), { code: 'PAYMENT_ALREADY_RECORDED' });
    assert.equal((await M.Entitlement.findById(walletOwner.e._id)).status, 'ACTIVE');
  });
  await t.test('concurrent wallet and plan records share one external-payment reference claim', async () => {
    const f = await fixture(), walletOwner = await fixture(), reference = `SHARED-${oid()}`;
    const input = await request(f, { paymentReference: reference });
    const results = await Promise.allSettled([service.recordPayment(actor, f.ownerId, input),
      require('../wallet/settlements').recordPayment(actor, walletOwner.ownerId, { amountPaise: 10000,
        method: 'UPI', paymentReference: reference, note: 'External wallet refund', idempotencyKey: `wallet-${oid()}` })]);
    assert.equal(results.filter(row => row.status === 'fulfilled').length, 1);
    const won = results[0].status === 'fulfilled';
    assert.equal((await M.Entitlement.findById(f.e._id)).status, won ? 'CANCELLED' : 'ACTIVE');
    assert.equal(await wallet(walletOwner), won ? 500 : 400);
    assert.equal(await require('../wallet/externalPaymentReference').countDocuments({ reference: reference.toUpperCase() }), 1);
  });
  await t.test('new plan closure notices use the existing Android and iOS delivery paths without duplicate inbox entries', async sub => {
    const PassengerNotification = require('../models/PassengerNotification');
    const helper = require('../utils/passengerNotificationHelper'), push = require('../utils/fcmService');
    await PassengerNotification.init(); await M.Outbox.deleteMany({});
    const delivered = [];
    sub.mock.method(helper, 'createPassengerNotification', async ({ passengerId, push: sendPush, ...input }) => {
      assert.equal(sendPush, false); return PassengerNotification.create({ passengerId, ...input });
    });
    sub.mock.method(push, 'sendPushToPassenger', async (token, payload) => {
      delivered.push({ token, payload }); return { sent: true };
    });
    const deliver = require('../ridePlans/services/outboxDelivery').deliverOutbox;
    for (const platform of ['android', 'ios']) {
      const f = await fixture();
      await Passenger.updateOne({ _id: f.ownerId }, { $set: platform === 'android' ? { fcmToken: 'android-fcm-test' } : { expoPushToken: 'ExponentPushToken[ios-test]' } });
      await save(f); assert.equal(await deliver(10), 1);
      const notice = await PassengerNotification.findOne({ passengerId: f.ownerId });
      assert.equal(notice.title, 'Ride plan cancelled'); assert.match(notice.message, /outside QuickShuttle/);
      assert.equal(notice.data.ridePlanEvent, 'PLAN_SETTLED_EXTERNALLY');
      assert.equal(await deliver(10), 0); assert.equal(await PassengerNotification.countDocuments({ passengerId: f.ownerId }), 1);
    }
    assert.equal(delivered.length, 2); assert.equal(delivered[0].token, 'android-fcm-test');
    assert.equal(delivered[1].payload.expoPushToken, 'ExponentPushToken[ios-test]');
    assert.ok(delivered.every(item => item.payload.data.channelId === 'passenger-notifications'));
  });
});
