const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const id = number => number.toString(16).padStart(24, '0');
const owner = id(1), other = id(2), purchaseId = id(3), reservationId = id(4), refundId = id(5), bookingId = id(6);
function fixture(data = {}) {
    const queries = [];
    const models = Object.fromEntries(['Booking', 'Refund', 'Purchase', 'Reservation', 'RefundOperation', 'Fee'].map(name => [name, {
        find(filter) {
            queries.push({ name, filter });
            assert.equal(filter[name === 'Booking' ? 'customerId' : name === 'Refund' ? 'passengerId' : 'ownerId'], owner);
            const rows = (data[name] || []).filter(row => Object.entries(filter).every(([key, value]) =>
                value?.$in ? value.$in.map(String).includes(String(row[key])) : String(row[key]) === String(value)));
            return { select() { return this; }, lean: async () => rows };
        },
    }]));
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'transactionContext.js'), 'utf8'), { module, exports: module.exports,
        require(name) {
            if (name === '../ridePlans/models') return models;
            if (name === '../constants/paymentConstants') return { REFUND_SOURCE: { TRIP_CANCELLATION: 'TRIP_CANCELLATION' } };
            if (name === '../ridePlans/constants') return { RESERVATION: { OPERATOR: 'CANCELLED_OPERATOR' } };
            return models[name.split('/').at(-1)];
        } });
    return { attach: rows => module.exports.attachWalletTransactionContexts(owner, rows), queries };
}
function reversalFixture() {
    return {
        Booking: [{ _id: bookingId, customerId: owner, pnrNumber: 'QS-TICKET', bookingStatus: 'Confirmed', totalAmount: 110,
            serviceDateKey: '2026-11-19', boardingStop: { name: 'ABC Park' }, dropStop: { name: 'Puri Pranayam' } }],
        Purchase: [{ _id: purchaseId, ownerId: owner, kind: 'PRODUCT_PURCHASE', amountPaise: 550000,
            snapshot: { product: { name: 'Monthly Flexi Pass' } }, reservationIds: [reservationId] }],
        Reservation: [{ _id: reservationId, ownerId: owner, purchaseId, pnrNumber: 'RP-DIFFERENT', state: 'CANCELLED_OPERATOR',
            amountPaise: 11957, cancellation: { feePaise: 5900 }, sourceSnapshot: { name: 'Monthly Flexi Pass' },
            leg: { pickupStop: { name: 'Spaze Palazo' }, dropStop: { name: 'Civitech Sampriti' }, pickupAt: '2026-11-19T11:55:00Z' } }],
        RefundOperation: [
            { _id: refundId, ownerId: owner, purchaseId, reservationId, amountPaise: 5900, state: 'COMPLETED', businessKey: `operator-reclassify:${reservationId}:remaining-value` },
            { _id: id(7), ownerId: owner, purchaseId, reservationId, amountPaise: 6057, state: 'COMPLETED' },
            { _id: id(8), ownerId: owner, purchaseId, reservationId, amountPaise: 9000, state: 'PROCESSING' },
        ],
        Fee: [{ _id: id(9), ownerId: owner, reservationId, businessKey: `cancel:${reservationId}:fee`, paidPaise: 5900, state: 'REVERSED' }],
    };
}
test('wallet debit and fee reversal resolve to their own trips, preserving exact money and ledger fields', async () => {
    const f = fixture(reversalFixture());
    const rows = [{ _id: id(10), amount: 59, reason: 'REFUND', type: 'CREDIT', referenceId: refundId, operationId: `rideplan-refund:${refundId}:wallet` },
        { _id: id(11), amount: 110, reason: 'BOOKING', type: 'DEBIT', referenceId: bookingId, operationId: `booking:${bookingId}` }];
    const before = JSON.stringify(rows), result = await f.attach(rows);
    assert.equal(result[0].context.kind, 'FEE_REFUND');
    assert.equal(result[0].context.pnrNumber, 'RP-DIFFERENT');
    assert.equal(result[0].context.planName, 'Monthly Flexi Pass');
    assert.equal(result[0].context.routeLabel, 'Spaze Palazo → Civitech Sampriti');
    assert.equal(result[0].context.paidAmount, 119.57);
    assert.equal(result[0].context.totalRefundedAmount, 119.57);
    assert.equal(result[0].context.feeAmount, 0);
    assert.equal(result[1].context.pnrNumber, 'QS-TICKET');
    assert.equal(result[1].context.bookingStatus, 'Confirmed');
    assert.equal(result[1].context.serviceDateKey, '2026-11-19');
    assert.equal(result[1].context.paidAmount, 110);
    assert.equal(JSON.stringify(rows), before);
    assert.deepEqual(result.map(({ context, ...row }) => row), rows);
    assert.ok(f.queries.length <= 8);
});
test('another passenger or an unknown reference never reveals a trip or matches by equal amount', async () => {
    const data = reversalFixture(); data.Booking[0].customerId = other; data.RefundOperation.forEach(row => { row.ownerId = other; });
    const f = fixture(data), result = await f.attach([
        { amount: 110, referenceId: bookingId }, { amount: 59, operationId: `rideplan-refund:${refundId}:wallet`, referenceId: refundId },
        { amount: 110, referenceId: id(90) },
    ]);
    assert.ok(result.every(row => row.context === null));
});
test('plan purchases and full plan refunds do not select an arbitrary calendar reservation', async () => {
    const data = reversalFixture(); data.RefundOperation.push({ _id: id(12), ownerId: owner, purchaseId, amountPaise: 10000, state: 'COMPLETED' });
    const f = fixture(data), result = await f.attach([
        { referenceId: purchaseId, reason: 'BOOKING' },
        { referenceId: id(12), operationId: `rideplan-refund:${id(12)}:wallet`, reason: 'REFUND' },
        { referenceId: refundId, operationId: `rideplan-refund:${refundId}:wallet`, reason: 'REFUND' },
    ]);
    assert.equal(result[0].context.kind, 'PLAN');
    assert.equal(result[0].context.planName, 'Monthly Flexi Pass');
    assert.equal(result[0].context.pnrNumber, null);
    assert.equal(result[0].context.routeLabel, null);
    assert.equal(result[1].context.kind, 'PLAN_REFUND');
    assert.equal(result[1].context.routeLabel, null);
    assert.equal(result[1].context.planName, 'Monthly Flexi Pass');
});
test('multiple rides in one wallet order are not mislabeled as its first ride', async () => {
    const data = reversalFixture(); data.Purchase[0].kind = 'RIDE_ORDER'; data.Purchase[0].reservationIds.push(id(19));
    const result = await fixture(data).attach([{ referenceId: purchaseId, reason: 'BOOKING' }]);
    assert.equal(result[0].context.kind, 'RIDE'); assert.equal(result[0].context.pnrNumber, null);
    assert.equal(result[0].context.routeLabel, null); assert.equal(result[0].context.paidAmount, 5500);
});
test('incomplete checkout wallet release is identified separately from a trip cancellation', async () => {
    const data = reversalFixture(); data.Purchase[0].kind = 'RIDE_ORDER';
    const result = await fixture(data).attach([{ referenceId: purchaseId, reason: 'REFUND', operationId: `rideplan-release:${purchaseId}` }]);
    assert.equal(result[0].context.kind, 'RELEASE'); assert.match(result[0].context.reason, /checkout did not complete/);
});
test('legacy operator refund has zero retained fee and its own PNR', async () => {
    const data = reversalFixture(); data.Refund = [{ passengerId: owner, operationKey: 'trip-refund', source: 'TRIP_CANCELLATION' }];
    const result = await fixture(data).attach([{ referenceId: bookingId, operationId: 'trip-refund', reason: 'REFUND', amount: 110 }]);
    assert.equal(result[0].context.feeAmount, 0); assert.equal(result[0].context.pnrNumber, 'QS-TICKET');
    assert.match(result[0].context.reason, /Operator cancelled/);
});
test('empty, top-up and invalid references require no metadata queries', async () => {
    const f = fixture(); assert.equal((await f.attach([])).length, 0);
    assert.equal((await f.attach([{ referenceId: 'not-an-id', reason: 'TOPUP' }]))[0].context, null);
    assert.equal(f.queries.length, 0);
});
test('metadata lookup count stays bounded for the complete twenty-row wallet history', async () => {
    const f = fixture(reversalFixture());
    const result = await f.attach(Array.from({ length: 20 }, () => ({ referenceId: refundId, operationId: `rideplan-refund:${refundId}:wallet`, reason: 'REFUND' })));
    assert.equal(result.length, 20); assert.ok(f.queries.length <= 8);
    assert.ok(result.every(row => row.context.pnrNumber === 'RP-DIFFERENT'));
});
test('wallet endpoint preserves live balance, ordering and twenty-row limit while returning references', async () => {
    const rows = [{ _id: id(10), amount: 110 }], projected = [{ ...rows[0], context: { pnrNumber: 'QS-TICKET' } }];
    const calls = [], module = { exports: {} };
    const imports = {
        path, '../models/Passenger': { findById(value) { assert.equal(value, owner); return { select: async () => ({ walletBalance: 9490 }) }; } },
        '../models/WalletTransaction': { find(filter) { assert.equal(filter.userId, owner); return {
            sort(order) { calls.push(['sort', order.createdAt]); return this; },
            limit(limit) { calls.push(['limit', limit]); return this; }, lean: async () => rows,
        }; } },
        '../wallet/transactionContext': { attachWalletTransactionContexts: async (value, input) => {
            assert.equal(value, owner); assert.equal(input, rows); return projected;
        } },
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../controllers/passengerController.js'), 'utf8'), {
        module, exports: module.exports, __dirname: path.join(__dirname, '../controllers'), process: { env: {} },
        require: name => imports[name] || {},
    });
    const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
    await module.exports.getWallet({ user: { _id: owner } }, res);
    assert.equal(res.code, 200); assert.equal(res.body.data.balance, 9490);
    assert.equal(res.body.data.transactions, projected);
    assert.deepEqual(calls, [['sort', -1], ['limit', 20]]);
});
