const mongoose = require('mongoose');
const SETTLEMENT = require('../wallet/settlementConstants');

const walletTransactionSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Passenger',
            required: true,
            index: true,
        },
        amount: {
            type: Number,
            required: true,
        },
        type: {
            type: String,
            enum: ['CREDIT', 'DEBIT'],
            required: true,
        },
        reason: {
            type: String,
            enum: ['TOPUP', 'BOOKING', 'REFUND', 'REFERRAL_REWARD', 'ADMIN_CREDIT', SETTLEMENT.REASON],
            required: true,
        },
        referenceId: {
            type: String,
            default: null,
        },
        operationId: {
            type: String,
            default: null,
        },
        settlementReference: { type: String, select: false },
        settlement: {
            paymentReference: String,
            method: { type: String, enum: SETTLEMENT.METHODS },
            recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', select: false },
            recordedByName: { type: String, select: false },
            note: { type: String, select: false },
        },
        balanceBefore: {
            type: Number,
            required: true,
        },
        balanceAfter: {
            type: Number,
            required: true,
        },
        status: {
            type: String,
            enum: ['PENDING', 'SUCCESS', 'FAILED'],
            default: 'SUCCESS',
        },
        phonePeMerchantTransactionId: {
            type: String,
            default: null,
        },
        phonePeTransactionId: {
            type: String,
            default: null,
        },
    },
    { timestamps: true }
);

walletTransactionSchema.index(
    { operationId: 1 },
    { unique: true, partialFilterExpression: { operationId: { $type: 'string' } } },
);
walletTransactionSchema.index({ settlementReference: 1 }, {
    unique: true, partialFilterExpression: { settlementReference: { $type: 'string' } },
});
walletTransactionSchema.index({ reason: 1, userId: 1, createdAt: -1 });

module.exports = mongoose.model('WalletTransaction', walletTransactionSchema);
