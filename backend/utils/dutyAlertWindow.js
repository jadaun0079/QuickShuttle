const DEFAULT_RESPONSE_WINDOW_SECS = 15 * 60;

const getDutyAlertResponseWindowSecs = () => {
  return DEFAULT_RESPONSE_WINDOW_SECS;
};

const getDutyAlertScheduledAt = (
  plannedDepartureTime,
  attempt,
  firstTriggerMinutes = 30,
  gapMinutes = 2,
) => {
  const departureMs = new Date(plannedDepartureTime).getTime();
  const attemptNumber = Number(attempt);
  if (
    !Number.isFinite(departureMs) ||
    !Number.isInteger(attemptNumber) ||
    attemptNumber < 1 ||
    attemptNumber > 3
  ) {
    return null;
  }

  const minutesBefore =
    Number(firstTriggerMinutes) - Number(gapMinutes) * (attemptNumber - 1);
  if (!Number.isFinite(minutesBefore)) return null;
  return new Date(departureMs - minutesBefore * 60_000);
};

const getDutyAlertWindow = (
  lastAlertSentAt,
  now = new Date(),
  responseWindowSecs = getDutyAlertResponseWindowSecs(),
) => {
  if (!lastAlertSentAt) {
    const nowMs = new Date(now).getTime();
    return {
      active: false,
      alertSentAt: null,
      alertExpiresAt: null,
      remainingSeconds: 0,
      responseWindowSecs: Math.max(
        1,
        Number(responseWindowSecs) || DEFAULT_RESPONSE_WINDOW_SECS,
      ),
      serverNow: Number.isFinite(nowMs) ? new Date(nowMs).toISOString() : null,
    };
  }

  const sentAtMs = new Date(lastAlertSentAt).getTime();
  const nowMs = new Date(now).getTime();
  const windowSecs = Math.max(
    1,
    Number(responseWindowSecs) || DEFAULT_RESPONSE_WINDOW_SECS,
  );
  if (!Number.isFinite(sentAtMs) || !Number.isFinite(nowMs)) {
    return {
      active: false,
      alertSentAt: null,
      alertExpiresAt: null,
      remainingSeconds: 0,
      responseWindowSecs: windowSecs,
      serverNow: Number.isFinite(nowMs) ? new Date(nowMs).toISOString() : null,
    };
  }

  const expiresAtMs = sentAtMs + windowSecs * 1000;
  const remainingMs = expiresAtMs - nowMs;
  const active = remainingMs > 0 && sentAtMs <= nowMs;
  return {
    active,
    alertSentAt: new Date(sentAtMs).toISOString(),
    alertExpiresAt: new Date(expiresAtMs).toISOString(),
    remainingSeconds: active ? Math.ceil(remainingMs / 1000) : 0,
    responseWindowSecs: windowSecs,
    serverNow: new Date(nowMs).toISOString(),
  };
};

const getJourneyDutyWindow = (journey, now = new Date()) => {
  const status = String(journey?.dutyStatus || 'PENDING').toUpperCase();
  const window = getDutyAlertWindow(
    getDutyAlertScheduledAt(journey?.plannedDepartureTime || journey?.departureDate, 1),
    now,
  );
  if (!['PENDING', 'ALERT_1', 'ALERT_2', 'ALERT_3', 'ESCALATED'].includes(status)
    || !['SCHEDULED', 'ACTIVE'].includes(String(journey?.status || '').toUpperCase())) {
    return { ...window, active: false, remainingSeconds: 0 };
  }
  return window;
};

module.exports = {
  getJourneyDutyWindow,
  getDutyAlertResponseWindowSecs,
  getDutyAlertScheduledAt,
  getDutyAlertWindow,
};
