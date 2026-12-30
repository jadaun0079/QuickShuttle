const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getDutyAlertResponseWindowSecs,
  getDutyAlertScheduledAt,
  getDutyAlertWindow,
  getJourneyDutyWindow,
} = require('../utils/dutyAlertWindow');

test('duty attempts are anchored to their planned departure offsets', () => {
  const departure = new Date('2026-08-08T10:00:00.000Z');
  assert.equal(
    getDutyAlertScheduledAt(departure, 1).toISOString(),
    '2026-08-08T09:30:00.000Z',
  );
  assert.equal(
    getDutyAlertScheduledAt(departure, 2).toISOString(),
    '2026-08-08T09:32:00.000Z',
  );
  assert.equal(
    getDutyAlertScheduledAt(departure, 3).toISOString(),
    '2026-08-08T09:34:00.000Z',
  );
});

test('duty alert is active only inside its exact response window', () => {
  const sentAt = new Date('2026-08-08T09:00:00.000Z');
  const active = getDutyAlertWindow(sentAt, new Date('2026-08-08T09:00:09.250Z'), 20);
  assert.equal(active.active, true);
  assert.equal(active.remainingSeconds, 11);
  assert.equal(active.alertExpiresAt, '2026-08-08T09:00:20.000Z');

  const expired = getDutyAlertWindow(sentAt, new Date('2026-08-08T09:00:20.000Z'), 20);
  assert.equal(expired.active, false);
  assert.equal(expired.remainingSeconds, 0);
});

test('invalid timestamps never create a replayable duty alert', () => {
  const result = getDutyAlertWindow(null, new Date('2026-08-08T09:00:00.000Z'), 20);
  assert.equal(result.active, false);
  assert.equal(result.remainingSeconds, 0);

  const future = getDutyAlertWindow(
    new Date('2026-08-08T09:01:00.000Z'),
    new Date('2026-08-08T09:00:00.000Z'),
    20,
  );
  assert.equal(future.active, false);
  assert.equal(future.remainingSeconds, 0);
});

test('legacy per-alert configuration cannot shorten the 15-minute duty window', () => {
  const previous = process.env.DUTY_ALERT_RESPONSE_WINDOW_SECS;
  process.env.DUTY_ALERT_RESPONSE_WINDOW_SECS = '1';
  assert.equal(getDutyAlertResponseWindowSecs(), 900);
  process.env.DUTY_ALERT_RESPONSE_WINDOW_SECS = '999';
  assert.equal(getDutyAlertResponseWindowSecs(), 900);
  if (previous === undefined) delete process.env.DUTY_ALERT_RESPONSE_WINDOW_SECS;
  else process.env.DUTY_ALERT_RESPONSE_WINDOW_SECS = previous;
});

test('all reminder attempts and manual acceptance share the first alert deadline', () => {
  for (const dutyStatus of ['PENDING', 'ALERT_1', 'ALERT_2', 'ALERT_3', 'ESCALATED']) {
    const journey = {
      status: 'SCHEDULED', dutyStatus,
      plannedDepartureTime: '2026-08-08T10:00:00Z',
      lastAlertSentAt: '2026-08-08T09:40:00Z',
    };
    assert.equal(getJourneyDutyWindow(journey, new Date('2026-08-08T09:29:59Z')).active, false);
    assert.equal(getJourneyDutyWindow(journey, new Date('2026-08-08T09:30:00Z')).remainingSeconds, 900);
    const late = getJourneyDutyWindow(journey, new Date('2026-08-08T09:44:59Z'));
    assert.equal(late.remainingSeconds, 1);
    assert.equal(late.alertExpiresAt, '2026-08-08T09:45:00.000Z');
    assert.equal(getJourneyDutyWindow(journey, new Date('2026-08-08T09:45:00Z')).active, false);
  }
});

test('accepted and terminal journeys cannot replay an alert', () => {
  const now = new Date('2026-08-08T09:35:00Z');
  for (const status of ['CANCELLED', 'COMPLETED', 'ONGOING']) {
    assert.equal(getJourneyDutyWindow({
      status, dutyStatus: 'ALERT_1', departureDate: '2026-08-08T10:00:00Z',
    }, now).active, false);
  }
  assert.equal(getJourneyDutyWindow({
    status: 'SCHEDULED', dutyStatus: 'ACCEPTED', departureDate: '2026-08-08T10:00:00Z',
  }, now).active, false);
});
