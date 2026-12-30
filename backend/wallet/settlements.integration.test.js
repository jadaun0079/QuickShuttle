const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Passenger = require('../models/Passenger');
const WalletTransaction = require('../models/WalletTransaction');
const { strictTransaction } = require('../ridePlans/transaction');
const { recordPayment, history, loadWalletSettlementTotals } = require('./settlements');
const S = require('./settlementConstants');
const uri = process.env.WALLET_SETTLEMENT_TEST_MONGO_URI;
const oid = () => new mongoose.Types.ObjectId();

test('wallet settlement preserves real financial transactions and audit records', { skip: !uri }, async t => {
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:27184\/wallet_settlement_test_[a-z0-9_]+\?replicaSet=walletSettlementTest$/);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  t.after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
  await Promise.all([Passenger.init(), WalletTransaction.init()]);
  const actor = { _id: oid(), name: 'Test finance admin', adminRole: 'superadmin' };
  const owner = async balance => { const _id = oid(); await Passenger.collection.insertOne({ _id, name: 'Settlement test', phone: String(_id), walletBalance: balance }); return _id; };
  const payload = (amountPaise, reference = `UTR-${oid()}`) => ({ amountPaise, method: 'UPI', paymentReference: reference, idempotencyKey: `record-${oid()}`, note: 'Test payment recorded externally' });
  const balance = async id => (await Passenger.findById(id).lean()).walletBalance;

  await t.test('partial then full settlement empties only the chosen wallet with exact audit snapshots', async () => {
    const id = await owner(1500), other = await owner(900), first = payload(100000);
    const result = await recordPayment(actor, id, first);
    assert.equal(result.walletBalance, 500); assert.equal(result.walletSettlementSummary.amountPaise, 100000);
    assert.equal(result.record.balanceBefore, 1500); assert.equal(result.record.balanceAfter, 500);
    assert.equal(String(result.record.settlement.recordedBy), String(actor._id));
    assert.equal(result.record.settlement.recordedByName, actor.name);
    assert.equal(result.record.settlement.paymentReference, first.paymentReference);
    assert.equal(result.record.reason, S.REASON); assert.equal(result.record.type, 'DEBIT');
    await recordPayment(actor, id, payload(50000));
    assert.equal(await balance(id), 0); assert.equal(await balance(other), 900);
    const page = await history(actor, id);
    assert.equal(page.walletSettlementSummary.amountPaise, 150000); assert.equal(page.records.length, 2);
    const totals = await loadWalletSettlementTotals([id, other]);
    assert.equal(totals.get(String(id)).count, 2); assert.equal(totals.has(String(other)), false);
  });
  await t.test('simultaneous retries and later retries after another debit never duplicate a payout', async () => {
    const id = await owner(200), input = payload(5000);
    const results = await Promise.all(Array.from({ length: 5 }, () => recordPayment(actor, id, input)));
    assert.equal(await balance(id), 150); assert.equal(await WalletTransaction.countDocuments({ userId: id }), 1);
    assert.equal(results.filter(row => !row.replayed).length, 1);
    await recordPayment(actor, id, payload(2500));
    assert.equal((await recordPayment(actor, id, input)).walletBalance, 125);
    await assert.rejects(recordPayment(actor, id, { ...input, amountPaise: 5100 }), { code: 'IDEMPOTENCY_CONFLICT' });
    assert.equal(await balance(id), 125);
  });
  await t.test('a reference cannot pay out twice even across admins, request keys, case or passenger accounts', async () => {
    const a = await owner(500), b = await owner(500), input = payload(10000);
    const results = await Promise.allSettled([recordPayment(actor, a, input), recordPayment({ ...actor, _id: oid() }, b, { ...input, idempotencyKey: `other-${oid()}` })]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(await balance(a) + await balance(b), 900);
    await assert.rejects(recordPayment(actor, b, { ...input, paymentReference: input.paymentReference.toLowerCase(), idempotencyKey: `other-${oid()}` }), { code: 'PAYMENT_ALREADY_RECORDED' });
  });
  await t.test('simultaneous settlements and concurrent booking debits cannot overdraw the wallet', async () => {
    const id = await owner(150);
    const attempts = await Promise.allSettled([recordPayment(actor, id, payload(10000)), recordPayment(actor, id, payload(10000))]);
    assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 1); assert.equal(await balance(id), 50);
    const bookingOwner = await owner(150);
    const book = () => strictTransaction(async session => {
      const before = await Passenger.findOneAndUpdate({ _id: bookingOwner, walletBalance: { $gte: 60 } }, { $inc: { walletBalance: -60 } }, { session, returnDocument: 'before' }).lean();
      if (!before) throw new Error('Insufficient balance for booking');
      await WalletTransaction.create([{ userId: bookingOwner, amount: 60, type: 'DEBIT', reason: 'BOOKING', balanceBefore: before.walletBalance, balanceAfter: before.walletBalance - 60, status: 'SUCCESS' }], { session });
    });
    const competing = await Promise.allSettled([recordPayment(actor, bookingOwner, payload(10000)), book()]);
    assert.equal(competing.filter(r => r.status === 'fulfilled').length, 1);
    assert.ok([50, 90].includes(await balance(bookingOwner)));
  });
  await t.test('ledger failure rolls back the debit, and paise arithmetic does not leave floating-point dust', async t => {
    const id = await owner(0.30);
    const mock = t.mock.method(WalletTransaction, 'create', async () => { throw new Error('Simulated ledger failure'); });
    await assert.rejects(recordPayment(actor, id, payload(10)), /Simulated ledger failure/);
    assert.equal(await balance(id), 0.30); mock.mock.restore();
    await recordPayment(actor, id, payload(10)); await recordPayment(actor, id, payload(20));
    assert.equal(await balance(id), 0);
    await assert.rejects(recordPayment(actor, id, payload(1)), { code: 'INSUFFICIENT_WALLET_BALANCE' });
  });
  await t.test('passenger ledger reads omit internal audit fields and history pagination remains owner-scoped', async () => {
    const id = await owner(120), other = await owner(10);
    for (let i = 0; i < 12; i++) await recordPayment(actor, id, payload(100));
    await recordPayment(actor, other, payload(100));
    const first = await history(actor, id), second = await history(actor, id, 2);
    assert.equal(first.records.length, 10); assert.equal(second.records.length, 2); assert.equal(first.totalPages, 2);
    assert.ok([...first.records, ...second.records].every(row => String(row.userId) === String(id)));
    const passengerRow = await WalletTransaction.findOne({ userId: id }).lean();
    assert.equal(passengerRow.settlement.note, undefined); assert.equal(passengerRow.settlement.recordedBy, undefined);
    assert.equal(passengerRow.settlement.recordedByName, undefined); assert.equal(passengerRow.settlementReference, undefined);
    assert.ok(passengerRow.settlement.paymentReference); assert.equal(passengerRow.settlement.method, 'UPI');
  });
});
