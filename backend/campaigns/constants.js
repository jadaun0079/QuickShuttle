const CAMPAIGN = Object.freeze({ DRAFT: 'DRAFT', SCHEDULED: 'SCHEDULED', PREPARING: 'PREPARING', SENDING: 'SENDING', PAUSED: 'PAUSED', COMPLETED: 'COMPLETED', CANCELLED: 'CANCELLED', FAILED: 'FAILED' });
const RECIPIENT = Object.freeze({ QUEUED: 'QUEUED', SENDING: 'SENDING', SENT: 'SENT', DELIVERED: 'DELIVERED', FAILED: 'FAILED', UNKNOWN: 'UNKNOWN', SUPPRESSED: 'SUPPRESSED', BOUNCED: 'BOUNCED', COMPLAINED: 'COMPLAINED' });
const SEGMENTS = Object.freeze([
  { key: 'ALL', label: 'All passengers', description: 'Active passenger accounts with a valid email address.' },
  { key: 'TRIP', label: 'Passengers of a trip', description: 'Confirmed tickets for a selected trip and optional journey date.' },
  { key: 'NEVER_BOOKED', label: 'Never booked', description: 'No successful booking so far.' },
  { key: 'BOOKED', label: 'Has booked before', description: 'At least one successful booking.' },
  { key: 'INACTIVE_7', label: 'No bookings in 7 days', description: 'Booked before, but no successful booking in the last week.' },
  { key: 'INACTIVE_30', label: 'No bookings in 30 days', description: 'Booked before, but no successful booking in the last month.' },
  { key: 'RECENT_7', label: 'Booked in the last 7 days', description: 'At least one successful booking created in the last week.' },
  { key: 'NEW_7', label: 'Joined in the last 7 days', description: 'Passenger accounts created in the last week.' },
  { key: 'CANCELLED', label: 'Cancelled a booking', description: 'Passengers with a cancelled ticket.' },
  { key: 'ACTIVE_PLAN', label: 'Active ride plan', description: 'An active, unexpired ride pack or Flexi pass.' },
  { key: 'EXPIRING_PLAN', label: 'Plan expires within 7 days', description: 'An active plan expiring in the next week.' },
]);
const PROVIDERS = ['resend', 'smtp'];
const EMAIL = /^[a-z\d.!#$%&'*+/=?^_\x60{|}~-]+@(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/i;
const DAY = 86400000;
module.exports = { CAMPAIGN, RECIPIENT, SEGMENTS, PROVIDERS, EMAIL, DAY };
