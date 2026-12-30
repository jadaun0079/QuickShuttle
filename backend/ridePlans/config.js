const { DEFAULTS } = require('./constants');
const enabled = (name) => String(process.env[`RIDE_PLANS_${name}`] || '').toLowerCase() === 'true';
const capabilities = () => ({ version: 2, catalogueSales: enabled('SALES'), redemption: enabled('REDEMPTION'), flexiSales: enabled('FLEXI'),
  cashReservations: enabled('CASH_RESERVATIONS'),
  cancellation: enabled('CANCELLATION'), driverScan: enabled('DRIVER_SCAN'), independentReturn: enabled('RETURN_DISCOVERY'),
  gatewayReady: enabled('GATEWAY_READY') || (enabled('SALES') && process.env.NODE_ENV !== 'production'), driverReady: enabled('DRIVER_READY'), jobsReady: enabled('JOBS_READY'),
  quoteMinutes: DEFAULTS.quoteMinutes, monetaryUnit: 'PAISE', currency: 'INR' });
const requireCapability = (key) => {
  const state = capabilities();
  if (!state[key]) require('./errors').fail('FEATURE_NOT_READY', 'This ride-plan feature is not available yet.', 503, 'TRY_PAY_PER_TRIP');
  if (['catalogueSales', 'redemption', 'flexiSales', 'cashReservations'].includes(key) && (!state.driverReady || !state.driverScan || !state.jobsReady))
    require('./errors').fail('FEATURE_NOT_READY', 'Driver compatibility and durable jobs must be ready before new ride-plan bookings.', 503, 'TRY_PAY_PER_TRIP');
};
module.exports = { capabilities, requireCapability };
