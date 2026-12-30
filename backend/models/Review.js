const mongoose = require('mongoose');

const reviewSchema = new mongoose.Schema(
    {
        bookingId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Booking',
            required: true,
            unique: true,
        },
        passengerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Passenger',
            required: true,
            index: true,
        },
        driverId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Driver',
            required: true,
            index: true,
        },
        scheduleId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Schedule',
            required: true,
        },
        busId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Bus',
            default: null,
            index: true,
        },
        journeyInstanceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'JourneyInstance',
            default: null,
        },
        rating: {
            type: Number,
            required: true,
            min: 1,
            max: 5,
        },
        comment: {
            type: String,
            trim: true,
            maxlength: 500,
            default: '',
        },
    },
    { timestamps: true }
);

module.exports = mongoose.model('Review', reviewSchema);
