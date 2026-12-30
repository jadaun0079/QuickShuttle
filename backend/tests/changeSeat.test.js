const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { changeBookingSeat } = require('../controllers/customerController');
const Booking = require('../models/Booking');
const Bus = require('../models/Bus');
const Schedule = require('../models/Schedule');

const createMockRes = () => {
  const res = {
    statusCode: 200,
    data: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.data = payload;
      return this;
    },
  };
  return res;
};

test('changeBookingSeat rejects empty new seat number', async () => {
  const req = {
    user: { _id: new mongoose.Types.ObjectId() },
    body: { bookingId: new mongoose.Types.ObjectId(), newSeatNumber: '' },
  };
  const res = createMockRes();
  await changeBookingSeat(req, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.data.message, /New seat number is required/i);
});

test('changeBookingSeat rejects missing booking or PNR', async () => {
  const req = {
    user: { _id: new mongoose.Types.ObjectId() },
    body: { newSeatNumber: 'L22' },
  };
  const res = createMockRes();
  await changeBookingSeat(req, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.data.message, /Booking ID or PNR is required/i);
});

test('changeBookingSeat returns 404 if booking is not found', async () => {
  const origFindOne = Booking.findOne;
  Booking.findOne = () => ({
    populate: async () => null,
  });
  try {
    const req = {
      user: { _id: new mongoose.Types.ObjectId() },
      body: { bookingId: new mongoose.Types.ObjectId(), newSeatNumber: 'L22' },
    };
    const res = createMockRes();
    await changeBookingSeat(req, res);
    assert.equal(res.statusCode, 404);
    assert.match(res.data.message, /Booking not found/i);
  } finally {
    Booking.findOne = origFindOne;
  }
});

test('changeBookingSeat rejects if bookingStatus is not Confirmed', async () => {
  const origFindOne = Booking.findOne;
  Booking.findOne = () => ({
    populate: async () => ({
      bookingStatus: 'Cancelled',
      seatNumbers: [{ seatNumber: 'L21', status: 'Cancelled' }],
    }),
  });
  try {
    const req = {
      user: { _id: new mongoose.Types.ObjectId() },
      body: { bookingId: new mongoose.Types.ObjectId(), newSeatNumber: 'L22' },
    };
    const res = createMockRes();
    await changeBookingSeat(req, res);
    assert.equal(res.statusCode, 400);
    assert.match(res.data.message, /Only confirmed bookings can change seats/i);
  } finally {
    Booking.findOne = origFindOne;
  }
});

test('changeBookingSeat rejects if pickup cutoff has passed', async () => {
  const origFindOne = Booking.findOne;
  Booking.findOne = () => ({
    populate: async () => ({
      bookingStatus: 'Confirmed',
      passengerPickupAt: new Date(Date.now() - 3600000),
      seatNumbers: [{ seatNumber: 'L21', status: 'Confirmed' }],
    }),
  });
  try {
    const req = {
      user: { _id: new mongoose.Types.ObjectId() },
      body: { bookingId: new mongoose.Types.ObjectId(), newSeatNumber: 'L22' },
    };
    const res = createMockRes();
    await changeBookingSeat(req, res);
    assert.equal(res.statusCode, 400);
    assert.match(res.data.message, /Seat change cutoff has passed/i);
  } finally {
    Booking.findOne = origFindOne;
  }
});

test('changeBookingSeat rejects if new seat is same as current seat', async () => {
  const origFindOne = Booking.findOne;
  Booking.findOne = () => ({
    populate: async () => ({
      bookingStatus: 'Confirmed',
      passengerPickupAt: new Date(Date.now() + 3600000),
      seatNumbers: [{ seatNumber: 'L21', status: 'Confirmed' }],
    }),
  });
  try {
    const req = {
      user: { _id: new mongoose.Types.ObjectId() },
      body: { bookingId: new mongoose.Types.ObjectId(), newSeatNumber: 'L21' },
    };
    const res = createMockRes();
    await changeBookingSeat(req, res);
    assert.equal(res.statusCode, 400);
    assert.match(res.data.message, /already assigned to seat L21/i);
  } finally {
    Booking.findOne = origFindOne;
  }
});

test('changeBookingSeat rejects if target seat does not exist on bus', async () => {
  const origFindOne = Booking.findOne;
  const origFindById = Bus.findById;
  Booking.findOne = () => ({
    populate: async () => ({
      bookingStatus: 'Confirmed',
      passengerPickupAt: new Date(Date.now() + 3600000),
      seatNumbers: [{ seatNumber: 'L21', status: 'Confirmed' }],
      scheduleId: { busId: new mongoose.Types.ObjectId() },
    }),
  });
  Bus.findById = async () => ({
    seatLayout: [{ seatNumber: 'L21', type: 'Seater' }],
  });
  try {
    const req = {
      user: { _id: new mongoose.Types.ObjectId() },
      body: { bookingId: new mongoose.Types.ObjectId(), newSeatNumber: 'Z99' },
    };
    const res = createMockRes();
    await changeBookingSeat(req, res);
    assert.equal(res.statusCode, 400);
    assert.match(res.data.message, /Seat Z99 does not exist on this bus/i);
  } finally {
    Booking.findOne = origFindOne;
    Bus.findById = origFindById;
  }
});

test('changeBookingSeat rejects with 409 if seat is already booked by another passenger', async () => {
  const origFindOne = Booking.findOne;
  const origExists = Booking.exists;
  const origFindById = Bus.findById;
  Booking.findOne = () => ({
    populate: async () => ({
      _id: new mongoose.Types.ObjectId(),
      bookingStatus: 'Confirmed',
      passengerPickupAt: new Date(Date.now() + 3600000),
      seatNumbers: [{ seatNumber: 'L21', status: 'Confirmed' }],
      scheduleId: { _id: new mongoose.Types.ObjectId(), busId: new mongoose.Types.ObjectId() },
    }),
  });
  Bus.findById = async () => ({
    seatLayout: [
      { seatNumber: 'L21', type: 'Seater' },
      { seatNumber: 'L22', type: 'Seater' },
    ],
  });
  Booking.exists = async () => true; // Simulating seat L22 already booked
  try {
    const req = {
      user: { _id: new mongoose.Types.ObjectId() },
      body: { bookingId: new mongoose.Types.ObjectId(), newSeatNumber: 'L22' },
    };
    const res = createMockRes();
    await changeBookingSeat(req, res);
    assert.equal(res.statusCode, 409);
    assert.match(res.data.message, /already booked by another passenger/i);
  } finally {
    Booking.findOne = origFindOne;
    Booking.exists = origExists;
    Bus.findById = origFindById;
  }
});

test('changeBookingSeat successfully updates seat on valid booking', async () => {
  const origFindOne = Booking.findOne;
  const origExists = Booking.exists;
  const origFindById = Bus.findById;
  const origScheduleUpdate = Schedule.updateOne;
  let saved = false;
  Schedule.updateOne = async () => ({ acknowledged: true });
  const mockBooking = {
    _id: new mongoose.Types.ObjectId(),
    pnrNumber: 'TESTPNR123',
    bookingStatus: 'Confirmed',
    passengerPickupAt: new Date(Date.now() + 3600000),
    seatNumbers: [{ seatNumber: 'L21', status: 'Confirmed' }],
    scheduleId: { _id: new mongoose.Types.ObjectId(), busId: new mongoose.Types.ObjectId() },
    markModified: () => {},
    save: async () => { saved = true; },
  };
  Booking.findOne = () => ({
    populate: async () => mockBooking,
  });
  Bus.findById = async () => ({
    seatLayout: [
      { seatNumber: 'L21', type: 'Seater' },
      { seatNumber: 'L22', type: 'Seater' },
    ],
  });
  Booking.exists = async () => false; // L22 is available!
  try {
    const req = {
      user: { _id: new mongoose.Types.ObjectId() },
      body: { bookingId: mockBooking._id, newSeatNumber: 'L22' },
    };
    const res = createMockRes();
    await changeBookingSeat(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(saved, true);
    assert.equal(mockBooking.seatNumbers[0].seatNumber, 'L22');
    assert.equal(res.data.data.newSeat, 'L22');
    assert.equal(res.data.data.oldSeat, 'L21');
  } finally {
    Booking.findOne = origFindOne;
    Booking.exists = origExists;
    Bus.findById = origFindById;
    Schedule.updateOne = origScheduleUpdate;
  }
});
