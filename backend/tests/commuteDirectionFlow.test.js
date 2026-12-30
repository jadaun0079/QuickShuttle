const test = require('node:test');
const assert = require('node:assert/strict');
const Booking = require('../models/Booking');
const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const { getRollingMonthValidity, getIndiaDateKey } = require('../constants/commutePlans');
const { canUseBookingJourney } = require('../utils/bookingJourneyEligibility');
const { calculateDirectionRefund, resolveDirectionRefundAmount } = require('../utils/directionRefund');
const { getBookingChatDrivers } = require('../utils/bookingChatAccess');
const { refundFixture } = require('./helpers/refundFixture');

const query = (data) => {
  const result = { then: (resolve, reject) => Promise.resolve(data).then(resolve, reject) };
  for (const key of ['select', 'populate', 'sort', 'lean', 'session']) result[key] = () => result;
  return result;
};
const monthly = {
  _id: 'booking', customerId: 'passenger', scheduleId: 'out', returnScheduleId: 'back',
  paymentStatus: 'Completed', bookingStatus: 'Confirmed', planType: 'MONTHLY', commuteDirection: 'BOTH',
  validFrom: '2026-07-01T18:30:00Z', validUntil: '2026-08-01T18:29:59.999Z',
  runningDaysSnapshot: ['Thu', 'Fri'], returnRunningDaysSnapshot: ['Thu', 'Fri'],
  seatNumbers: [{ seatNumber: '1', status: 'Confirmed' }],
};

test('new monthly validity runs from selected IST day to the next month boundary', () => {
  const validity = getRollingMonthValidity('2026-07-02T03:30:00Z');
  assert.equal(validity.validFrom.toISOString(), '2026-07-01T18:30:00.000Z');
  assert.equal(getIndiaDateKey(validity.validUntil), '2026-08-01');
  assert.equal(getIndiaDateKey(getRollingMonthValidity('2028-01-31T03:30:00Z').validUntil), '2028-02-28');
  assert.equal(getRollingMonthValidity('invalid'), null);
});

test('cancelled direction cannot authorize boarding or tracking while its opposite remains valid', () => {
  const booking = { ...monthly, cancelledDirections: ['RETURN'] };
  assert.equal(canUseBookingJourney(booking, 'out', '2026-07-02T03:30:00Z'), true);
  assert.equal(canUseBookingJourney(booking, 'back', '2026-07-02T12:30:00Z'), false);
  assert.equal(canUseBookingJourney(booking, 'unrelated', '2026-07-02T03:30:00Z'), false);
  assert.equal(canUseBookingJourney(booking, 'out', '2026-08-02T03:30:00Z'), false);
});

test('direction refund retains the standalone one-way fare and never refunds a negative difference', () => {
  const booking = { totalAmount: 250, seatNumbers: [{ status: 'Confirmed' }] };
  const fares = { planAmount: 250, outboundOneWayAmount: 150, returnOneWayAmount: 170 };
  assert.equal(calculateDirectionRefund(booking, 'RETURN', fares), 100);
  assert.equal(calculateDirectionRefund({ ...booking, amountPaid: 225 }, 'RETURN', fares), 75);
  assert.equal(calculateDirectionRefund({ ...booking, amountPaid: 125 }, 'RETURN', fares), 0);
  assert.throws(() => calculateDirectionRefund(booking, 'RETURN', {}), /historical one-way fare/i);
  assert.equal(calculateDirectionRefund({ ...booking, cancelledDirections: ['RETURN'] }, 'RETURN', fares), 0);
  assert.equal(calculateDirectionRefund({ totalAmount: 500, seatNumbers: [
    { status: 'Confirmed' }, { status: 'Cancelled' },
  ] }, 'RETURN', { planAmount: 500, outboundOneWayAmount: 300 }), 100);
});

test('legacy direction refunds never guess a historical one-way fare from current route prices', async (t) => {
  const from = { stopKey: 'home', name: 'Home' }, to = { stopKey: 'office', name: 'Office' };
  const route = { commutePlansEnabled: true, stops: [from, to], commuteFaresByPair: [
    { fromStopKey: 'home', toStopKey: 'office', oneWay: 150, returnTrip: 250 },
  ] };
  const reverse = { commutePlansEnabled: true, stops: [to, from], commuteFaresByPair: [
    { fromStopKey: 'office', toStopKey: 'home', oneWay: 170 },
  ] };
  const prices = t.mock.method(Schedule, 'findById', (id) => query({ routeId: id === 'out' ? route : reverse }));
  const booking = { scheduleId: 'out', returnScheduleId: 'back', totalAmount: 225, discountAmount: 25,
    boardingStop: from, dropStop: to, seatNumbers: [{ status: 'Confirmed' }] };
  await assert.rejects(resolveDirectionRefundAmount(booking, 'RETURN'), /historical fare snapshots are unavailable/i);
  assert.equal(booking.fareSnapshot, undefined);
  route.commuteFaresByPair[0].oneWay = 200;
  await assert.rejects(resolveDirectionRefundAmount(booking, 'RETURN'), /historical fare snapshots are unavailable/i);
  assert.equal(prices.mock.callCount(), 0);
});

test('chat permits actual daily drivers and excludes a cancelled return or an expired monthly pass', async (t) => {
  const instances = [
    { _id: 'out-thu', scheduleId: 'out', driverId: 'replacement-driver', status: 'ONGOING', plannedDepartureTime: '2026-07-02T03:30:00Z' },
    { _id: 'back-thu', scheduleId: 'back', driverId: 'return-driver', status: 'SCHEDULED', plannedDepartureTime: '2026-07-02T12:30:00Z' },
  ];
  t.mock.method(JourneyInstance, 'find', () => query(instances));
  assert.deepEqual(await getBookingChatDrivers(monthly, new Date('2026-07-02T04:30:00Z')), ['replacement-driver', 'return-driver']);
  assert.deepEqual(await getBookingChatDrivers({ ...monthly, cancelledDirections: ['RETURN'] },
    new Date('2026-07-02T04:30:00Z')), ['replacement-driver']);
  assert.deepEqual(await getBookingChatDrivers({ ...monthly, validUntil: '2026-07-01T18:29:59Z' },
    new Date('2026-07-02T04:30:00Z')), []);
});

test('operator return refund preserves the outbound QR and issues the partial payment refund once', async (t) => {
  const fixture = refundFixture(t);
  Object.assign(fixture.booking, { planType: 'RETURN', returnScheduleId: 'return', totalAmount: 250,
    amountPaid: 250, qrCodeHash: 'same-qr', cancelledDirections: [],
    seatNumbers: [{ seatNumber: '1', status: 'Confirmed', qrCodeHash: 'same-seat-qr' }] });
  fixture.transactions[0].amount = 250;
  const options = { transactionId: null, source: 'TRIP_CANCELLATION', cancelledDirection: 'RETURN', refundAmount: 100 };
  const result = await fixture.request(options);
  await fixture.request(options);
  assert.equal(result.refund.amount, 100);
  assert.equal(fixture.requests.length, 1);
  assert.equal(fixture.requests[0].amountPaise, 10000);
  assert.deepEqual(fixture.booking.cancelledDirections, ['RETURN']);
  assert.equal(fixture.booking.bookingStatus, 'Confirmed');
  assert.equal(fixture.booking.seatNumbers[0].status, 'Confirmed');
  assert.equal(fixture.booking.seatNumbers[0].qrCodeHash, 'same-seat-qr');
  assert.equal(fixture.booking.qrCodeHash, 'same-qr');
});

test('successful duplicate payment confirmation preserves a paid monthly pass after its purchase-day trip ends', async (t) => {
  const booking = { ...monthly, qrCodeHash: 'original', lockedUntil: null, save: async () => {} };
  t.mock.method(Booking, 'findById', () => query(booking));
  t.mock.method(Schedule, 'findByIdAndUpdate', async () => {});
  const availability = require('../utils/bookingTripAvailability');
  const check = t.mock.method(availability, 'resolveBookingTripAvailability', async () => ({ available: false }));
  const path = require.resolve('../utils/completeBookingPayment');
  delete require.cache[path];
  t.after(() => delete require.cache[path]);
  const result = await require(path).completeBookingAfterGatewayPayment('booking', 'provider');
  assert.equal(result.alreadyPaid, true);
  assert.equal(check.mock.callCount(), 0);
  assert.equal(booking.qrCodeHash, 'original');
  assert.equal(booking.bookingStatus, 'Confirmed');
});

test('pickup alerts use the return pickup point and dedupe each dated direction independently', async (t) => {
  let instance = { _id: 'return-thu', scheduleId: 'back', status: 'ONGOING', plannedDepartureTime: '2026-07-02T12:30:00Z' };
  const booking = { ...monthly, boardingStop: { name: 'Home', lat: 28, lng: 77 },
    dropStop: { name: 'Office', lat: 29, lng: 78 } };
  t.mock.method(JourneyInstance, 'findById', () => query(instance));
  t.mock.method(Schedule, 'findById', () => query({ _id: 'back', isRecurring: true,
    routeId: { routeName: 'Return' }, status: 'ACTIVE' }));
  t.mock.method(Booking, 'find', () => query([booking]));
  const notifications = require('../utils/passengerNotificationHelper');
  const seen = new Set(), sent = [];
  t.mock.method(notifications, 'createPassengerNotification', async (payload) => {
    if (seen.has(payload.dedupeKey)) return null;
    seen.add(payload.dedupeKey); sent.push(payload);
    return { _id: 'notice', ...payload };
  });
  const socket = t.mock.method(require('../utils/socketService'), 'emitToPassenger', () => {});
  const alerts = require('../utils/passengerTripAlertService');
  assert.equal((await alerts.sendPickupArrivedAlerts({ scheduleId: 'return-thu', arrivedStop: booking.dropStop })).sent, 1);
  assert.equal((await alerts.sendPickupArrivedAlerts({ scheduleId: 'return-thu', arrivedStop: booking.dropStop })).sent, 0);
  instance = { ...instance, _id: 'return-fri', plannedDepartureTime: '2026-07-03T12:30:00Z' };
  assert.equal((await alerts.sendPickupArrivedAlerts({ scheduleId: 'return-fri', arrivedStop: booking.dropStop })).sent, 1);
  booking.boardingLogs = [{ date: '2026-07-02', direction: 'RETURN', journeyInstanceId: 'return-fri', seatNumber: '1' }];
  assert.equal((await alerts.sendPickupArrivedAlerts({ scheduleId: 'return-fri', arrivedStop: booking.dropStop })).sent, 0);
  booking.planType = 'RETURN';
  instance = { ...instance, _id: 'return-rescheduled', plannedDepartureTime: '2026-07-04T12:30:00Z' };
  assert.equal((await alerts.sendPickupArrivedAlerts({ scheduleId: 'return-rescheduled', arrivedStop: booking.dropStop })).sent, 0);
  assert.equal(sent[0].data.direction, 'RETURN');
  assert.equal(sent[0].data.boardingStop, 'Office');
  assert.equal(socket.mock.callCount(), 2);
});

test('cancelled monthly occurrence notifies only eligible passengers once without refunding their pass', async (t) => {
  const instance = { _id: 'return-thu', scheduleId: 'back', status: 'CANCELLED', plannedDepartureTime: '2026-07-02T12:30:00Z' };
  t.mock.method(JourneyInstance, 'findById', () => query(instance));
  t.mock.method(Schedule, 'findById', () => query({ isRecurring: true }));
  t.mock.method(Booking, 'find', (filter) => query(filter.planType === 'MONTHLY' ? [monthly,
    { ...monthly, cancelledDirections: ['RETURN'] }, { ...monthly, validUntil: '2026-07-01T18:29:59Z' },
  ] : []));
  const sent = new Set();
  const notification = t.mock.method(require('../utils/passengerNotificationHelper'), 'createPassengerNotification', async (payload) => {
    if (sent.has(payload.dedupeKey)) return null;
    sent.add(payload.dedupeKey);
    return { _id: 'notice' };
  });
  const email = t.mock.method(require('../utils/emailService'), 'sendTripStatusAlert', async () => ({ success: true }));
  const path = require.resolve('../utils/tripCancellationRefunds');
  delete require.cache[path];
  t.after(() => delete require.cache[path]);
  const service = require(path);
  assert.deepEqual(await service.refundConfirmedBookingsForCancelledTrip('return-thu'), []);
  assert.deepEqual(await service.refundConfirmedBookingsForCancelledTrip('return-thu'), []);
  assert.equal(sent.size, 1);
  assert.equal(notification.mock.callCount(), 2);
  assert.equal(email.mock.callCount(), 1);
  assert.equal(monthly.bookingStatus, 'Confirmed');
});
