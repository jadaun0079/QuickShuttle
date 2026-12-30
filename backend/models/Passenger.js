const mongoose = require('mongoose');

const passengerSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, 'Name is required'],
            trim: true,
        },
        phone: {
            type: String,
            required: [true, 'Phone number is required'],
            unique: true,
            trim: true,
        },
        email: {
            type: String,
            trim: true,
            lowercase: true,
            default: '',
        },
        emailVerifiedAt: Date,
        gender: {
            type: String,
            trim: true,
            default: '',
        },
        city: {
            type: String,
            trim: true,
            default: '',
        },
        dateOfBirth: {
            type: String,
            trim: true,
            default: '',
        },
        profilePhoto: {
            type: String,
            default: null,
        },
        walletBalance: {
            type: Number,
            default: 0,
        },
        savedRoutes: {
            type: [String],
            default: [],
        },
        activeCoupons: {
            type: [mongoose.Schema.Types.Mixed],
            default: [],
        },
        isActive: {
            type: Boolean,
            default: true,
        },
        sessionVersion: {
            type: Number,
            default: 0,
            select: false,
        },
        // ─── Module 1: Auth — Phone + Password ───
        password: {
            type: String,
            minlength: 6,
            select: false,
            default: null,
        },
        // Short-lived proof that MSG91 approved a password-reset code.
        // No OTP or MSG91 verification payload is stored locally.
        passwordResetGrantDigest: {
            type: String,
            select: false,
        },
        passwordResetGrantExpires: {
            type: Date,
            select: false,
        },
        // ─── Module 4: FCM Push Notifications ───
        contactUpdateType: {
            type: String,
            enum: ['email', 'phone', null],
            default: null,
            select: false,
        },
        contactUpdateValue: {
            type: String,
            default: '',
            select: false,
        },
        // Deprecated for phone flows; retained only for email contact verification.
        contactUpdateOTP: {
            type: String,
            select: false,
        },
        contactUpdateOTPExpires: {
            type: Date,
            select: false,
        },
        fcmToken: {
            type: String,
            default: null,
            select: false,
        },
        expoPushToken: {
            type: String,
            default: null,
            select: false,
        },
        offerPushEnabled: {
            type: Boolean,
            default: false,
        },
        // ─── Module 12: SOS / Emergency Contact ───
        emergencyContact: {
            name:  { type: String, trim: true, default: '' },
            phone: { type: String, trim: true, default: '' },
        },
        // ─── Module 13: Referral System ───
        referralCode: {
            type: String,
            unique: true,
            sparse: true,
            uppercase: true,
            trim: true,
            default: null,
        },
        referredBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Passenger',
            default: null,
        },
        referralCount: {
            type: Number,
            default: 0,
        },
    },
    { timestamps: true }
);

// Auto-generate referral code on first save if not set
passengerSchema.pre('save', function () {
    if (!this.referralCode) {
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
        this.referralCode = 'QS' + Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    }
});

module.exports = mongoose.model('Passenger', passengerSchema);
