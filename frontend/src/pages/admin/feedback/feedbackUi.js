export const FEEDBACK_STATUS = Object.freeze({ NEW: 'NEW', IN_PROGRESS: 'IN_PROGRESS', RESOLVED: 'RESOLVED' });
export const FEEDBACK_SENDERS = Object.freeze({ ADMIN: 'ADMIN', PASSENGER: 'PASSENGER' });
export const CATEGORIES = { BUG: 'App issue', BOOKING_PAYMENT: 'Booking & payment', LIVE_TRACKING: 'Live tracking', SUGGESTION: 'Suggestion', OTHER: 'Other' };
export const STATUSES = { NEW: 'New', IN_PROGRESS: 'In progress', RESOLVED: 'Resolved' };
export const STATUS_STYLE = { NEW: 'bg-sky-50 text-sky-800 border-sky-200', IN_PROGRESS: 'bg-amber-50 text-amber-800 border-amber-200', RESOLVED: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
export const dateLabel = (value) => value ? new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';
export const requestKey = () => crypto.randomUUID();
