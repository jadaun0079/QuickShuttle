const crypto = require('node:crypto');
const Passenger = require('../models/Passenger');
const { Campaign, Recipient } = require('./models');
const { CAMPAIGN, RECIPIENT } = require('./constants');
const audience = require('./audience');
async function prepare(now = new Date()) {
  const token = crypto.randomUUID();
  const campaign = await Campaign.findOneAndUpdate({
    status: { $in: [CAMPAIGN.SCHEDULED, CAMPAIGN.PREPARING] }, scheduledAt: { $lte: now },
    $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }],
  }, { $set: { status: CAMPAIGN.PREPARING, leaseToken: token, leaseUntil: new Date(now.getTime() + 90000) } }, { returnDocument: 'after', sort: { scheduledAt: 1 } }).lean();
  if (!campaign) return false;
  const owned = { _id: campaign._id, status: CAMPAIGN.PREPARING, leaseToken: token };
  try {
    const stages = await audience.pipeline(campaign.audience, { cutoff: campaign.snapshotAt, now: campaign.snapshotAt,
      selectionMode: campaign.selectionMode, selectedIds: campaign.selectedIds, excludedIds: campaign.excludedIds });
    const cursor = Passenger.aggregate(stages).allowDiskUse(true).cursor({ batchSize: 500 });
    let operations = [];
    const flush = async () => {
      const renewed = await Campaign.updateOne(owned, { $set: { leaseUntil: new Date(Date.now() + 90000) } });
      if (!renewed.matchedCount) return false;
      if (operations.length) await Recipient.bulkWrite(operations, { ordered: false });
      if (await Campaign.exists({ _id: campaign._id, status: CAMPAIGN.CANCELLED })) {
        await Recipient.updateMany({ campaignId: campaign._id, status: RECIPIENT.QUEUED }, { $set: { status: RECIPIENT.SUPPRESSED, lastError: 'Campaign cancelled.' } });
        return false;
      }
      operations = []; return true;
    };
    try {
      for await (const passenger of cursor) {
        operations.push({ updateOne: { filter: { campaignId: campaign._id, email: passenger.email }, update: { $setOnInsert: {
          campaignId: campaign._id, email: passenger.email, passengerId: passenger._id, name: passenger.name, phone: passenger.phone,
          token: crypto.randomBytes(32).toString('hex'), status: RECIPIENT.QUEUED, nextAttemptAt: new Date(), attempts: 0,
        } }, upsert: true } });
        if (operations.length === 500 && !await flush()) return true;
      }
      if (!await flush()) return true;
    } finally { await cursor.close(); }
    const total = await Recipient.countDocuments({ campaignId: campaign._id });
    await Campaign.updateOne(owned, { $set: { total, preparedAt: new Date(), status: total ? CAMPAIGN.SENDING : CAMPAIGN.COMPLETED,
      completedAt: total ? null : new Date(), leaseToken: null, leaseUntil: null, lastError: '' } });
  } catch (error) {
    await Campaign.updateOne(owned, { $set: { status: CAMPAIGN.FAILED, leaseUntil: null, leaseToken: null, lastError: 'Could not prepare recipients. Retry this campaign; already prepared recipients are preserved.' } });
    throw error;
  }
  return true;
}
module.exports = { prepare };
