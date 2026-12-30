const mongoose = require("mongoose");
const { REFUND_STATUS, REFUND_SOURCE, PAYMENT_METHOD } = require("../constants/paymentConstants");

const refundSchema = new mongoose.Schema(
  {
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: function requiredLegacyBooking() { return !this.targetType || this.targetType === 'LEGACY_BOOKING'; }, index: true },
    targetType: { type: String, enum: ['LEGACY_BOOKING', 'PRODUCT_PURCHASE', 'RIDE_ORDER', 'CANCELLATION_FEE', 'RESCHEDULE'], default: 'LEGACY_BOOKING', index: true },
    targetId: { type: mongoose.Schema.Types.ObjectId, index: true },
    transactionId: { type: mongoose.Schema.Types.ObjectId, ref: "Transaction", default: null, index: true },
    passengerId: { type: mongoose.Schema.Types.ObjectId, ref: "Passenger", required: true, index: true },
    operationKey: { type: String, required: true, unique: true, index: true },
    provider: { type: String, enum: Object.values(PAYMENT_METHOD), required: true },
    source: { type: String, enum: Object.values(REFUND_SOURCE), required: true },
    status: {
      type: String,
      enum: Object.values(REFUND_STATUS).filter((value) => value !== REFUND_STATUS.NONE),
      default: REFUND_STATUS.REQUESTED,
      index: true,
    },
    amount: { type: Number, required: true, min: 0.01 },
    currency: { type: String, default: "INR" },
    cancelledSeats: [{ type: String }],
    cancelledDirection: { type: String, enum: ['OUTBOUND', 'RETURN', null], default: null },
    reason: { type: String, required: true, trim: true },
    phonePeOriginalTransactionId: { type: String, default: null, index: true },
    phonePeRefundTransactionId: { type: String, default: null },
    phonePeRefundProviderTransactionId: { type: String, default: null },
    phonePeAttemptIds: [{ type: String }],
    phonePeStatus: { type: String, default: null },
    receipt: { type: String, required: true, index: true },
    attempts: { type: Number, default: 0 },
    lastAttemptAt: { type: Date, default: null },
    processingToken: { type: String, default: null },
    processingUntil: { type: Date, default: null },
    lastError: { type: String, default: null },
    processedAt: { type: Date, default: null },
    requestNotifiedAt: { type: Date, default: null },
    completionNotifiedAt: { type: Date, default: null },
    failureNotifiedAt: { type: Date, default: null },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

refundSchema.index({ status: 1, updatedAt: 1 });
refundSchema.index(
  { phonePeRefundTransactionId: 1 },
  { unique: true, partialFilterExpression: { phonePeRefundTransactionId: { $type: 'string' } } },
);

module.exports = mongoose.model("Refund", refundSchema);
