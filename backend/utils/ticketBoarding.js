const Booking = require('../models/Booking');
const { getIndiaDateKey, getIndiaDayRange } = require('../constants/commutePlans');

const getJourneyScanError = ({ instance, schedule, scanTime, offline = false }) => {
  const status = String(instance?.status || schedule?.status || '').toUpperCase();
  const departure = instance?.plannedDepartureTime || schedule?.departureDate;
  const scanMs = new Date(scanTime).getTime();
  const serviceRange = getIndiaDayRange(departure);
  if (!serviceRange || !Number.isFinite(scanMs)) return 'The journey scan date is invalid.';
  if (status === 'CANCELLED') return 'This journey has been cancelled.';
  const completed = status === 'COMPLETED';
  const completedAt = new Date(instance?.actualArrivalTime || schedule?.actualEndTime || 0).getTime();
  if (completed && (!offline || !completedAt || scanMs > completedAt)) {
    return 'This journey is completed. New tickets cannot be scanned.';
  }
  if (scanMs < serviceRange.start.getTime()) return 'Open the journey for this ticket service date.';
  const ongoing = ['ONGOING', 'IN_TRANSIT', 'HALTED_AT_STOP', 'EMERGENCY'].includes(status);
  if (!ongoing && !completed && getIndiaDateKey(scanTime) !== getIndiaDateKey(departure)) {
    return 'Open today’s dated journey before scanning this ticket.';
  }
  return null;
};

const claimReusableBoarding = async ({ booking, direction, dateKey, seatNumber, log }) => {
  const duplicate = {
    direction,
    $and: [
      ...(booking.planType === 'MONTHLY' ? [{ $or: [
        { date: dateKey }, ...(log.journeyInstanceId ? [{ journeyInstanceId: log.journeyInstanceId }] : []),
      ] }] : []),
      ...(seatNumber ? [{ $or: [{ seatNumber: null }, { seatNumber: String(seatNumber) }] }] : []),
    ],
  };
  if (!duplicate.$and.length) delete duplicate.$and;
  return Booking.findOneAndUpdate({
    _id: booking._id, paymentStatus: 'Completed', bookingStatus: { $in: ['Confirmed', 'Boarded'] },
    cancelledDirections: { $ne: direction },
    boardingLogs: { $not: { $elemMatch: duplicate } },
    ...(seatNumber ? { seatNumbers: { $elemMatch: { seatNumber, status: { $ne: 'Cancelled' } } } } : {}),
  }, { $push: { boardingLogs: log }, $set: { scannedAt: log.scannedAt } }, { returnDocument: 'after' });
};

const completeReturnBoarding = async (booking, session = null) => {
  const directions = ['OUTBOUND', 'RETURN'].filter((direction) =>
    !(booking.cancelledDirections || []).includes(direction));
  const completedSeats = (booking.seatNumbers || []).filter((seat) => seat.status !== 'Cancelled' &&
    directions.every((direction) => (booking.boardingLogs || []).some((log) =>
      log.direction === direction && (!log.seatNumber || String(log.seatNumber) === String(seat.seatNumber)))))
    .map((seat) => seat.seatNumber);
  if (completedSeats.length) {
    await Booking.updateOne({ _id: booking._id, paymentStatus: 'Completed',
      bookingStatus: { $in: ['Confirmed', 'Boarded'] } },
    { $set: { 'seatNumbers.$[seat].status': 'Boarded' } },
    { ...(session ? { session } : {}),
      arrayFilters: [{ 'seat.seatNumber': { $in: completedSeats }, 'seat.status': { $ne: 'Cancelled' } }] });
  }
  await Booking.updateOne({ _id: booking._id, paymentStatus: 'Completed',
    bookingStatus: { $in: ['Confirmed', 'Boarded'] },
    seatNumbers: { $not: { $elemMatch: { status: { $nin: ['Boarded', 'Cancelled'] } } } } },
  { $set: { boardingStatus: 'Boarded', bookingStatus: 'Boarded', ticketStatus: 'Expired' } },
  session ? { session } : {});
};

module.exports = { claimReusableBoarding, completeReturnBoarding, getJourneyScanError };
