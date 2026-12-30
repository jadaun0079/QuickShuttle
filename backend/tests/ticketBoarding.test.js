const test = require('node:test');
const assert = require('node:assert/strict');
const Booking = require('../models/Booking');
const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const { claimReusableBoarding, completeReturnBoarding, getJourneyScanError } = require('../utils/ticketBoarding');

const query = (value) => {
  const result = { then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
  for (const method of ['select', 'populate', 'sort', 'lean']) result[method] = () => result;
  return result;
};
const scalar = (value) => String(value?._id || value || '');
const matches = (row, filter) => Object.entries(filter).every(([key, expected]) => {
  if (key === '$or') return expected.some((item) => matches(row, item));
  if (key === '$and') return expected.every((item) => matches(row, item));
  const value = row?.[key];
  if (expected && typeof expected === 'object' && !(expected instanceof Date)) {
    return Object.entries(expected).every(([operator, operand]) => {
      if (operator === '$elemMatch') return (value || []).some((item) => matches(item, operand));
      if (operator === '$not') return !matches({ value }, { value: operand });
      if (operator === '$in') return operand.some((item) => scalar(value) === scalar(item));
      if (operator === '$ne') return !(Array.isArray(value) ? value : [value]).some((item) => scalar(item) === scalar(operand));
      assert.fail(`Unexpected operator ${operator}`);
    });
  }
  return scalar(value) === scalar(expected);
});
const pass = (patch = {}) => ({ _id: 'booking', planType: 'MONTHLY', paymentStatus: 'Completed',
  bookingStatus: 'Confirmed', cancelledDirections: [], boardingLogs: [],
  seatNumbers: [{ seatNumber: '1', status: 'Confirmed' }, { seatNumber: '2', status: 'Confirmed' }], ...patch });
const scan = (booking, { direction = 'OUTBOUND', dateKey = '2026-11-02', seatNumber = '1', instanceId = 'day' } = {}) =>
  claimReusableBoarding({ booking, direction, dateKey, seatNumber,
    log: { date: dateKey, direction, seatNumber, journeyInstanceId: instanceId, scannedAt: new Date() } });

function atomicStore(t, booking) {
  t.mock.method(Booking, 'findOneAndUpdate', async (filter, update) => {
    if (!matches(booking, filter)) return null;
    booking.boardingLogs.push(update.$push.boardingLogs);
    Object.assign(booking, update.$set);
    return booking;
  });
}

test('monthly simultaneous same-seat scans claim only once per day and direction', async (t) => {
  const booking = pass();
  atomicStore(t, booking);
  const results = await Promise.all([scan(booking), scan(booking)]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.ok(await scan(booking, { direction: 'RETURN', instanceId: 'return-day' }));
  assert.ok(await scan(booking, { dateKey: '2026-11-03', instanceId: 'next-day' }));
  assert.equal(booking.boardingLogs.length, 3);
});

test('legacy overnight log prevents a second boarding on the same dated occurrence', async (t) => {
  const booking = pass({ boardingLogs: [{ date: '2026-11-03', direction: 'OUTBOUND',
    journeyInstanceId: 'day', seatNumber: '1' }] });
  atomicStore(t, booking);
  assert.equal(await scan(booking), null);
});

test('RETURN boarding is once per direction across dates; another seat remains usable', async (t) => {
  const booking = pass({ planType: 'RETURN' });
  atomicStore(t, booking);
  assert.ok(await scan(booking));
  assert.equal(await scan(booking, { dateKey: '2026-11-03', instanceId: 'next-day' }), null);
  assert.ok(await scan(booking, { seatNumber: '2' }));
  assert.ok(await scan(booking, { direction: 'RETURN', instanceId: 'return-day' }));
});

test('a whole-booking scan cannot reuse a boarded seat and blocks later individual scans', async (t) => {
  const booking = pass();
  atomicStore(t, booking);
  assert.ok(await scan(booking, { seatNumber: null }));
  assert.equal(await scan(booking), null);
  assert.ok(await scan(booking, { direction: 'RETURN', seatNumber: '1' }));
  assert.equal(await scan(booking, { direction: 'RETURN', seatNumber: null }), null);
});

test('cancelled directions and cancelled seats cannot claim boarding', async (t) => {
  const booking = pass({ cancelledDirections: ['RETURN'] });
  booking.seatNumbers[0].status = 'Cancelled';
  atomicStore(t, booking);
  assert.equal(await scan(booking), null);
  assert.equal(await scan(booking, { direction: 'RETURN', seatNumber: '2' }), null);
  assert.ok(await scan(booking, { seatNumber: '2' }));
});

test('refunded return requires only retained outbound to consume ticket and forwards transaction session', async (t) => {
  const booking = pass({ planType: 'RETURN', cancelledDirections: ['RETURN'],
    boardingLogs: [{ direction: 'OUTBOUND', seatNumber: '1' }] });
  booking.seatNumbers[1].status = 'Cancelled';
  const writes = [];
  t.mock.method(Booking, 'updateOne', async (...args) => writes.push(args));
  const session = {};
  await completeReturnBoarding(booking, session);
  assert.deepEqual(writes[0][2].arrayFilters[0]['seat.seatNumber'].$in, ['1']);
  assert.equal(writes[0][2].session, session);
  assert.equal(writes[1][2].session, session);
  assert.equal(writes[1][1].$set.ticketStatus, 'Expired');
});

test('service-day boarding allows before departure, blocks future/past and completed online scans', () => {
  const instance = { status: 'SCHEDULED', plannedDepartureTime: '2026-11-02T20:00:00+05:30' };
  assert.equal(getJourneyScanError({ instance, scanTime: '2026-11-02T08:00:00+05:30' }), null);
  for (const scanTime of ['2026-11-01T23:59:00+05:30', '2026-11-03T00:01:00+05:30']) {
    assert.ok(getJourneyScanError({ instance, scanTime }));
  }
  instance.status = 'ONGOING';
  assert.equal(getJourneyScanError({ instance, scanTime: '2026-11-03T00:01:00+05:30' }), null);
  instance.status = 'COMPLETED';
  instance.actualArrivalTime = '2026-11-03T01:00:00+05:30';
  assert.ok(getJourneyScanError({ instance, scanTime: '2026-11-02T20:00:00+05:30' }));
  assert.equal(getJourneyScanError({ instance, scanTime: '2026-11-03T00:01:00+05:30', offline: true }), null);
  assert.ok(getJourneyScanError({ instance, scanTime: '2026-11-03T01:01:00+05:30', offline: true }));
});

test('online cancelled-seat QR cannot fall back to boarding the active sibling', async (t) => {
  const schedule = { _id: 'master', isRecurring: true, status: 'ACTIVE' };
  const instance = { _id: 'day', scheduleId: 'master', driverId: 'driver', status: 'SCHEDULED' };
  const booking = pass({ seatNumbers: [{ seatNumber: '1', status: 'Cancelled', qrCodeHash: 'cancelled' },
    { seatNumber: '2', status: 'Confirmed', qrCodeHash: 'active' }] });
  t.mock.method(JourneyInstance, 'findOne', () => query(instance));
  t.mock.method(Schedule, 'findById', () => query(schedule));
  t.mock.method(Booking, 'findOne', () => query(booking));
  t.mock.method(Booking, 'findOneAndUpdate', async () => assert.fail('must not board siblings'));
  const controllerPath = require.resolve('../controllers/driverController');
  delete require.cache[controllerPath];
  t.after(() => delete require.cache[controllerPath]);
  const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await require(controllerPath).scanQRCode({ user: { _id: 'driver' },
    body: { journeyInstanceId: 'day', qrCodeHash: 'cancelled' } }, res);
  assert.equal(res.code, 400);
  assert.match(res.body.message, /cancelled/);
  assert.equal(booking.boardingLogs.length, 0);
  assert.equal(booking.seatNumbers[1].status, 'Confirmed');
});
