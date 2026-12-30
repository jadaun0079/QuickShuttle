const mongoose = require('mongoose');

const driverSchema = new mongoose.Schema(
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
        password: {
            type: String,
            required: [true, 'Password is required'],
            minlength: 6,
            select: false,
        },
        profilePhoto: {
            type: String,
            default: null,
        },
        isOnline: {
            type: Boolean,
            default: false,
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
        fcmToken: {
            type: String,
            default: '',
            select: false,
        },
        expoPushToken: {
            type: String,
            default: '',
            select: false,
        },
        driverDetails: {
            licenseNumber: { type: String },
            licenseExpiryDate: { type: Date },
            vehicleAssigned: {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'Bus',
            },
            isAvailable: { type: Boolean, default: false },
            currentLocation: {
                lat: { type: Number },
                lng: { type: Number },
            },
            emergencyContactName: { type: String },
            emergencyContactPhone: { type: String },
            addressLine1: { type: String },
            addressLine2: { type: String },
            city: { type: String },
            state: { type: String },
            pincode: { type: String },
            bloodGroup: { type: String },
            dateOfBirth: { type: Date },
            yearsOfExperience: { type: Number, default: 0 },
        },
        activeJourney: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Schedule',
            default: null,
        },
        totalEarnings: {
            type: Number,
            default: 0,
        },
        // Top-level location alias (mirrors driverDetails.currentLocation, for quick access)
        location: {
            lat: { type: Number },
            lng: { type: Number },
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
        // ─── Module 6: Driver & Trip Rating ───
        averageRating: {
            type: Number,
            default: 5.0,
            min: 1,
            max: 5,
        },
        totalRatings: {
            type: Number,
            default: 0,
            min: 0,
        },
    },
    { timestamps: true }
);

module.exports = mongoose.model('Driver', driverSchema);
