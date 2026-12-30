const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  entitlementId: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
  purchaseId: { type: mongoose.Schema.Types.ObjectId, required: true },
  operationId: { type: String, required: true, unique: true },
  paymentReferenceKey: { type: String, select: false },
  paymentReference: String, method: { type: String, enum: ['UPI', 'BANK_TRANSFER', 'CASH', 'NONE'], required: true },
  amountPaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
  planName: String, usedRides: Number, remainingRides: Number, cancelledTickets: Number,
  before: mongoose.Schema.Types.Mixed,
  refundId: mongoose.Schema.Types.ObjectId,
  recordedBy: { type: mongoose.Schema.Types.ObjectId, required: true }, recordedByName: String,
  note: { type: String, required: true, maxlength: 500 },
}, { timestamps: true });
schema.index({ paymentReferenceKey: 1 }, { unique: true, partialFilterExpression: { paymentReferenceKey: { $type: 'string' } } });
schema.index({ ownerId: 1, createdAt: -1, _id: -1 });
module.exports = mongoose.models.AdminPlanSettlement || mongoose.model('AdminPlanSettlement', schema);
