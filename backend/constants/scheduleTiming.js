const DUTY_STATUS = Object.freeze({ PENDING: 'PENDING', ACCEPTED: 'ACCEPTED', COMPLETED: 'COMPLETED', CANCELLED: 'CANCELLED_BY_SYSTEM' });
const BOOKING_STATUS = Object.freeze({ PENDING: 'Pending', CONFIRMED: 'Confirmed', BOARDED: 'Boarded' });
const PAYMENT_STATUS = Object.freeze({ PENDING: 'Pending', COMPLETED: 'Completed' });
const JOURNEY_STATUS = Object.freeze({ SCHEDULED: 'SCHEDULED' });
const DUTY_ALERT_RESET_PATCH = Object.freeze({ dutyStatus: DUTY_STATUS.PENDING, attemptCount: 0, lastAlertSentAt: null });
module.exports = { DUTY_STATUS, BOOKING_STATUS, PAYMENT_STATUS, JOURNEY_STATUS, DUTY_ALERT_RESET_PATCH };
