const { Campaign, Recipient } = require('./models');
const { CAMPAIGN, RECIPIENT } = require('./constants');
const v = require('./validation');
const counters = (rows = []) => {
  const result = { sent: 0, delivered: 0, opened: 0, clicked: 0, failed: 0, queued: 0, unknown: 0, suppressed: 0, bounced: 0, unsubscribed: 0 };
  for (const row of rows) {
    result.sent += row.sent || 0; result.delivered += row.delivered || 0; result.opened += row.opened || 0;
    result.clicked += row.clicked || 0; result.unsubscribed += row.unsubscribed || 0;
    const key = ({ [RECIPIENT.QUEUED]: 'queued', [RECIPIENT.SENDING]: 'queued', [RECIPIENT.FAILED]: 'failed', [RECIPIENT.UNKNOWN]: 'unknown',
      [RECIPIENT.SUPPRESSED]: 'suppressed', [RECIPIENT.BOUNCED]: 'bounced', [RECIPIENT.COMPLAINED]: 'bounced' })[row._id.status];
    if (key) result[key] += row.count;
  }
  return result;
};
async function stats(ids) {
  const yes = (field) => ({ $sum: { $cond: [{ $ne: [{ $ifNull: [`$${field}`, null] }, null] }, 1, 0] } });
  const rows = await Recipient.aggregate([{ $match: { campaignId: { $in: ids.map(v.objectId) } } },
    { $group: { _id: { campaignId: '$campaignId', status: '$status' }, count: { $sum: 1 }, sent: yes('sentAt'), delivered: yes('deliveredAt'), opened: yes('openedAt'), clicked: yes('clickedAt'), unsubscribed: yes('unsubscribedAt') } }]);
  return Object.fromEntries(ids.map((id) => [String(id), counters(rows.filter((row) => String(row._id.campaignId) === String(id)))]));
}
async function list(query) {
  const { page, limit } = v.pagination(query), filter = {};
  if (query.status) { if (!Object.values(CAMPAIGN).includes(query.status)) v.fail('Invalid campaign status.'); filter.status = query.status; }
  if (query.q) filter.name = { $regex: v.escapeRegex(v.text(query.q, 100, 'Search')), $options: 'i' };
  const [items, total] = await Promise.all([Campaign.find(filter).select('-html -selectedIds -excludedIds -leaseToken').populate('senderId', 'name email provider').sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(), Campaign.countDocuments(filter)]);
  const counts = await stats(items.map((item) => item._id));
  return { items: items.map((item) => ({ ...item, stats: counts[String(item._id)] })), total, page, limit };
}
async function detail(id) {
  const item = await Campaign.findById(v.objectId(id)).select('-leaseToken -leaseUntil').populate('senderId', 'name email provider').lean();
  if (!item) v.fail('Campaign not found.', 404);
  return { ...item, stats: (await stats([item._id]))[String(item._id)] };
}
async function recipients(id, query) {
  if (!await Campaign.exists({ _id: v.objectId(id) })) v.fail('Campaign not found.', 404);
  const { page, limit } = v.pagination(query), filter = { campaignId: v.objectId(id) };
  if (query.status === 'OPENED') filter.openedAt = { $ne: null };
  else if (query.status === 'UNSUBSCRIBED') filter.unsubscribedAt = { $ne: null };
  else if (query.status) {
    if (!Object.values(RECIPIENT).includes(query.status)) v.fail('Invalid recipient status.');
    filter.status = query.status;
  }
  if (query.q) {
    const q = { $regex: v.escapeRegex(v.text(query.q, 100, 'Search')), $options: 'i' };
    filter.$or = [{ name: q }, { email: q }, { phone: q }];
  }
  const [items, total] = await Promise.all([Recipient.find(filter).select('-token -leaseToken -leaseUntil').sort('_id').skip((page - 1) * limit).limit(limit).lean(), Recipient.countDocuments(filter)]);
  return { items, total, page, limit };
}
module.exports = { list, detail, recipients, stats, counters };
