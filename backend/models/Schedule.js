const mongoose = require('mongoose');

const RECURRING_DAYS = [
    'All Days',
    'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun',
    'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday',
];

const commuteFaresSchema = new mongoose.Schema(
    {
        oneWay: { type: Number, default: null, min: 0 },
        returnTrip: { type: Number, default: null, min: 0 },
        monthly: { type: Number, default: null, min: 0 },
    },
    { _id: false },
);

const scheduleSchema = new mongoose.Schema(
    {
        timingVersion: { type: Number, default: 0 },
        routeId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Route',
            required: [true, 'Route is required'],
        },
        busId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Bus',
            required: [true, 'Bus is required'],
        },
        driverId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Driver',
            required: [true, 'Driver is required'],
        },
        departureDate: {
            type: Date,
            required: [true, 'Departure date is required'],
        },
        arrivalDate: {
            type: Date,
            required: [true, 'Arrival date is required'],
        },
        bookedSeats: {
            type: [String],
            default: [],
        },
        isEnabled: {
            type: Boolean,
            default: true,
            index: true,
        },
        status: {
            type: String,
            enum: [
                'ACTIVE',
                'INACTIVE',
                'SCHEDULED',
                'IN_TRANSIT',
                'HALTED_AT_STOP',
                'EMERGENCY',
                'COMPLETED',
                'CANCELLED',
            ],
            default: 'ACTIVE',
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
        isRecurring: {
            type: Boolean,
            default: false,
            index: true,
        },
        recurringDays: {
            type: [String],
            enum: RECURRING_DAYS,
            default: [],
        },
        ridePlanService: {
            enabled: { type: Boolean, default: false },
            cityId: { type: String, trim: true, maxlength: 100 },
            serviceCategory: { type: String, trim: true, maxlength: 100 },
            timezone: { type: String, default: 'Asia/Kolkata' },
            shiftKey: { type: String, trim: true, maxlength: 80 },
        },
        commutePlansEnabled: {
            type: Boolean,
            default: false,
            index: true,
        },
        commuteFares: {
            type: commuteFaresSchema,
            default: () => ({
                oneWay: null,
                returnTrip: null,
                monthly: null,
            }),
        },
        tripType: {
            type: String,
            enum: ['ONE_WAY', 'ROUND_TRIP'],
            default: 'ONE_WAY',
            index: true,
        },
        tripDirection: {
            type: String,
            enum: ['OUTBOUND', 'RETURN'],
            default: 'OUTBOUND',
            index: true,
        },
        pairedScheduleId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Schedule',
            default: null,
            index: true,
        },
        validFrom: {
            type: Date,
            default: Date.now,
            index: true,
        },
        validUntil: {
            type: Date,
            default: null,
            index: true,
        },
        current_location: {
            lat: { type: Number },
            lng: { type: Number },
        },
        current_speed: {
            type: Number,
            default: 0,
        },
        current_heading: {
            type: Number,
            default: 0,
        },
        last_location_updated_at: {
            type: Date,
        },
        last_location_accuracy: { type: Number, min: 0 },
        last_location_source: String,
        last_location_journey_id: { type: mongoose.Schema.Types.ObjectId, ref: 'JourneyInstance' },
        current_stop_index: {
            type: Number,
            default: 0,
        },
        actualStartTime: {
            type: Date,
        },
        actualEndTime: {
            type: Date,
        },
        crossedStops: [
            {
                stop_index: { type: Number },
                crossed_at: { type: Date, default: Date.now }
            }
        ],
        // ─── Phase 5: Admin Cancellation Control ───
        isCancellationAllowed: {
            type: Boolean,
            default: true,
        },
    },
    { timestamps: true }
);

module.exports = mongoose.model('Schedule', scheduleSchema);
