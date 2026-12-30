const BUCKETS = Object.freeze(['available', 'held', 'reserved', 'used', 'forfeited', 'expired']);
const FAMILY = Object.freeze({ PACK: 'RIDE_PACK', FLEXI: 'FLEXI', CASH: 'PAY_PER_TRIP' });
const PRODUCT = Object.freeze({ DRAFT: 'DRAFT', PUBLISHED: 'PUBLISHED', PAUSED: 'PAUSED', ARCHIVED: 'ARCHIVED' });
const RESERVATION = Object.freeze({ HELD: 'HELD', CONFIRMED: 'CONFIRMED', BOARDED: 'BOARDED', COMPLETED: 'COMPLETED',
  EXPIRED: 'HOLD_EXPIRED', PASSENGER: 'CANCELLED_PASSENGER', OPERATOR: 'CANCELLED_OPERATOR', NO_SHOW: 'NO_SHOW' });
const LIVE = [RESERVATION.HELD, RESERVATION.CONFIRMED, RESERVATION.BOARDED];
const DEFAULTS = Object.freeze({ timezone: 'Asia/Kolkata', quoteMinutes: 5, feeBasePaise: 5000, feeTaxBps: 1800,
  cancellationMinutes: 30, bookingHorizonDays: 5, compensationDays: 7, maxPacks: 10, materialChangeMinutes: 10 });
module.exports = { BUCKETS, FAMILY, PRODUCT, RESERVATION, LIVE, DEFAULTS };
