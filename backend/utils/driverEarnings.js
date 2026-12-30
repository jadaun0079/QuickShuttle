const Booking = require('../models/Booking');
const JourneyInstance = require('../models/JourneyInstance');
const Schedule = require('../models/Schedule');
const Transaction = require('../models/Transaction');
const Refund = require('../models/Refund');
const { getIndiaDateKey } = require('../constants/commutePlans');

const idOf = (value) => String(value?._id || value || '');
const money = (value) => Math.round(Math.max(0, Number(value) || 0) * 100) / 100;
const earningTimestamp = (booking, transaction) =>
  new Date(booking.earningRecognizedAt || transaction?.createdAt || booking.createdAt);
const earningDriver = (booking) =>
  booking.entitlementVersion === 2 ? '' :
    idOf(booking.earningDriverId || booking.journeyInstanceId?.driverId || booking.scheduleId?.driverId);

const buildDriverEarningDays = ({ bookings, transactions = [], refunds = [], driverId }) => {
  const transactionByBooking = new Map();
  for (const transaction of transactions) {
    const id = idOf(transaction.bookingId);
    if (!transactionByBooking.has(id)) transactionByBooking.set(id, transaction);
  }
  const refundsByBooking = new Map();
  for (const refund of refunds) {
    const id = idOf(refund.bookingId);
    refundsByBooking.set(id, money((refundsByBooking.get(id) || 0) + Number(refund.amount || 0)));
  }
  const days = new Map();
  const seen = new Set();
  for (const booking of bookings) {
    const bookingId = idOf(booking);
    if (seen.has(bookingId) || earningDriver(booking) !== idOf(driverId)) continue;
    seen.add(bookingId);
    const transaction = transactionByBooking.get(bookingId);
    const timestamp = earningTimestamp(booking, transaction);
    if (!Number.isFinite(timestamp.getTime())) continue;
    const paid = Number(booking.amountPaid || transaction?.amount || booking.totalAmount || 0);
    const refunded = refundsByBooking.get(bookingId) || 0;
    const amount = money(paid - refunded);
    const date = getIndiaDateKey(timestamp);
    if (!days.has(date)) days.set(date, { date, totalEarnings: 0, trips: [] });
    const day = days.get(date);
    const schedule = booking.scheduleId || {};
    const route = schedule.routeId || {};
    const instance = booking.journeyInstanceId || {};
    const scheduleId = idOf(schedule);
    let trip = day.trips.find((item) => item.scheduleId === scheduleId);
    if (!trip) {
      trip = { _id: `${scheduleId}:${date}`, scheduleId,
        journeyInstanceId: instance._id || null,
        source: route.source?.displayStopName || route.source?.name || '',
        destination: route.destination?.displayStopName || route.destination?.name || '',
        routeName: route.routeName || '', date: timestamp,
        plannedDepartureTime: instance.plannedDepartureTime || schedule.departureDate,
        actualArrivalTime: instance.actualArrivalTime || null,
        status: instance.status || schedule.status,
        tripEarnings: 0, bookingCount: 0, passengerCount: 0, bookings: [] };
      day.trips.push(trip);
    }
    const seats = booking.seatNumbers || [];
    trip.bookings.push({ bookingId: booking._id, pnr: booking.pnrNumber,
      customerName: booking.customerId?.name || 'Passenger', phone: booking.customerId?.phone || '',
      seats: seats.map((seat) => seat.seatNumber), passengerCount: seats.length,
      totalAmount: amount, paidAmount: money(paid), refundAmount: refunded,
      boardingStop: booking.boardingStop, dropStop: booking.dropStop,
      from: booking.boardingStop?.name || '', to: booking.dropStop?.name || '',
      paymentMethod: booking.paymentMethod || null, passengers: seats.map((seat) => ({
        seatNumber: seat.seatNumber, name: seat.passengerName || `Passenger ${seat.seatNumber}`,
        age: seat.passengerAge, gender: seat.passengerGender, status: seat.status,
      })) });
    trip.bookingCount += 1;
    trip.passengerCount += seats.length;
    trip.tripEarnings = money(trip.tripEarnings + amount);
    day.totalEarnings = money(day.totalEarnings + amount);
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
};

const loadDriverEarningData = async (driverIds, totalsOnly = false) => {
  const [scheduleIds, instanceIds] = await Promise.all([
    Schedule.find({ driverId: { $in: driverIds } }).distinct('_id'),
    JourneyInstance.find({ driverId: { $in: driverIds } }).distinct('_id'),
  ]);
  const bookingQuery = Booking.find({ paymentStatus: { $in: ['Completed', 'Refunded'] },
    $or: [{ earningDriverId: { $in: driverIds } }, { earningDriverId: null, $or: [
      { scheduleId: { $in: scheduleIds } }, { journeyInstanceId: { $in: instanceIds } },
    ] }] });
  if (totalsOnly) bookingQuery.select('amountPaid totalAmount earningDriverId scheduleId journeyInstanceId entitlementVersion fundingType')
    .populate('scheduleId', 'driverId').populate('journeyInstanceId', 'driverId');
  else bookingQuery.populate('customerId', 'name phone')
    .populate({ path: 'scheduleId', select: 'driverId departureDate status routeId',
      populate: { path: 'routeId', select: 'routeName source destination' } })
    .populate('journeyInstanceId', 'driverId plannedDepartureTime actualArrivalTime status');
  const bookings = await bookingQuery.sort({ createdAt: -1 }).lean();
  const ids = bookings.map((booking) => booking._id);
  const [transactions, refunds] = ids.length ? await Promise.all([
    Transaction.find({ bookingId: { $in: ids }, status: { $in: ['success', 'partial_refund', 'refunded'] } })
      .select('bookingId amount status createdAt').sort({ createdAt: 1 }).lean(),
    Refund.find({ bookingId: { $in: ids }, status: 'PROCESSED' }).select('bookingId amount').lean(),
  ]) : [[], []];
  return { bookings, transactions, refunds };
};

const loadDriverEarningDays = async (driverId) =>
  buildDriverEarningDays({ ...await loadDriverEarningData([driverId]), driverId });

const loadDriverEarningTotals = async (driverIds) => {
  const totals = new Map(driverIds.map((id) => [idOf(id), 0]));
  if (!driverIds.length) return totals;
  const { bookings, transactions, refunds } = await loadDriverEarningData(driverIds, true);
  const transactionByBooking = new Map();
  for (const transaction of transactions) {
    const id = idOf(transaction.bookingId);
    if (!transactionByBooking.has(id)) transactionByBooking.set(id, transaction);
  }
  const refundedByBooking = new Map();
  for (const refund of refunds) {
    const id = idOf(refund.bookingId);
    refundedByBooking.set(id, (refundedByBooking.get(id) || 0) + Number(refund.amount || 0));
  }
  for (const booking of bookings) {
    const driver = earningDriver(booking);
    if (!totals.has(driver)) continue;
    const transaction = transactionByBooking.get(idOf(booking));
    const paid = Number(booking.amountPaid || transaction?.amount || booking.totalAmount || 0);
    totals.set(driver, money(totals.get(driver) + money(paid - (refundedByBooking.get(idOf(booking)) || 0))));
  }
  return totals;
};

const freezeLegacyEarningDrivers = async ({ scheduleId, driverId, journeyInstanceId = null }) => {
  const bookings = await Booking.find({ scheduleId, earningDriverId: null, entitlementVersion: { $ne: 2 },
    paymentStatus: { $in: ['Completed', 'Refunded'] },
    ...(journeyInstanceId ? { journeyInstanceId } : {}) })
    .select('_id journeyInstanceId').populate('journeyInstanceId', 'driverId').lean();
  const writes = bookings.map((booking) => {
    const assignedDriver = booking.journeyInstanceId?.driverId || driverId;
    return assignedDriver ? { updateOne: { filter: { _id: booking._id, earningDriverId: null },
      update: { $set: { earningDriverId: assignedDriver } } } } : null;
  }).filter(Boolean);
  if (writes.length) await Booking.bulkWrite(writes, { ordered: false });
};

module.exports = { buildDriverEarningDays, loadDriverEarningDays, loadDriverEarningTotals, freezeLegacyEarningDrivers };
