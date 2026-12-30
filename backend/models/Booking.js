const mongoose = require('mongoose');

const seatInfoSchema = new mongoose.Schema(
    {
        seatNumber: {
            type: String,
            required: true,
        },
        passengerName: {
            type: String,
            trim: true,
            default: '',
        },
        // Optional profile fields; the authenticated account remains the
        // source of truth for passenger identity.
        passengerAge: {
            type: Number,
            default: null,
        },
        passengerGender: {
            type: String,
            enum: ['Male', 'Female', 'Other'],
            default: undefined,
        },
        status: {
            type: String,
            enum: ['Pending', 'Confirmed', 'Cancelled', 'Boarded'],
            default: 'Pending',
        },
        pnr: {
            type: String,
            default: null,
        },
        qrCodeHash: {
            type: String,
            default: null,
        },
    },
    { _id: false }
);

const boardingLogSchema = new mongoose.Schema(
    {
        date: { type: String, required: true },
        journeyInstanceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'JourneyInstance',
            default: null,
        },
        scheduleId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Schedule',
            default: null,
        },
        direction: {
            type: String,
            enum: ['OUTBOUND', 'RETURN', 'UNKNOWN'],
            default: 'UNKNOWN',
        },
        seatNumber: { type: String, default: null },
        ticketPnr: { type: String, default: null },
        scannedAt: { type: Date, default: Date.now },
        scannedByDriverId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Driver',
            default: null,
        },
    },
    { _id: false },
);

const bookingSchema = new mongoose.Schema(
    {
        entitlementVersion: { type: Number, enum: [1, 2], default: 1 },
        sourceType: { type: String, default: 'LEGACY_BOOKING' },
        rideReservationId: { type: mongoose.Schema.Types.ObjectId, ref: 'RidePlanReservation', default: null },
        productPurchaseId: { type: mongoose.Schema.Types.ObjectId, ref: 'RidePlanPurchase', default: null },
        rideEntitlementId: { type: mongoose.Schema.Types.ObjectId, ref: 'RidePlanEntitlement', default: null },
        fundingType: { type: String, enum: ['CASH', 'ENTITLEMENT', 'FLEXI', 'COMPENSATION', null], default: null },
        productLabel: { type: String, default: '' },
        reservationState: { type: String, default: null },
        passengerPickupAt: { type: Date, default: null },
        passengerDropAt: { type: Date, default: null },
        serviceDateKey: { type: String, default: null },
        shiftKey: { type: String, default: null },
        legacyPolicyDesignation: { type: String, default: null },
        customerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Passenger',
            required: [true, 'Customer is required'],
        },
        contactDetails: {
            type: new mongoose.Schema({
                email: { type: String, trim: true, maxlength: 254, default: '' },
                phone: { type: String, trim: true, maxlength: 10, default: '' },
            }, { _id: false }),
            default: undefined,
        },
        scheduleId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Schedule',
            required: [true, 'Schedule is required'],
        },
        journeyInstanceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'JourneyInstance',
            default: null,
            index: true,
        },
        returnScheduleId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Schedule',
            default: null,
            index: true,
        },
        returnJourneyInstanceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'JourneyInstance',
            default: null,
            index: true,
        },
        pairedBookingId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Booking',
            default: null,
        },
        planType: {
            type: String,
            enum: ['ONE_WAY', 'RETURN', 'MONTHLY'],
            default: 'ONE_WAY',
            index: true,
        },
        validFrom: { type: Date, default: null },
        validUntil: { type: Date, default: null },
        commuteDirection: {
            type: String,
            enum: ['OUTBOUND', 'RETURN', 'BOTH', null],
            default: null,
        },
        cancelledDirections: {
            type: [String],
            enum: ['OUTBOUND', 'RETURN'],
            default: [],
        },
        fareSnapshot: {
            planAmount: Number,
            outboundOneWayAmount: Number,
            returnOneWayAmount: Number,
        },
        earningDriverId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Driver',
            default: null,
            index: true,
        },
        earningRecognizedAt: { type: Date, default: null, index: true },
        runningDaysSnapshot: {
            type: [String],
            default: [],
        },
        returnRunningDaysSnapshot: {
            type: [String],
            default: [],
        },
        boardingLogs: {
            type: [boardingLogSchema],
            default: [],
        },
        pnrNumber: {
            type: String,
            unique: true,
            required: true,
        },
        /**
         * Shuttle booking — no assigned seats. Each entry in seatNumbers is a
         * ticket (with a synthetic seatNumber token) rather than a real seat.
         */
        isShuttle: {
            type: Boolean,
            default: false,
        },
        seatNumbers: [seatInfoSchema],
        qrCodeHash: {
            type: String,
        },
        boardingStop: {
            name: { type: String, required: true },
            lat: { type: Number, required: true },
            lng: { type: Number, required: true },
        },
        dropStop: {
            name: { type: String, required: true },
            lat: { type: Number, required: true },
            lng: { type: Number, required: true },
        },
        driverDetailsShared: {
            type: Boolean,
            default: false,
        },
        boardingStatus: {
            type: String,
            enum: ['Pending', 'Boarded', 'No-Show'],
            default: 'Pending',
        },
        ticketStatus: {
            type: String,
            enum: ['Active', 'Expired'],
            default: 'Active',
        },
        scannedAt: {
            type: Date,
            default: null,
        },
        totalAmount: {
            type: Number,
            required: [true, 'Total amount is required'],
        },
        amountPaid: {
            type: Number,
            default: 0,
            min: [0, 'Paid amount cannot be negative'],
        },
        appliedOfferId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Offer',
            default: null,
        },
        appliedPromoCode: {
            type: String,
            trim: true,
            uppercase: true,
        },
        discountAmount: {
            type: Number,
            default: 0,
            min: [0, 'Discount amount cannot be negative'],
        },
        paymentStatus: {
            type: String,
            enum: ['Pending', 'Completed', 'Failed', 'Refunded'],
            default: 'Pending',
        },
        refundStatus: {
            type: String,
            enum: ['NONE', 'REQUESTED', 'PENDING', 'PROCESSED', 'FAILED'],
            default: 'NONE',
            index: true,
        },
        refundAmount: {
            type: Number,
            default: 0,
            min: [0, 'Refund amount cannot be negative'],
        },
        bookingStatus: {
            type: String,
            enum: ['Pending', 'Confirmed', 'Cancelled', 'Boarded'],
            default: 'Pending',
        },
        phonePeMerchantTransactionId: {
            type: String,
        },
        phonePeTransactionId: {
            type: String,
        },
        phonePePaymentUrl: {
            type: String,
            default: null,
        },
        // ─── Module 5: Wallet System ───
        paymentMethod: {
            type: String,
            enum: ['PHONEPE', 'WALLET'],
            default: 'PHONEPE',
        },
        // ─── Phase 2: Seat Locking (expires pending bookings after TTL) ───
        lockedUntil: {
            type: Date,
            default: null,
        },
        notificationFlags: {
            pickupApproaching1kmSentAt: {
                type: Date,
                default: null,
            },
            pickupArrivedSentAt: {
                type: Date,
                default: null,
            },
        },
        tripCancellationLegs: [{
            _id: false,
            direction: { type: String, enum: ['OUTBOUND', 'RETURN'], required: true },
            scheduleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Schedule' },
            journeyInstanceId: { type: mongoose.Schema.Types.ObjectId, ref: 'JourneyInstance', default: null },
            cancelledAt: Date,
            refundDueAt: Date,
            pending: { type: Boolean, default: true },
            reason: String,
            lastError: String,
        }],
        // Trip cancelled by operator — refund deferred 24h so admin can reschedule.
        tripCancelledAt: {
            type: Date,
            default: null,
            index: true,
        },
        tripCancelRefundDueAt: {
            type: Date,
            default: null,
            index: true,
        },
        tripCancelRefundPending: {
            type: Boolean,
            default: false,
            index: true,
        },
        tripCancellationReason: {
            type: String,
            default: '',
            trim: true,
        },
    },
    { timestamps: true }
);

bookingSchema.pre('save', function clearPaidBookingLock() {
    if (
        this.paymentStatus === 'Completed' ||
        ['Confirmed', 'Boarded'].includes(String(this.bookingStatus || ''))
    ) {
        this.lockedUntil = null;
    }
});
bookingSchema.index({ rideReservationId: 1 }, { unique: true,
    partialFilterExpression: { rideReservationId: { $type: 'objectId' } } });
bookingSchema.index({ entitlementVersion: 1, bookingStatus: 1 });

function clearPaidBookingLockOnUpdate() {
    const update = this.getUpdate() || {};
    const direct = update.$set ? { ...update, ...update.$set } : update;
    const becomesPaid = direct.paymentStatus === 'Completed';
    const becomesConfirmed = ['Confirmed', 'Boarded'].includes(
        String(direct.bookingStatus || ''),
    );

    if (becomesPaid || becomesConfirmed) {
        update.$set = { ...(update.$set || {}), lockedUntil: null };
        delete update.lockedUntil;
        this.setUpdate(update);
    }
}

bookingSchema.pre('findOneAndUpdate', clearPaidBookingLockOnUpdate);
bookingSchema.pre('updateOne', clearPaidBookingLockOnUpdate);
bookingSchema.pre('updateMany', clearPaidBookingLockOnUpdate);

bookingSchema.index({ customerId: 1, bookingStatus: 1, createdAt: -1 });
bookingSchema.index({ scheduleId: 1, customerId: 1, bookingStatus: 1 });
bookingSchema.index({ returnScheduleId: 1, returnJourneyInstanceId: 1, bookingStatus: 1 });

module.exports = mongoose.model('Booking', bookingSchema);
