const mongoose = require('mongoose');
const { CAMPAIGN, RECIPIENT, PROVIDERS } = require('./constants');
const { Schema } = mongoose;
const id = Schema.Types.ObjectId;
const model = (name, fields, indexes = []) => {
  const schema = new Schema(fields, { timestamps: true });
  indexes.forEach(([keys, options]) => schema.index(keys, options));
  return mongoose.models[name] || mongoose.model(name, schema);
};
const Sender = model('CampaignSender', {
  name: { type: String, required: true }, email: { type: String, required: true, lowercase: true }, replyTo: String,
  provider: { type: String, enum: PROVIDERS, required: true }, host: String, port: Number, username: String,
  secret: { type: String, select: false }, webhookSecret: { type: String, select: false },
  publicUrl: { type: String, required: true }, verifiedAt: Date, active: { type: Boolean, default: true },
  perMinute: { type: Number, default: 30 }, perDay: { type: Number, default: 500 },
  quotaDay: String, quotaUsed: { type: Number, default: 0 }, nextSendAt: Date, createdBy: id,
});
const Campaign = model('EmailCampaign', {
  name: { type: String, required: true }, subject: { type: String, required: true }, previewText: String,
  html: { type: String, required: true }, senderId: { type: id, ref: 'CampaignSender', required: true },
  audience: Schema.Types.Mixed, selectionMode: { type: String, enum: ['ALL', 'MANUAL'], default: 'ALL' }, selectedIds: [id], excludedIds: [id],
  status: { type: String, enum: Object.values(CAMPAIGN), default: CAMPAIGN.DRAFT },
  scheduledAt: Date, snapshotAt: Date, preparedAt: Date, completedAt: Date, total: { type: Number, default: 0 }, senderSnapshot: Schema.Types.Mixed,
  leaseToken: String, leaseUntil: Date, lastError: String, createdBy: id,
}, [[{ status: 1, scheduledAt: 1, leaseUntil: 1 }, {}], [{ createdAt: -1, _id: -1 }, {}]]);
const Recipient = model('CampaignRecipient', {
  campaignId: { type: id, ref: 'EmailCampaign', required: true }, passengerId: id,
  email: { type: String, required: true }, name: String, phone: String,
  token: { type: String, required: true }, status: { type: String, enum: Object.values(RECIPIENT), default: RECIPIENT.QUEUED },
  attempts: { type: Number, default: 0 }, firstAttemptAt: Date, nextAttemptAt: { type: Date, default: Date.now },
  leaseToken: String, leaseUntil: Date, providerId: String, lastError: String,
  sentAt: Date, deliveredAt: Date, openedAt: Date, clickedAt: Date, unsubscribedAt: Date, bouncedAt: Date,
  opens: { type: Number, default: 0 }, clicks: { type: Number, default: 0 },
}, [[{ campaignId: 1, email: 1 }, { unique: true }], [{ token: 1 }, { unique: true }],
  [{ campaignId: 1, status: 1, nextAttemptAt: 1, _id: 1 }, {}], [{ providerId: 1 }, { sparse: true }], [{ campaignId: 1, openedAt: 1 }, {}]]);
const Suppression = model('CampaignSuppression', {
  email: { type: String, required: true, unique: true }, reason: String, sourceId: id,
});
const SavedFilter = model('CampaignFilter', { name: { type: String, required: true }, audience: Schema.Types.Mixed, createdBy: id });
module.exports = { Sender, Campaign, Recipient, Suppression, SavedFilter };
