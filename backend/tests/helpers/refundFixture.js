const Booking = require('../../models/Booking');
const Transaction = require('../../models/Transaction');
const Refund = require('../../models/Refund');
const Schedule = require('../../models/Schedule');

const matches = (record, filter) => Object.entries(filter).every(([key, value]) => {
  if (key === '$or') return value.some((clause) => matches(record, clause));
  const actual = record[key];
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.entries(value).every(([operator, expected]) => {
      if (operator === '$in') return expected.some((item) => String(item) === String(actual));
      if (operator === '$nin') return !expected.some((item) => String(item) === String(actual));
      if (operator === '$ne') return String(actual) !== String(expected);
      if (operator === '$lte') return actual != null && actual <= expected;
      throw new Error(`Unsupported query operator: ${operator}`);
    });
  }
  return value == null ? actual == null : Array.isArray(actual) ? actual.includes(value) : String(actual) === String(value);
});

const query = (getRows, single = false) => {
  let sort;
  const result = {
    then(resolve, reject) {
      const rows = getRows();
      if (sort) rows.sort((left, right) => Object.entries(sort).reduce((comparison, [key, direction]) =>
        comparison || ((left[key] > right[key] ? 1 : left[key] < right[key] ? -1 : 0) * direction), 0));
      return Promise.resolve(single ? rows[0] || null : rows).then(resolve, reject);
    },
    sort(value) { sort = value; return this; },
  };
  for (const method of ['select', 'session', 'lean', 'populate', 'limit', 'skip']) result[method] = () => result;
  return result;
};

const document = (values) => ({
  ...values,
  async save() { this.updatedAt = new Date(); return this; },
  toObject() { return { ...this }; },
});
const update = (record, patch) => {
  if (!record) return null;
  Object.assign(record, patch.$set || Object.fromEntries(Object.entries(patch).filter(([key]) => !key.startsWith('$'))));
  for (const [key, amount] of Object.entries(patch.$inc || {})) record[key] = Number(record[key] || 0) + amount;
  return record;
};

function refundFixture(t) {
  const booking = document({ _id: 'booking', customerId: 'passenger', scheduleId: 'schedule', paymentMethod: 'PHONEPE',
    phonePeMerchantTransactionId: 'ORDER-LATEST', paymentStatus: 'Completed', bookingStatus: 'Confirmed', amountPaid: 100,
    totalAmount: 100, seatNumbers: [{ seatNumber: '1', status: 'Booked' }], tripCancelRefundPending: true });
  const transactions = [document({ _id: 'selected', bookingId: 'booking', userId: 'passenger', amount: 100,
    phonePeMerchantTransactionId: 'ORDER-SELECTED', status: 'success', method: 'PHONEPE', refundAmount: 0 })];
  const refunds = [];
  const requests = [];
  const statusRequests = [];
  const fixture = { booking, transactions, refunds, requests, statusRequests, reservationWrites: 0,
    initiate: async (request) => ({ state: 'PENDING', amount: request.amountPaise }),
    status: async () => ({ state: 'PENDING', amount: 10000 }) };
  const find = (rows, filter, single = false) => query(() => rows.filter((record) => matches(record, filter)), single);
  t.mock.method(Booking, 'findById', (id) => find([booking], { _id: id }, true));
  t.mock.method(Booking, 'updateOne', async () => { fixture.reservationWrites += 1; return { modifiedCount: 1 }; });
  t.mock.method(Booking, 'findByIdAndUpdate', async (_, patch) => update(booking, patch));
  t.mock.method(Schedule, 'findByIdAndUpdate', async () => ({}));
  t.mock.method(Transaction, 'findById', (id) => find(transactions, { _id: id }, true));
  t.mock.method(Transaction, 'findOne', (filter) => find(transactions, filter, true));
  t.mock.method(Refund, 'findById', (id) => find(refunds, { _id: id }, true));
  t.mock.method(Refund, 'findOne', (filter) => find(refunds, filter, true));
  t.mock.method(Refund, 'find', (filter) => find(refunds, filter));
  t.mock.method(Refund, 'findByIdAndUpdate', async (id, patch) => update(refunds.find((record) => record._id === id), patch));
  t.mock.method(Refund, 'findOneAndUpdate', async (filter, patch) => update(refunds.find((record) => matches(record, filter)), patch));
  t.mock.method(Refund, 'updateOne', async (filter, patch) => update(refunds.find((record) => matches(record, filter)), patch));
  fixture.addRefund = (values) => {
    const record = document({ _id: `refund-${refunds.length + 1}`, bookingId: 'booking', transactionId: 'selected',
      passengerId: 'passenger', provider: 'PHONEPE', source: 'ADMIN', operationKey: 'existing-key', amount: 100,
      status: 'REQUESTED', cancelledSeats: ['1'], attempts: 0, phonePeOriginalTransactionId: 'ORDER-SELECTED',
      phonePeRefundTransactionId: 'REFUND-EXISTING', phonePeAttemptIds: [], processingUntil: null,
      createdAt: new Date(), ...values });
    refunds.push(record);
    return record;
  };
  t.mock.method(Refund, 'create', async (values) => {
    const rows = Array.isArray(values) ? values : [values];
    if (rows.some((item) => refunds.some((record) => record.operationKey === item.operationKey))) {
      throw Object.assign(new Error('Duplicate operation'), { code: 11000 });
    }
    const created = rows.map(fixture.addRefund);
    return Array.isArray(values) ? created : created[0];
  });
  t.mock.method(require('../../utils/mongoTransaction'), 'runMongoTransaction', async (work) => work(null));
  t.mock.method(require('../../utils/passengerNotificationHelper'), 'createPassengerNotification', async () => {});
  const phonePe = require('../../utils/phonePeClient');
  t.mock.method(phonePe, 'initiatePhonePeRefund', async (request) => { requests.push(request); return fixture.initiate(request); });
  t.mock.method(phonePe, 'getPhonePeRefundStatus', async (id) => { statusRequests.push(id); return fixture.status(id); });
  const path = require.resolve('../../utils/refundService');
  delete require.cache[path];
  t.after(() => { delete require.cache[path]; });
  fixture.service = require(path);
  fixture.request = (options = {}) => fixture.service.requestBookingRefund({ bookingId: 'booking', transactionId: 'selected',
    source: 'ADMIN', reason: 'Admin initiated refund', allowAlreadyCancelled: true, ...options });
  return fixture;
}

module.exports = { refundFixture };
