const mongoose = require('mongoose');
const { DUTY_ESCALATION_CHANNELS } = require('../constants/dutyEscalation');

const journeyInstanceSchema = new mongoose.Schema(
    {
        inventoryVersion: { type: Number, default: 0 },
        assignmentVersion: { type: Number, default: 1 },
        scheduleTimingVersion: { type: Number, default: 0 },
        shiftKey: { type: String, default: null, maxlength: 80 },
        scheduleId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Schedule',
            required: [true, 'Master schedule reference is required'],
            index: true,
        },
        routeId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Route',
            required: [true, 'Route is required'],
            index: true,
        },
        busId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Bus',
            required: [true, 'Bus is required'],
            index: true,
        },
        driverId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Driver',
            required: [true, 'Driver is required'],
            index: true,
        },
        date: {
            type: Date,
            required: [true, 'Journey date is required'],
            index: true,
        },
        serviceDateKey: {
            type: String,
            default: null,
        },
        recurrenceDateKey: {
            type: String,
            default: null,
        },
        plannedDepartureTime: {
            type: Date,
            required: [true, 'Planned departure time is required'],
        },
        plannedArrivalTime: {
            type: Date,
            required: [true, 'Planned arrival time is required'],
        },
        hasCustomScheduleTime: {
            type: Boolean,
            default: false,
        },
        assignmentOverrides: {
            type: [String],
            enum: ['routeId', 'busId', 'driverId'],
            default: [],
        },
        actualDepartureTime: {
            type: Date,
            default: null,
        },
        actualArrivalTime: {
            type: Date,
            default: null,
        },
        current_location: { lat: Number, lng: Number },
        last_location_updated_at: Date,
        last_location_accuracy: { type: Number, min: 0 },
        last_location_source: String,
        status: {
            type: String,
            enum: ['SCHEDULED', 'ONGOING', 'COMPLETED', 'CANCELLED'],
            default: 'SCHEDULED',
            index: true,
        },
        dutyStatus: {
            type: String,
            enum: [
                'PENDING',
                'ALERT_1', 'ALERT_2', 'ALERT_3',
                'ESCALATED',
                'ACCEPTED',
                'CANCELLED_BY_SYSTEM',
                'COMPLETED',
            ],
            default: 'PENDING',
            index: true,
        },
        lastAlertSentAt: {
            type: Date,
            default: null,
        },
        attemptCount: {
            type: Number,
            default: 0,
            min: 0,
        },
        escalationCallPlacedAt: {
            type: Date,
            default: null,
        },
        escalationCallAttemptCount: {
            type: Number,
            default: 0,
            min: 0,
        },
        escalationCallSid: {
            type: String,
            default: null,
        },
        escalationCallStatus: {
            type: String,
            default: null,
        },
        escalationCallErrorCode: {
            type: String,
            default: null,
        },
        escalationCallErrorMessage: {
            type: String,
            default: null,
        },
        escalationCallNextRetryAt: {
            type: Date,
            default: null,
        },
        escalationCallInFlightAt: {
            type: Date,
            default: null,
        },
        escalationChannel: {
            type: String,
            enum: [...DUTY_ESCALATION_CHANNELS, null],
            default: null,
        },
        tripEarnings: {
            type: Number,
            default: 0,
        },
    },
    { timestamps: true }
);

journeyInstanceSchema.index({ scheduleId: 1, date: 1 }, { unique: true });

module.exports = mongoose.model('JourneyInstance', journeyInstanceSchema);
