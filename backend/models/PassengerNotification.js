const mongoose = require('mongoose');

const passengerNotificationSchema = new mongoose.Schema(
    {
        passengerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Passenger',
            required: true,
            index: true,
        },
        type: {
            type: String,
            trim: true,
            default: 'general',
        },
        dedupeKey: { type: String, unique: true, sparse: true },
        title: {
            type: String,
            required: true,
            trim: true,
        },
        message: {
            type: String,
            required: true,
            trim: true,
        },
        data: {
            type: mongoose.Schema.Types.Mixed,
            default: {},
        },
        deeplink: {
            type: String,
            trim: true,
            default: '',
        },
        isRead: {
            type: Boolean,
            default: false,
        },
        readAt: {
            type: Date,
            default: null,
        },
        deletedAt: {
            type: Date,
            default: null,
            index: true,
        },
    },
    { timestamps: true },
);

passengerNotificationSchema.index({ passengerId: 1, isRead: 1, createdAt: -1 });
passengerNotificationSchema.index({ passengerId: 1, deletedAt: 1, createdAt: -1 });

module.exports = mongoose.model('PassengerNotification', passengerNotificationSchema);
