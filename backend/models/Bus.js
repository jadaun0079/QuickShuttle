const mongoose = require('mongoose');

const normalizeBusNumber = (value) =>
    typeof value === 'string' ? value.replace(/\s+/g, '').toUpperCase() : value;

const seatLayoutSchema = new mongoose.Schema(
    {
        seatNumber: {
            type: String,
            required: true,
        },
        type: {
            type: String,
            enum: ['Seater', 'Sleeper', 'No-Seat'],
            default: 'Seater',
        },
        deck: {
            type: String,
            enum: ['Lower', 'Upper'],
            default: 'Lower',
        },
        priceMultiplier: {
            type: Number,
            default: 1,
        },
    },
    { _id: false }
);

const busSchema = new mongoose.Schema(
    {
        busName: {
            type: String,
            required: [true, 'Bus name is required'],
            trim: true,
        },
        busNumber: {
            type: String,
            required: [true, 'Bus number is required'],
            unique: true,
            uppercase: true,
            trim: true,
            set: normalizeBusNumber,
        },
        busType: {
            type: String,
            enum: [
                'AC Seater',
                'Non-AC Seater',
                'AC Sleeper',
                'Non-AC Sleeper',
                'AC Seater/Sleeper',
                'Non-AC Seater/Sleeper',
                'Volvo Multi-Axle',
            ],
            required: [true, 'Bus type is required'],
        },
        totalCapacity: {
            type: Number,
            required: [true, 'Total capacity is required'],
        },
        /**
         * Shuttle bus — no seat selection. Passengers book a ticket quantity and
         * sit/stand anywhere. Copied from the assigned seat-layout template.
         */
        isShuttle: {
            type: Boolean,
            default: false,
        },
        seatLayout: [seatLayoutSchema],
        /** Same shape as SeatLayoutTemplate.layoutBlueprint — copied when applying a template. */
        layoutBlueprint: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        amenities: {
            type: [String],
            default: [],
        },
        status: {
            type: String,
            enum: ['active', 'inactive', 'maintenance'],
            default: 'active',
            lowercase: true,
            trim: true,
        },
        isActive: {
            type: Boolean,
            default: true,
        },
        owner_id: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Admin',
        },
        /** When set, layout was copied from this template at save time. */
        seatLayoutTemplate: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'SeatLayoutTemplate',
            default: null,
        },
    },
    { timestamps: true }
);

busSchema.pre('validate', function syncStatusAndIsActive() {
    if (!this.status) {
        this.status = this.isActive ? 'active' : 'inactive';
    }

    if (this.isModified('status')) {
        this.status = String(this.status).toLowerCase();
        this.isActive = this.status === 'active';
    } else if (this.isModified('isActive')) {
        this.status = this.isActive ? 'active' : 'inactive';
    }

});

module.exports = mongoose.model('Bus', busSchema);
