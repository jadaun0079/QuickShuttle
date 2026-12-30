const test = require('node:test');
const assert = require('node:assert/strict');
const Booking = require('../models/Booking');
const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const { buildDriverEarningDays, freezeLegacyEarningDrivers } = require('../utils/driverEarnings');
const query = (value) => {
  const result = { then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
  for (const method of ['select', 'populate', 'sort', 'lean']) result[method] = () => result;
  return result;
};
const paidBooking = (patch = {}) => ({ _id: 'monthly', planType: 'MONTHLY', amountPaid: 3000,
  earningDriverId: 'original-driver', earningRecognizedAt: '2026-07-01T20:00:00Z',
  createdAt: '2026-07-01T19:00:00Z', scheduleId: { _id: 'master', driverId: 'replacement-driver', routeId: {} },
  journeyInstanceId: { _id: 'day', driverId: 'replacement-driver', status: 'COMPLETED' },
  seatNumbers: [{ seatNumber: '1', status: 'Confirmed' }], ...patch });

test('monthly amount belongs once to booking-time driver on payment day regardless of later rides/reassignments', () => {
  const booking = paidBooking();
  const args = { bookings: [booking, booking], driverId: 'original-driver' };
  const days = buildDriverEarningDays(args);
  assert.equal(days.length, 1);
  assert.equal(days[0].date, '2026-07-02');
  assert.equal(days[0].totalEarnings, 3000);
  assert.equal(days[0].trips[0].bookingCount, 1);
  assert.deepEqual(buildDriverEarningDays({ ...args, driverId: 'replacement-driver' }), []);
  booking.journeyInstanceId.status = 'ONGOING';
  assert.equal(buildDriverEarningDays(args)[0].totalEarnings, 3000);
});

test('processed refunds reduce original payment-day earnings once; payment transaction is legacy date fallback', () => {
  const booking = paidBooking({ earningRecognizedAt: null });
  const days = buildDriverEarningDays({ bookings: [booking], driverId: 'original-driver',
    transactions: [{ bookingId: 'monthly', createdAt: '2026-07-03T04:00:00Z', amount: 3000 }],
    refunds: [{ bookingId: 'monthly', amount: 100 }, { bookingId: 'monthly', amount: 50 }] });
  assert.equal(days[0].date, '2026-07-03');
  assert.equal(days[0].totalEarnings, 2850);
  assert.equal(days[0].trips[0].bookings[0].refundAmount, 150);
});

test('legacy attribution freezes old actual selected driver before editing and excludes outbound via returnScheduleId', async (t) => {
  let filter, writes;
  t.mock.method(Booking, 'find', (value) => {
    filter = value;
    return query([{ _id: 'daily-booking', journeyInstanceId: { _id: 'day', driverId: 'actual-old' } },
      { _id: 'legacy-booking' }]);
  });
  t.mock.method(Booking, 'bulkWrite', async (value) => { writes = value; });
  await freezeLegacyEarningDrivers({ scheduleId: 'master', driverId: 'old-master', journeyInstanceId: 'day' });
  assert.equal(filter.scheduleId, 'master');
  assert.equal(filter.journeyInstanceId, 'day');
  assert.equal(filter.returnScheduleId, undefined);
  assert.equal(writes[0].updateOne.update.$set.earningDriverId, 'actual-old');
  assert.equal(writes[1].updateOne.update.$set.earningDriverId, 'old-master');
  assert.ok(writes.every((write) => write.updateOne.filter.earningDriverId === null));
});

test('ending a journey twice performs no fare earning writes and does not reset completed time', async (t) => {
  const schedule = { _id: 'master', isRecurring: true, status: 'IN_TRANSIT', async save() {} };
  let saves = 0;
  const instance = { _id: 'day', scheduleId: 'master', status: 'ONGOING', async save() { saves += 1; } };
  t.mock.method(JourneyInstance, 'findOne', () => query(instance));
  t.mock.method(Schedule, 'findById', () => query(schedule));
  t.mock.method(Booking, 'find', () => assert.fail('journey end must not calculate or credit booking revenue'));
  t.mock.method(require('../models/Driver'), 'findByIdAndUpdate', async () => assert.fail('must not increment cached earnings'));
  t.mock.method(require('../utils/socket'), 'getIO', () => ({ to() { return this; }, emit() {} }));
  const controllerPath = require.resolve('../controllers/driverController');
  delete require.cache[controllerPath];
  t.after(() => delete require.cache[controllerPath]);
  const endJourney = require(controllerPath).endJourney;
  const run = async () => {
    const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await endJourney({ user: { _id: 'driver' }, params: { journey_id: 'day' } }, res);
    assert.equal(res.code, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.tripEarnings, 0);
  };
  await run();
  const completedAt = instance.actualArrivalTime;
  await run();
  assert.equal(saves, 1);
  assert.equal(instance.actualArrivalTime, completedAt);
});

test('old template driver cannot end a recurring journey after its dated assignment changed', async (t) => {
  const schedule = { _id: 'master', isRecurring: true, driverId: 'old', status: 'IN_TRANSIT',
    async save() { assert.fail('must not mutate master'); } };
  t.mock.method(JourneyInstance, 'findOne', () => query(null));
  t.mock.method(JourneyInstance, 'findById', () => query(null));
  t.mock.method(Schedule, 'findOne', () => query(schedule));
  const controllerPath = require.resolve('../controllers/driverController');
  delete require.cache[controllerPath];
  t.after(() => delete require.cache[controllerPath]);
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await require(controllerPath).endJourney({ user: { _id: 'old' }, params: { journey_id: 'master' } }, res);
  assert.equal(res.code, 404);
});
