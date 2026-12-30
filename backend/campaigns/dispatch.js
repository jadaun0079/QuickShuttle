const crypto = require('node:crypto');
const Passenger = require('../models/Passenger');
const { Sender, Campaign, Recipient, Suppression } = require('./models');
const { CAMPAIGN, RECIPIENT, DAY } = require('./constants');
const { message } = require('./content');
const transport = require('./transport');

async function reserveQuota(sender, now) {
  const day = now.toISOString().slice(0, 10);
  await Sender.updateOne({ _id: sender._id, quotaDay: { $ne: day } }, { $set: { quotaDay: day, quotaUsed: 0 } });
  return Sender.findOneAndUpdate({ _id: sender._id, active: true, verifiedAt: { $ne: null }, quotaDay: day,
    quotaUsed: { $lt: sender.perDay }, $or: [{ nextSendAt: null }, { nextSendAt: { $lte: now } }] },
  { $inc: { quotaUsed: 1 }, $set: { nextSendAt: new Date(now.getTime() + Math.ceil(60000 / sender.perMinute)) } }, { returnDocument: 'after' });
}
async function recover(campaign, sender, now) {
  const expired = { campaignId: campaign._id, status: RECIPIENT.SENDING, leaseUntil: { $lt: now } };
  if (sender.provider === 'resend') {
    await Recipient.updateMany({ ...expired, firstAttemptAt: { $gt: new Date(now.getTime() - DAY + 3600000) } },
      { $set: { status: RECIPIENT.QUEUED, nextAttemptAt: now, leaseToken: null } });
  }
  await Recipient.updateMany(expired, { $set: { status: RECIPIENT.UNKNOWN, lastError: 'Worker stopped during delivery. Verify provider logs before sending another email.', leaseToken: null } });
}
async function dispatch(campaignId, now = new Date()) {
  const lease = crypto.randomUUID();
  const campaign = await Campaign.findOneAndUpdate({ _id: campaignId, status: CAMPAIGN.SENDING,
    $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }] },
  { $set: { leaseToken: lease, leaseUntil: new Date(now.getTime() + 60000) } }, { returnDocument: 'after' }).lean();
  if (!campaign) return false;
  const owned = { _id: campaign._id, leaseToken: lease };
  try {
    const sender = await Sender.findById(campaign.senderId).select('+secret').lean();
    if (!sender?.active || !sender.verifiedAt) {
      await Campaign.updateOne(owned, { $set: { status: CAMPAIGN.PAUSED, lastError: 'Sender is disconnected or unverified. Reconnect it, then resume this campaign.' } });
      return false;
    }
    if (campaign.senderSnapshot && (campaign.senderSnapshot.email !== sender.email || campaign.senderSnapshot.provider !== sender.provider)) {
      await Campaign.updateOne(owned, { $set: { status: CAMPAIGN.PAUSED, lastError: 'The sending identity changed. Restore the original sender or duplicate this campaign with the new sender.' } }); return false;
    }
    await recover(campaign, sender, now);
    const pending = await Recipient.findOne({ campaignId, status: RECIPIENT.QUEUED, nextAttemptAt: { $lte: now } }).sort('_id').lean();
    if (!pending) {
      const remaining = await Recipient.exists({ campaignId, status: { $in: [RECIPIENT.QUEUED, RECIPIENT.SENDING] } });
      if (!remaining) await Campaign.updateOne({ ...owned, status: CAMPAIGN.SENDING }, { $set: { status: CAMPAIGN.COMPLETED, completedAt: now } });
      return false;
    }
    if (sender.provider === 'resend' && pending.firstAttemptAt && pending.firstAttemptAt <= new Date(now.getTime() - DAY + 3600000)) {
      await Recipient.updateOne({ _id: pending._id, status: RECIPIENT.QUEUED }, { $set: { status: RECIPIENT.UNKNOWN, lastError: 'Provider deduplication window expired. Review provider logs before resending.' } }); return true;
    }
    const [passenger, suppressed] = await Promise.all([
      Passenger.findOne({ _id: pending.passengerId, isActive: true }).select('email').lean(), Suppression.exists({ email: pending.email }),
    ]);
    if (!passenger || String(passenger.email).trim().toLowerCase() !== pending.email || suppressed) {
      await Recipient.updateOne({ _id: pending._id, status: RECIPIENT.QUEUED }, { $set: { status: RECIPIENT.SUPPRESSED, lastError: 'Unsubscribed, inactive or email address changed.' } });
      return true;
    }
    if (!await reserveQuota(sender, now)) return false;
    const row = await Recipient.findOneAndUpdate({ _id: pending._id, status: RECIPIENT.QUEUED }, { $set: {
      status: RECIPIENT.SENDING, leaseToken: lease, leaseUntil: new Date(now.getTime() + 60000), firstAttemptAt: pending.firstAttemptAt || now,
    }, $inc: { attempts: 1 } }, { returnDocument: 'after' }).lean();
    if (!row) return false;
    if (!await Campaign.exists({ ...owned, status: CAMPAIGN.SENDING })) {
      const cancelled = await Campaign.exists({ _id: campaign._id, status: CAMPAIGN.CANCELLED });
      await Recipient.updateOne({ _id: row._id, leaseToken: lease }, { $set: { status: cancelled ? RECIPIENT.SUPPRESSED : RECIPIENT.QUEUED, leaseToken: null,
        lastError: cancelled ? 'Campaign cancelled.' : '' } }); return false;
    }
    let providerId;
    try {
      const identity = { ...sender, ...campaign.senderSnapshot };
      providerId = await transport.send(identity, message(campaign, row, identity), `qs-campaign-${row._id}`);
    } catch (error) {
      const result = transport.failure(error, sender.provider, row.attempts);
      await Recipient.updateOne({ _id: row._id, leaseToken: lease, status: RECIPIENT.SENDING }, { $set: { status: result.status,
        nextAttemptAt: new Date(Date.now() + (result.delay || 60000)), leaseToken: null, leaseUntil: null, lastError: result.message } });
      return true;
    }
    await Recipient.updateOne({ _id: row._id, leaseToken: lease, status: RECIPIENT.SENDING },
      { $set: { status: RECIPIENT.SENT, providerId, sentAt: new Date(), leaseToken: null, leaseUntil: null, lastError: '' } });
    return true;
  } finally {
    await Campaign.updateOne(owned, { $set: { leaseToken: null, leaseUntil: null } });
  }
}
module.exports = { dispatch, reserveQuota, recover };
