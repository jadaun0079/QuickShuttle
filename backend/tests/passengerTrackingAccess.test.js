const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const { findPassengerTrackingBooking } = require('../utils/passengerTrackingAccess');

const makeQuery = (rows) => ({
  select() { return this; },
  lean: async () => rows,
});

const activeBooking = (overrides = {}) => ({
  _id: new mongoose.Types.ObjectId(),
  scheduleId: new mongoose.Types.ObjectId(),
  paymentStatus: 'Completed',
  bookingStatus: 'Confirmed',
  seatNumbers: [{ status: 'Confirmed' }],
  planType: 'ONE_WAY',
  commuteDirection: 'OUTBOUND',
  ...overrides,
});

test('live tracking access requires an entitled paid passenger booking', async (t) => {
  const booking = activeBooking();
  let filter;
  t.mock.method(Booking, 'find', (value) => {
    filter = value;
    return makeQuery([booking]);
  });

  const result = await findPassengerTrackingBooking({
    passengerId: new mongoose.Types.ObjectId(),
    bookingId: booking._id,
    scheduleId: booking.scheduleId,
    departure: new Date('2026-10-05T05:00:00Z'),
  });

  assert.equal(result, booking);
  assert.equal(String(filter._id), String(booking._id));
  assert.equal(filter.paymentStatus, 'Completed');
  assert.deepEqual(filter.bookingStatus, { $in: ['Confirmed', 'Boarded'] });
});

test('cancelled seats cannot authorize live tracking', async (t) => {
  const booking = activeBooking({ seatNumbers: [{ status: 'Cancelled' }] });
  t.mock.method(Booking, 'find', () => makeQuery([booking]));

  const result = await findPassengerTrackingBooking({
    passengerId: new mongoose.Types.ObjectId(),
    scheduleId: booking.scheduleId,
    departure: new Date('2026-10-05T05:00:00Z'),
  });

  assert.equal(result, null);
});

test('invalid booking ids fail closed without querying MongoDB', async (t) => {
  let queried = false;
  t.mock.method(Booking, 'find', () => {
    queried = true;
    return makeQuery([]);
  });

  const result = await findPassengerTrackingBooking({
    passengerId: new mongoose.Types.ObjectId(),
    bookingId: 'not-an-object-id',
    scheduleId: new mongoose.Types.ObjectId(),
    departure: new Date('2026-10-05T05:00:00Z'),
  });

  assert.equal(result, null);
  assert.equal(queried, false);
});
