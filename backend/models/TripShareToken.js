const mongoose = require('mongoose');

const tripShareTokenSchema = new mongoose.Schema(
    {
        token: {
            type: String,
            required: true,
            unique: true,
            index: true,
        },
        journeyId: {
            type: String,
            required: true,
        },
        passengerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Passenger',
            required: true,
        },
        expiresAt: {
            type: Date,
            required: true,
            index: { expireAfterSeconds: 0 },
        },
    },
    { timestamps: true }
);

module.exports = mongoose.model('TripShareToken', tripShareTokenSchema);
