const mongoose = require('mongoose');

const transactionSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Passenger',
            required: true,
        },
        bookingId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Booking',
            required: function requiredLegacyBooking() { return !this.targetType || this.targetType === 'LEGACY_BOOKING'; },
        },
        targetType: { type: String, enum: ['LEGACY_BOOKING', 'PRODUCT_PURCHASE', 'RIDE_ORDER', 'CANCELLATION_FEE', 'RESCHEDULE'], default: 'LEGACY_BOOKING', index: true },
        targetId: { type: mongoose.Schema.Types.ObjectId, index: true },
        productPurchaseId: { type: mongoose.Schema.Types.ObjectId, ref: 'RidePlanPurchase', index: true },
        phonePeTransactionId: {
            type: String,
        },
        phonePeResponseCode: {
            type: String,
        },
        phonePeMerchantTransactionId: {
            type: String,
            required: true,
        },
        amount: {
            type: Number,
            required: true,
        },
        currency: {
            type: String,
            default: 'INR',
        },
        status: {
            type: String,
            enum: ['pending', 'success', 'failed', 'refunded', 'partial_refund'],
            default: 'pending',
        },
        method: {
            type: String,
        },
        refundId: {
            type: String,
        },
        refundAmount: {
            type: Number,
            default: 0,
        },
        errorDescription: {
            type: String,
        },
    },
    { timestamps: true }
);

transactionSchema.index(
    { phonePeMerchantTransactionId: 1 },
    {
        unique: true,
        partialFilterExpression: { phonePeMerchantTransactionId: { $type: 'string' } },
    },
);

module.exports = mongoose.model('Transaction', transactionSchema);
