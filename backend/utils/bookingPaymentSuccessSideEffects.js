const Schedule = require('../models/Schedule');
const Passenger = require('../models/Passenger');
const {
  createPassengerNotification,
  NOTIFICATION_TYPES,
} = require('./passengerNotificationHelper');
const { processReferralReward } = require('./referralRewardService');
const { sendBookingConfirmation } = require('./emailService');

const getPointName = (point) =>
  String(point?.displayStopName || point?.stopName || point?.name || point || '').trim();

async function runBookingPaymentSuccessSideEffects(booking) {
  if (!booking?._id || !booking?.customerId) return;
  await processReferralReward(booking.customerId, booking._id);

  const schedule = await Schedule.findById(booking.scheduleId)
    .populate('routeId')
    .populate('busId')
    .lean();
  const route = schedule?.routeId || {};
  const bus = schedule?.busId || {};
  const seats = (booking.seatNumbers || [])
    .filter((seat) => seat?.status !== 'Cancelled')
    .map((seat) => seat?.seatNumber)
    .filter(Boolean);
  const routeName = route.routeName
    || [getPointName(route.source), getPointName(route.destination)].filter(Boolean).join(' to ')
    || 'your trip';

  await createPassengerNotification({
    passengerId: booking.customerId,
    type: NOTIFICATION_TYPES.BOOKING_CONFIRMED,
    title: 'Booking Confirmed',
    message: `${routeName} | Seats ${seats.join(', ')} | PNR ${booking.pnrNumber}`,
    data: {
      bookingId: String(booking._id),
      scheduleId: String(booking.scheduleId),
      pnr: booking.pnrNumber || '',
      pnrNumber: booking.pnrNumber || '',
      routeName,
      source: getPointName(route.source),
      destination: getPointName(route.destination),
      boardingStop: getPointName(booking.boardingStop),
      dropStop: getPointName(booking.dropStop),
      departureDate: schedule?.departureDate || '',
      busNumber: bus.busNumber || '',
      busName: bus.busName || '',
      seatNumbers: seats.join(', '),
      totalAmount: booking.totalAmount,
      bookingStatus: booking.bookingStatus,
      paymentStatus: booking.paymentStatus,
      ticketRoute: '/ticket',
    },
  });

  const passenger = await Passenger.findById(booking.customerId).select('email').lean();
  await sendBookingConfirmation(passenger?.email, {
    pnrNumber: booking.pnrNumber,
    route: routeName,
    date: schedule?.departureDate || '',
    seats: seats.join(', '),
    amount: booking.totalAmount,
  });
}

module.exports = { runBookingPaymentSuccessSideEffects };
