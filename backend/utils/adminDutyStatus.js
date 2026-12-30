const VALID_DUTY_STATUSES = Object.freeze([
  'PENDING', 'ALERT_1', 'ALERT_2', 'ALERT_3', 'ESCALATED',
  'ACCEPTED', 'CANCELLED_BY_SYSTEM', 'COMPLETED',
]);

const getAdminDutyPatch = (instance, dutyStatus, now = new Date()) => {
  if (!VALID_DUTY_STATUSES.includes(dutyStatus)) {
    throw new Error('Invalid duty status.');
  }
  const patch = { dutyStatus };
  if (dutyStatus === 'PENDING') {
    Object.assign(patch, {
      attemptCount: 0,
      lastAlertSentAt: null,
      escalationCallPlacedAt: null,
      escalationCallAttemptCount: 0,
      escalationCallSid: null,
      escalationCallStatus: null,
      escalationCallErrorCode: null,
      escalationCallErrorMessage: null,
      escalationCallNextRetryAt: null,
      escalationCallInFlightAt: null,
    });
  }
  if (dutyStatus === 'ACCEPTED') {
    patch.attemptCount = Math.max(Number(instance.attemptCount) || 0, 1);
    patch.lastAlertSentAt = instance.lastAlertSentAt || now;
    patch.escalationCallNextRetryAt = null;
    patch.escalationCallInFlightAt = null;
    if (instance.status === 'CANCELLED') {
      patch.status = 'SCHEDULED';
      patch.actualDepartureTime = null;
      patch.actualArrivalTime = null;
    }
  }
  return patch;
};

module.exports = { VALID_DUTY_STATUSES, getAdminDutyPatch };
