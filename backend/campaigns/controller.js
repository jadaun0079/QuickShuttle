const { Campaign, Sender, Recipient, SavedFilter } = require('./models');
const crypto = require('node:crypto');
const { CAMPAIGN, RECIPIENT, SEGMENTS } = require('./constants');
const v = require('./validation');
const audience = require('./audience');
const senders = require('./senders');
const reports = require('./reports');
const handle = (fn) => async (req, res) => {
  try { await fn(req, res); }
  catch (error) {
    const status = error.status || (['ValidationError', 'CastError'].includes(error.name) ? 400 : 500);
    if (status >= 500) console.error('[CAMPAIGNS] Request failed:', error.code || error.name);
    res.status(status).json({ success: false, message: status < 500 || status === 503 ? error.message : 'Campaign request failed. Please try again.' });
  }
};
const respond = (res, data, status = 200) => res.status(status).json({ success: true, data });
const metadata = handle(async (_req, res) => respond(res, { segments: SEGMENTS, encryptionReady: senders.configured() }));
const preview = handle(async (req, res) => {
  const selection = { selectionMode: req.body.selectionMode, selectedIds: req.body.selectedIds, excludedIds: req.body.excludedIds };
  const data = await audience.preview(req.body.audience, req.query, req.body.viewAll ? {} : selection);
  if (req.body.viewAll) data.selectedTotal = (await audience.preview(req.body.audience, { limit: 1 }, selection)).total;
  respond(res, data);
});
const trips = handle(async (req, res) => respond(res, await audience.trips(req.query.q, req.query.id)));
const list = handle(async (req, res) => respond(res, await reports.list(req.query)));
const detail = handle(async (req, res) => respond(res, await reports.detail(req.params.id)));
const recipients = handle(async (req, res) => respond(res, await reports.recipients(req.params.id, req.query)));
const create = handle(async (req, res) => {
  const data = v.content(req.body);
  if (!await Sender.exists({ _id: data.senderId })) v.fail('Select an email sender.');
  const { total } = await audience.preview(data.audience, { limit: 1 }, data);
  respond(res, await Campaign.create({ ...data, total, createdBy: req.user._id }), 201);
});
const update = handle(async (req, res) => {
  const data = v.content(req.body);
  if (!await Sender.exists({ _id: data.senderId })) v.fail('Select an email sender.');
  const { total } = await audience.preview(data.audience, { limit: 1 }, data);
  const record = await Campaign.findOneAndUpdate({ _id: v.objectId(req.params.id), status: CAMPAIGN.DRAFT }, { $set: { ...data, total } }, { returnDocument: 'after', runValidators: true });
  if (!record) v.fail('Only a draft can be edited. Duplicate a sent campaign to send a new version.', 409);
  respond(res, record);
});
const remove = handle(async (req, res) => {
  const record = await Campaign.findOneAndDelete({ _id: v.objectId(req.params.id), status: CAMPAIGN.DRAFT });
  if (!record) v.fail('Only an unsent draft can be deleted.', 409);
  respond(res, { deleted: true });
});
const retryFailed = async (id) => {
  const lease = crypto.randomUUID(), now = new Date();
  const locked = await Campaign.findOneAndUpdate({ _id: id, status: { $in: [CAMPAIGN.COMPLETED, CAMPAIGN.PAUSED] },
    $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }] },
  { $set: { status: CAMPAIGN.PAUSED, leaseToken: lease, leaseUntil: new Date(now.getTime() + 60000) } }, { returnDocument: 'after' });
  if (!locked) v.fail('Pause or finish this campaign and wait for the current send before retrying.', 409);
  try {
    await Recipient.updateMany({ campaignId: id, status: RECIPIENT.FAILED }, { $set: { status: RECIPIENT.QUEUED, nextAttemptAt: now, attempts: 0, lastError: '' } });
    const record = await Campaign.findOneAndUpdate({ _id: id, leaseToken: lease, status: CAMPAIGN.PAUSED },
      { $set: { status: CAMPAIGN.SENDING, completedAt: null, leaseToken: null, leaseUntil: null } }, { returnDocument: 'after' });
    if (!record) v.fail('Campaign changed. Refresh and try again.', 409);
    return record;
  } finally {
    if (await Campaign.exists({ _id: id, status: CAMPAIGN.CANCELLED })) await Recipient.updateMany({ campaignId: id, status: RECIPIENT.QUEUED }, { $set: { status: RECIPIENT.SUPPRESSED, lastError: 'Campaign cancelled.' } });
    await Campaign.updateOne({ _id: id, leaseToken: lease }, { $set: { leaseToken: null, leaseUntil: null } });
  }
};
const action = handle(async (req, res) => {
  const id = v.objectId(req.params.id), action = req.params.action;
  const campaign = await Campaign.findById(id).lean();
  if (!campaign) v.fail('Campaign not found.', 404);
  let source, patch;
  if (action === 'send') {
    const sender = await Sender.findOne({ _id: campaign.senderId, active: true, verifiedAt: { $ne: null } }).lean();
    if (!sender) v.fail('Verify an active sender in Sender settings before sending.');
    const now = new Date(), scheduledAt = req.body.scheduledAt ? new Date(req.body.scheduledAt) : now;
    if (!Number.isFinite(scheduledAt.getTime()) || scheduledAt < new Date(now.getTime() - 5000)) v.fail('Choose a future sending date and time.');
    const result = await audience.preview(campaign.audience, { limit: 1 }, { selectionMode: campaign.selectionMode, selectedIds: campaign.selectedIds, excludedIds: campaign.excludedIds, cutoff: now, now });
    if (!result.total) v.fail('No eligible passengers match this selection.');
    source = [CAMPAIGN.DRAFT]; patch = { status: CAMPAIGN.SCHEDULED, scheduledAt, snapshotAt: now, total: result.total, lastError: '',
      senderSnapshot: { name: sender.name, email: sender.email, replyTo: sender.replyTo, provider: sender.provider, publicUrl: sender.publicUrl } };
  } else if (action === 'pause') {
    source = [CAMPAIGN.SCHEDULED, CAMPAIGN.PREPARING, CAMPAIGN.SENDING]; patch = { status: CAMPAIGN.PAUSED };
  } else if (action === 'resume') {
    source = [CAMPAIGN.PAUSED, CAMPAIGN.FAILED];
    patch = { status: campaign.preparedAt ? CAMPAIGN.SENDING : CAMPAIGN.SCHEDULED, lastError: '' };
  } else if (action === 'cancel') {
    source = [CAMPAIGN.SCHEDULED, CAMPAIGN.PREPARING, CAMPAIGN.SENDING, CAMPAIGN.PAUSED, CAMPAIGN.FAILED];
    patch = { status: CAMPAIGN.CANCELLED, completedAt: new Date() };
  } else if (action === 'retry') {
    const record = await retryFailed(id); require('./worker').wake(); return respond(res, record);
  } else v.fail('Unknown campaign action.');
  const record = await Campaign.findOneAndUpdate({ _id: id, status: { $in: source } }, { $set: patch }, { returnDocument: 'after' });
  if (!record) v.fail('Campaign changed. Refresh and try again.', 409);
  if (action === 'cancel') await Recipient.updateMany({ campaignId: id, status: RECIPIENT.QUEUED }, { $set: { status: RECIPIENT.SUPPRESSED, lastError: 'Campaign cancelled.' } });
  require('./worker').wake();
  respond(res, record);
});
const senderList = handle(async (_req, res) => respond(res, (await Sender.find().select('+secret +webhookSecret').sort({ createdAt: -1 })).map(senders.publicSender)));
const senderSave = handle(async (req, res) => respond(res, await senders.save(req.body, req.user._id, req.params.id), req.params.id ? 200 : 201));
const senderVerify = handle(async (req, res) => respond(res, await senders.verify(req.params.id)));
const senderTest = handle(async (req, res) => { await senders.testEmail(req.params.id, req.user.email); respond(res, { message: 'Test email accepted. Check your admin mailbox.' }); });
const filters = handle(async (_req, res) => respond(res, await SavedFilter.find().sort({ createdAt: -1 }).limit(100).lean()));
const filterSave = handle(async (req, res) => respond(res, await SavedFilter.create({ name: v.text(req.body.name, 100, 'Filter name', true), audience: v.audience(req.body.audience), createdBy: req.user._id }), 201));
const filterRemove = handle(async (req, res) => { await SavedFilter.deleteOne({ _id: v.objectId(req.params.id) }); respond(res, { deleted: true }); });
module.exports = { handle, metadata, preview, trips, list, detail, recipients, create, update, remove, action, senderList, senderSave, senderVerify, senderTest, filters, filterSave, filterRemove };
