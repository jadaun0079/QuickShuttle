const { fail } = require('../errors');

const text = (value) => typeof value === 'string' ? value.trim() : '';
const serviceClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

function departureShift(value) {
  const date = value ? new Date(value) : null;
  if (!date || !Number.isFinite(date.getTime())) return null;
  const parts = Object.fromEntries(serviceClock.formatToParts(date).map(({ type, value }) => [type, value]));
  const seconds = Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second);
  if (seconds >= 6 * 3600 && seconds <= 12 * 3600) return 'MORNING';
  if (seconds >= 16 * 3600 && seconds <= 23 * 3600) return 'EVENING';
  return null;
}

function routeDefaults(route) {
  const city = text(route.ridePlanCityId) || text(route.source?.city).toLowerCase();
  if (!city) fail('CITY_REQUIRED', 'Add the route origin city or ride-plan city in Edit route, then enable Ride Packs.', 400);
  const tax = route.ridePlanFareTax || {};
  return {
    ridePlanEligible: true,
    ridePlanCityId: city,
    ridePlanCategory: text(route.ridePlanCategory) || 'COMMUTE',
    ridePlanFareTax: {
      ...tax, rateBps: tax.rateBps ?? 1800, inclusive: tax.inclusive ?? true,
      configured: tax.configured === true && tax.rateBps != null && Boolean(text(tax.code)),
    },
  };
}

function serviceDefaults(schedule, route) {
  const saved = schedule.ridePlanService || {};
  const shiftKey = text(saved.shiftKey) || departureShift(schedule.departureDate);
  if (!shiftKey) fail('SHIFT_REQUIRED', `Trip ${schedule._id} departs outside 6 AM–12 PM / 4 PM–11 PM IST. Set its shift in Edit trip, then retry.`, 400);
  if (saved.timezone && saved.timezone !== 'Asia/Kolkata') {
    fail('INVALID_TIMEZONE', 'Set the trip timezone to Asia/Kolkata before enabling Ride Packs.', 400);
  }
  return { ...saved, enabled: true, cityId: text(saved.cityId) || route.ridePlanCityId,
    serviceCategory: text(saved.serviceCategory) || route.ridePlanCategory,
    timezone: 'Asia/Kolkata', shiftKey };
}

module.exports = { departureShift, routeDefaults, serviceDefaults };
