const test = require('node:test');
const assert = require('node:assert/strict');
const Booking = require('../models/Booking');
const Passenger = require('../models/Passenger');
const Schedule = require('../models/Schedule');
const Transaction = require('../models/Transaction');
const Bus = require('../models/Bus');
const JourneyInstance = require('../models/JourneyInstance');

const query = (value) => {
  const result = { then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
  for (const method of ['select', 'populate', 'lean', 'sort']) result[method] = () => result;
  return result;
};

async function bookFromProfile(t, { isShuttle = false, dailyIsShuttle, email = 'account@example.test', phone = '9876543210' } = {}) {
  const profile = { _id: 'account', name: 'Account Passenger', email, phone, gender: '', dateOfBirth: '' };
  const schedule = {
    _id: 'schedule', isRecurring: false, status: 'ACTIVE',
    departureDate: new Date(Date.now() + 3600000), arrivalDate: new Date(Date.now() + 7200000),
    busId: { _id: 'bus', isShuttle, totalCapacity: 41 },
    routeId: { _id: 'route', baseFare: 100, source: { name: 'Pickup', lat: 28.4, lng: 77.1 },
      destination: { name: 'Drop', lat: 28.5, lng: 77.2 }, stops: [] },
  };
  schedule.routeId.stops = [schedule.routeId.source, schedule.routeId.destination];
  if (dailyIsShuttle !== undefined) {
    schedule.isRecurring = true;
    t.mock.method(JourneyInstance, 'findOne', () => query({ _id: 'daily-trip', scheduleId: schedule._id,
      routeId: schedule.routeId._id, busId: 'daily-bus', driverId: 'daily-driver', status: 'SCHEDULED',
      plannedDepartureTime: schedule.departureDate, plannedArrivalTime: schedule.arrivalDate }));
    t.mock.method(Bus, 'findById', () => query({ _id: 'daily-bus', isShuttle: dailyIsShuttle, totalCapacity: 41 }));
  }
  const writes = [], gatewayRequests = [], profileIds = [];
  t.mock.method(Schedule, 'findById', () => query(schedule));
  t.mock.method(Passenger, 'findById', (id) => { profileIds.push(id); return query(profile); });
  t.mock.method(Booking, 'find', () => query([]));
  t.mock.method(Booking, 'updateMany', async () => ({ modifiedCount: 0 }));
  t.mock.method(Booking, 'create', async (records) => {
    writes.push(...records);
    return records.map((record) => ({ _id: 'booking', ...record, async save() {} }));
  });
  t.mock.method(Transaction, 'create', async (records) => records.map((record) => ({ _id: 'transaction', ...record })));
  t.mock.method(require('../utils/bookingTripAvailability'), 'resolveBookingTripAvailability', async () => ({ available: true }));
  t.mock.method(require('../utils/mongoTransaction'), 'runMongoTransaction', async (work) => work(null));
  t.mock.method(require('../utils/phonePeClient'), 'initiatePhonePePayment', async (request) => {
    gatewayRequests.push(request);
    return { paymentUrl: 'https://checkout.example.test/order', checkoutMode: 'HOSTED' };
  });
  const controllerPath = require.resolve('../controllers/customerController');
  delete require.cache[controllerPath];
  t.after(() => { delete require.cache[controllerPath]; });
  const { createBooking } = require(controllerPath);
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await createBooking({ user: { _id: 'account' }, body: {
    scheduleId: 'schedule', customerId: 'other-account', totalAmount: 1,
    ...((dailyIsShuttle ?? isShuttle) ? { ticketCount: 3 } : { seatNumbers: ['1', '2', '3'].map((seatNumber) => ({ seatNumber, passengerName: 'Other Person' })) }),
    contactDetails: { email: 'other@example.test', phone: '8765432109' },
    passengers: [{ passengerName: 'Other Person' }],
  } }, res);
  return { res, writes, gatewayRequests, profileIds };
}

for (const dailyIsShuttle of [true, false]) {
  test(`daily bus override uses ${dailyIsShuttle ? 'shuttle tickets' : 'reserved seats'} before constructing the booking`, async (t) => {
    const f = await bookFromProfile(t, { isShuttle: !dailyIsShuttle, dailyIsShuttle });
    assert.equal(f.res.code, 201, JSON.stringify(f.res.body));
    assert.equal(f.writes[0].isShuttle, dailyIsShuttle);
    assert.equal(f.writes[0].earningDriverId, 'daily-driver');
    assert.equal(f.writes[0].seatNumbers.length, 3);
    if (dailyIsShuttle) assert.ok(f.writes[0].seatNumbers.every((seat) => seat.seatNumber.startsWith('SHTL-')));
    else assert.deepEqual(f.writes[0].seatNumbers.map((seat) => seat.seatNumber), ['1', '2', '3']);
  });
}

for (const isShuttle of [false, true]) {
  test(`${isShuttle ? 'shuttle tickets' : 'reserved seats'}: all three tickets and one booking contact use the verified account profile`, async (t) => {
    const f = await bookFromProfile(t, { isShuttle });
    assert.equal(f.res.code, 201, JSON.stringify(f.res.body));
    assert.equal(f.writes.length, 1);
    const booking = f.writes[0];
    assert.equal(booking.customerId, 'account');
    assert.deepEqual(booking.contactDetails, { email: 'account@example.test', phone: '9876543210' });
    assert.equal(booking.seatNumbers.length, 3);
    assert.ok(booking.seatNumbers.every((seat) => seat.passengerName === 'Account Passenger'));
    assert.equal(booking.totalAmount, 300);
    assert.deepEqual(f.profileIds, ['account']);
    assert.equal(f.gatewayRequests[0].mobileNumber, '9876543210');
  });
}

test('a newly registered account can buy multiple tickets with its profile phone and no email', async (t) => {
  const f = await bookFromProfile(t, { isShuttle: true, email: '' });
  assert.equal(f.res.code, 201, JSON.stringify(f.res.body));
  assert.deepEqual(f.writes[0].contactDetails, { email: '', phone: '9876543210' });
  assert.equal(f.writes[0].seatNumbers.length, 3);
});

test('invalid stored profile contacts fail with a friendly validation response before any payment is opened', async (t) => {
  const f = await bookFromProfile(t, { phone: 'invalid' });
  assert.equal(f.res.code, 400);
  assert.match(f.res.body.message, /update your profile contact details/);
  assert.equal(f.writes.length, 0);
  assert.equal(f.gatewayRequests.length, 0);
});
