const { COMMUTE_DIRECTIONS, COMMUTE_PLAN_TYPES, getIndiaDayLabel, normalizeRunningDays } = require('../constants/commutePlans');

const idOf = (value) => String(value?._id || value || '');
const bookingJourneyDirection = (booking, scheduleId) => {
  const id = idOf(scheduleId);
  if (id && idOf(booking.returnScheduleId) === id) return COMMUTE_DIRECTIONS.RETURN;
  return id && idOf(booking.scheduleId) === id ? COMMUTE_DIRECTIONS.OUTBOUND : null;
};

const canUseBookingJourney = (booking, scheduleId, departure) => {
  if (booking.paymentStatus !== 'Completed' || !['Confirmed', 'Boarded'].includes(booking.bookingStatus)) return false;
  if (!Array.isArray(booking.seatNumbers) || !booking.seatNumbers.some((seat) => seat.status !== 'Cancelled')) return false;
  const direction = bookingJourneyDirection(booking, scheduleId);
  if (!direction || (booking.cancelledDirections || []).includes(direction)) return false;
  const allowed = booking.commuteDirection || COMMUTE_DIRECTIONS.OUTBOUND;
  if (allowed !== COMMUTE_DIRECTIONS.BOTH && allowed !== direction) return false;
  if (booking.planType !== COMMUTE_PLAN_TYPES.MONTHLY) return true;
  const instant = new Date(departure).getTime();
  if (!(instant >= new Date(booking.validFrom).getTime() && instant <= new Date(booking.validUntil).getTime())) return false;
  const days = direction === COMMUTE_DIRECTIONS.RETURN && booking.returnRunningDaysSnapshot?.length
    ? booking.returnRunningDaysSnapshot : booking.runningDaysSnapshot;
  return normalizeRunningDays(days).includes(getIndiaDayLabel(new Date(departure)));
};

module.exports = { bookingJourneyDirection, canUseBookingJourney };
