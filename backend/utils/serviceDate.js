const DEFAULT_SERVICE_TIME_ZONE = 'Asia/Kolkata';

const getZonedParts = (value, timeZone) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
};

const getServiceDateKey = (
  value,
  timeZone = process.env.SERVICE_TIME_ZONE || DEFAULT_SERVICE_TIME_ZONE,
) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const values = getZonedParts(date, timeZone);
  return `${values.year}-${values.month}-${values.day}`;
};

const combineServiceDateAndClock = (
  serviceDateKey,
  clockSource,
  timeZone = process.env.SERVICE_TIME_ZONE || DEFAULT_SERVICE_TIME_ZONE,
) => {
  const match = String(serviceDateKey || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const clock = getZonedParts(clockSource, timeZone);
  if (!match || !clock) return new Date(Number.NaN);

  const targetWallClockMs = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(clock.hour),
    Number(clock.minute),
    Number(clock.second),
    new Date(clockSource).getMilliseconds(),
  );
  let candidate = new Date(targetWallClockMs);

  for (let pass = 0; pass < 2; pass += 1) {
    const actual = getZonedParts(candidate, timeZone);
    const actualWallClockMs = Date.UTC(
      Number(actual.year),
      Number(actual.month) - 1,
      Number(actual.day),
      Number(actual.hour),
      Number(actual.minute),
      Number(actual.second),
      candidate.getUTCMilliseconds(),
    );
    candidate = new Date(candidate.getTime() + targetWallClockMs - actualWallClockMs);
  }
  return candidate;
};

/**
 * Returns the absolute instant of midnight (00:00:00.000) at the start of the
 * service-timezone day that `value` falls on. Use this instead of
 * `new Date().setHours(0,0,0,0)` for "today" boundaries, so early-morning IST
 * trips are not dropped when the server runs in UTC.
 */
const startOfServiceDay = (
  value = new Date(),
  timeZone = process.env.SERVICE_TIME_ZONE || DEFAULT_SERVICE_TIME_ZONE,
) => {
  const key = getServiceDateKey(value, timeZone);
  const match = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return new Date(Number.NaN);

  const targetWallClockMs = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    0,
    0,
    0,
    0,
  );
  let candidate = new Date(targetWallClockMs);

  for (let pass = 0; pass < 2; pass += 1) {
    const actual = getZonedParts(candidate, timeZone);
    const actualWallClockMs = Date.UTC(
      Number(actual.year),
      Number(actual.month) - 1,
      Number(actual.day),
      Number(actual.hour),
      Number(actual.minute),
      Number(actual.second),
      candidate.getUTCMilliseconds(),
    );
    candidate = new Date(candidate.getTime() + targetWallClockMs - actualWallClockMs);
  }
  return candidate;
};

/**
 * End of the service-timezone day (23:59:59.999 IST) that `value` falls on,
 * returned as an absolute instant.
 */
const endOfServiceDay = (
  value = new Date(),
  timeZone = process.env.SERVICE_TIME_ZONE || DEFAULT_SERVICE_TIME_ZONE,
) => {
  const start = startOfServiceDay(value, timeZone);
  if (Number.isNaN(start.getTime())) return new Date(Number.NaN);
  return new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1);
};

module.exports = {
  combineServiceDateAndClock,
  DEFAULT_SERVICE_TIME_ZONE,
  getServiceDateKey,
  startOfServiceDay,
  endOfServiceDay,
};
