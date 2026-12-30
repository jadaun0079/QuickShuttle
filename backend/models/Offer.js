const mongoose = require('mongoose');

const offerSchema = new mongoose.Schema(
    {
        offerName: {
            type: String,
            required: [true, 'Offer name is required'],
            trim: true,
        },
        promoCode: {
            type: String,
            required: [true, 'Promo code is required'],
            unique: true,
            trim: true,
            uppercase: true,
        },
        discountType: {
            type: String,
            enum: ['PERCENTAGE', 'FLAT'],
            required: [true, 'Discount type is required'],
        },
        discountValue: {
            type: Number,
            required: [true, 'Discount value is required'],
            min: [0, 'Discount value cannot be negative'],
        },
        maxDiscountAmount: {
            type: Number,
            default: null,
            min: [0, 'Maximum discount amount cannot be negative'],
        },
        minJourneyValue: {
            type: Number,
            default: 0,
            min: [0, 'Minimum journey value cannot be negative'],
        },
        targetAudience: {
            type: String,
            enum: ['ALL', 'NEW_USERS', 'REGULAR_USERS', 'DORMANT_USERS', 'SPECIFIC'],
            default: 'ALL',
        },
        validRoutes: {
            type: [
                {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: 'Route',
                },
            ],
            default: [],
        },
        maxTotalUses: {
            type: Number,
            default: null,
        },
        currentTotalUses: {
            type: Number,
            default: 0,
        },
        applicableUsers: {
            type: [
                {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: 'Passenger',
                },
            ],
            default: [],
        },
        usageLimitPerUser: {
            type: Number,
            default: 1,
            min: [1, 'Usage limit per user must be at least 1'],
        },
        validFrom: {
            type: Date,
            required: [true, 'Valid from date is required'],
        },
        validTo: {
            type: Date,
            required: [true, 'Valid to date is required'],
        },
        isActive: {
            type: Boolean,
            default: true,
        },
    },
    { timestamps: true }
);

// Note: unique index on promoCode is already created by `unique: true`
// in the field definition above — no separate .index() call needed.

offerSchema.pre('validate', function normalizeOfferDoc() {
    if (typeof this.promoCode === 'string') {
        this.promoCode = this.promoCode.trim().toUpperCase();
    }

    if (this.targetAudience !== 'SPECIFIC') {
        this.applicableUsers = [];
    }
    if (!Array.isArray(this.validRoutes)) {
        this.validRoutes = [];
    }
});

offerSchema.path('validTo').validate(function validateDateRange(validTo) {
    if (!validTo || !this.validFrom) return true;
    return validTo >= this.validFrom;
}, 'Valid to date must be greater than or equal to valid from date.');

offerSchema.path('applicableUsers').validate(function validateAudience(users) {
    if (this.targetAudience !== 'SPECIFIC') return true;
    return Array.isArray(users) && users.length > 0;
}, 'At least one passenger must be selected for SPECIFIC audience offers.');

module.exports = mongoose.model('Offer', offerSchema);
