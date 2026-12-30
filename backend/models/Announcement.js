const mongoose = require('mongoose');

const announcementSchema = new mongoose.Schema(
    {
        tripId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Schedule',
            required: true,
            index: true,
        },
        driverId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Driver',
            required: true,
        },
        targetAudience: {
            type: String,
            enum: ['ALL_PASSENGERS', 'SPECIFIC_STOP'],
            required: true,
        },
        stopName: {
            type: String,
            trim: true,
            default: null,
        },
        stopIndex: {
            type: Number,
            default: null,
        },
        messageTemplate: {
            type: String,
            required: true,
            trim: true,
            maxlength: 500,
        },
        sentAt: {
            type: Date,
            default: Date.now,
        },
    },
    { timestamps: true }
);

announcementSchema.index({ tripId: 1, sentAt: -1 });

module.exports = mongoose.model('Announcement', announcementSchema);
