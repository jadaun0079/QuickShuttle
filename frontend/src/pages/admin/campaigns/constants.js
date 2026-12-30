export const CAMPAIGN = Object.freeze({ DRAFT: 'DRAFT', SCHEDULED: 'SCHEDULED', PREPARING: 'PREPARING', SENDING: 'SENDING', PAUSED: 'PAUSED', COMPLETED: 'COMPLETED', CANCELLED: 'CANCELLED', FAILED: 'FAILED' });
export const RECIPIENT = Object.freeze({ QUEUED: 'QUEUED', SENDING: 'SENDING', SENT: 'SENT', DELIVERED: 'DELIVERED', OPENED: 'OPENED', FAILED: 'FAILED', BOUNCED: 'BOUNCED', COMPLAINED: 'COMPLAINED', UNKNOWN: 'UNKNOWN', SUPPRESSED: 'SUPPRESSED', UNSUBSCRIBED: 'UNSUBSCRIBED' });
export const STATUS_TONES = { [CAMPAIGN.COMPLETED]: 'positive', [RECIPIENT.DELIVERED]: 'positive', [RECIPIENT.SENT]: 'positive', [RECIPIENT.OPENED]: 'positive',
  [CAMPAIGN.FAILED]: 'negative', [RECIPIENT.BOUNCED]: 'negative', [RECIPIENT.COMPLAINED]: 'negative', [RECIPIENT.UNKNOWN]: 'negative' };
export const LABELS = { DRAFT: 'Draft', SCHEDULED: 'Scheduled', PREPARING: 'Preparing recipients', SENDING: 'Sending', PAUSED: 'Paused', COMPLETED: 'Completed', CANCELLED: 'Cancelled', FAILED: 'Failed',
  QUEUED: 'Queued', SENT: 'Sent', DELIVERED: 'Delivered', UNKNOWN: 'Needs review', SUPPRESSED: 'Skipped', BOUNCED: 'Bounced', COMPLAINED: 'Complaint', OPENED: 'Opened', UNSUBSCRIBED: 'Unsubscribed' };
export const EMPTY_AUDIENCE = { segment: 'ALL', city: '', joinedFrom: '', joinedTo: '', tripId: '', travelDate: '' };
export const EMPTY_FORM = { name: '', subject: '', previewText: '', html: '', senderId: '', audience: EMPTY_AUDIENCE, selectionMode: 'ALL', selectedIds: [], excludedIds: [] };
export const cardClass = 'rounded-2xl border border-border bg-card shadow-sm';
export const fieldClass = 'min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring/20 disabled:opacity-60';
export const dateLabel = (date) => date ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(date)) : '—';
export const countLabel = (value = 0) => Number(value).toLocaleString('en-IN');
