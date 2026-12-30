const mongoose = require('mongoose');

const geoPointSchema = new mongoose.Schema(
    {
        type: {
            type: String,
            enum: ['Point'],
            default: 'Point',
        },
        coordinates: {
            type: [Number],
            default: undefined,
        },
    },
    { _id: false }
);

/** Long Google Maps address / full geocoded string — used for routing & exact markers */
const stopSchema = new mongoose.Schema(
    {
        stopKey: {
            type: String,
            required: true,
            trim: true,
            default: () => new mongoose.Types.ObjectId().toString(),
        },
        stopName: { type: String, required: true, trim: true },
        stopGroupId: { type: String, trim: true, maxlength: 128, default: '' },
        /** Short UI / search label (required on create & update via admin API) */
        displayStopName: { type: String, required: true, trim: true },
        city: { type: String, required: true, trim: true },
        lat: { type: Number, required: true },
        lng: { type: Number, required: true },
        location: {
            type: geoPointSchema,
            default: undefined,
        },
        /** Distance from PREVIOUS stop → this stop (km). */
        distance_from_prev: { type: Number, default: 0 },
        /** Travel time from the PREVIOUS stop → this stop (mins). */
        time_from_prev_mins: { type: Number, default: 0 },
        /** Fare from PREVIOUS stop → this stop (INR). */
        price_from_prev: { type: Number, default: 0 },
        /** Cumulative fare from the route START → this stop (INR). */
        price_from_start: { type: Number, default: 0 },
    },
    { _id: false }
);

/** Source / destination: full address in `name`, short label in `displayStopName` */
const routeEndpointSchema = new mongoose.Schema(
    {
        stopKey: { type: String, default: '', trim: true },
        stopGroupId: { type: String, trim: true, maxlength: 128, default: '' },
        name: { type: String, required: true, trim: true },
        displayStopName: { type: String, required: true, trim: true },
        city: { type: String, required: true, trim: true },
        lat: { type: Number, required: true },
        lng: { type: Number, required: true },
        location: {
            type: geoPointSchema,
            default: undefined,
        },
    },
    { _id: false }
);

const commuteFarePairSchema = new mongoose.Schema(
    {
        fromStopKey: { type: String, required: true, trim: true },
        toStopKey: { type: String, required: true, trim: true },
        oneWay: { type: Number, default: null, min: 0 },
        returnTrip: { type: Number, default: null, min: 0 },
        monthly: { type: Number, default: null, min: 0 },
    },
    { _id: false }
);

const routeSchema = new mongoose.Schema(
    {
        routeName: {
            type: String,
            required: [true, 'Route name is required'],
            trim: true,
        },
        copyBaseName: { type: String, trim: true },
        copySequence: { type: Number, min: 2 },
        source: {
            type: routeEndpointSchema,
            required: true,
        },
        destination: {
            type: routeEndpointSchema,
            required: true,
        },
        baseFare: {
            type: Number,
            default: 0,
        },
        fareFromStart: {
            type: Boolean,
            default: false,
        },
        stops: {
            type: [stopSchema],
            default: [],
        },
        ridePlanEligible: { type: Boolean, default: false },
        ridePlanFareTax: {
            configured: { type: Boolean, default: false },
            inclusive: { type: Boolean, default: true },
            rateBps: { type: Number, min: 0, max: 10000 },
            code: { type: String, trim: true, maxlength: 60 },
        },
        ridePlanCityId: { type: String, trim: true, maxlength: 100 },
        ridePlanCategory: { type: String, trim: true, maxlength: 100 },
        commutePlansEnabled: {
            type: Boolean,
            default: false,
        },
        commuteFaresByPair: {
            type: [commuteFarePairSchema],
            default: [],
        },
        /** Total cumulative time from first stop to last stop (auto-computed by backend). */
        totalTime: {
            type: Number,
            default: 0,
        },
        polylineData: {
            type: String,
            default: '',
        },
        reverseRouteId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Route',
            default: null,
        },
        generatedFromRouteId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Route',
            default: null,
            index: true,
        },
        isSystemGeneratedReverse: {
            type: Boolean,
            default: false,
            index: true,
        },
        isActive: {
            type: Boolean,
            default: true,
        },
    },
    { timestamps: true }
);

const syncPointLocation = (point) => {
    if (!point) return;
    const lat = Number(point.lat);
    const lng = Number(point.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
        point.location = { type: 'Point', coordinates: [lng, lat] };
    }
};

routeSchema.pre('validate', function syncGeoLocations() {
    syncPointLocation(this.source);
    syncPointLocation(this.destination);
    (this.stops || []).forEach(syncPointLocation);
});

routeSchema.index({ 'source.location': '2dsphere' });
routeSchema.index({ 'destination.location': '2dsphere' });
routeSchema.index({ 'stops.location': '2dsphere' });
routeSchema.index({ copyBaseName: 1, copySequence: 1 }, {
    unique: true,
    partialFilterExpression: {
        copyBaseName: { $type: 'string' },
        copySequence: { $type: 'number' },
    },
});

module.exports = mongoose.model('Route', routeSchema);
