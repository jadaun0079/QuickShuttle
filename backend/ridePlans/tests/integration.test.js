const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const M = require('../models');
const Booking = require('../../models/Booking');
const Passenger = require('../../models/Passenger');
const Schedule = require('../../models/Schedule');
const JourneyInstance = require('../../models/JourneyInstance');
const Route = require('../../models/Route');
const Bus = require('../../models/Bus');
const Driver = require('../../models/Driver');
const Transaction = require('../../models/Transaction');
const { strictTransaction } = require('../transaction');
const { validity, conservation } = require('../rules');
const { move } = require('../services/ledger');
const quotes = require('../services/quotes');
const reservations = require('../services/reservations');
const purchases = require('../services/purchases');
const { boardReservation } = require('../services/boarding');
const oid = () => new mongoose.Types.ObjectId();
const uri = process.env.RIDE_PLANS_TEST_MONGO_URI;
test('actual replica-set transactions enforce credits, seats, callbacks, cancellation and legacy coexistence', { skip: !uri }, async (t) => {
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:27173\/rideplans_test_[a-z0-9_]+\?replicaSet=rideplansTest$/);
  for (const flag of ['SALES', 'REDEMPTION', 'CASH_RESERVATIONS', 'FLEXI', 'CANCELLATION', 'DRIVER_SCAN', 'GATEWAY_READY', 'DRIVER_READY', 'JOBS_READY']) process.env[`RIDE_PLANS_${flag}`] = 'true';
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  t.after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
  await Promise.all([...Object.values(M), Booking, Transaction].map((Model) => Model.init()));
  const driver = oid(), owner = oid(), other = oid(), routeId = oid(), busId = oid(), scheduleId = oid(), journeyId = oid();
  const start = new Date(Date.now() + 4 * 3600000), end = new Date(start.getTime() + 3600000);
  await Passenger.collection.insertMany([{ _id: owner, name: 'Test Account', phone: '9999999991' }, { _id: other, name: 'Second Account', phone: '9999999992' }]);
  await Driver.collection.insertOne({ _id: driver, name: 'Test Driver', phone: '9999999990' });
  await Route.collection.insertOne({ _id: routeId, routeName: 'Test Corridor', ridePlanEligible: true, ridePlanCategory: 'COMMUTE',
    source: { name: 'Home', stopKey: 'A', lat: 28, lng: 77 }, destination: { name: 'Office', stopKey: 'B', lat: 29, lng: 78 },
    ridePlanFareTax: { configured: true, inclusive: true, rateBps: 0, code: 'TEST_EXEMPT' },
    stops: [{ stopKey: 'A', name: 'Home', lat: 28, lng: 77, time_from_prev_mins: 0, price_from_prev: 0 },
      { stopKey: 'B', name: 'Office', lat: 29, lng: 78, time_from_prev_mins: 60, price_from_prev: 200 }] });
  await Bus.collection.insertOne({ _id: busId, busName: 'Test Bus', busNumber: 'TEST1', isShuttle: false, totalCapacity: 2,
    seatLayout: [{ seatNumber: 'A1', type: 'Seater' }, { seatNumber: 'A2', type: 'Seater' }] });
  await Schedule.collection.insertOne({ _id: scheduleId, routeId, busId, driverId: driver, departureDate: start, arrivalDate: end,
    isRecurring: true, recurringDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], status: 'ACTIVE', isEnabled: true,
    tripDirection: 'OUTBOUND', ridePlanService: { enabled: true, timezone: 'Asia/Kolkata', shiftKey: 'MORNING', serviceCategory: 'COMMUTE' } });
  await JourneyInstance.collection.insertOne({ _id: journeyId, scheduleId, routeId, busId, driverId: driver, date: start,
    plannedDepartureTime: start, plannedArrivalTime: end, status: 'SCHEDULED', assignmentVersion: 1 });
  const makeEntitlement = async (who, cap = 10) => {
    const e = await M.Entitlement.create({ ownerId: who, kind: 'FLEXIBLE_PACK', status: 'ACTIVE', creditCap: cap,
      scope: { type: 'ALL_ELIGIBLE', includeReverse: true }, rules: { bookingHorizonDays: 5 }, productSnapshot: { name: 'Test Pack', validityDays: 30 }, ...validity(new Date(), 30) });
    await strictTransaction((session) => move(e._id, { available: cap }, { session, businessKey: `grant:${e._id}`, event: 'GRANT', grantedDelta: cap }));
    return e;
  };
  const e = await makeEntitlement(owner, 1), e2 = await makeEntitlement(other, 10);
  const input = (entitlementId, seatId) => ({ funding: { type: 'ENTITLEMENT', entitlementId }, legs: [{ journeyInstanceId: journeyId, pickupStopKey: 'A', dropStopKey: 'B', seatId }] });
  await t.test('last credit on two devices yields one reservation, one projection and conserved balance', async () => {
    const [q1, q2] = await Promise.all([quotes.rideQuote(owner, input(e._id, 'A1')), quotes.rideQuote(owner, input(e._id, 'A2'))]);
    const result = await Promise.allSettled([reservations.reserve(owner, { quoteId: q1._id, idempotencyKey: 'concurrent-ride-one' }),
      reservations.reserve(owner, { quoteId: q2._id, idempotencyKey: 'concurrent-ride-two' })]);
    assert.equal(result.filter((r) => r.status === 'fulfilled').length, 1, JSON.stringify(result));
    assert.equal(await M.Reservation.countDocuments({ ownerId: owner }), 1);
    assert.equal(await Booking.countDocuments({ customerId: owner, entitlementVersion: 2 }), 1);
    const current = await M.Entitlement.findById(e._id); assert.equal(current.balances.reserved, 1); assert.equal(conservation(current), true);
    const successIndex = result.findIndex((r) => r.status === 'fulfilled'), q = [q1, q2][successIndex];
    const retry = await reservations.reserve(owner, { quoteId: q._id, idempotencyKey: successIndex === 0 ? 'concurrent-ride-one' : 'concurrent-ride-two' });
    assert.equal(retry.reservations.length, 1); assert.equal(await M.Ledger.countDocuments({ entitlementId: e._id, event: 'RIDE_RESERVED' }), 1);
  });
  let original;
  await t.test('early cancellation returns one unit, keeps fee separate and blocks new bookings', async () => {
    original = await M.Reservation.findOne({ ownerId: owner });
    const preview = await quotes.cancellationQuote(owner, original._id);
    const result = await reservations.cancel(owner, original._id, { quoteId: preview._id, idempotencyKey: 'cancel-ride-one' });
    assert.equal(result.fee.grossPaise, 5900); assert.equal(result.entitlement.balances.available, 1);
    assert.equal((await Booking.findById(original.bookingId)).bookingStatus, 'Cancelled');
    const retry = await reservations.cancel(owner, original._id, { quoteId: preview._id, idempotencyKey: 'cancel-ride-one' });
    assert.equal(String(retry.fee._id), String(result.fee._id));
    await assert.rejects(quotes.rideQuote(owner, input(e._id, 'A1')), { code: 'FEE_PAYMENT_REQUIRED' });
    await M.Fee.updateMany({ ownerId: owner }, { $set: { state: 'WAIVED', waiverReason: 'Test waiver' } });
  });
  await t.test('legacy monthly seat ownership prevents a V2 sale on the same dated seat', async () => {
    const legacy = await Booking.create({ customerId: oid(), scheduleId, journeyInstanceId: journeyId, planType: 'MONTHLY', commuteDirection: 'OUTBOUND',
      validFrom: new Date(Date.now() - 86400000), validUntil: new Date(Date.now() + 30 * 86400000), runningDaysSnapshot: ['All Days'],
      pnrNumber: 'LEGACY-UNCHANGED', qrCodeHash: 'legacy-qr', paymentStatus: 'Completed', bookingStatus: 'Confirmed', totalAmount: 500,
      boardingStop: { name: 'Home', lat: 28, lng: 77 }, dropStop: { name: 'Office', lat: 29, lng: 78 },
      seatNumbers: [{ seatNumber: 'A1', status: 'Confirmed' }] });
    const q = await quotes.rideQuote(other, input(e2._id, 'A1'));
    await assert.rejects(reservations.reserve(other, { quoteId: q._id, idempotencyKey: 'legacy-conflict' }), { code: 'SEAT_UNAVAILABLE' });
    assert.equal((await Booking.findById(legacy._id)).qrCodeHash, 'legacy-qr');
    await Booking.updateOne({ _id: legacy._id }, { $set: { bookingStatus: 'Cancelled' } });
  });
  await t.test('same seat concurrency has one owner and failed acquisition leaves credits unchanged', async () => {
    const q1 = await quotes.rideQuote(owner, input(e._id, 'A1')), q2 = await quotes.rideQuote(other, input(e2._id, 'A1'));
    const result = await Promise.allSettled([reservations.reserve(owner, { quoteId: q1._id, idempotencyKey: 'same-seat-first' }),
      reservations.reserve(other, { quoteId: q2._id, idempotencyKey: 'same-seat-second' })]);
    assert.equal(result.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(await Booking.countDocuments({ journeyInstanceId: journeyId, bookingStatus: 'Confirmed', 'seatNumbers.seatNumber': 'A1' }), 1);
    for (const id of [e._id, e2._id]) assert.equal(conservation(await M.Entitlement.findById(id)), true);
  });
  await t.test('boarding is single-use and does not debit available credits a second time', async () => {
    const r = await M.Reservation.findOne({ state: 'CONFIRMED' }), entitlement = await M.Entitlement.findById(r.entitlementId), before = entitlement.balances.available;
    await JourneyInstance.updateOne({ _id: journeyId }, { $set: { status: 'ONGOING' } });
    const first = await boardReservation({ reservationId: r._id, journeyInstanceId: journeyId, driverId: driver, operationKey: 'scan-first-operation' });
    const second = await boardReservation({ reservationId: r._id, journeyInstanceId: journeyId, driverId: driver, operationKey: 'scan-repeat-operation' });
    assert.equal(first.alreadyBoarded, false); assert.equal(second.alreadyBoarded, true);
    const after = await M.Entitlement.findById(r.entitlementId); assert.equal(after.balances.available, before); assert.equal(after.balances.used, 1);
    assert.equal(await M.BoardingClaim.countDocuments({ reservationId: r._id }), 1);
    await JourneyInstance.updateOne({ _id: journeyId }, { $set: { status: 'SCHEDULED' } });
  });
  await t.test('duplicate verified pack capture produces one purchase receipt and entitlement', async (sub) => {
    const buyer = oid(); await Passenger.collection.insertOne({ _id: buyer, name: 'Buyer', phone: '9999999993' });
    const policy = await M.Policy.create({ type: 'ride-pack', version: 'test-v1', body: 'Test terms', contentHash: 'hash', status: 'PUBLISHED', legalConfigured: true });
    const product = await M.ProductVersion.create({ code: 'TEST_PACK', version: 1, name: 'Test 5 rides', productFamily: 'RIDE_PACK',
      entitlementKind: 'FLEXIBLE_PACK', status: 'PUBLISHED', creditCap: 5, validityDays: 30, scope: { type: 'ALL_ELIGIBLE' },
      rules: { activationMode: 'ON_PURCHASE' }, policyIds: [policy._id] });
    await M.PriceVersion.create({ productVersionId: product._id, amountPaise: 92500, status: 'PUBLISHED', tax: { configured: true, inclusive: true, rateBps: 0, code: 'TEST_EXEMPT' } });
    const provider = require('../../utils/phonePeClient');
    sub.mock.method(provider, 'initiatePhonePePayment', async (input) => ({ checkoutMode: 'HOSTED', paymentUrl: 'https://example.test/test-checkout', merchantTransactionId: input.merchantTransactionId }));
    sub.mock.method(provider, 'getPhonePeTransactionStatus', async (id) => ({ state: 'COMPLETED', amount: 92500, merchantTransactionId: id, providerTransactionId: 'TEST_CAPTURE' }));
    const q = await quotes.purchaseQuote(buyer, { productVersionId: product._id });
    const checkout = await purchases.purchase(buyer, { quoteId: q._id, acceptedPolicyVersions: [String(policy._id)], idempotencyKey: 'purchase-pack-test' });
    assert.equal(await M.Reservation.countDocuments({ ownerId: buyer }), 0);
    await purchases.settleVerifiedOrder(checkout.purchase.providerOrderId); await purchases.settleVerifiedOrder(checkout.purchase.providerOrderId);
    assert.equal(await M.Entitlement.countDocuments({ ownerId: buyer }), 1);
    const pack = await M.Entitlement.findOne({ ownerId: buyer }); assert.equal(pack.balances.available, 5); assert.equal(conservation(pack), true);
    assert.equal(await M.Ledger.countDocuments({ entitlementId: pack._id, event: 'PURCHASE_ACTIVATED' }), 1);
  });
  await t.test('queued pack waits while all credits are reserved and activates once after actual final use', async () => {
    const who = oid(), source = await makeEntitlement(who, 1);
    const successor = await M.Entitlement.create({ ownerId: who, kind: 'FLEXIBLE_PACK', status: 'QUEUED', predecessorId: source._id,
      productSnapshot: { name: 'Waiting Pack', validityDays: 30 }, creditCap: 5, scope: { type: 'ALL_ELIGIBLE' }, rules: {}, ...validity(new Date(), 30) });
    const { activateNext } = require('../services/ledger');
    await strictTransaction(async (session) => {
      const reserved = await move(source._id, { available: -1, reserved: 1 }, { session, businessKey: 'queue-test-reserve', event: 'TEST_RESERVATION' });
      await activateNext(reserved, session);
    });
    assert.equal((await M.Entitlement.findById(successor._id)).status, 'QUEUED');
    await strictTransaction(async (session) => {
      const settled = await move(source._id, { reserved: -1, used: 1 }, { session, businessKey: 'queue-test-use', event: 'TEST_USED' });
      await activateNext(settled, session); await activateNext(settled, session);
    });
    const after = await M.Entitlement.findById(successor._id);
    assert.equal(after.status, 'ACTIVE'); assert.equal(after.balances.available, 5); assert.equal(conservation(after), true);
    assert.equal(await M.Ledger.countDocuments({ entitlementId: after._id, event: 'ACTIVATED' }), 1);
  });
  await t.test('fee gateway failures keep cancellation completed and verified retry settles only one fee', async (sub) => {
    const r = original, fee = await M.Fee.findOne({ ownerId: owner });
    await M.Fee.updateOne({ _id: fee._id }, { $set: { state: 'ASSESSED', paidPaise: 0 } });
    const fundingPreview = await require('../services/fees').paymentQuote(owner, fee._id, {});
    assert.equal(fundingPreview.amountPaise, 5900); assert.equal(fundingPreview.feeBasePaise, 5000); assert.equal(fundingPreview.feeTaxPaise, 900);
    assert.equal(await M.Purchase.countDocuments({ feeId: fee._id }), 0);
    const provider = require('../../utils/phonePeClient');
    sub.mock.method(provider, 'initiatePhonePePayment', async () => { throw new Error('Test provider unavailable'); });
    await assert.rejects(require('../services/fees').paymentOrder(owner, fee._id, { idempotencyKey: 'fee-failed-checkout' }), { code: 'PAYMENT_INITIALIZATION_FAILED' });
    assert.equal((await M.Reservation.findById(r._id)).state, 'CANCELLED_PASSENGER');
    assert.equal((await M.Fee.findById(fee._id)).state, 'ASSESSED');
    sub.mock.method(provider, 'initiatePhonePePayment', async (input) => ({ checkoutMode: 'HOSTED', paymentUrl: 'https://example.test/fee', merchantTransactionId: input.merchantTransactionId }));
    sub.mock.method(provider, 'getPhonePeTransactionStatus', async (id) => ({ state: 'COMPLETED', amount: 5900, merchantTransactionId: id, providerTransactionId: 'TEST_FEE' }));
    const checkout = await require('../services/fees').paymentOrder(owner, fee._id, { idempotencyKey: 'fee-retry-checkout' });
    await purchases.settleVerifiedOrder(checkout.purchase.providerOrderId); await purchases.settleVerifiedOrder(checkout.purchase.providerOrderId);
    assert.equal((await M.Fee.findById(fee._id)).state, 'PAID');
    assert.equal((await M.Fee.findById(fee._id)).paidPaise, 5900);
    assert.equal(await M.Outbox.countDocuments({ businessKey: `fee-paid:${fee._id}`, type: 'FEE_PAID' }), 1);
  });
  await t.test('operator cancellation after expiry grants one separate compensation and preserves source expiry', async () => {
    const who = oid(), e = await makeEntitlement(who, 1), originalExpiry = new Date(Date.now() - 1);
    await M.Entitlement.updateOne({ _id: e._id }, { $set: { expiresAt: originalExpiry } });
    await strictTransaction((session) => move(e._id, { available: -1, reserved: 1 }, { session, businessKey: 'operator-expired-reserve', event: 'TEST_RESERVED' }));
    const r = await M.Reservation.create({ ownerId: who, entitlementId: e._id, fundingType: 'ENTITLEMENT', state: 'CONFIRMED',
      leg: { journeyInstanceId: oid(), pickupAt: start, dropAt: end, serviceDateKey: '2026-11-03', shiftKey: 'OPERATOR_TEST' },
      pnrNumber: 'OPERATOR-EXPIRED-TEST', sourceSnapshot: {} });
    await require('../services/remedies').remedyJourney({ journeyInstanceId: r.leg.journeyInstanceId, reason: 'Test operator cancellation', eventId: 'operator-test' });
    await require('../services/remedies').remedyJourney({ journeyInstanceId: r.leg.journeyInstanceId, reason: 'Duplicate event', eventId: 'operator-test' });
    assert.equal(await M.Entitlement.countDocuments({ sourceReservationId: r._id, kind: 'COMPENSATION' }), 1);
    const source = await M.Entitlement.findById(e._id); assert.equal(source.expiresAt.getTime(), originalExpiry.getTime());
    assert.equal(source.balances.expired, 1); assert.equal(conservation(source), true);
  });
  await t.test('cash early cancellation snapshots 5900 fee and 14100 refund, provider retries cannot over-refund', async (sub) => {
    const who = oid(); await Passenger.collection.insertOne({ _id: who, name: 'Cash Account', phone: '9999999994' });
    for (const type of ['cancellation', 'general-terms']) await M.Policy.create({ type, version: 'test-cash-v1', body: 'Cash test terms', contentHash: `hash-${type}`,
      status: 'PUBLISHED', legalConfigured: true, effectiveAt: new Date(Date.now() - 1000) });
    await Booking.updateMany({ journeyInstanceId: journeyId }, { $set: { bookingStatus: 'Cancelled', 'seatNumbers.$[].status': 'Cancelled' } });
    const provider = require('../../utils/phonePeClient');
    sub.mock.method(provider, 'initiatePhonePePayment', async (input) => ({ checkoutMode: 'HOSTED', paymentUrl: 'https://example.test/cash', merchantTransactionId: input.merchantTransactionId }));
    sub.mock.method(provider, 'getPhonePeTransactionStatus', async (id) => ({ state: 'COMPLETED', amount: 20000, merchantTransactionId: id, providerTransactionId: 'TEST_CASH' }));
    const q = await quotes.rideQuote(who, { funding: { type: 'CASH' }, legs: [{ journeyInstanceId: journeyId, pickupStopKey: 'A', dropStopKey: 'B', seatId: 'A2' }] });
    const checkout = await reservations.reserve(who, { quoteId: q._id, acceptedPolicyVersions: q.policies.map((p) => p.id), idempotencyKey: 'cash-reservation-test' });
    await purchases.settleVerifiedOrder(checkout.purchase.providerOrderId);
    const r = await M.Reservation.findOne({ ownerId: who }), preview = await quotes.cancellationQuote(who, r._id);
    const result = await reservations.cancel(who, r._id, { quoteId: preview._id, idempotencyKey: 'cash-cancel-test' });
    assert.equal(result.refund.amountPaise, 14100); assert.equal(result.fee.grossPaise, 5900); assert.equal(result.fee.state, 'PAID');
    const requests = [];
    sub.mock.method(provider, 'initiatePhonePeRefund', async (input) => { requests.push(input); return { state: 'COMPLETED', amount: input.amountPaise }; });
    sub.mock.method(provider, 'getPhonePeRefundStatus', async () => ({ state: 'COMPLETED', amount: 14100 }));
    await require('../services/refunds').reconcileRefund(result.refund._id); await require('../services/refunds').reconcileRefund(result.refund._id);
    assert.equal(requests.length, 1); assert.equal((await M.Purchase.findById(checkout.purchase._id)).refundPaise, 14100);
    const detail = await purchases.purchaseDetail(who, checkout.purchase._id);
    assert.equal(detail.receipt.totalPaise, 20000); assert.equal(detail.receipt.basePaise, 20000); assert.equal(detail.receipt.taxPaise, 0);
    assert.equal(detail.receipt.sources[0].refundedPaise, 14100); assert.equal(detail.refunds[0].state, 'COMPLETED');
  });
  await t.test('wallet split debit and proportional refund are atomic and source-capped', async (sub) => {
    process.env.WALLET_FEATURE_ENABLED = 'true'; process.env.RIDE_PLANS_WALLET_READY = 'true';
    const who = oid(); await Passenger.collection.insertOne({ _id: who, name: 'Split Account', phone: '9999999995', walletBalance: 100 });
    const provider = require('../../utils/phonePeClient'), starts = [];
    sub.mock.method(provider, 'initiatePhonePePayment', async (input) => { starts.push(input); return { checkoutMode: 'HOSTED', paymentUrl: 'https://example.test/split', merchantTransactionId: input.merchantTransactionId }; });
    sub.mock.method(provider, 'getPhonePeTransactionStatus', async (id) => ({ state: 'COMPLETED', amount: 15000, merchantTransactionId: id, providerTransactionId: 'TEST_SPLIT' }));
    const q = await quotes.rideQuote(who, { funding: { type: 'CASH' }, walletPaise: 5000,
      legs: [{ journeyInstanceId: journeyId, pickupStopKey: 'A', dropStopKey: 'B', seatId: 'A2' }] });
    await assert.rejects(reservations.reserve(who, { quoteId: q._id, idempotencyKey: 'split-no-consent' }), { code: 'WALLET_CONSENT_REQUIRED' });
    const input = { quoteId: q._id, acceptedPolicyVersions: q.policies.map((p) => p.id), walletConsent: true, idempotencyKey: 'split-reserve-test' };
    const checkout = await reservations.reserve(who, input); await reservations.reserve(who, input);
    assert.equal(starts[0].amountPaise, 15000); assert.equal((await Passenger.findById(who)).walletBalance, 50);
    await purchases.settleVerifiedOrder(checkout.purchase.providerOrderId);
    const r = await M.Reservation.findOne({ ownerId: who }), preview = await quotes.cancellationQuote(who, r._id);
    const result = await reservations.cancel(who, r._id, { quoteId: preview._id, idempotencyKey: 'split-cancel-test' });
    const gatewayRefund = result.refund.allocations.find((a) => a.source === 'PHONEPE').refundPaise;
    const walletRefund = result.refund.allocations.find((a) => a.source === 'WALLET').refundPaise;
    assert.equal(gatewayRefund, 10575); assert.equal(walletRefund, 3525);
    sub.mock.method(provider, 'initiatePhonePeRefund', async (input) => ({ state: 'COMPLETED', amount: input.amountPaise }));
    sub.mock.method(provider, 'getPhonePeRefundStatus', async () => ({ state: 'COMPLETED', amount: gatewayRefund }));
    await require('../services/refunds').reconcileRefund(result.refund._id); await require('../services/refunds').reconcileRefund(result.refund._id);
    assert.equal((await Passenger.findById(who)).walletBalance, 85.25);
    assert.equal(await require('../../models/WalletTransaction').countDocuments({ userId: who, type: 'DEBIT' }), 1);
    assert.equal(await require('../../models/WalletTransaction').countDocuments({ userId: who, type: 'CREDIT' }), 1);
  });
  await t.test('full wallet checkout settles without PhonePe and initialization failure releases split wallet once', async (sub) => {
    const who = oid(); await Passenger.collection.insertOne({ _id: who, name: 'Wallet Account', phone: '9999999996', walletBalance: 500 });
    const provider = require('../../utils/phonePeClient');
    const calls = sub.mock.method(provider, 'initiatePhonePePayment', async () => { throw new Error('No provider expected for full wallet'); });
    const q = await quotes.rideQuote(who, { funding: { type: 'CASH' }, walletPaise: 20000,
      legs: [{ journeyInstanceId: journeyId, pickupStopKey: 'A', dropStopKey: 'B', seatId: 'A2' }] });
    const checkout = await reservations.reserve(who, { quoteId: q._id, acceptedPolicyVersions: q.policies.map((p) => p.id), walletConsent: true, idempotencyKey: 'wallet-full-reserve' });
    assert.equal(checkout.purchase.state, 'FULFILLED'); assert.equal(calls.mock.callCount(), 0);
    assert.equal((await Passenger.findById(who)).walletBalance, 300);
    const r = await M.Reservation.findOne({ ownerId: who });
    await require('../services/remedies').remedyJourney({ journeyInstanceId: journeyId, reason: 'Test operator cancellation', eventId: 'wallet-operator' });
    const refund = await M.RefundOperation.findOne({ reservationId: r._id });
    await require('../services/refunds').reconcileRefund(refund._id);
    assert.equal((await Passenger.findById(who)).walletBalance, 500);
    const retryQuote = await quotes.rideQuote(who, { funding: { type: 'CASH' }, walletPaise: 5000,
      legs: [{ journeyInstanceId: journeyId, pickupStopKey: 'A', dropStopKey: 'B', seatId: 'A2' }] });
    await assert.rejects(reservations.reserve(who, { quoteId: retryQuote._id, acceptedPolicyVersions: retryQuote.policies.map((p) => p.id), walletConsent: true,
      idempotencyKey: 'wallet-split-failure' }), { code: 'PAYMENT_INITIALIZATION_FAILED' });
    assert.equal((await Passenger.findById(who)).walletBalance, 500);
    const pending = await M.Purchase.findOne({ ownerId: who, state: 'FAILED' });
    await strictTransaction((session) => require('../services/funding').releaseWallet(pending, session));
    assert.equal((await Passenger.findById(who)).walletBalance, 500);
  });
  await t.test('public catalogue hides draft prices and HTTP ownership/RBAC/publish validation are enforced', async () => {
    const express = require('express'), jwt = require('jsonwebtoken'), Admin = require('../../models/Admin');
    const secret = process.env.JWT_SECRET; process.env.JWT_SECRET = 'isolated-rideplans-tests-secret';
    const adminId = oid(), supportId = oid();
    await Admin.collection.insertMany([{ _id: adminId, name: 'Test Admin', email: 'rideplans-admin@example.test', phone: '9999999901', adminRole: 'superadmin', isActive: true, sessionVersion: 0 },
      { _id: supportId, name: 'Test Support', email: 'rideplans-support@example.test', phone: '9999999902', adminRole: 'support', isActive: true, ridePlanPermissions: ['ride_operations'], sessionVersion: 0 }]);
    await Passenger.updateOne({ _id: owner }, { $set: { isActive: true } });
    const app = express(); app.use(express.json()); app.use('/api/app', require('../routes/passenger')); app.use('/api/admin', require('../routes/admin'));
    const server = await new Promise((resolve) => { const value = app.listen(0, '127.0.0.1', () => resolve(value)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const call = async (path, actor, body) => {
      const token = actor ? jwt.sign({ id: String(actor.id), type: actor.type, sv: 0 }, process.env.JWT_SECRET) : null;
      const response = await fetch(`${base}${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: response.status, body: await response.json() };
    };
    try {
      const actor = { id: adminId, type: 'admin' }, staff = { id: supportId, type: 'admin' };
      const seeded = await call('/api/admin/ride-products/seed-drafts', actor, { reason: 'Isolated sample seed', idempotencyKey: 'http-sample-seed' });
      assert.equal(seeded.status, 200, JSON.stringify(seeded.body));
      assert.equal(seeded.body.data.items.length, 16);
      const publicList = await call('/api/app/ride-products');
      assert.equal(publicList.status, 200); assert.equal(publicList.body.data.products.some((p) => p.code === 'RIDES_5_30D'), false);
      const denied = await call('/api/admin/ride-products', staff); assert.equal(denied.status, 403);
      const access = await call('/api/admin/ride-plan-capabilities', staff); assert.deepEqual(access.body.data.permissions, ['ride_operations']);
      const publish = await call(`/api/admin/ride-products/${seeded.body.data.items[0]._id}/publish`, actor,
        { reason: 'Attempt draft readiness validation', idempotencyKey: 'http-invalid-publish' });
      assert.equal(publish.status, 409); assert.equal(publish.body.code, 'PRODUCT_NOT_READY');
      const foreign = await call(`/api/app/my-entitlements/${e2._id}`, { id: owner, type: 'passenger' }); assert.equal(foreign.status, 404);
      const malformed = await call('/api/app/my-entitlements/not-an-id', { id: owner, type: 'passenger' }); assert.equal(malformed.status, 400);
      assert.equal('stack' in malformed.body, false);
      const sanitized = require('../services/policies').sanitize('<script>alert(1)</script><b>Safe terms</b>'); assert.equal(sanitized, 'Safe terms');
    } finally { await new Promise((resolve) => server.close(resolve)); process.env.JWT_SECRET = secret; }
  });
  await t.test('provider pending is actionable and verified failure releases the original wallet allocation once', async (sub) => {
    const who = oid(); await Passenger.collection.insertOne({ _id: who, name: 'Pending Account', phone: '9999999997', walletBalance: 500 });
    let p;
    await strictTransaction(async (session) => {
      p = await purchases.createOrder({ ownerId: who, kind: 'RIDE_ORDER', amountPaise: 20000,
        snapshot: { paymentAllocation: { walletPaise: 5000 } }, session });
    });
    const provider = require('../../utils/phonePeClient');
    sub.mock.method(provider, 'getPhonePeTransactionStatus', async (id) => ({ state: 'PENDING', amount: 15000, merchantTransactionId: id }));
    await assert.rejects(purchases.settleVerifiedOrder(p.providerOrderId), { code: 'PAYMENT_PENDING', status: 409 });
    assert.equal((await M.Purchase.findById(p._id)).state, 'PAYMENT_PENDING'); assert.equal((await Passenger.findById(who)).walletBalance, 450);
    sub.mock.method(provider, 'getPhonePeTransactionStatus', async (id) => ({ state: 'FAILED', amount: 15000, merchantTransactionId: id }));
    await purchases.settleVerifiedOrder(p.providerOrderId); await purchases.settleVerifiedOrder(p.providerOrderId);
    assert.equal((await M.Purchase.findById(p._id)).state, 'FAILED'); assert.equal((await Passenger.findById(who)).walletBalance, 500);
    assert.equal((await Transaction.findById(p.transactionId)).status, 'failed');
    assert.equal(await require('../../models/WalletTransaction').countDocuments({ userId: who, type: 'CREDIT' }), 1);
  });
  await t.test('job due predicates do not starve a later activation behind healthy active packs', async (sub) => {
    const who = oid();
    for (let i = 0; i < 4; i += 1) await makeEntitlement(oid(), 1);
    const pending = await M.Entitlement.create({ ownerId: who, kind: 'FLEXIBLE_PACK', status: 'PENDING_ACTIVATION', creditCap: 3,
      productSnapshot: { validityDays: 30 }, scope: { type: 'ALL_ELIGIBLE' }, rules: {},
      validFrom: new Date(Date.now() - 1000), expiresAt: new Date(Date.now() + 20 * 86400000) });
    await M.Purchase.updateMany({}, { $set: { nextReconcileAt: new Date(Date.now() + 3600000) } });
    await M.RefundOperation.updateMany({}, { $set: { nextAttemptAt: new Date(Date.now() + 3600000) } });
    await M.Outbox.updateMany({}, { $set: { state: 'DELIVERED' } });
    const result = await require('../jobs').runJobs({ limit: 1 });
    assert.deepEqual(result.errors, []);
    const after = await M.Entitlement.findById(pending._id); assert.equal(after.status, 'ACTIVE'); assert.equal(after.balances.available, 3);
    const nextA = await M.Purchase.create({ ownerId: who, kind: 'RIDE_ORDER', amountPaise: 100, providerOrderId: 'TEST-JOB-FAIR-A', state: 'PAYMENT_PENDING',
      holdExpiresAt: new Date(Date.now() + 60000), allocations: [{ source: 'PHONEPE', amountPaise: 100, providerOrderId: 'TEST-JOB-FAIR-A' }], nextReconcileAt: new Date(Date.now() - 10000) });
    const nextB = await M.Purchase.create({ ownerId: who, kind: 'RIDE_ORDER', amountPaise: 100, providerOrderId: 'TEST-JOB-FAIR-B', state: 'PAYMENT_PENDING',
      holdExpiresAt: new Date(Date.now() + 60000), allocations: [{ source: 'PHONEPE', amountPaise: 100, providerOrderId: 'TEST-JOB-FAIR-B' }], nextReconcileAt: new Date(Date.now() - 9000) });
    const calls = [];
    sub.mock.method(require('../../utils/phonePeClient'), 'getPhonePeTransactionStatus', async (id) => { calls.push(id); return { state: 'PENDING', amount: 100, merchantTransactionId: id }; });
    await require('../jobs').runJobs({ limit: 1 }); await require('../jobs').runJobs({ limit: 1 });
    assert.deepEqual(calls, [nextA.providerOrderId, nextB.providerOrderId]);
  });
  await t.test('same-day replacement preserves one committed credit and original QR, failed acquisition leaves the original intact', async () => {
    const who = oid(), replacementId = oid(), newOriginalId = oid();
    await Passenger.collection.insertOne({ _id: who, name: 'Reschedule Account', phone: '9999999998' });
    const e = await makeEntitlement(who, 3);
    for (const [id, extra] of [[newOriginalId, 60000], [replacementId, 7200000]]) await JourneyInstance.collection.insertOne({ _id: id,
      scheduleId, routeId, busId, driverId: driver, date: new Date(start.getTime() + extra),
      plannedDepartureTime: new Date(start.getTime() + extra), plannedArrivalTime: new Date(end.getTime() + extra), status: 'SCHEDULED', assignmentVersion: 1 });
    const initial = await quotes.rideQuote(who, { funding: { type: 'ENTITLEMENT', entitlementId: e._id },
      legs: [{ journeyInstanceId: newOriginalId, pickupStopKey: 'A', dropStopKey: 'B', seatId: 'A1' }] });
    const result = await reservations.reserve(who, { quoteId: initial._id, idempotencyKey: 'reschedule-original' });
    const id = result.reservations[0]._id, qr = result.reservations[0].qrCodeHash;
    const target = { journeyInstanceId: replacementId, pickupStopKey: 'A', dropStopKey: 'B', seatId: 'A2' };
    const change = await quotes.rescheduleQuote(who, id, { leg: target });
    const moved = await reservations.reschedule(who, id, { quoteId: change._id, idempotencyKey: 'reschedule-success' });
    assert.equal(String(moved.reservation.leg.journeyInstanceId), String(replacementId));
    assert.equal(moved.reservation.qrCodeHash, qr); assert.equal((await M.Entitlement.findById(e._id)).balances.reserved, 1);
    const backQuote = await quotes.rescheduleQuote(who, id, { leg: { ...target, journeyInstanceId: newOriginalId, seatId: 'A1' } });
    await Booking.create({ customerId: oid(), scheduleId, journeyInstanceId: newOriginalId, pnrNumber: 'TARGET-NOW-BOOKED', qrCodeHash: 'unrelated',
      seatNumbers: [{ seatNumber: 'A1', status: 'Confirmed' }], paymentStatus: 'Completed', bookingStatus: 'Confirmed', totalAmount: 200,
      boardingStop: { name: 'Home', lat: 28, lng: 77 }, dropStop: { name: 'Office', lat: 29, lng: 78 } });
    await assert.rejects(reservations.reschedule(who, id, { quoteId: backQuote._id, idempotencyKey: 'reschedule-conflict' }), { code: 'SEAT_UNAVAILABLE' });
    const still = await M.Reservation.findById(id).select('+qrCodeHash'); assert.equal(String(still.leg.journeyInstanceId), String(replacementId)); assert.equal(still.qrCodeHash, qr);
    assert.equal((await M.Entitlement.findById(e._id)).balances.reserved, 1);
  });
  await t.test('lifecycle events are transactional, threshold-based and deduplicated by business identity', async (sub) => {
    const who = oid(), e = await makeEntitlement(who, 3);
    await strictTransaction(async (session) => {
      await move(e._id, { available: -1, reserved: 1 }, { session, businessKey: 'lifecycle-low-crossing', event: 'TEST_RESERVE' });
      await move(e._id, { available: -1, reserved: 1 }, { session, businessKey: 'lifecycle-low-crossing', event: 'TEST_RESERVE' });
      await move(e._id, { available: -1, reserved: 1 }, { session, businessKey: 'lifecycle-low-below', event: 'TEST_RESERVE' });
    });
    assert.equal(await M.Outbox.countDocuments({ ownerId: who, type: 'LOW_BALANCE' }), 1);
    await M.Entitlement.updateOne({ _id: e._id }, { $set: { expiresAt: new Date(Date.now() + 86400000) } });
    await require('../jobs').warnExpiry(e._id); await require('../jobs').warnExpiry(e._id);
    assert.equal(await M.Outbox.countDocuments({ ownerId: who, type: 'EXPIRY_WARNING' }), 1);
    await M.Entitlement.updateOne({ _id: e._id }, { $set: { expiresAt: new Date(Date.now() + 2 * 86400000) } });
    await require('../jobs').warnExpiry(e._id);
    assert.equal(await M.Outbox.countDocuments({ ownerId: who, type: 'EXPIRY_WARNING' }), 2);
    const rollback = await makeEntitlement(oid(), 3);
    await assert.rejects(strictTransaction(async (session) => {
      await move(rollback._id, { available: -1, reserved: 1 }, { session, businessKey: 'lifecycle-rollback', event: 'TEST_RESERVE' });
      throw new Error('Test transaction rollback');
    }), /Test transaction rollback/);
    assert.equal(await M.Outbox.countDocuments({ ownerId: rollback.ownerId, type: 'LOW_BALANCE' }), 0);
    assert.equal((await M.Entitlement.findById(rollback._id)).balances.available, 3);
    const provider = require('../../utils/phonePeClient'); let p;
    await strictTransaction(async (session) => { p = await purchases.createOrder({ ownerId: who, kind: 'PRODUCT_PURCHASE', amountPaise: 20000,
      snapshot: { product: { name: 'Failed Flexi test', productFamily: 'FLEXI', creditCap: 1, validityDays: 30, scope: { type: 'ALL_ELIGIBLE' } },
        ...validity(new Date(), 30), legs: [{ journeyInstanceId: oid() }] }, session }); });
    sub.mock.method(provider, 'getPhonePeTransactionStatus', async (id) => ({ state: 'COMPLETED', amount: 20000, merchantTransactionId: id, providerTransactionId: 'LIFECYCLE_FLEXI' }));
    await purchases.settleVerifiedOrder(p.providerOrderId); await purchases.settleVerifiedOrder(p.providerOrderId);
    assert.equal((await M.Purchase.findById(p._id)).state, 'REFUND_PENDING');
    assert.equal(await M.Entitlement.countDocuments({ purchaseId: p._id }), 0);
    assert.equal(await M.Outbox.countDocuments({ businessKey: `fulfilment-failed:${p._id}`, type: 'FLEXI_FULFILMENT_FAILED' }), 1);
    assert.equal(await M.RefundOperation.countDocuments({ purchaseId: p._id }), 1);
  });
});
