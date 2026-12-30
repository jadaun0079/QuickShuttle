const { ENABLED_SCHEDULE_FILTER, isScheduleEnabled } = require('../utils/scheduleVisibility');
const { activePassengerRouteIds } = require('../utils/activePassengerRoutes');
const { searchPoint, matchesSearchPoint } = require('../utils/stopSearchPoint');
const { getCrossedStopIndexSet, getPassengerJourneyProgress } = require('../utils/passengerJourneyProgress');
const { normalizeBookingContact } = require("../utils/bookingContact");
const mongoose = require('mongoose');
const { getPassengerJourneyLocation } = require('../utils/journeyLocation');
const { attachPassengerJourneySummaries } = require('../utils/passengerJourneySummary');
const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const Booking = require('../models/Booking');
const Transaction = require('../models/Transaction');
const Route = require('../models/Route');
const Bus = require('../models/Bus');
const SeatLayoutTemplate = require('../models/SeatLayoutTemplate');
const Offer = require('../models/Offer');
const Passenger = require('../models/Passenger');
const WalletTransaction = require('../models/WalletTransaction');
const { generatePNR, generateQRHash, formatTicketNotification } = require('../utils/ticketHelpers');
const { generateInstancesForSchedule } = require('../utils/generateInstancesForSchedule');
const { completeBookingAfterGatewayPayment } = require('../utils/completeBookingPayment');
const { haversineKm } = require('../utils/geoUtils');
const { createPassengerNotification, NOTIFICATION_TYPES } = require('../utils/passengerNotificationHelper');
const {
    createPhonePeTransactionId,
    getPhonePeTransactionStatus,
    initiatePhonePePayment,
    initiatePhonePeSdkPayment,
} = require('../utils/phonePeClient');
const { runMongoTransaction } = require('../utils/mongoTransaction');
const { assertLegacyInventory } = require('../utils/ridePlanBridge');
const { capabilities: ridePlanCapabilities } = require('../ridePlans/config');
const {
    PASSENGER_REFUND_POLICY_MESSAGE,
    isPassengerRefundEligible,
} = require('../constants/refundPolicy');
const { resolveBookingScheduledStart } = require('../utils/refundEligibility');
const {
    presentPassengerRoute,
    resolvePassengerDisplayBaseFare,
} = require('../utils/presentPassengerRoute');
const {
    getPaymentHoldMinutes,
    PAYMENT_METHOD,
    PHONEPE_CHECKOUT_MODE,
    REFUND_SOURCE,
    REFUND_STATUS,
} = require('../constants/paymentConstants');
const { isWalletFeatureEnabled } = require('../constants/featureFlags');
const {
    notifyRefundOutcome,
    notifyRefundStarted,
    requestBookingRefund,
} = require('../utils/refundService');
const {
    isTripUnavailableForPayment,
    resolveBookingTripAvailability,
} = require('../utils/bookingTripAvailability');
const { refundCapturedPaymentForCancelledTrip } = require('../utils/tripCancellationRefunds');
const { verifyPhonePePaymentMatchesBooking } = require('../utils/paymentVerification');
const { processReferralReward } = require('../utils/referralRewardService');
const {
    isPassengerTicketIssued,
    presentPassengerBooking,
} = require('../utils/passengerBookingPresenter');
const {
    sendBookingConfirmation,
    sendCancellationAlert,
} = require('../utils/emailService');
const {
    COMMUTE_DIRECTIONS,
    COMMUTE_PLAN_TYPES,
    getRollingMonthValidity,
    getCommuteOdAmount,
    getIndiaDayRange,
    normalizePlanType,
    normalizeRunningDays,
} = require('../constants/commutePlans');
const {
    buildJourneyEntitlementClauses,
    buildJourneyEntitlementScope,
    buildMonthlyScheduleEntitlementClauses,
} = require('../utils/bookingEntitlementScope');
const { withRouteCumulativeFares } = require('../utils/routeFare');
const { TRIP_DIRECTIONS, TRIP_TYPES } = require('../constants/scheduleTrip');
const { startOfServiceDay, endOfServiceDay } = require('../utils/serviceDate');
const { findPassengerTrackingBooking } = require('../utils/passengerTrackingAccess');
const { resolvePairedJourney } = require('../utils/pairedJourney');
const { bookingJourneyDirection, canUseBookingJourney } = require('../utils/bookingJourneyEligibility');

const passengerJourneyPopulation = (path) => ({
    path,
    select: 'plannedDepartureTime plannedArrivalTime date status actualDepartureTime routeId busId driverId',
    populate: [
        { path: 'routeId', select: 'routeName source destination stops totalTime' },
        { path: 'busId', select: 'busName busNumber busType totalCapacity amenities isShuttle' },
        { path: 'driverId', select: 'name phone' },
    ],
});

/** Map client stop payloads (displayStopName, stopName, etc.) to Booking schema { name, lat, lng }. */
function normalizeStopForSchema(stop) {
    if (!stop || typeof stop !== 'object') {
        return { name: '', lat: 0, lng: 0 };
    }
    const name = String(
        stop.displayStopName ?? stop.stopName ?? stop.name ?? stop.label ?? '',
    ).trim();
    const latRaw = stop.lat ?? stop.latitude ?? stop.location?.coordinates?.[1];
    const lngRaw = stop.lng ?? stop.longitude ?? stop.lon ?? stop.location?.coordinates?.[0];
    const lat = Number(latRaw);
    const lng = Number(lngRaw);
    return {
        name: name || String(stop._id || '').trim(),
        lat: Number.isFinite(lat) ? lat : 0,
        lng: Number.isFinite(lng) ? lng : 0,
    };
}

const normalizeStopNameForBooking = (value) =>
    String(value?.displayStopName || value?.stopName || value?.name || value || '')
        .trim()
        .toLowerCase();

const sameBookingStop = (a, b) => {
    const aName = normalizeStopNameForBooking(a);
    const bName = normalizeStopNameForBooking(b);
    if (aName && bName && aName === bName) return true;

    const aLat = Number(a?.lat);
    const aLng = Number(a?.lng);
    const bLat = Number(b?.lat);
    const bLng = Number(b?.lng);
    return (
        Number.isFinite(aLat) &&
        Number.isFinite(aLng) &&
        Number.isFinite(bLat) &&
        Number.isFinite(bLng) &&
        Math.abs(aLat - bLat) < 0.00001 &&
        Math.abs(aLng - bLng) < 0.00001
    );
};

const resolveBookingRouteStopIndex = (stop, route = {}) => {
    const routeStops = Array.isArray(route?.stops) ? route.stops : [];
    const idx = routeStops.findIndex((routeStop) => sameBookingStop(routeStop, stop));
    if (idx >= 0) return idx;
    if (sameBookingStop(route?.source, stop)) return 0;
    if (sameBookingStop(route?.destination, stop)) return Math.max(routeStops.length - 1, 0);
    return -1;
};

const pointName = (point) =>
    String(point?.displayStopName || point?.stopName || point?.name || point || '').trim();

const normalizePNR = (value) => String(value || '').trim().toUpperCase();

const buildBookingNotificationData = (booking, scheduleDoc = null, extra = {}) => {
    const schedule = scheduleDoc || {};
    const route = schedule.routeId || {};
    const bus = schedule.busId || {};
    const seats = Array.isArray(booking?.seatNumbers)
        ? booking.seatNumbers.map((seat) => seat?.seatNumber || seat).filter(Boolean)
        : [];
    const ticketIssued = isPassengerTicketIssued(booking);

    return {
        bookingId: String(booking?._id || ''),
        scheduleId: String(booking?.scheduleId?._id || booking?.scheduleId || schedule?._id || ''),
        pnr: booking?.pnrNumber || '',
        pnrNumber: booking?.pnrNumber || '',
        routeName: route?.routeName || '',
        source: pointName(route?.source),
        destination: pointName(route?.destination),
        boardingStop: pointName(booking?.boardingStop),
        dropStop: pointName(booking?.dropStop),
        departureDate: schedule?.departureDate || '',
        busNumber: bus?.busNumber || '',
        busName: bus?.busName || '',
        seats,
        seatNumbers: seats.join(', '),
        totalAmount: booking?.totalAmount ?? '',
        amount: booking?.totalAmount ?? '',
        bookedAt: booking?.createdAt || '',
        bookingStatus: booking?.bookingStatus || '',
        paymentStatus: booking?.paymentStatus || '',
        planType: booking?.planType || COMMUTE_PLAN_TYPES.ONE_WAY,
        validFrom: booking?.validFrom || null,
        validUntil: booking?.validUntil || null,
        commuteDirection: booking?.commuteDirection || null,
        runningDaysSnapshot: booking?.runningDaysSnapshot || [],
        ticketRoute: '/ticket',
        ...extra,
        ticketIssued,
        qrCodeHash: ticketIssued ? booking?.qrCodeHash || null : null,
    };
};

const buildBookingNotificationMessage = (booking, scheduleDoc = null, fallback = '') => {
    const data = buildBookingNotificationData(booking, scheduleDoc);
    const trip = data.routeName || [data.source, data.destination].filter(Boolean).join(' to ') || 'your trip';
    const when = data.departureDate ? new Date(data.departureDate).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
    }) : '';
    const parts = [
        trip,
        when,
        data.seatNumbers ? `Seats ${data.seatNumbers}` : '',
        data.totalAmount !== '' ? `Rs ${data.totalAmount}` : '',
        data.pnr ? `PNR ${data.pnr}` : '',
    ].filter(Boolean);
    return parts.length ? parts.join(' | ') : fallback;
};

const normalizePromoCode = (value) => String(value || '').trim().toUpperCase();

const calculateDiscountForOffer = (offer, bookingAmount) => {
    let discountAmount = 0;

    if (offer.discountType === 'PERCENTAGE') {
        discountAmount = (bookingAmount * Number(offer.discountValue || 0)) / 100;
        if (Number.isFinite(offer.maxDiscountAmount) && offer.maxDiscountAmount > 0) {
            discountAmount = Math.min(discountAmount, offer.maxDiscountAmount);
        }
    } else {
        discountAmount = Number(offer.discountValue || 0);
    }

    discountAmount = Math.max(0, Math.min(discountAmount, bookingAmount));
    const finalAmount = Math.max(0, bookingAmount - discountAmount);

    return {
        discountAmount: Number(discountAmount.toFixed(2)),
        finalAmount: Number(finalAmount.toFixed(2)),
    };
};

const checkBehavioralSegmentationForBooking = async (targetAudience, userId) => {
    if (targetAudience === 'NEW_USERS') {
        const count = await Booking.countDocuments({
            customerId: userId,
            bookingStatus: { $in: ['Confirmed', 'Boarded'] },
        });
        if (count > 0) return 'This offer is only for new users.';
        return null;
    }
    if (targetAudience === 'REGULAR_USERS') {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        const recentCount = await Booking.countDocuments({
            customerId: userId,
            bookingStatus: { $in: ['Confirmed', 'Boarded'] },
            createdAt: { $gte: thirtyDaysAgo },
        });
        if (recentCount < 2) return 'This offer is only for regular users.';
        return null;
    }
    if (targetAudience === 'DORMANT_USERS') {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        const [totalCount, recentCount] = await Promise.all([
            Booking.countDocuments({ customerId: userId, bookingStatus: { $in: ['Confirmed', 'Boarded'] } }),
            Booking.countDocuments({ customerId: userId, bookingStatus: { $in: ['Confirmed', 'Boarded'] }, createdAt: { $gte: thirtyDaysAgo } }),
        ]);
        if (totalCount === 0) return 'This offer is only for returning users.';
        if (recentCount > 0) return 'This offer is for users who haven\'t booked recently.';
        return null;
    }
    return null;
};

const validateOfferForBooking = async ({ promoCode, userId, bookingAmount, routeId }) => {
    const code = normalizePromoCode(promoCode);
    if (!code) return null;

    const offer = await Offer.findOne({ promoCode: code });
    if (!offer) {
        return { error: 'Invalid promo code.' };
    }

    if (!offer.isActive) {
        return { error: 'This offer is currently inactive.' };
    }

    const now = new Date();
    if (offer.validFrom && now < offer.validFrom) {
        return { error: 'This offer is not active yet.' };
    }

    if (offer.validTo && now > offer.validTo) {
        return { error: 'This offer has expired.' };
    }

    // ── Global cap check ──
    if (offer.maxTotalUses != null && offer.currentTotalUses >= offer.maxTotalUses) {
        return { error: 'Offer fully claimed.' };
    }

    // ── Route check ──
    if (Array.isArray(offer.validRoutes) && offer.validRoutes.length > 0) {
        const normalizedRouteId = String(routeId || '').trim();
        if (!normalizedRouteId) {
            return { error: 'Route information is required to apply this offer.' };
        }
        const isRouteValid = offer.validRoutes.some((rid) => String(rid) === normalizedRouteId);
        if (!isRouteValid) {
            return { error: 'Offer not applicable on this route.' };
        }
    }

    // ── Behavioral segmentation check ──
    if (['NEW_USERS', 'REGULAR_USERS', 'DORMANT_USERS'].includes(offer.targetAudience)) {
        const segError = await checkBehavioralSegmentationForBooking(offer.targetAudience, userId);
        if (segError) return { error: segError };
    }

    if (offer.targetAudience === 'SPECIFIC') {
        const isAllowedUser = offer.applicableUsers.some((id) => String(id) === String(userId));
        if (!isAllowedUser) {
            return { error: 'This promo code is not applicable for this passenger.' };
        }
    }

    if (bookingAmount < Number(offer.minJourneyValue || 0)) {
        return {
            error: `Minimum journey value of ₹${offer.minJourneyValue} is required for this offer.`,
        };
    }

    if (Number(offer.usageLimitPerUser) > 0) {
        const usageCount = await Booking.countDocuments({
            customerId: userId,
            appliedPromoCode: offer.promoCode,
            bookingStatus: { $in: ['Confirmed', 'Boarded'] },
        });

        if (usageCount >= Number(offer.usageLimitPerUser)) {
            return { error: 'Promo code usage limit reached for this passenger.' };
        }
    }

    const { discountAmount, finalAmount } = calculateDiscountForOffer(offer, bookingAmount);
    return { offer, discountAmount, finalAmount };
};

const normalizeSearchText = (value) => String(value || '').trim().toLowerCase();

/**
 * Express already decodes `%20` / `+` in query strings; this guards edge cases where the client
 * sends a partially-encoded city label or literal `+` in the value string.
 * Mirrors QuickShuttle web `sanitizeQueryParamValue`.
 */
const normalizeCityQueryParam = (value) => {
    if (value == null) return '';
    let s = String(value).trim().replace(/\+/g, ' ');
    if (!s) return '';
    for (let i = 0; i < 3; i += 1) {
        if (!/%[0-9A-Fa-f]{2}/.test(s)) break;
        try {
            const next = decodeURIComponent(s);
            if (next === s) break;
            s = next;
        } catch {
            break;
        }
    }
    return s.trim();
};

const LOCATION_SYNONYMS = [
    ['gurgaon', 'gurugram'],
    ['bangalore', 'bengaluru'],
    ['bombay', 'mumbai'],
    ['calcutta', 'kolkata'],
    // Common UI vs DB city strings (both directions normalized to "delhi")
    ['new delhi', 'delhi'],
];

const normalizeLocationText = (value) => {
    let normalized = normalizeSearchText(value);
    for (const [legacy, modern] of LOCATION_SYNONYMS) {
        const legacyRegex = new RegExp(`\\b${legacy}\\b`, 'g');
        normalized = normalized.replace(legacyRegex, modern);
    }
    return normalized;
};

const getSearchLabels = (point) => {
    if (!point) return [];
    return [point.displayStopName, point.name, point.stopName, point.city]
        .map((item) => String(item || '').trim())
        .filter(Boolean);
};

/** Avoid tiny substring noise (e.g. "in" matching inside longer names). */
const MIN_LOOSE_SUBSTRING_LEN = 3;

/**
 * Match passenger-style city typing: label contains query OR (when both long enough)
 * query contains label — fixes "New Delhi" vs "Delhi", "Gurugram" vs longer stop text.
 */
const labelMatchesLocationQuery = (labelRaw, queryNorm) => {
    if (!queryNorm) return true;
    const labelNorm = normalizeLocationText(labelRaw);
    if (!labelNorm) return false;
    if (labelNorm.includes(queryNorm)) return true;
    if (
        queryNorm.length >= MIN_LOOSE_SUBSTRING_LEN &&
        labelNorm.length >= MIN_LOOSE_SUBSTRING_LEN &&
        queryNorm.includes(labelNorm)
    ) {
        return true;
    }
    return false;
};

const pointMatchesText = (point, query) => {
    const normalizedQuery = normalizeLocationText(query);
    if (!normalizedQuery) return true;
    const labels = getSearchLabels(point);
    if (labels.some((label) => labelMatchesLocationQuery(label, normalizedQuery))) return true;
    const blob = normalizeLocationText(labels.join(' '));
    return labelMatchesLocationQuery(blob, normalizedQuery);
};

const getRoutePointIdentityLabels = (point) => [
    point?.displayStopName,
    point?.stopName,
    point?.name,
    point?.label,
]
    .map(normalizeLocationText)
    .filter(Boolean);

/** Mongoose subdocs do not spread/copy fields; fare + stop matching need plain objects. */
const toPlainRoute = (route) => {
    if (!route || typeof route !== 'object') return route;
    if (typeof route.toObject === 'function') return route.toObject();
    return route;
};

const getOrderedRoutePoints = (route) => {
    const plainRoute = toPlainRoute(route);
    const sameRoutePoint = (a, b) => {
        if (!a || !b) return false;
        const aLabels = getRoutePointIdentityLabels(a);
        const bLabels = getRoutePointIdentityLabels(b);
        if (aLabels.some((label) => bLabels.includes(label))) return true;

        const aLat = Number(a.lat);
        const aLng = Number(a.lng);
        const bLat = Number(b.lat);
        const bLng = Number(b.lng);
        return (
            Number.isFinite(aLat) &&
            Number.isFinite(aLng) &&
            Number.isFinite(bLat) &&
            Number.isFinite(bLng) &&
            Math.abs(aLat - bLat) < 0.00001 &&
            Math.abs(aLng - bLng) < 0.00001
        );
    };

    const stops = Array.isArray(plainRoute?.stops) ? plainRoute.stops : [];
    const isFullChain =
        stops.length >= 2 &&
        sameRoutePoint(stops[0], plainRoute?.source) &&
        sameRoutePoint(stops[stops.length - 1], plainRoute?.destination);
    const baseFare = Math.max(0, Number(plainRoute?.baseFare) || 0);
    const stopFareSum = stops.reduce((acc, stop) => acc + Math.max(0, Number(stop?.price_from_prev) || 0), 0);
    const destinationFareFromPrev = isFullChain ? 0 : Math.max(0, baseFare - stopFareSum);
    const points = isFullChain
        ? stops
        : [
            plainRoute?.source ? { ...plainRoute.source, price_from_prev: 0 } : null,
            ...stops,
            plainRoute?.destination
                ? { ...plainRoute.destination, price_from_prev: destinationFareFromPrev }
                : null,
        ].filter(Boolean);

    return withRouteCumulativeFares(points, plainRoute?.fareFromStart === true).map((point, index) => {
        const priceFromPrev = index === 0 ? 0 : Math.max(0, Number(point?.price_from_prev) || 0);
        return {
            ...point,
            __index: index,
            __priceFromPrev: priceFromPrev,
        };
    });
};

const routePointMatchesStop = (routePoint, selectedStop) => {
    if (!routePoint || !selectedStop) return false;
    const routeLabels = getRoutePointIdentityLabels(routePoint);
    const selectedLabels = getRoutePointIdentityLabels(selectedStop);
    if (routeLabels.some((label) => selectedLabels.includes(label))) return true;

    const routeLat = Number(routePoint.lat);
    const routeLng = Number(routePoint.lng);
    const selectedLat = Number(selectedStop.lat ?? selectedStop.latitude ?? selectedStop.location?.coordinates?.[1]);
    const selectedLng = Number(selectedStop.lng ?? selectedStop.longitude ?? selectedStop.lon ?? selectedStop.location?.coordinates?.[0]);
    return (
        Number.isFinite(routeLat) &&
        Number.isFinite(routeLng) &&
        Number.isFinite(selectedLat) &&
        Number.isFinite(selectedLng) &&
        Math.abs(routeLat - selectedLat) < 0.00001 &&
        Math.abs(routeLng - selectedLng) < 0.00001
    );
};

const calculateRouteSegmentAmount = ({ route, boardingStop, dropStop, seatCount }) => {
    const points = getOrderedRoutePoints(route);
    const boardingIndex = points.findIndex((point) => routePointMatchesStop(point, boardingStop));
    const dropIndex = points.findIndex(
        (point, index) => index > boardingIndex && routePointMatchesStop(point, dropStop),
    );

    if (boardingIndex < 0 || dropIndex <= boardingIndex) {
        return {
            error: 'Selected boarding and drop points must match this route in travel order.',
        };
    }

    const seats = Math.max(1, Number(seatCount) || 1);
    const farePerSeat =
        Number(points[dropIndex]?.__cumulativeFare || 0) -
        Number(points[boardingIndex]?.__cumulativeFare || 0);

    if (route?.fareFromStart === true && Number.isFinite(farePerSeat)) {
        const normalizedFare = Math.max(0, farePerSeat);
        return { amount: normalizedFare * seats, farePerSeat: normalizedFare };
    }

    if (Number.isFinite(farePerSeat) && farePerSeat > 0) {
        return { amount: farePerSeat * seats, farePerSeat };
    }

    const routeBaseFare = Number(route?.baseFare || 0);
    const totalSegments = points.length - 1;
    const travelledSegments = dropIndex - boardingIndex;
    if (
        Number.isFinite(routeBaseFare) &&
        routeBaseFare > 0 &&
        totalSegments > 0 &&
        travelledSegments > 0
    ) {
        return {
            amount: Math.round((routeBaseFare * travelledSegments) / totalSegments) * seats,
            farePerSeat: Math.round((routeBaseFare * travelledSegments) / totalSegments),
        };
    }

    return { amount: 0, farePerSeat: 0 };
};

const routeMatchesPickupDrop = (route, pickup, drop, pickupPoint = null, dropPoint = null) => {
    const normalizedPickup = normalizeLocationText(pickup);
    const normalizedDrop = normalizeLocationText(drop);
    if (!normalizedPickup && !normalizedDrop && !pickupPoint && !dropPoint) return true;

    const points = getOrderedRoutePoints(route);
    const pickupPoints = pickupPoint ? points.filter((point) => matchesSearchPoint(point, pickupPoint))
        : normalizedPickup ? points.filter((point) => pointMatchesText(point, normalizedPickup)) : points;
    const dropPoints = dropPoint ? points.filter((point) => matchesSearchPoint(point, dropPoint))
        : normalizedDrop ? points.filter((point) => pointMatchesText(point, normalizedDrop)) : points;

    if ((normalizedPickup || pickupPoint) && (normalizedDrop || dropPoint)) {
        return pickupPoints.some((pickupPoint) =>
            dropPoints.some((dropPoint) => pickupPoint.__index < dropPoint.__index)
        );
    }

    return normalizedPickup || pickupPoint ? pickupPoints.length > 0 : dropPoints.length > 0;
};

const getJourneyRoute = (journey) => journey?.routeId || journey?.scheduleId?.routeId || {};
const getJourneyBus = (journey) => journey?.busId || {};

const resolveJourneyScheduleId = (journey) => {
    const sid = journey?.scheduleId?._id || journey?.scheduleId;
    if (sid) return String(sid);
    if (journey?._id && !journey?.scheduleId) return String(journey._id);
    return null;
};

const resolveJourneyInstanceId = (journey) => {
    if (journey?.scheduleId?.isRecurring && journey?._id) return String(journey._id);
    return null;
};

const buildBookingTripScope = ({ scheduleId, journeyInstanceId = null, entitlementDate = null }) =>
    buildJourneyEntitlementScope({ scheduleId, journeyInstanceId, entitlementDate });

const resolveReturnJourney = async ({ schedule, journeyInstance }) => {
    const pairedScheduleId = schedule?.pairedScheduleId?._id || schedule?.pairedScheduleId;
    const reverseRouteId = schedule?.routeId?.reverseRouteId;
    const outboundDeparture =
        journeyInstance?.plannedDepartureTime || schedule?.departureDate;
    const dayRange = getIndiaDayRange(outboundDeparture);
    if (!outboundDeparture) return null;

    if (pairedScheduleId) {
        let paired = await resolvePairedJourney(schedule, journeyInstance);
        if (paired && !paired._id) {
            const pairedSchedule = await Schedule.findById(paired.masterScheduleId).lean();
            if (pairedSchedule?.isRecurring && String(pairedSchedule.status).toUpperCase() === 'ACTIVE') {
                await generateInstancesForSchedule(pairedSchedule, {
                    windowDays: 1,
                    referenceDate: paired.departureDate,
                });
                paired = await resolvePairedJourney(schedule, journeyInstance);
            }
        }
        if (!paired?._id) return null;

        const linkedInstance = await JourneyInstance.findById(paired._id)
            .populate('scheduleId', 'status isRecurring recurringDays tripType tripDirection pairedScheduleId')
            .populate('routeId', 'routeName source destination stops baseFare totalTime isActive fareFromStart commutePlansEnabled commuteFaresByPair')
            .populate('busId', 'busName busNumber busType totalCapacity amenities isShuttle')
            .populate('driverId', 'name phone isOnline');
        const instanceStatus = String(linkedInstance?.status || '').toUpperCase();
        const scheduleStatus = String(linkedInstance?.scheduleId?.status || '').toUpperCase();
        if (!linkedInstance?.scheduleId || ['COMPLETED', 'CANCELLED'].includes(instanceStatus) || scheduleStatus === 'CANCELLED') return null;
        return linkedInstance;
    }

    if (!reverseRouteId || !dayRange) return null;

    const returnInstance = await JourneyInstance.findOne({
        routeId: reverseRouteId,
        status: { $nin: ['COMPLETED', 'CANCELLED'] },
        date: { $gte: dayRange.start, $lte: dayRange.end },
        plannedDepartureTime: { $gt: new Date(outboundDeparture) },
    })
        .sort({ plannedDepartureTime: 1 })
        .populate('scheduleId', 'status isRecurring recurringDays tripType tripDirection pairedScheduleId')
        .populate('routeId', 'routeName source destination stops baseFare totalTime isActive fareFromStart commutePlansEnabled commuteFaresByPair')
        .populate('busId', 'busName busNumber busType totalCapacity amenities isShuttle')
        .populate('driverId', 'name phone isOnline');

    if (!returnInstance?.scheduleId) return null;
    if (String(returnInstance.scheduleId.status || '').toUpperCase() === 'CANCELLED') return null;
    return returnInstance;
};

/** Live seat occupancy from bookings (same basis as layout / seat-map). */
const getLiveBookedSeatCountMap = async (journeys = []) => {
    const tripScopes = (journeys || [])
        .map((journey) => ({
            scheduleId: resolveJourneyScheduleId(journey),
            journeyInstanceId: resolveJourneyInstanceId(journey),
            entitlementDate:
                journey?.plannedDepartureTime || journey?.date || journey?.departureDate || null,
        }))
        .filter((scope) => scope.scheduleId && mongoose.Types.ObjectId.isValid(scope.scheduleId));

    const keys = [
        ...new Set(
            tripScopes.map((scope) =>
                scope.journeyInstanceId
                    ? `ji:${scope.journeyInstanceId}`
                    : `sch:${scope.scheduleId}`,
            ),
        ),
    ];
    const countMap = new Map(keys.map((key) => [key, 0]));
    if (!tripScopes.length) return countMap;

    const entitlementClauses = tripScopes.flatMap((scope) =>
        buildJourneyEntitlementClauses(scope),
    );
    const bookings = await Booking.find({
        $or: entitlementClauses,
        $and: [{
            $or: [{ paymentStatus: 'Completed', bookingStatus: { $in: ['Confirmed', 'Boarded'] } },
            { paymentStatus: 'Pending', bookingStatus: 'Pending', lockedUntil: { $gt: new Date() } }]
        }],
    })
        .select('scheduleId journeyInstanceId returnScheduleId returnJourneyInstanceId planType validFrom validUntil seatNumbers paymentStatus bookingStatus commuteDirection cancelledDirections runningDaysSnapshot returnRunningDaysSnapshot')
        .lean();

    const seatSets = new Map();
    bookings.forEach((booking) => {
        tripScopes.forEach((scope) => {
            if (!canUseBookingJourney(booking.paymentStatus === 'Pending'
                ? { ...booking, paymentStatus: 'Completed', bookingStatus: 'Confirmed' } : booking,
                scope.scheduleId, scope.entitlementDate)) return;
            if (booking.planType !== COMMUTE_PLAN_TYPES.MONTHLY && scope.journeyInstanceId) {
                const reference = bookingJourneyDirection(booking, scope.scheduleId) === COMMUTE_DIRECTIONS.RETURN
                    ? booking.returnJourneyInstanceId : booking.journeyInstanceId;
                if (String(reference || '') !== scope.journeyInstanceId) return;
            }

            const key = scope.journeyInstanceId
                ? `ji:${scope.journeyInstanceId}`
                : `sch:${scope.scheduleId}`;
            if (!seatSets.has(key)) seatSets.set(key, new Set());
            (Array.isArray(booking.seatNumbers) ? booking.seatNumbers : []).forEach((seat) => {
                if (String(seat?.status || '').toLowerCase() === 'cancelled') return;
                const seatNo = String(seat?.seatNumber || '').trim();
                if (seatNo) seatSets.get(key).add(seatNo);
            });
        });
    });

    seatSets.forEach((seatSet, key) => {
        countMap.set(key, seatSet.size);
    });
    return countMap;
};

const enrichJourneysWithSeatAvailability = async (journeys = []) => {
    const bookedMap = await getLiveBookedSeatCountMap(journeys);

    return Promise.all(journeys.map(async (journey) => {
        const plain = typeof journey?.toObject === 'function' ? journey.toObject() : { ...journey };
        const scheduleId = resolveJourneyScheduleId(plain);
        const journeyInstanceId = resolveJourneyInstanceId(plain);
        const bus = getJourneyBus(plain);
        const totalCapacity = Math.max(0, Number(bus?.totalCapacity || plain?.totalCapacity || 0));
        const bookedKey = journeyInstanceId ? `ji:${journeyInstanceId}` : `sch:${scheduleId}`;
        const bookedCount = bookedMap.get(bookedKey) || 0;
        const availableCount = Math.max(totalCapacity - bookedCount, 0);
        const masterSchedule = plain?.scheduleId && typeof plain.scheduleId === 'object'
            ? plain.scheduleId
            : plain;
        const route = presentPassengerRoute(getJourneyRoute(plain));
        const commutePlansEnabled =
            route?.commutePlansEnabled === true && masterSchedule?.isRecurring === true;
        const isRoundTrip =
            masterSchedule?.tripType === TRIP_TYPES.ROUND_TRIP &&
            (ridePlanCapabilities().independentReturn || masterSchedule?.tripDirection !== TRIP_DIRECTIONS.RETURN) &&
            Boolean(masterSchedule?.pairedScheduleId);
        const returnJourney = isRoundTrip
            ? await resolveReturnJourney({
                schedule: masterSchedule,
                journeyInstance: plain?.scheduleId && typeof plain.scheduleId === 'object'
                    ? plain
                    : null,
            })
            : null;
        const returnPlain = returnJourney
            ? (typeof returnJourney.toObject === 'function' ? returnJourney.toObject() : returnJourney)
            : null;
        const presentedRouteId =
            plain?.routeId && typeof plain.routeId === 'object'
                ? { ...route }
                : plain.routeId;
        return {
            ...plain,
            ...getPassengerJourneyProgress(masterSchedule, journeyInstanceId ? plain : null),
            routeId: presentedRouteId,
            baseFare: route?.baseFare,
            fare: route?.baseFare,
            isShuttle: Boolean(bus?.isShuttle),
            isRecurring: masterSchedule?.isRecurring === true,
            recurringDays: masterSchedule?.recurringDays || [],
            tripType: isRoundTrip ? TRIP_TYPES.ROUND_TRIP : TRIP_TYPES.ONE_WAY,
            tripDirection: masterSchedule?.tripDirection || TRIP_DIRECTIONS.OUTBOUND,
            capabilities: { independentReturnBooking: ridePlanCapabilities().independentReturn },
            supportsReturnTrip: Boolean(returnPlain),
            monthlyDirection: returnPlain ? COMMUTE_DIRECTIONS.BOTH : COMMUTE_DIRECTIONS.OUTBOUND,
            ridePlanEligible: Boolean(masterSchedule?.ridePlanService?.enabled === true && route?.ridePlanEligible === true),
            returnJourney: returnPlain
                ? {
                    ...returnPlain,
                    routeId: presentPassengerRoute(returnPlain.routeId),
                }
                : null,
            commutePlansEnabled,
            commuteFaresByPair: commutePlansEnabled ? route?.commuteFaresByPair || [] : [],
            bookedCount,
            availableCount,
        };
    }));
};

const getJourneyDeparture = (journey) => journey?.plannedDepartureTime || journey?.date || journey?.departureDate;
const getJourneyFare = (journey) => {
    const route = getJourneyRoute(journey);
    const fare = resolvePassengerDisplayBaseFare(route);
    return Number.isFinite(fare) ? fare : 0;
};

const sortJourneys = (journeys, sortBy) => {
    const normalizedSort = normalizeSearchText(sortBy);
    const items = [...journeys];
    items.sort((a, b) => {
        if (normalizedSort === 'low_fare' || normalizedSort === 'fare_asc' || normalizedSort === 'lowfarefirst') {
            const fareDiff = getJourneyFare(a) - getJourneyFare(b);
            if (fareDiff !== 0) return fareDiff;
        }
        return new Date(getJourneyDeparture(a)) - new Date(getJourneyDeparture(b));
    });
    return items;
};

const getLocalDayRange = (value) => {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
    const end = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
    return { start, end };
};

const resolveLayoutJourneyInstance = async (schedule, query = {}) => {
    if (!schedule?.isRecurring) return null;

    const instanceId = String(query.journeyInstanceId || query.instanceId || '').trim();
    if (instanceId && mongoose.Types.ObjectId.isValid(instanceId)) {
        const requested = await JourneyInstance.findOne({
            _id: instanceId,
            scheduleId: schedule._id,
        }).lean();
        if (requested) return requested;
    }

    const requestedDate =
        query.tripDate ||
        query.plannedDepartureTime ||
        query.date ||
        null;
    const dayRange = getLocalDayRange(requestedDate);
    if (dayRange) {
        const requestedDayInstance = await JourneyInstance.findOne({
            scheduleId: schedule._id,
            date: { $gte: dayRange.start, $lte: dayRange.end },
            status: { $ne: 'CANCELLED' },
        })
            .sort({ plannedDepartureTime: 1 })
            .lean();
        if (requestedDayInstance) return requestedDayInstance;
    }

    const now = new Date();
    return JourneyInstance.findOne({
        scheduleId: schedule._id,
        status: { $nin: ['COMPLETED', 'CANCELLED'] },
        $or: [
            { plannedDepartureTime: { $gte: now } },
            { status: 'ONGOING' },
        ],
    })
        .sort({ plannedDepartureTime: 1 })
        .lean();
};

// ═══════════════════════════════════════════════
//  PUBLIC ROUTES
// ═══════════════════════════════════════════════

// ─── GET /api/app/search?from_lat=X&from_lng=Y&to_lat=Z&to_lng=W&date=A&radius_km=0.3 ───
const searchBuses = async (req, res) => {
    try {
        const { from_lat, from_lng, to_lat, to_lng, date, source, dest, radius_km } = req.query;
        const sourceQ = normalizeCityQueryParam(source);
        const destQ = normalizeCityQueryParam(dest);

        if (!date) {
            return res.status(400).json({ success: false, message: 'Date is required.' });
        }

        // Module 9: Configurable stop-match radius (default 0.3 km)
        const STOP_MATCH_RADIUS_KM = Number(radius_km) || Number(process.env.STOP_MATCH_RADIUS_KM) || 0.3;

        let matchingRouteIds = [];

        // If lat/lng provided, do advanced search
        if (from_lat && from_lng && to_lat && to_lng) {
            const allRoutes = await Route.find({ isActive: true });

            matchingRouteIds = allRoutes.filter(route => {
                const points = [
                    { ...route.source, type: 'start', index: -1 },
                    ...route.stops.map((s, i) => ({ ...s, type: 'stop', index: i })),
                    { ...route.destination, type: 'end', index: 999 }
                ];

                const findPoint = (lat, lng) => points.find(p =>
                    haversineKm(p.lat, p.lng, parseFloat(lat), parseFloat(lng)) <= STOP_MATCH_RADIUS_KM
                );

                const startPoint = findPoint(from_lat, from_lng);
                const endPoint = findPoint(to_lat, to_lng);

                return startPoint && endPoint && startPoint.index < endPoint.index;
            }).map(r => r._id);
        } else if (sourceQ || destQ) {
            const routes = await Route.find({ isActive: true })
                .select('source destination stops isActive');

            matchingRouteIds = routes
                .filter((route) => routeMatchesPickupDrop(route, sourceQ, destQ))
                .map((route) => route._id);
        }

        if (matchingRouteIds.length === 0) {
            return res.status(200).json({ success: true, count: 0, data: [], message: 'No matching routes.' });
        }

        const startOfDay = new Date(date);
        startOfDay.setHours(0, 0, 0, 0);
        const endOfDay = new Date(date);
        endOfDay.setHours(23, 59, 59, 999);

        const schedules = await Schedule.find({
            ...ENABLED_SCHEDULE_FILTER,
            routeId: { $in: matchingRouteIds },
            departureDate: { $gte: startOfDay, $lte: endOfDay },
            status: { $in: ['SCHEDULED', 'IN_TRANSIT', 'HALTED_AT_STOP'] }
        })
            .populate('routeId')
            .populate('busId')
            .populate('driverId', 'name phone isOnline');
        const searchResults = schedules.map((schedule) => {
            const plain = schedule.toObject();
            return {
                ...plain,
                isShuttle: Boolean(plain.busId?.isShuttle),
                ridePlanEligible: Boolean(plain.ridePlanService?.enabled === true && plain.routeId?.ridePlanEligible === true),
            };
        });

        res.status(200).json({
            success: true,
            count: searchResults.length,
            data: searchResults,
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to search buses.',
            error: error.message,
        });
    }
};

// ─── GET /api/app/scheduled-trips?date=YYYY-MM-DD&page=1&limit=15 ───
// date param (optional): filter trips for that specific date only.
// No date: show all non-completed, deduplicated by routeId (soonest per route).
// Priority: JourneyInstance → fallback to Schedule if JI is empty.
const getScheduledTrips = async (req, res) => {
    try {
        const { date, page, limit, source, dest, busNumber, sortBy, upcomingDays } = req.query;
        const allTimings = String(req.query.allTimings) === 'true';
        const upcomingWindow = /^\d+$/.test(String(upcomingDays || '')) ? Math.min(Number(upcomingDays), 30) : 0;
        const sourceQ = normalizeCityQueryParam(source);
        const destQ = normalizeCityQueryParam(dest);
        let pickupPoint, dropPoint;
        try { pickupPoint = searchPoint(req.query, 'source'); dropPoint = searchPoint(req.query, 'dest'); }
        catch (error) { return res.status(400).json({ success: false, message: error.message }); }

        const parsedLimit = Number.parseInt(limit, 10);
        const safeLimit = Number.isFinite(parsedLimit)
            ? Math.min(Math.max(parsedLimit, 1), 200)
            : 100;
        const parsedPage = Number.parseInt(page, 10);
        const safePage = Number.isFinite(parsedPage)
            ? Math.min(Math.max(parsedPage, 1), 100)
            : 1;
        const pageOffset = (safePage - 1) * safeLimit;
        const hasAdvancedFilters = Boolean(
            pickupPoint || dropPoint ||
            normalizeSearchText(sourceQ) ||
            normalizeSearchText(destQ) ||
            normalizeSearchText(busNumber) ||
            normalizeSearchText(sortBy)
        );
        const candidateLimit = Math.min(
            Math.max(
                (pageOffset + safeLimit) * (hasAdvancedFilters ? 20 : 5),
                pageOffset + safeLimit + 1,
            ),
            5000,
        );

        const now = new Date();
        const todayMidnight = startOfServiceDay(now);
        const tomorrowMidnight = new Date(todayMidnight.getTime() + 86400000);

        // Build optional date range filter
        let dateFilter = {};
        let filterDayStart = null;
        let filterDayEnd = null;
        if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
            filterDayStart = startOfServiceDay(`${date}T00:00:00Z`);
            filterDayEnd = new Date(endOfServiceDay(`${date}T00:00:00Z`).getTime() + Math.max(0, upcomingWindow - 1) * 86400000);
            dateFilter = { $gte: filterDayStart, $lte: filterDayEnd };
        }

        // ── Step 0: Ensure recurring instances exist for the requested search window ──
        if (!filterDayStart || filterDayStart >= todayMidnight) {
            try {
                const recurringQuery = {
                    ...ENABLED_SCHEDULE_FILTER,
                    isRecurring: true,
                    status: 'ACTIVE',
                };
                if (filterDayStart) {
                    recurringQuery.validFrom = { $lte: filterDayEnd };
                    recurringQuery.$or = [
                        { validUntil: null },
                        { validUntil: { $exists: false } },
                        { validUntil: { $gte: filterDayStart } },
                    ];
                }

                const recurringMasters = await Schedule.find(recurringQuery)
                    .select('_id routeId busId driverId departureDate arrivalDate recurringDays validFrom validUntil status');
                if (recurringMasters.length) {
                    await Promise.all(
                        recurringMasters.map((s) =>
                            generateInstancesForSchedule(s, {
                                windowDays: filterDayStart ? Math.max(1, upcomingWindow) : 7,
                                referenceDate: filterDayStart || now,
                            }).catch(() => null),
                        ),
                    );
                }
            } catch (_) { /* backfill is best-effort */ }
        }

        // ── Step 1: JourneyInstance — only today+future OR currently ONGOING ──
        const enabledScheduleIds = await Schedule.find({
            ...ENABLED_SCHEDULE_FILTER,
            ...(allTimings ? { status: { $nin: ['INACTIVE', 'CANCELLED', 'COMPLETED'] } } : {}),
            ...(!ridePlanCapabilities().independentReturn ? { tripDirection: { $ne: TRIP_DIRECTIONS.RETURN } } : {}),
        }).distinct('_id');
        const jiQuery = { scheduleId: { $in: enabledScheduleIds }, status: { $nin: ['COMPLETED', 'CANCELLED'] } };
        if (filterDayStart) {
            jiQuery.plannedDepartureTime = dateFilter;
        } else {
            // Exclude stale past-SCHEDULED instances; keep ONGOING (still running)
            jiQuery.$or = [
                { plannedDepartureTime: { $gte: todayMidnight } },
                { status: 'ONGOING' },
            ];
        }

        let journeys = await JourneyInstance.find(jiQuery)
            .sort({ plannedDepartureTime: 1 })
            .limit(candidateLimit)
            .populate('routeId', 'routeName source destination stops baseFare totalTime isActive fareFromStart commutePlansEnabled commuteFaresByPair ridePlanEligible')
            .populate('busId', 'busName busNumber busType totalCapacity amenities isShuttle')
            .populate('driverId', 'name phone isOnline')
            .populate({
                path: 'scheduleId',
                select: 'routeId baseFare bookedSeats isRecurring recurringDays tripType tripDirection pairedScheduleId isEnabled status crossedStops current_stop_index ridePlanService',
                populate: { path: 'routeId', select: 'routeName source destination stops baseFare totalTime isActive fareFromStart commutePlansEnabled commuteFaresByPair ridePlanEligible' },
            });

        // Defensive: drop orphaned instances whose parent schedule was hard-deleted (scheduleId null after populate)
        journeys = journeys.filter(j => {
            const sid = j.scheduleId;
            // If the instance has a scheduleId ObjectId stored but populate returned null → orphaned
            if (sid === null || sid === undefined) return false;
            return isScheduleEnabled(sid) && (ridePlanCapabilities().independentReturn || sid.tripDirection !== TRIP_DIRECTIONS.RETURN);
        });

        let dataSource = 'journey_instance';

        const getScheduleFallbackJourneys = async () => {
            const schQuery = {
                ...ENABLED_SCHEDULE_FILTER,
                ...(allTimings ? { status: { $nin: ['INACTIVE', 'CANCELLED', 'COMPLETED'] } } : {}),
                isRecurring: { $ne: true },
                dutyStatus: { $nin: ['COMPLETED', 'CANCELLED_BY_SYSTEM'] },
                ...(!ridePlanCapabilities().independentReturn ? { tripDirection: { $ne: TRIP_DIRECTIONS.RETURN } } : {}),
            };
            if (filterDayStart) {
                schQuery.departureDate = { $gte: filterDayStart, $lte: filterDayEnd };
            } else {
                // Only future/today one-off schedules; recurring ones are handled via JourneyInstance backfill
                schQuery.$or = [
                    { departureDate: { $gte: todayMidnight } },
                    { dutyStatus: 'ACCEPTED' }, // ONGOING one-offs that started before midnight
                ];
            }

            const schedules = await Schedule.find(schQuery)
                .sort({ departureDate: 1 })
                .limit(candidateLimit)
                .populate('routeId', 'routeName source destination stops baseFare totalTime isActive fareFromStart commutePlansEnabled commuteFaresByPair ridePlanEligible')
                .populate('busId', 'busName busNumber busType totalCapacity amenities isShuttle')
                .populate('driverId', 'name phone isOnline');

            return schedules.map((schedule) => {
                const plain = typeof schedule.toObject === 'function' ? schedule.toObject() : schedule;
                return {
                    ...plain,
                    ...getPassengerJourneyProgress(plain),
                    date: plain.departureDate,
                    plannedDepartureTime: plain.departureDate,
                    plannedArrivalTime: plain.arrivalDate,
                    status: plain.dutyStatus === 'ACCEPTED' ? 'ONGOING' : 'SCHEDULED',
                };
            });
        };

        const applyAdvancedJourneyFilters = (items) => {
            const normalizedBusNumber = normalizeSearchText(busNumber);
            return items.filter((journey) => {
                const route = getJourneyRoute(journey);
                const bus = getJourneyBus(journey);

                if (route?.isActive === false) return false;
                if (!routeMatchesPickupDrop(route, sourceQ, destQ, pickupPoint, dropPoint)) return false;
                if (normalizedBusNumber) {
                    const searchValue = String(bus?.busNumber || '').trim().toLowerCase();
                    if (!searchValue.includes(normalizedBusNumber)) return false;
                }
                return true;
            });
        };

        // ── Step 2: Fallback to Schedule if JourneyInstance is empty ──
        if (journeys.length === 0) {
            dataSource = 'schedule';
            journeys = await getScheduleFallbackJourneys();
        } else if (upcomingWindow > 1 || allTimings) {
            const known = new Set(journeys.map((journey) => `${String(journey.scheduleId?._id || journey.scheduleId)}:${new Date(journey.plannedDepartureTime).getTime()}`));
            const knownSchedules = new Set(journeys.map((journey) => String(journey.scheduleId?._id || journey.scheduleId)));
            const fallback = await getScheduleFallbackJourneys();
            journeys.push(...fallback.filter((journey) => allTimings
                ? !knownSchedules.has(String(journey._id))
                : !known.has(`${String(journey._id)}:${new Date(journey.plannedDepartureTime).getTime()}`)));
        }

        if (hasAdvancedFilters) {
            journeys = applyAdvancedJourneyFilters(journeys);

            if (journeys.length === 0 && dataSource === 'journey_instance') {
                const scheduleJourneys = await getScheduleFallbackJourneys();
                journeys = applyAdvancedJourneyFilters(scheduleJourneys);
                if (journeys.length > 0) {
                    dataSource = 'schedule';
                }
            }
        }

        // ── Deduplicate by routeId — keep soonest trip per route ──
        // Skip dedup when a specific date is requested (show all trips for that day)
        if (!filterDayStart && !hasAdvancedFilters && !allTimings) {
            const routeMap = new Map();
            for (const j of journeys) {
                const rid = String(
                    j.routeId?._id || j.routeId || j.scheduleId?.routeId?._id || j._id
                );
                const dt = new Date(j.plannedDepartureTime || j.date || j.departureDate).getTime();
                const existing = routeMap.get(rid);
                if (!existing) {
                    routeMap.set(rid, j);
                } else {
                    const existDt = new Date(
                        existing.plannedDepartureTime || existing.date || existing.departureDate
                    ).getTime();
                    // Prefer today/upcoming over past; among equals keep soonest
                    if (dt >= todayMidnight.getTime() && existDt < todayMidnight.getTime()) {
                        routeMap.set(rid, j);
                    } else if (dt < existDt && existDt < todayMidnight.getTime()) {
                        routeMap.set(rid, j);
                    } else if (dt >= todayMidnight.getTime() && dt < existDt) {
                        routeMap.set(rid, j);
                    }
                }
            }
            journeys = [...routeMap.values()];
        }

        journeys = sortJourneys(journeys, upcomingWindow > 1 ? undefined : sortBy);

        const total = journeys.length;
        const pageEnd = pageOffset + safeLimit;
        const hasMore = total > pageEnd;
        const pageJourneys = journeys.slice(pageOffset, pageEnd);

        journeys = await enrichJourneysWithSeatAvailability(pageJourneys);

        // ── Split today vs upcoming (LOCAL midnight) ──
        const getDepTime = j => new Date(j.plannedDepartureTime || j.date || j.departureDate);

        const todayTrips = journeys.filter(j => {
            const d = getDepTime(j);
            return d >= todayMidnight && d < tomorrowMidnight;
        });
        const upcomingTrips = journeys.filter(j => getDepTime(j) >= tomorrowMidnight);
        // Only include ONGOING trips that started before today (e.g. overnight route)
        const liveOvernight = journeys.filter(j => {
            const d = getDepTime(j);
            return d < todayMidnight && j.status === 'ONGOING';
        });

        res.status(200).json({
            success: true,
            count: journeys.length,
            data: {
                source: dataSource,
                todayTrips: [...liveOvernight, ...todayTrips],
                upcomingTrips,
                trips: [...liveOvernight, ...todayTrips, ...upcomingTrips],
                pagination: {
                    page: safePage,
                    limit: safeLimit,
                    total,
                    hasMore,
                },
            },
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to fetch scheduled trips.',
            error: error.message,
        });
    }
};

// ─── GET /api/app/layout/:id ───
const getBusLayoutAndAvailability = async (req, res) => {
    try {
        res.set({
            'Cache-Control': 'no-store, no-cache, must-revalidate, private',
            Pragma: 'no-cache',
            Expires: '0',
        });
        let schedule = await Schedule.findById(req.params.id)
            .populate('busId')
            .populate('routeId', 'routeName source destination baseFare totalTime stops fareFromStart commutePlansEnabled commuteFaresByPair ridePlanEligible');

        if (!schedule && mongoose.Types.ObjectId.isValid(req.params.id)) {
            const instance = await JourneyInstance.findById(req.params.id);
            if (instance?.scheduleId) {
                req.query.journeyInstanceId = String(instance._id);
                schedule = await Schedule.findById(instance.scheduleId)
                    .populate('busId')
                    .populate('routeId', 'routeName source destination baseFare totalTime stops fareFromStart commutePlansEnabled commuteFaresByPair ridePlanEligible');
            }
        }

        if (!isScheduleEnabled(schedule)) {
            return res.status(404).json({ success: false, message: 'Schedule not found.' });
        }
        if (schedule.tripDirection === TRIP_DIRECTIONS.RETURN && !ridePlanCapabilities().independentReturn) {
            return res.status(400).json({
                success: false,
                message: 'Open the linked outbound service to book this return journey.',
            });
        }

        const journeyInstance = await resolveLayoutJourneyInstance(schedule, req.query);
        if (schedule.isRecurring && !journeyInstance) {
            return res.status(404).json({
                success: false,
                message: 'No active recurring trip exists for the selected date.',
            });
        }
        if (journeyInstance?.routeId && String(journeyInstance.routeId) !== String(schedule.routeId?._id)) {
            const assignedRoute = await Route.findById(journeyInstance.routeId);
            if (assignedRoute) schedule.routeId = assignedRoute;
        }
        const layoutDeparture = journeyInstance?.plannedDepartureTime || schedule.departureDate;
        const layoutArrival = journeyInstance?.plannedArrivalTime || schedule.arrivalDate;
        const layoutDate = journeyInstance?.date || layoutDeparture;
        const returnJourney = schedule.tripType === TRIP_TYPES.ROUND_TRIP
            ? await resolveReturnJourney({ schedule, journeyInstance })
            : null;
        const returnJourneyData = returnJourney
            ? (typeof returnJourney.toObject === 'function' ? returnJourney.toObject() : returnJourney)
            : null;
        const bookingTripScope = buildBookingTripScope({
            scheduleId: schedule._id,
            journeyInstanceId: schedule.isRecurring ? journeyInstance?._id || null : null,
            entitlementDate: layoutDeparture,
        });
        const journeyProgress = getPassengerJourneyProgress(schedule, journeyInstance);
        const busDoc = journeyInstance?.busId && String(journeyInstance.busId) !== String(schedule.busId?._id)
            ? await Bus.findById(journeyInstance.busId) || schedule.busId
            : schedule.busId;
        const allSeats = busDoc.seatLayout || [];

        // Recompute booked seats from active bookings so the seat grid always
        // reflects the true state (schedule.bookedSeats can become stale when
        // bookings are cancelled or payment flows are interrupted).
        const activeBookings = await Booking.find({
            ...bookingTripScope,
            bookingStatus: { $in: ['Confirmed', 'Boarded'] },
        }).select('seatNumbers').lean();
        const bookedSeatsRaw = activeBookings.flatMap(
            (b) => (Array.isArray(b.seatNumbers)
                ? b.seatNumbers
                    .filter((s) => String(s?.status || '').toLowerCase() !== 'cancelled')
                    .map((s) => s.seatNumber)
                : []),
        );

        // Also fetch seats locked by in-progress payments (Pending + lockedUntil > now)
        // so the seat map shows them as non-selectable before the user even tries to book.
        const lockNow = new Date();
        const lockedPendingBookings = await Booking.find({
            ...bookingTripScope,
            bookingStatus: 'Pending',
            lockedUntil: { $gt: lockNow },
        }).select('seatNumbers').lean();
        const lockedSeatsRaw = lockedPendingBookings.flatMap(
            (b) => (Array.isArray(b.seatNumbers) ? b.seatNumbers.map((s) => s.seatNumber) : []),
        );

        let layoutBlueprint = busDoc.layoutBlueprint || null;
        let hasUpperDeck =
            Array.isArray(allSeats) &&
            allSeats.some((s) => String(s.deck || '').toLowerCase() === 'upper');

        if ((!layoutBlueprint || !layoutBlueprint.lower) && busDoc.seatLayoutTemplate) {
            const tpl = await SeatLayoutTemplate.findById(busDoc.seatLayoutTemplate)
                .select('layoutBlueprint hasUpperDeck')
                .lean();
            if (tpl?.layoutBlueprint) {
                layoutBlueprint = tpl.layoutBlueprint;
            }
            if (tpl?.hasUpperDeck) {
                hasUpperDeck = true;
            }
        }

        const seatAvailability = allSeats.map((seat) => {
            const isBooked = bookedSeatsRaw.includes(seat.seatNumber);
            const isLocked = !isBooked && lockedSeatsRaw.includes(seat.seatNumber);
            return {
                seatNumber: seat.seatNumber,
                type: seat.type,
                deck: seat.deck,
                priceMultiplier: seat.priceMultiplier,
                isAvailable: !isBooked && !isLocked,
                isLocked,
            };
        });

        res.status(200).json({
            success: true,
            data: {
                scheduleId: schedule._id,
                journeyInstanceId: journeyInstance?._id || null,
                isShuttle: Boolean(busDoc.isShuttle),
                bus: {
                    busName: busDoc.busName,
                    busNumber: busDoc.busNumber,
                    busType: busDoc.busType,
                    totalCapacity: busDoc.totalCapacity,
                    amenities: busDoc.amenities,
                    isShuttle: Boolean(busDoc.isShuttle),
                },
                busId: busDoc._id,
                route: presentPassengerRoute(schedule.routeId),
                date: layoutDate,
                departure: layoutDeparture,
                arrival: layoutArrival,
                departureDate: layoutDeparture,
                arrivalDate: layoutArrival,
                plannedDepartureTime: layoutDeparture,
                plannedArrivalTime: layoutArrival,
                bookedCount: bookedSeatsRaw.length,
                availableCount: Math.max(0, (busDoc.totalCapacity || 0) - new Set([...bookedSeatsRaw, ...lockedSeatsRaw]).size),
                seats: seatAvailability,
                layoutBlueprint: layoutBlueprint || null,
                hasUpperDeck: Boolean(hasUpperDeck),
                bookedSeats: bookedSeatsRaw,
                crossedStops: journeyProgress.crossedStops,
                current_stop_index: journeyProgress.current_stop_index,
                scheduleStatus: journeyProgress.scheduleStatus,
                isRecurring: Boolean(schedule.isRecurring),
                recurringDays: schedule.recurringDays || [],
                tripType: schedule.tripType || TRIP_TYPES.ONE_WAY,
                tripDirection: schedule.tripDirection || TRIP_DIRECTIONS.OUTBOUND,
                supportsReturnTrip: Boolean(returnJourneyData),
                capabilities: { independentReturnBooking: ridePlanCapabilities().independentReturn },
                monthlyDirection: returnJourneyData
                    ? COMMUTE_DIRECTIONS.BOTH
                    : COMMUTE_DIRECTIONS.OUTBOUND,
                monthlyValidity: getRollingMonthValidity(layoutDeparture),
                returnJourney: returnJourneyData
                    ? {
                        ...returnJourneyData,
                        routeId: presentPassengerRoute(returnJourneyData.routeId),
                    }
                    : null,
                commutePlansEnabled:
                    schedule.routeId?.commutePlansEnabled === true && schedule.isRecurring === true,
                commuteFaresByPair:
                    schedule.routeId?.commutePlansEnabled === true && schedule.isRecurring === true
                        ? schedule.routeId.commuteFaresByPair || []
                        : [],
                ridePlanService: schedule.ridePlanService || null,
                ridePlanEligible: Boolean(schedule.ridePlanService?.enabled === true && schedule.routeId?.ridePlanEligible === true),
            },
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to fetch bus layout.',
            error: error.message,
        });
    }
};

// ─── GET /api/app/routes ───
const getAvailableRoutes = async (req, res) => {
    try {
        const activeTripsOnly = String(req.query?.activeTripsOnly) === 'true';
        const routeFilter = { isActive: true };
        if (activeTripsOnly) routeFilter._id = { $in: await activePassengerRouteIds() };
        const routes = await Route.find(routeFilter)
            .select('routeName source destination stops totalTime isActive');

        const pickupPoints = [
            ...new Set(
                routes.flatMap((route) => [
                    ...getSearchLabels(route.source),
                    ...(route.stops || []).flatMap((stop) => getSearchLabels(stop)),
                ])
            ),
        ].filter(Boolean);

        const dropPoints = [
            ...new Set(
                routes.flatMap((route) => [
                    ...(route.stops || []).flatMap((stop) => getSearchLabels(stop)),
                    ...getSearchLabels(route.destination),
                ])
            ),
        ].filter(Boolean);

        const sources = [
            ...new Set(
                routes.map((r) =>
                    String(r.source?.displayStopName || '').trim() || String(r.source?.name || '').trim(),
                ),
            ),
        ].filter(Boolean);
        const destinations = [
            ...new Set(
                routes.map((r) =>
                    String(r.destination?.displayStopName || '')
                        .trim() || String(r.destination?.name || '').trim(),
                ),
            ),
        ].filter(Boolean);

        res.status(200).json({
            success: true,
            data: {
                sources,
                destinations,
                pickupPoints,
                dropPoints,
                routes,
                ...(activeTripsOnly ? { activeTripsOnly: true } : {}),
            },
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to fetch available routes.',
            error: error.message,
        });
    }
};

// ═══════════════════════════════════════════════
//  PROTECTED ROUTES (Customer logged in)
// ═══════════════════════════════════════════════

// ─── POST /api/app/book-ticket ───
const createBooking = async (req, res) => {
    try {
        const {
            scheduleId,
            seatNumbers,
            boardingStop,
            dropStop,
            totalAmount,
            promoCode,
            journeyInstanceId,
            tripDate,
            planType: requestedPlanType,
        } = req.body;

        const paymentMethod = String(req.body.paymentMethod || PAYMENT_METHOD.PHONEPE)
            .trim()
            .toUpperCase();
        if (!Object.values(PAYMENT_METHOD).includes(paymentMethod)) {
            return res.status(400).json({
                success: false,
                message: 'Unsupported payment method.',
            });
        }
        if (paymentMethod === PAYMENT_METHOD.WALLET && !isWalletFeatureEnabled()) {
            return res.status(404).json({
                success: false,
                message: 'Wallet payment is not available.',
            });
        }

        const phonePeCheckoutMode = String(
            req.body.phonePeCheckoutMode || PHONEPE_CHECKOUT_MODE.HOSTED,
        ).trim().toUpperCase();
        if (!Object.values(PHONEPE_CHECKOUT_MODE).includes(phonePeCheckoutMode)) {
            return res.status(400).json({
                success: false,
                message: 'Unsupported PhonePe checkout mode.',
            });
        }

        if (!scheduleId) {
            return res.status(400).json({
                success: false,
                message: 'Schedule ID is required.',
            });
        }

        const schedule = await Schedule.findById(scheduleId)
            .populate('routeId')
            .populate('busId', 'isShuttle totalCapacity');
        if (!isScheduleEnabled(schedule)) {
            return res.status(404).json({ success: false, message: 'Schedule not found.' });
        }
        if (schedule.tripDirection === TRIP_DIRECTIONS.RETURN && !ridePlanCapabilities().independentReturn) {
            return res.status(400).json({
                success: false,
                message: 'Book this return journey from its linked outbound service.',
            });
        }

        const bookingPassenger = await Passenger.findById(req.user._id)
            .select('name phone email gender dateOfBirth')
            .lean();
        const bookingPassengerName = String(bookingPassenger?.name || '').trim();
        if (!bookingPassenger || !bookingPassengerName) {
            return res.status(400).json({
                success: false,
                message: 'Please add your name to your QuickShuttle profile before booking.',
            });
        }

        let contactDetails;
        try {
            contactDetails = normalizeBookingContact({
                email: bookingPassenger.email,
                phone: bookingPassenger.phone,
            });
        } catch (error) {
            return res.status(400).json({ success: false, message: `Please update your profile contact details. ${error.message}` });
        }

        const profileGenderText = String(bookingPassenger.gender || '').trim().toLowerCase();
        const bookingPassengerGender = profileGenderText.startsWith('m')
            ? 'Male'
            : profileGenderText.startsWith('f')
                ? 'Female'
                : profileGenderText
                    ? 'Other'
                    : undefined;
        const profileDob = bookingPassenger.dateOfBirth
            ? new Date(bookingPassenger.dateOfBirth)
            : null;
        let bookingPassengerAge = null;
        if (profileDob && !Number.isNaN(profileDob.getTime())) {
            const today = new Date();
            bookingPassengerAge = today.getFullYear() - profileDob.getFullYear();
            const monthOffset = today.getMonth() - profileDob.getMonth();
            if (monthOffset < 0 || (monthOffset === 0 && today.getDate() < profileDob.getDate())) {
                bookingPassengerAge -= 1;
            }
            if (bookingPassengerAge <= 0 || bookingPassengerAge > 99) bookingPassengerAge = null;
        }

        const withPassengerProfile = (seatNumber) => ({
            seatNumber,
            passengerName: bookingPassengerName,
            ...(bookingPassengerAge ? { passengerAge: bookingPassengerAge } : {}),
            ...(bookingPassengerGender ? { passengerGender: bookingPassengerGender } : {}),
        });

        const journeyInstance = await resolveLayoutJourneyInstance(schedule, {
            journeyInstanceId,
            tripDate,
        });
        const scheduleTemplate = typeof schedule.toObject === 'function' ? schedule.toObject() : { ...schedule };
        if (journeyInstance?.routeId && String(journeyInstance.routeId) !== String(schedule.routeId?._id)) {
            const assignedRoute = await Route.findById(journeyInstance.routeId);
            if (assignedRoute) schedule.routeId = assignedRoute;
        }
        if (journeyInstance?.busId && String(journeyInstance.busId) !== String(schedule.busId?._id)) {
            const assignedBus = await Bus.findById(journeyInstance.busId);
            if (assignedBus) schedule.busId = assignedBus;
        }
        if (schedule.isRecurring && !journeyInstance) {
            return res.status(409).json({
                success: false,
                message: 'The selected recurring trip is no longer available. Please search again.',
            });
        }
        if (isTripUnavailableForPayment({
            schedule,
            instance: journeyInstance,
            requiresInstance: schedule.isRecurring,
        })) {
            return res.status(409).json({
                success: false,
                message: 'This trip is no longer available for booking.',
            });
        }

        // ─── Shuttle vs seated booking ───
        // Shuttle tickets use synthetic seat tokens so the existing
        // availability, QR, manifest, and cancellation flows remain unchanged.
        const isShuttleBooking = Boolean(schedule.busId?.isShuttle);
        let bookingSeatEntries = [];
        let ticketCount = 0;

        if (isShuttleBooking) {
            const rawPassengers = Array.isArray(req.body.passengers) && req.body.passengers.length
                ? req.body.passengers
                : (Array.isArray(seatNumbers) ? seatNumbers : []);
            ticketCount = Math.floor(Number(req.body.ticketCount) || rawPassengers.length || 0);
            if (!Number.isFinite(ticketCount) || ticketCount < 1) {
                return res.status(400).json({
                    success: false,
                    message: 'Please select at least one ticket.',
                });
            }
            if (ticketCount > 20) {
                return res.status(400).json({
                    success: false,
                    message: 'You can book at most 20 tickets at once.',
                });
            }
            // Unique-per-booking token keeps seat-based availability / QR logic
            // intact without colliding across trips or other bookings.
            const shuttleToken = `SHTL-${Date.now().toString(36)}-${Math.random()
                .toString(36)
                .slice(2, 8)}`.toUpperCase();
            bookingSeatEntries = Array.from(
                { length: ticketCount },
                (_, index) => withPassengerProfile(`${shuttleToken}-${index + 1}`),
            );
        } else {
            if (!seatNumbers || !seatNumbers.length) {
                return res.status(400).json({
                    success: false,
                    message: 'Schedule ID and seat numbers are required.',
                });
            }

            const requestedSeatNumbers = seatNumbers
                .map((seat) => String(seat?.seatNumber || seat || '').trim())
                .filter(Boolean);
            if (requestedSeatNumbers.length !== seatNumbers.length) {
                return res.status(400).json({
                    success: false,
                    message: 'Each selected seat must include a valid seat number.',
                });
            }

            bookingSeatEntries = requestedSeatNumbers.map(withPassengerProfile);
            ticketCount = seatNumbers.length;
        }
        const commutePlansEnabled =
            schedule.routeId?.commutePlansEnabled === true && schedule.isRecurring === true;
        const planType = commutePlansEnabled
            ? normalizePlanType(requestedPlanType)
            : COMMUTE_PLAN_TYPES.ONE_WAY;
        if (!planType) {
            return res.status(400).json({
                success: false,
                message: 'Select a valid commute plan.',
            });
        }

        const runningDaysSnapshot = commutePlansEnabled
            ? normalizeRunningDays(schedule.recurringDays)
            : [];
        const commutePricing = commutePlansEnabled
            ? getCommuteOdAmount({
                route: schedule.routeId,
                boardingStop,
                dropStop,
                planType,
                seatCount: ticketCount,
            })
            : null;
        if (commutePlansEnabled && commutePricing?.error) {
            return res.status(400).json({
                success: false,
                message: commutePricing.error,
            });
        }

        const roundTripSchedule =
            schedule.tripType === TRIP_TYPES.ROUND_TRIP &&
            (ridePlanCapabilities().independentReturn || schedule.tripDirection !== TRIP_DIRECTIONS.RETURN) &&
            Boolean(schedule.pairedScheduleId);
        if (planType === COMMUTE_PLAN_TYPES.RETURN && !roundTripSchedule) {
            return res.status(409).json({
                success: false,
                message: 'This service is one-sided and has no linked return journey.',
            });
        }
        let returnJourney =
            commutePlansEnabled &&
                (planType === COMMUTE_PLAN_TYPES.RETURN ||
                    (planType === COMMUTE_PLAN_TYPES.MONTHLY && roundTripSchedule))
                ? await resolveReturnJourney({ schedule, journeyInstance })
                : null;
        if (planType === COMMUTE_PLAN_TYPES.RETURN && ridePlanCapabilities().independentReturn) {
            if (!req.body.returnJourneyInstanceId) {
                return res.status(409).json({
                    success: false, code: 'PAIRED_JOURNEY_REQUIRED',
                    message: 'Select the second dated journey before paying for Up & Down.'
                });
            }
            returnJourney = await JourneyInstance.findOne({
                _id: req.body.returnJourneyInstanceId,
                scheduleId: schedule.pairedScheduleId, status: 'SCHEDULED'
            })
                .populate('scheduleId').populate('routeId').populate('busId').populate('driverId', 'name');
            if (!returnJourney || !isScheduleEnabled(returnJourney.scheduleId) ||
                new Date(returnJourney.plannedDepartureTime) <= new Date(Math.max(Date.now(),
                    new Date(journeyInstance?.plannedArrivalTime || schedule.arrivalDate).getTime()))) {
                return res.status(409).json({
                    success: false, code: 'INVALID_PAIRED_JOURNEY',
                    message: 'Choose an available future linked journey after the first leg arrives.'
                });
            }
        }
        if (
            (planType === COMMUTE_PLAN_TYPES.RETURN ||
                (planType === COMMUTE_PLAN_TYPES.MONTHLY && roundTripSchedule)) &&
            !returnJourney
        ) {
            return res.status(409).json({
                success: false,
                message: 'No matching return journey is available for the selected service.',
            });
        }

        const monthlyValidity = planType === COMMUTE_PLAN_TYPES.MONTHLY
            ? getRollingMonthValidity(
                journeyInstance?.plannedDepartureTime || schedule.departureDate,
            )
            : null;
        if (planType === COMMUTE_PLAN_TYPES.MONTHLY && !monthlyValidity) {
            return res.status(400).json({
                success: false,
                message: 'Monthly pass validity could not be calculated for this trip.',
            });
        }

        const bookingPlanFields = {
            ...(contactDetails ? { contactDetails } : {}),
            planType,
            earningDriverId: journeyInstance?.driverId?._id || journeyInstance?.driverId || schedule.driverId,
            fareSnapshot: commutePlansEnabled ? {
                planAmount: commutePricing.amount,
                outboundOneWayAmount: getCommuteOdAmount({
                    route: schedule.routeId, boardingStop, dropStop,
                    planType: COMMUTE_PLAN_TYPES.ONE_WAY, seatCount: ticketCount,
                }).amount || null,
                returnOneWayAmount: returnJourney ? getCommuteOdAmount({
                    route: returnJourney.routeId, boardingStop: dropStop, dropStop: boardingStop,
                    planType: COMMUTE_PLAN_TYPES.ONE_WAY, seatCount: ticketCount,
                }).amount || null : null,
            } : undefined,
            commuteDirection:
                planType === COMMUTE_PLAN_TYPES.RETURN ||
                    (planType === COMMUTE_PLAN_TYPES.MONTHLY && Boolean(returnJourney))
                    ? COMMUTE_DIRECTIONS.BOTH
                    : COMMUTE_DIRECTIONS.OUTBOUND,
            runningDaysSnapshot,
            returnRunningDaysSnapshot: returnJourney
                ? normalizeRunningDays(returnJourney.scheduleId?.recurringDays)
                : [],
            validFrom: monthlyValidity?.validFrom || null,
            validUntil: monthlyValidity?.validUntil || null,
            returnScheduleId: returnJourney?.scheduleId?._id || null,
            returnJourneyInstanceId: returnJourney?._id || null,
        };

        const outboundDeparture =
            journeyInstance?.plannedDepartureTime || schedule.departureDate;
        let bookingTripClauses;
        let capacityTrips;
        if (planType === COMMUTE_PLAN_TYPES.MONTHLY) {
            const windowDays = Math.ceil((monthlyValidity.validUntil - monthlyValidity.validFrom + 1) / 86400000);
            await generateInstancesForSchedule(scheduleTemplate, { windowDays, referenceDate: monthlyValidity.validFrom });
            if (returnJourney?.scheduleId?._id) {
                const returnMaster = await Schedule.findById(returnJourney.scheduleId._id).lean();
                if (returnMaster) await generateInstancesForSchedule(returnMaster, { windowDays, referenceDate: monthlyValidity.validFrom });
            }
            const selectedDepartureMs = new Date(outboundDeparture).getTime();
            const entitlementStart = new Date(Math.max(
                monthlyValidity.validFrom.getTime(),
                Math.min(Date.now(), selectedDepartureMs),
            ));
            const monthInstances = await JourneyInstance.find({
                scheduleId,
                plannedDepartureTime: {
                    $gte: entitlementStart,
                    $lte: monthlyValidity.validUntil,
                },
                status: { $nin: ['CANCELLED', 'COMPLETED'] },
            }).select('_id plannedDepartureTime busId').populate('busId', 'totalCapacity');
            bookingTripClauses = buildMonthlyScheduleEntitlementClauses({
                scheduleId,
                journeyInstanceIds: monthInstances.map((item) => item._id),
                validFrom: entitlementStart,
                validUntil: monthlyValidity.validUntil,
            });
            capacityTrips = monthInstances.map((item) => ({
                scope: buildJourneyEntitlementScope({
                    scheduleId,
                    journeyInstanceId: item._id,
                    entitlementDate: item.plannedDepartureTime,
                }),
                capacity: Number(item.busId?.totalCapacity || schedule.busId?.totalCapacity || 0),
            }));
            if (!capacityTrips.length) {
                capacityTrips.push({
                    scope: buildJourneyEntitlementScope({
                        scheduleId,
                        journeyInstanceId: schedule.isRecurring ? journeyInstance?._id || null : null,
                        entitlementDate: outboundDeparture,
                    }),
                    capacity: Number(schedule.busId?.totalCapacity || 0),
                });
            }
            if (returnJourney?.scheduleId?._id) {
                const returnScheduleId = returnJourney.scheduleId._id;
                const returnMonthInstances = await JourneyInstance.find({
                    scheduleId: returnScheduleId,
                    plannedDepartureTime: {
                        $gte: entitlementStart,
                        $lte: monthlyValidity.validUntil,
                    },
                    status: { $nin: ['CANCELLED', 'COMPLETED'] },
                }).select('_id plannedDepartureTime busId').populate('busId', 'totalCapacity');
                bookingTripClauses.push(
                    ...buildMonthlyScheduleEntitlementClauses({
                        scheduleId: returnScheduleId,
                        journeyInstanceIds: returnMonthInstances.map((item) => item._id),
                        validFrom: entitlementStart,
                        validUntil: monthlyValidity.validUntil,
                    }),
                );
                capacityTrips.push(...returnMonthInstances.map((item) => ({
                    scope: buildJourneyEntitlementScope({
                        scheduleId: returnScheduleId,
                        journeyInstanceId: item._id,
                        entitlementDate: item.plannedDepartureTime,
                    }),
                    capacity: Number(item.busId?.totalCapacity || returnJourney.busId?.totalCapacity || schedule.busId?.totalCapacity || 0),
                })));
            }
        } else {
            bookingTripClauses = buildJourneyEntitlementClauses({
                scheduleId,
                journeyInstanceId: schedule.isRecurring ? journeyInstance?._id || null : null,
                entitlementDate: outboundDeparture,
            });
            capacityTrips = [{
                scope: buildJourneyEntitlementScope({
                    scheduleId,
                    journeyInstanceId: schedule.isRecurring ? journeyInstance?._id || null : null,
                    entitlementDate: outboundDeparture,
                }),
                capacity: Number(schedule.busId?.totalCapacity || 0),
            }];
        }
        if (returnJourney && planType !== COMMUTE_PLAN_TYPES.MONTHLY) {
            bookingTripClauses.push(
                ...buildJourneyEntitlementClauses({
                    scheduleId: returnJourney.scheduleId?._id,
                    journeyInstanceId: returnJourney._id,
                    entitlementDate: returnJourney.plannedDepartureTime,
                }),
            );
            capacityTrips.push({
                scope: buildJourneyEntitlementScope({
                    scheduleId: returnJourney.scheduleId?._id,
                    journeyInstanceId: returnJourney._id,
                    entitlementDate: returnJourney.plannedDepartureTime,
                }),
                capacity: Number(returnJourney.busId?.totalCapacity || schedule.busId?.totalCapacity || 0),
            });
        }
        const bookingTripScope = { $or: bookingTripClauses };

        let normalizedBoardingStop = boardingStop;
        let normalizedDropStop = dropStop;
        let baseAmount = 0;

        const hasStopPricing = Boolean(boardingStop && dropStop);
        if (commutePlansEnabled) {
            normalizedBoardingStop = boardingStop;
            normalizedDropStop = dropStop;
            baseAmount = commutePricing.amount;
        } else if (hasStopPricing) {
            const segmentPricing = calculateRouteSegmentAmount({
                route: schedule.routeId,
                boardingStop,
                dropStop,
                seatCount: ticketCount,
            });

            if (segmentPricing.error) {
                return res.status(400).json({
                    success: false,
                    message: segmentPricing.error,
                });
            }

            baseAmount = segmentPricing.amount;
        } else {
            const routeBaseFare = Number(schedule.routeId?.baseFare || 0);
            if (!Number.isFinite(routeBaseFare) || routeBaseFare <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Server fare is unavailable for this route. Please select valid boarding and drop stops.',
                });
            }

            baseAmount = Math.round(routeBaseFare * ticketCount * 100) / 100;
            normalizedBoardingStop = {
                name: schedule.routeId?.source?.name || 'Source',
                lat: Number(schedule.routeId?.source?.lat) || 0,
                lng: Number(schedule.routeId?.source?.lng) || 0,
                price_from_prev: 0,
            };
            normalizedDropStop = {
                name: schedule.routeId?.destination?.name || 'Destination',
                lat: Number(schedule.routeId?.destination?.lat) || 0,
                lng: Number(schedule.routeId?.destination?.lng) || 0,
                price_from_prev: routeBaseFare,
            };
        }

        // Booking model requires { name, lat, lng }; clients often send displayStopName / stopName only.
        normalizedBoardingStop = normalizeStopForSchema(normalizedBoardingStop);
        normalizedDropStop = normalizeStopForSchema(normalizedDropStop);
        if (!normalizedBoardingStop.name || !normalizedDropStop.name) {
            return res.status(400).json({
                success: false,
                message:
                    'Boarding and drop stops must include a name (displayStopName, stopName, or name).',
            });
        }

        const journeyProgress = getPassengerJourneyProgress(schedule, journeyInstance);
        const crossedStopIndexes = getCrossedStopIndexSet(journeyProgress);
        const boardingRouteIndex = resolveBookingRouteStopIndex(normalizedBoardingStop, schedule.routeId);
        const dropRouteIndex = resolveBookingRouteStopIndex(normalizedDropStop, schedule.routeId);

        if (boardingRouteIndex >= 0 && crossedStopIndexes.has(boardingRouteIndex)) {
            return res.status(409).json({
                success: false,
                message: 'This pickup point is no longer available because the bus has already departed from it.',
            });
        }

        if (dropRouteIndex >= 0 && crossedStopIndexes.has(dropRouteIndex)) {
            return res.status(409).json({
                success: false,
                message: 'This drop point is no longer available because the bus has already passed it.',
            });
        }

        if (boardingRouteIndex >= 0 && dropRouteIndex >= 0 && dropRouteIndex <= boardingRouteIndex) {
            return res.status(400).json({
                success: false,
                message: 'Drop point must be after the pickup point.',
            });
        }

        let discountAmount = 0;
        let payableAmount = baseAmount;
        let appliedOffer = null;

        if (promoCode) {
            const scheduleRouteId = String(schedule.routeId?._id || schedule.routeId || '');
            const promoValidation = await validateOfferForBooking({
                promoCode,
                userId: req.user._id,
                bookingAmount: baseAmount,
                routeId: scheduleRouteId,
            });

            if (promoValidation?.error) {
                return res.status(400).json({
                    success: false,
                    message: promoValidation.error,
                });
            }

            if (promoValidation?.offer) {
                appliedOffer = promoValidation.offer;
                discountAmount = promoValidation.discountAmount;
                payableAmount = promoValidation.finalAmount;
            }
        }

        if (payableAmount <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Payable amount must be greater than zero.',
            });
        }

        const requestedSeats = bookingSeatEntries.map((s) => s.seatNumber);

        // Use live query against active bookings (not stale schedule.bookedSeats)
        // to prevent false "already booked" rejections when bookedSeats is out of sync.
        const activeBookingsForCheck = await Booking.find({
            ...bookingTripScope,
            bookingStatus: { $in: ['Confirmed', 'Boarded'] },
            'seatNumbers.seatNumber': { $in: requestedSeats },
        }).select('seatNumbers').lean();
        const confirmedBookedSeats = activeBookingsForCheck.flatMap(
            (b) => (b.seatNumbers || []).map((s) => s.seatNumber),
        );
        const alreadyBooked = requestedSeats.filter((seat) => confirmedBookedSeats.includes(seat));

        if (alreadyBooked.length > 0) {
            return res.status(409).json({
                success: false,
                message: `Seats already booked: ${alreadyBooked.join(', ')}`,
            });
        }

        // ─── Phase 2: Locked-Seat Race Condition Check ───
        // First, cancel the current user's own stale pending booking for these seats (retry flow)
        await Booking.updateMany(
            {
                ...bookingTripScope,
                customerId: req.user._id,
                entitlementVersion: { $ne: 2 },
                bookingStatus: 'Pending',
                paymentStatus: 'Pending',
                ...(isShuttleBooking
                    ? { isShuttle: true }
                    : { 'seatNumbers.seatNumber': { $in: requestedSeats } }),
            },
            { $set: { bookingStatus: 'Cancelled', lockedUntil: null } },
        );

        const lockCheckNow = new Date();
        const lockedBookings = await Booking.find({
            ...bookingTripScope,
            bookingStatus: 'Pending',
            lockedUntil: { $gt: lockCheckNow },
            customerId: { $ne: req.user._id }, // only block OTHER users' locks
            'seatNumbers.seatNumber': { $in: requestedSeats },
        }).select('seatNumbers lockedUntil');

        const lockedSeats = lockedBookings.flatMap((b) =>
            b.seatNumbers
                .filter((s) => requestedSeats.includes(s.seatNumber))
                .map((s) => s.seatNumber),
        );

        if (lockedSeats.length > 0) {
            return res.status(409).json({
                success: false,
                message: `Seats are temporarily reserved by another user: ${lockedSeats.join(', ')}. Please try again in a few minutes.`,
            });
        }

        // ─── Shuttle capacity guard (count-based, no physical seats) ───
        // Shuttle trips have no unique seat numbers to naturally cap sales, so
        // enforce the ticket count against bus capacity (sold + others' locks).
        if (isShuttleBooking) {
            for (const capacityTrip of capacityTrips) {
                const { capacity, scope } = capacityTrip;
                if (capacity <= 0) continue;
                const soldBookings = await Booking.find({
                    ...scope,
                    bookingStatus: { $in: ['Confirmed', 'Boarded'] },
                }).select('seatNumbers').lean();
                const soldCount = soldBookings.reduce((sum, b) => sum + (Array.isArray(b.seatNumbers)
                    ? b.seatNumbers.filter((s) => String(s?.status || '').toLowerCase() !== 'cancelled').length
                    : 0), 0);
                const lockedPending = await Booking.find({
                    ...scope,
                    bookingStatus: 'Pending',
                    lockedUntil: { $gt: new Date() },
                    customerId: { $ne: req.user._id },
                }).select('seatNumbers').lean();
                const lockedCount = lockedPending.reduce(
                    (sum, b) => sum + (Array.isArray(b.seatNumbers) ? b.seatNumbers.length : 0),
                    0,
                );
                const remaining = capacity - soldCount - lockedCount;
                if (ticketCount > remaining) {
                    return res.status(409).json({
                        success: false,
                        message: remaining > 0
                            ? `Only ${remaining} ticket(s) left for this trip.`
                            : 'This trip is sold out.',
                    });
                }
            }
        }

        // ─── Module 5: Wallet Payment Path ───
        if (paymentMethod === PAYMENT_METHOD.WALLET) {
            const pnrNumber = generatePNR();
            const qrHash = generateQRHash(pnrNumber);
            const confirmedSeats = bookingSeatEntries.map((s) => {
                const sp = generatePNR();
                return { ...s, status: 'Confirmed', pnr: sp, qrCodeHash: generateQRHash(sp) };
            });
            let booking;
            let balanceAfter;
            await runMongoTransaction(async (session) => {
                await assertLegacyInventory({
                    scheduleId, journeyInstanceId: journeyInstance?._id || null,
                    seatNumbers: bookingSeatEntries, ...bookingPlanFields
                }, session);
                const tripAvailability = await resolveBookingTripAvailability({
                    scheduleId,
                    journeyInstanceId: schedule.isRecurring ? journeyInstance?._id || null : null,
                    ...bookingPlanFields,
                }, session, { requireEnabled: true });
                if (!tripAvailability.available) {
                    const error = new Error('This trip is no longer available for booking.');
                    error.code = 'TRIP_UNAVAILABLE';
                    throw error;
                }
                const conflictQuery = Booking.findOne({
                    ...bookingTripScope,
                    bookingStatus: { $in: ['Confirmed', 'Boarded'] },
                    seatNumbers: {
                        $elemMatch: {
                            seatNumber: { $in: requestedSeats },
                            status: { $ne: 'Cancelled' },
                        },
                    },
                });
                const conflictingBooking = session ? await conflictQuery.session(session) : await conflictQuery;
                if (conflictingBooking) {
                    const error = new Error('One or more selected seats were just booked.');
                    error.code = 'WALLET_SEAT_CONFLICT';
                    throw error;
                }

                const passenger = await Passenger.findOneAndUpdate(
                    { _id: req.user._id, walletBalance: { $gte: payableAmount } },
                    { $inc: { walletBalance: -payableAmount } },
                    { returnDocument: 'after', ...(session ? { session } : {}) },
                ).select('walletBalance');
                if (!passenger) {
                    const error = new Error('Insufficient wallet balance.');
                    error.code = 'INSUFFICIENT_WALLET_BALANCE';
                    throw error;
                }
                balanceAfter = Number(passenger.walletBalance);
                const balanceBefore = balanceAfter + payableAmount;

                const created = await Booking.create([{
                    customerId: req.user._id,
                    scheduleId,
                    journeyInstanceId: schedule.isRecurring ? journeyInstance?._id || null : null,
                    pnrNumber,
                    qrCodeHash: qrHash,
                    isShuttle: isShuttleBooking,
                    seatNumbers: confirmedSeats,
                    totalAmount: payableAmount,
                    amountPaid: payableAmount,
                    discountAmount,
                    appliedOfferId: appliedOffer?._id || null,
                    appliedPromoCode: appliedOffer?.promoCode || undefined,
                    paymentStatus: 'Completed',
                    earningRecognizedAt: new Date(),
                    bookingStatus: 'Confirmed',
                    paymentMethod: 'WALLET',
                    boardingStop: normalizedBoardingStop,
                    dropStop: normalizedDropStop,
                    ...bookingPlanFields,
                }], session ? { session } : {});
                booking = created[0];

                await Schedule.findByIdAndUpdate(
                    scheduleId,
                    { $addToSet: { bookedSeats: { $each: requestedSeats } } },
                    session ? { session } : {},
                );
                if (bookingPlanFields.returnScheduleId) {
                    await Schedule.findByIdAndUpdate(
                        bookingPlanFields.returnScheduleId,
                        { $addToSet: { bookedSeats: { $each: requestedSeats } } },
                        session ? { session } : {},
                    );
                }
                await WalletTransaction.create([{
                    userId: req.user._id,
                    amount: payableAmount,
                    type: 'DEBIT',
                    reason: 'BOOKING',
                    referenceId: String(booking._id),
                    operationId: `booking:${booking._id}`,
                    balanceBefore,
                    balanceAfter,
                    status: 'SUCCESS',
                }], session ? { session } : {});
            });

            // ── Increment global offer usage counter ──
            if (appliedOffer?._id) {
                await Offer.findByIdAndUpdate(appliedOffer._id, { $inc: { currentTotalUses: 1 } });
            }

            // Module 13: Referral reward on first confirmed booking
            await processReferralReward(req.user._id, booking._id);

            const walletScheduleData = await Schedule.findById(booking.scheduleId)
                .populate('routeId')
                .populate('busId')
                .populate('driverId');

            await createPassengerNotification({
                passengerId: booking.customerId,
                type: NOTIFICATION_TYPES.BOOKING_CONFIRMED,
                title: 'Booking Confirmed',
                message: buildBookingNotificationMessage(booking, walletScheduleData, `Your ticket is confirmed. PNR: ${booking.pnrNumber}`),
                data: buildBookingNotificationData(booking, walletScheduleData),
            }).catch(() => null);

            try {
                const walletPassenger = await Passenger.findById(req.user._id).select('email').lean();
                const walletEmailData = buildBookingNotificationData(booking, walletScheduleData);
                await sendBookingConfirmation(walletPassenger?.email, {
                    pnrNumber: booking.pnrNumber,
                    route: walletEmailData.routeName || [walletEmailData.source, walletEmailData.destination].filter(Boolean).join(' to '),
                    date: walletEmailData.departureDate,
                    seats: walletEmailData.seatNumbers,
                    amount: walletEmailData.totalAmount,
                });
            } catch (_emailError) {
                // Email delivery is non-fatal after a committed booking.
            }

            return res.status(201).json({
                success: true,
                message: 'Booking confirmed via wallet.',
                data: {
                    booking,
                    pricing: { baseAmount, discountAmount, finalAmount: payableAmount, promoCode: appliedOffer?.promoCode || null },
                    walletBalance: balanceAfter,
                },
            });
        }

        // ─── Default: PhonePe Payment Path ───
        const passengerForPayment = bookingPassenger;
        const merchantTransactionId = createPhonePeTransactionId('QSB');
        const pnrNumber = generatePNR();

        const normalizedPaymentHoldMinutes = getPaymentHoldMinutes();
        const seatLockExpiresAt = new Date(Date.now() + normalizedPaymentHoldMinutes * 60 * 1000);

        let booking;
        let transaction;
        await runMongoTransaction(async (session) => {
            await assertLegacyInventory({
                scheduleId, journeyInstanceId: journeyInstance?._id || null,
                seatNumbers: bookingSeatEntries, ...bookingPlanFields
            }, session);
            const tripAvailability = await resolveBookingTripAvailability({
                scheduleId,
                journeyInstanceId: schedule.isRecurring ? journeyInstance?._id || null : null,
                ...bookingPlanFields,
            }, session, { requireEnabled: true });
            if (!tripAvailability.available) {
                const error = new Error('This trip is no longer available for booking.');
                error.code = 'TRIP_UNAVAILABLE';
                throw error;
            }
            const createdBookings = await Booking.create([{
                customerId: req.user._id,
                scheduleId,
                journeyInstanceId: schedule.isRecurring ? journeyInstance?._id || null : null,
                pnrNumber,
                isShuttle: isShuttleBooking,
                seatNumbers: bookingSeatEntries,
                totalAmount: payableAmount,
                discountAmount,
                appliedOfferId: appliedOffer?._id || null,
                appliedPromoCode: appliedOffer?.promoCode || undefined,
                paymentStatus: 'Pending',
                bookingStatus: 'Pending',
                phonePeMerchantTransactionId: merchantTransactionId,
                paymentMethod: 'PHONEPE',
                boardingStop: normalizedBoardingStop,
                dropStop: normalizedDropStop,
                lockedUntil: seatLockExpiresAt,
                ...bookingPlanFields,
            }], session ? { session } : {});
            booking = createdBookings[0];
            const createdTransactions = await Transaction.create([{
                userId: req.user._id,
                bookingId: booking._id,
                phonePeMerchantTransactionId: merchantTransactionId,
                amount: payableAmount,
                status: 'pending',
                currency: 'INR',
            }], session ? { session } : {});
            transaction = createdTransactions[0];
        });

        let phonePePayment;
        try {
            const initiatePayment = phonePeCheckoutMode === PHONEPE_CHECKOUT_MODE.SDK
                ? initiatePhonePeSdkPayment
                : initiatePhonePePayment;
            phonePePayment = await initiatePayment({
                merchantTransactionId,
                merchantUserId: req.user._id,
                amountPaise: Math.round(payableAmount * 100),
                mobileNumber: passengerForPayment?.phone,
            });
            if (phonePePayment.paymentUrl) {
                booking.phonePePaymentUrl = phonePePayment.paymentUrl;
                await booking.save();
            }
        } catch (paymentError) {
            await Promise.all([
                Booking.findByIdAndUpdate(booking._id, {
                    paymentStatus: 'Failed',
                    bookingStatus: 'Cancelled',
                    lockedUntil: null,
                }),
                Transaction.findByIdAndUpdate(transaction._id, {
                    status: 'failed',
                    errorDescription: paymentError.message,
                }),
            ]);
            throw paymentError;
        }

        const paymentExpiresAt = new Date(
            Date.now() + normalizedPaymentHoldMinutes * 60 * 1000,
        ).toISOString();

        res.status(201).json({
            success: true,
            message: 'Booking created. Complete payment to confirm.',
            data: {
                booking,
                pricing: {
                    baseAmount,
                    discountAmount,
                    finalAmount: payableAmount,
                    promoCode: appliedOffer?.promoCode || null,
                },
                phonePePayment: {
                    checkoutMode: phonePePayment.checkoutMode,
                    merchantTransactionId,
                    amount: Math.round(payableAmount * 100),
                    currency: 'INR',
                    ...(phonePePayment.paymentUrl
                        ? { paymentUrl: phonePePayment.paymentUrl }
                        : {}),
                    ...(phonePePayment.checkoutMode === PHONEPE_CHECKOUT_MODE.SDK
                        ? {
                            merchantId: phonePePayment.merchantId,
                            sdkOrderId: phonePePayment.sdkOrderId,
                            sdkToken: phonePePayment.sdkToken,
                            sdkEnvironment: phonePePayment.sdkEnvironment,
                        }
                        : {}),
                },
                transactionId: transaction._id,
                paymentExpiresAt,
                paymentHoldSeconds: Math.max(60, normalizedPaymentHoldMinutes * 60),
            },
        });
    } catch (error) {
        if (error.code === 'INSUFFICIENT_WALLET_BALANCE') {
            return res.status(400).json({ success: false, message: error.message });
        }
        if (error.code === 'WALLET_SEAT_CONFLICT') {
            return res.status(409).json({ success: false, message: error.message });
        }
        if (error.code === 'TRIP_UNAVAILABLE') {
            return res.status(409).json({ success: false, message: error.message });
        }
        res.status(500).json({
            success: false,
            message: 'Booking failed.',
            error: error.message,
        });
    }
};

// ─── POST /api/app/verify-payment ───
const verifyPayment = async (req, res) => {
    try {
        const {
            merchantTransactionId,
            bookingId,
            transactionId,
        } = req.body;

        if (!merchantTransactionId || !bookingId) {
            return res.status(400).json({
                success: false,
                message: 'merchantTransactionId and bookingId are required.',
            });
        }

        const booking = await Booking.findById(bookingId);
        if (!booking) {
            return res.status(404).json({ success: false, message: 'Booking not found.' });
        }

        if (String(booking.customerId) !== String(req.user._id)) {
            return res.status(403).json({
                success: false,
                message: 'You are not authorized to verify this booking.',
            });
        }

        if (String(booking.phonePeMerchantTransactionId || '') !== String(merchantTransactionId)) {
            return res.status(400).json({
                success: false,
                message: 'Provided PhonePe transaction does not match this booking.',
            });
        }

        const transactionQuery = {
            bookingId,
            phonePeMerchantTransactionId: merchantTransactionId,
            userId: req.user._id,
        };
        if (transactionId) transactionQuery._id = transactionId;

        let transaction = await Transaction.findOne(transactionQuery);
        if (!transaction) {
            transaction = await Transaction.findOne({
                bookingId,
                phonePeMerchantTransactionId: merchantTransactionId,
                userId: req.user._id,
            });
        }
        if (!transaction) {
            return res.status(404).json({
                success: false,
                message: 'Transaction not found for this booking/order.',
            });
        }

        if (
            transaction.status === 'success' &&
            booking.paymentStatus === 'Completed' &&
            booking.bookingStatus !== 'Cancelled'
        ) {
            return res.status(200).json({
                success: true,
                message: 'Payment already verified.',
                data: {
                    pnrNumber: booking.pnrNumber,
                    bookingId: booking._id,
                    journeyId: booking.journeyInstanceId || booking.scheduleId,
                    returnJourneyId: booking.returnJourneyInstanceId || booking.returnScheduleId || null,
                    paymentStatus: booking.paymentStatus,
                    bookingStatus: booking.bookingStatus,
                },
            });
        }

        const apiCheck = await verifyPhonePePaymentMatchesBooking({
            merchantTransactionId,
            bookingTotalRupees: booking.totalAmount,
        });
        const gatewayOk = apiCheck.ok;
        const gatewayReason = apiCheck.reason || '';

        if (!gatewayOk) {
            if (apiCheck.pending) {
                return res.status(409).json({
                    success: false,
                    pending: true,
                    message: gatewayReason || 'Payment is still pending at PhonePe.',
                });
            }
            const failedBooking = await Booking.findOneAndUpdate(
                { _id: bookingId, bookingStatus: 'Pending' },
                {
                    paymentStatus: 'Failed',
                    bookingStatus: 'Cancelled',
                    lockedUntil: null,
                },
                { returnDocument: 'after' },
            );
            await Transaction.findOneAndUpdate(
                { _id: transaction._id },
                {
                    status: 'failed',
                    phonePeResponseCode: apiCheck.status?.code || undefined,
                    errorDescription: gatewayReason,
                },
            );

            const failedScheduleData = await Schedule.findById(booking.scheduleId)
                .populate('routeId')
                .populate('busId')
                .populate('driverId');
            const failedNotificationBooking = failedBooking || booking;
            await createPassengerNotification({
                passengerId: booking.customerId,
                type: NOTIFICATION_TYPES.PAYMENT_FAILED,
                title: 'Payment Failed',
                message: buildBookingNotificationMessage(
                    failedNotificationBooking,
                    failedScheduleData,
                    'Payment failed for your ticket booking.',
                ),
                data: buildBookingNotificationData(failedNotificationBooking, failedScheduleData, {
                    failureReason: gatewayReason || 'Payment verification failed.',
                }),
            }).catch(() => null);

            return res.status(400).json({
                success: false,
                message: gatewayReason || 'PhonePe payment verification failed.',
            });
        }

        let paymentCompletion;
        try {
            await runMongoTransaction(async (completionSession) => {
                paymentCompletion = await completeBookingAfterGatewayPayment(
                    booking._id,
                    apiCheck.providerTransactionId || merchantTransactionId,
                    {
                        ...(completionSession ? { session: completionSession } : {}),
                        phonePeMerchantTransactionId: merchantTransactionId,
                        phonePeResponseCode: apiCheck.responseCode || 'PAYMENT_SUCCESS',
                        transactionId: transaction._id,
                    },
                );
            });
        } catch (completionError) {
            if (completionError.code === 'SEAT_CONFLICT_AFTER_PAYMENT') {
                return res.status(409).json({
                    success: false,
                    message:
                        'Payment was received, but one or more selected seats were booked by another passenger before confirmation. Please contact support for refund or choose another seat.',
                    data: {
                        bookingId: completionError.booking?._id || booking._id,
                        paymentStatus: completionError.booking?.paymentStatus || 'Completed',
                        bookingStatus: completionError.booking?.bookingStatus || 'Cancelled',
                        conflictSeats: completionError.conflictSeats || [],
                    },
                });
            }
            throw completionError;
        }

        if (paymentCompletion.seatConflict) {
            const compensation = await requestBookingRefund({
                bookingId: booking._id,
                seatNumbers: booking.seatNumbers.map((seat) => seat.seatNumber),
                source: REFUND_SOURCE.SEAT_CONFLICT,
                reason: `Automatic refund after paid seat conflict: ${paymentCompletion.conflictSeats.join(', ')}`,
                allowAlreadyCancelled: true,
            });
            await notifyRefundStarted(
                compensation.refund,
                `Your booking for PNR ${booking.pnrNumber} could not be confirmed because the seats became unavailable. A refund of Rs ${compensation.refundAmount} has been initiated.`,
            ).catch(() => null);
            await notifyRefundOutcome(compensation.refund).catch(() => null);
            return res.status(409).json({
                success: false,
                message: compensation.refund?.status === REFUND_STATUS.FAILED
                    ? 'Payment was captured, but the seats became unavailable and the automatic refund could not be completed. Please contact QuickShuttle support.'
                    : 'Payment was captured, but the seats became unavailable. An automatic refund has been initiated.',
                data: {
                    bookingId: booking._id,
                    paymentStatus: 'Completed',
                    bookingStatus: 'Cancelled',
                    conflictSeats: paymentCompletion.conflictSeats,
                    refundId: compensation.refund?._id,
                    refundStatus: compensation.refund?.status,
                },
            });
        }
        if (paymentCompletion.tripUnavailable) {
            const compensation = await refundCapturedPaymentForCancelledTrip({
                bookingId: booking._id,
            });
            return res.status(409).json({
                success: false,
                message: compensation.refundInitiated
                    ? 'Payment was captured after the trip became unavailable. An automatic refund has been initiated.'
                    : 'Payment was captured after the trip became unavailable, but the automatic refund could not be started. Please contact QuickShuttle support.',
                data: {
                    bookingId: booking._id,
                    paymentStatus: 'Completed',
                    bookingStatus: 'Cancelled',
                    refundId: compensation.refundId,
                    refundStatus: compensation.status,
                },
            });
        }
        if (paymentCompletion.refundProtected) {
            return res.status(409).json({
                success: false,
                message: 'This payment was already linked to a cancelled booking and its refund workflow.',
                data: {
                    bookingId: booking._id,
                    bookingStatus: paymentCompletion.booking.bookingStatus,
                    refundStatus: paymentCompletion.booking.refundStatus,
                },
            });
        }

        const confirmedBooking = paymentCompletion.booking;
        if (confirmedBooking.appliedOfferId && !paymentCompletion.alreadyPaid) {
            await Offer.findByIdAndUpdate(confirmedBooking.appliedOfferId, {
                $inc: { currentTotalUses: 1 },
            });
        }

        const scheduleData = await Schedule.findById(confirmedBooking.scheduleId)
            .populate('routeId')
            .populate('busId')
            .populate('driverId');

        const notifications = formatTicketNotification(
            confirmedBooking,
            scheduleData,
            scheduleData.busId,
            scheduleData.driverId
        );
        await createPassengerNotification({
            passengerId: confirmedBooking.customerId,
            type: NOTIFICATION_TYPES.BOOKING_CONFIRMED,
            title: 'Booking Confirmed',
            message: buildBookingNotificationMessage(confirmedBooking, scheduleData, `Your ticket is confirmed. PNR: ${confirmedBooking.pnrNumber}`),
            data: buildBookingNotificationData(confirmedBooking, scheduleData),
        }).catch(() => null);

        if (!paymentCompletion.alreadyPaid) {
            try {
                const passenger = await Passenger.findById(confirmedBooking.customerId).select('email').lean();
                const emailData = buildBookingNotificationData(confirmedBooking, scheduleData);
                await sendBookingConfirmation(passenger?.email, {
                    pnrNumber: confirmedBooking.pnrNumber,
                    route: emailData.routeName || [emailData.source, emailData.destination].filter(Boolean).join(' to '),
                    date: emailData.departureDate,
                    seats: emailData.seatNumbers,
                    amount: emailData.totalAmount,
                });
            } catch (_emailError) {
                // Email delivery is non-fatal after payment confirmation.
            }
        }

        // Module 13: Referral reward on first confirmed booking
        await processReferralReward(confirmedBooking.customerId, confirmedBooking._id);

        res.status(200).json({
            success: true,
            message: 'Payment verified. Booking confirmed!',
            data: {
                pnrNumber: confirmedBooking.pnrNumber,
                bookingId: confirmedBooking._id,
                journeyId: confirmedBooking.journeyInstanceId || confirmedBooking.scheduleId,
                returnJourneyId:
                    confirmedBooking.returnJourneyInstanceId || confirmedBooking.returnScheduleId || null,
                paymentStatus: confirmedBooking.paymentStatus,
                bookingStatus: confirmedBooking.bookingStatus,
                notifications
            },
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Payment verification failed.',
            error: error.message,
        });
    }
};

// ─── POST /api/app/payment/share-link — PhonePe hosted payment URL for shared payment ───
const createPaymentShareLink = async (req, res) => {
    try {
        const { bookingId } = req.body || {};
        if (!bookingId) {
            return res.status(400).json({ success: false, message: 'bookingId is required.' });
        }

        const booking = await Booking.findById(bookingId);
        if (!booking || String(booking.customerId) !== String(req.user._id)) {
            return res.status(404).json({ success: false, message: 'Booking not found.' });
        }

        const tripAvailability = await resolveBookingTripAvailability(booking);
        if (!tripAvailability.available) {
            return res.status(409).json({
                success: false,
                message: 'This trip is no longer available. Payment cannot be started.',
            });
        }

        if (booking.paymentStatus !== 'Pending') {
            return res.status(400).json({
                success: false,
                message: 'This booking is not waiting for payment.',
            });
        }
        if (booking.lockedUntil && booking.lockedUntil <= new Date()) {
            return res.status(409).json({
                success: false,
                message: 'This booking payment hold has expired. Please create a new booking.',
            });
        }

        const amountPaise = Math.round(Number(booking.totalAmount) * 100);
        if (!Number.isFinite(amountPaise) || amountPaise < 100) {
            return res.status(400).json({ success: false, message: 'Invalid payable amount.' });
        }

        if (booking.phonePePaymentUrl && booking.phonePeMerchantTransactionId) {
            try {
                const status = await getPhonePeTransactionStatus(booking.phonePeMerchantTransactionId);
                const state = String(status.state || status.code || '').toUpperCase();
                if (['PENDING', 'PAYMENT_PENDING'].includes(state)) {
                    return res.status(200).json({
                        success: true,
                        message: 'Existing payment link returned.',
                        data: {
                            shortUrl: booking.phonePePaymentUrl,
                            id: booking.phonePeMerchantTransactionId,
                        },
                    });
                }
                if (['COMPLETED', 'PAYMENT_SUCCESS'].includes(state)) {
                    return res.status(409).json({
                        success: false,
                        message: 'This payment link is already paid and confirmation is being processed.',
                    });
                }
                return res.status(409).json({
                    success: false,
                    message: 'This payment link is no longer active. Please create a new booking.',
                });
            } catch {
                return res.status(200).json({
                    success: true,
                    message: 'Existing payment link returned.',
                    data: {
                        shortUrl: booking.phonePePaymentUrl,
                        id: booking.phonePeMerchantTransactionId,
                    },
                });
            }
        }

        const passenger = await Passenger.findById(req.user._id).select('phone');
        const merchantTransactionId = booking.phonePeMerchantTransactionId
            || createPhonePeTransactionId('QSB');
        const payment = await initiatePhonePePayment({
            merchantTransactionId,
            merchantUserId: req.user._id,
            amountPaise,
            mobileNumber: passenger?.phone,
        });

        booking.phonePeMerchantTransactionId = merchantTransactionId;
        booking.phonePePaymentUrl = payment.paymentUrl;
        await booking.save();

        return res.status(200).json({
            success: true,
            message: 'Payment link created.',
            data: {
                shortUrl: payment.paymentUrl,
                id: merchantTransactionId,
            },
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: 'Could not create payment link.',
            error: error.message,
        });
    }
};

// ─── GET /api/app/my-bookings ───
const getMyBookings = async (req, res) => {
    try {
        const bookings = await Booking.find({
            customerId: req.user._id,
            bookingStatus: { $in: ['Confirmed', 'Boarded', 'Cancelled'] },
        })
            .populate({
                path: 'scheduleId',
                populate: [
                    { path: 'routeId', select: 'routeName source destination stops totalTime' },
                    { path: 'busId', select: 'busName busNumber busType amenities' },
                ],
            })
            .populate(passengerJourneyPopulation('journeyInstanceId'))
            .populate({
                path: 'returnScheduleId',
                populate: [
                    { path: 'routeId', select: 'routeName source destination stops totalTime' },
                    { path: 'busId', select: 'busName busNumber busType amenities' },
                    { path: 'driverId', select: 'name phone' },
                ],
            })
            .populate(passengerJourneyPopulation('returnJourneyInstanceId'))
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            count: bookings.length,
            data: (await attachPassengerJourneySummaries(bookings)).map(presentPassengerBooking),
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to fetch bookings.',
            error: error.message,
        });
    }
};

// ─── POST /api/app/cancel-ticket (Partial Cancellation) ───
const cancelTicket = async (req, res) => {
    try {
        const { bookingId, seatsToCancel } = req.body;

        if (!bookingId) {
            return res.status(400).json({ success: false, message: 'bookingId is required.' });
        }

        const booking = await Booking.findOne({ _id: bookingId, customerId: req.user._id });
        if (!booking) {
            return res.status(404).json({ success: false, message: 'Booking not found.' });
        }
        if (booking.entitlementVersion === 2 && booking.rideReservationId) {
            return res.status(409).json({
                success: false, code: 'VERSIONED_CANCELLATION_REQUIRED',
                message: 'Open Manage Ride for the current cancellation quote and fee.',
                data: { reservationId: booking.rideReservationId, nextAction: 'OPEN_MANAGE_RIDE' }
            });
        }

        if (booking.bookingStatus === 'Cancelled') {
            return res.status(400).json({ success: false, message: 'Booking is already cancelled.' });
        }

        if (!['Confirmed', 'Pending'].includes(booking.bookingStatus)) {
            return res.status(400).json({
                success: false,
                message: 'Only confirmed or pending bookings can be cancelled.',
            });
        }

        // Validation 1: Check isCancellationAllowed on the Schedule
        const schedule = await Schedule.findById(booking.scheduleId);
        if (!schedule) {
            return res.status(404).json({ success: false, message: 'Schedule not found.' });
        }

        if (schedule.isCancellationAllowed === false) {
            return res.status(400).json({
                success: false,
                message: 'Cancellations are not allowed for this trip by the operator.',
            });
        }

        // Validation 2: passenger cancellation/refund requires at least 30 minutes notice before scheduled departure.
        const scheduledStart = await resolveBookingScheduledStart(booking, schedule);
        if (!isPassengerRefundEligible(scheduledStart)) {
            return res.status(400).json({
                success: false,
                message: PASSENGER_REFUND_POLICY_MESSAGE,
            });
        }
        // Determine which seats to cancel
        const seatsToCancelList =
            Array.isArray(seatsToCancel) && seatsToCancel.length > 0
                ? seatsToCancel.map((s) => String(s).trim())
                : booking.seatNumbers.map((s) => s.seatNumber);

        const validSeatNums = booking.seatNumbers.map((s) => s.seatNumber);
        const invalidSeats = seatsToCancelList.filter((s) => !validSeatNums.includes(s));
        if (invalidSeats.length > 0) {
            return res.status(400).json({
                success: false,
                message: `Seat(s) not found in this booking: ${invalidSeats.join(', ')}`,
            });
        }

        const alreadyCancelled = seatsToCancelList.filter((s) => {
            const seat = booking.seatNumbers.find((sn) => sn.seatNumber === s);
            return seat?.status === 'Cancelled';
        });
        if (alreadyCancelled.length > 0) {
            return res.status(400).json({
                success: false,
                message: `Seat(s) already cancelled: ${alreadyCancelled.join(', ')}`,
            });
        }

        const cancellation = await requestBookingRefund({
            bookingId,
            seatNumbers: seatsToCancelList,
            source: REFUND_SOURCE.PASSENGER,
            reason: 'Passenger ticket cancellation',
            requestedBy: req.user._id,
            cancellationFee: 35,
        });
        const refundInitiated = Boolean(cancellation.refundInitiated);
        const refundAmount = Number(cancellation.refundAmount || 0);
        const refundStatus = cancellation.refund?.status || 'NONE';
        const feeDeducted = Number(cancellation.cancellationFee || 0);
        const refundMessage = !refundInitiated
            ? (feeDeducted > 0 ? ` A ₹${feeDeducted} cancellation fee was deducted. No net refund applicable.` : '')
            : refundStatus === REFUND_STATUS.FAILED
                ? ' The refund could not be completed automatically. Please contact QuickShuttle support.'
                : ` A ₹${feeDeducted || 35} cancellation fee was deducted. Net refund of ₹${refundAmount} has been credited instantly to your QuickShuttle wallet.`;
        const updatedBooking = cancellation.booking || (await Booking.findById(bookingId));
        const allCancelled = updatedBooking.seatNumbers.every((seat) => seat.status === 'Cancelled');

        const cancellationScheduleData = await Schedule.findById(updatedBooking.scheduleId)
            .populate('routeId')
            .populate('busId')
            .populate('driverId');
        await createPassengerNotification({
            passengerId: updatedBooking.customerId,
            type: NOTIFICATION_TYPES.BOOKING_CANCELLED,
            title: allCancelled ? 'Booking Cancelled' : 'Seats Cancelled',
            message: `${seatsToCancelList.length} seat(s) cancelled.${refundMessage}`,
            data: buildBookingNotificationData(updatedBooking, cancellationScheduleData, {
                cancelledSeats: seatsToCancelList.join(','),
                refundAmount: refundInitiated ? String(refundAmount) : '0',
                refundStatus,
                refundId: cancellation.refund?._id || '',
                action: refundInitiated ? 'TRACK_REFUND' : 'VIEW_BOOKING',
            }),
        }).catch(() => null);

        try {
            const passenger = await Passenger.findById(updatedBooking.customerId).select('email').lean();
            if (passenger?.email && String(passenger.email).trim()) {
                await sendCancellationAlert(passenger.email, {
                    pnrNumber: updatedBooking.pnrNumber,
                    seats: seatsToCancelList.join(', '),
                    refundAmount: refundInitiated ? String(refundAmount) : '0',
                    cancellationFee: feeDeducted ? String(feeDeducted) : '0',
                    route: cancellationScheduleData?.route?.title || [cancellationScheduleData?.route?.source, cancellationScheduleData?.route?.destination].filter(Boolean).join(' to ') || '',
                });
            }
        } catch (_emailError) {
            // Email delivery is non-fatal after cancellation/refund processing.
        }
        await notifyRefundOutcome(cancellation.refund).catch(() => null);

        return res.status(200).json({
            success: true,
            message: `${seatsToCancelList.length} seat(s) cancelled successfully.${refundMessage}`,
            data: {
                bookingId,
                cancelledSeats: seatsToCancelList,
                bookingStatus: updatedBooking.bookingStatus,
                refundInitiated,
                refundAmount,
                cancellationFee: feeDeducted,
                refundId: cancellation.refund?._id,
                refundStatus,
            },
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: 'Cancellation failed.',
            error: error.message,
        });
    }
};

// ─── POST /api/app/change-seat ───
const changeBookingSeat = async (req, res) => {
    try {
        const { bookingId, pnrNumber, newSeatNumber, oldSeatNumber } = req.body;
        const targetNewSeat = String(newSeatNumber || '').trim().toUpperCase();
        if (!targetNewSeat) {
            return res.status(400).json({ success: false, message: 'New seat number is required.' });
        }

        if (!bookingId && !pnrNumber) {
            return res.status(400).json({ success: false, message: 'Booking ID or PNR is required.' });
        }

        let booking = null;
        if (bookingId && mongoose.Types.ObjectId.isValid(bookingId)) {
            booking = await Booking.findOne({
                customerId: req.user._id,
                $or: [{ _id: bookingId }, { rideReservationId: bookingId }],
            }).populate('scheduleId');
        }
        if (!booking && pnrNumber) {
            booking = await Booking.findOne({
                customerId: req.user._id,
                pnrNumber: normalizePNR(pnrNumber),
            }).populate('scheduleId');
        }
        if (!booking) {
            return res.status(404).json({ success: false, message: 'Booking not found.' });
        }

        if (booking.bookingStatus !== 'Confirmed') {
            return res.status(400).json({ success: false, message: 'Only confirmed bookings can change seats.' });
        }

        const departureTime = booking.passengerPickupAt || booking.departureDate;
        if (departureTime && new Date(departureTime) <= new Date()) {
            return res.status(400).json({ success: false, message: 'Seat change cutoff has passed. The bus has already departed.' });
        }

        const activeSeats = (booking.seatNumbers || []).filter((s) => s.status !== 'Cancelled');
        if (!activeSeats.length) {
            return res.status(400).json({ success: false, message: 'No active seats found on this booking.' });
        }

        let targetSeatEntry = null;
        if (oldSeatNumber) {
            const normalizedOld = String(oldSeatNumber).trim().toUpperCase();
            targetSeatEntry = activeSeats.find((s) => String(s.seatNumber).trim().toUpperCase() === normalizedOld);
        } else {
            targetSeatEntry = activeSeats[0];
        }

        if (!targetSeatEntry) {
            return res.status(400).json({ success: false, message: 'Selected seat to change was not found.' });
        }

        const prevSeatNumber = targetSeatEntry.seatNumber;
        if (prevSeatNumber === targetNewSeat) {
            return res.status(400).json({ success: false, message: `You are already assigned to seat ${targetNewSeat}.` });
        }

        const schedule = booking.scheduleId;
        let busId = schedule?.busId?._id || schedule?.busId;
        if (booking.journeyInstanceId) {
            const journeyInstance = await JourneyInstance.findById(booking.journeyInstanceId).select('busId').lean();
            if (journeyInstance?.busId) busId = journeyInstance.busId;
        }
        const busDoc = await Bus.findById(busId);
        const seatDef = (busDoc?.seatLayout || []).find((s) => String(s.seatNumber).trim().toUpperCase() === targetNewSeat);
        if (!seatDef) {
            return res.status(400).json({ success: false, message: `Seat ${targetNewSeat} does not exist on this bus.` });
        }
        if (String(seatDef.type) === 'No-Seat' || targetNewSeat.startsWith('BLK') || targetNewSeat.startsWith('AIS')) {
            return res.status(400).json({ success: false, message: `Seat ${targetNewSeat} is not a valid passenger seat.` });
        }

        const bookingTripScope = buildBookingTripScope({
            scheduleId: schedule?._id || schedule,
            journeyInstanceId: booking.journeyInstanceId || null,
            entitlementDate: booking.passengerPickupAt || booking.departureDate,
        });

        const isAlreadyBooked = await Booking.exists({
            ...bookingTripScope,
            _id: { $ne: booking._id },
            bookingStatus: { $in: ['Confirmed', 'Boarded'] },
            'seatNumbers.seatNumber': targetNewSeat,
            'seatNumbers.status': { $ne: 'Cancelled' },
        });

        if (isAlreadyBooked) {
            return res.status(409).json({
                success: false,
                message: `Seat ${targetNewSeat} is already booked by another passenger. Please select another seat.`,
            });
        }

        const isLocked = await Booking.exists({
            ...bookingTripScope,
            _id: { $ne: booking._id },
            bookingStatus: 'Pending',
            lockedUntil: { $gt: new Date() },
            'seatNumbers.seatNumber': targetNewSeat,
        });

        if (isLocked) {
            return res.status(409).json({
                success: false,
                message: `Seat ${targetNewSeat} is temporarily on hold. Please select another seat.`,
            });
        }

        targetSeatEntry.seatNumber = targetNewSeat;
        booking.markModified('seatNumbers');
        await booking.save();

        if (schedule?._id) {
            await Schedule.updateOne(
                { _id: schedule._id },
                { $pull: { bookedSeats: prevSeatNumber }, $addToSet: { bookedSeats: targetNewSeat } }
            ).catch(() => null);
        }

        if (booking.rideReservationId) {
            try {
                const { Reservation, InventoryClaim } = require('../ridePlans/models');
                const reservation = await Reservation.findById(booking.rideReservationId);
                if (reservation) {
                    reservation.leg.seatId = targetNewSeat;
                    reservation.markModified('leg');
                    await reservation.save();
                    if (booking.journeyInstanceId) {
                        await InventoryClaim.updateOne(
                            { reservationId: reservation._id, live: true },
                            { $set: { inventoryKey: `${booking.journeyInstanceId}:${targetNewSeat}` } }
                        );
                    }
                }
            } catch (err) {
                console.error('Ride plan reservation seat update error:', err);
            }
        }

        return res.status(200).json({
            success: true,
            message: `Seat successfully updated from ${prevSeatNumber} to ${targetNewSeat}.`,
            data: {
                bookingId: booking._id,
                pnrNumber: booking.pnrNumber,
                oldSeat: prevSeatNumber,
                newSeat: targetNewSeat,
                seatNumbers: booking.seatNumbers,
            },
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: 'Seat update failed.',
            error: error.message,
        });
    }
};

// ─── GET /api/app/tickets/:pnr ───
const getTicketByPNR = async (req, res) => {
    try {
        const pnr = normalizePNR(req.params.pnr);
        if (!pnr) {
            return res.status(400).json({ success: false, message: 'PNR is required.' });
        }

        const booking = await Booking.findOne({ pnrNumber: pnr, customerId: req.user._id })
            .populate({
                path: 'scheduleId',
                populate: [
                    { path: 'routeId' },
                    { path: 'busId' },
                    { path: 'driverId', select: 'name phone' }
                ]
            })
            .populate(passengerJourneyPopulation('journeyInstanceId'))
            .populate({
                path: 'returnScheduleId',
                populate: [
                    { path: 'routeId' },
                    { path: 'busId' },
                    { path: 'driverId', select: 'name phone' },
                ],
            })
            .populate(passengerJourneyPopulation('returnJourneyInstanceId'))
            .populate('customerId', 'name phone email');

        if (!booking) {
            return res.status(404).json({ success: false, message: 'Ticket not found.' });
        }

        const [bookingWithJourneys] = await attachPassengerJourneySummaries([booking]);
        const ticket = presentPassengerBooking(bookingWithJourneys);
        if (!ticket.ticketIssued) {
            return res.status(404).json({
                success: false,
                message: 'Ticket was not issued because the booking is not successfully paid and confirmed.',
            });
        }

        return res.status(200).json({ success: true, data: ticket });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to fetch ticket.', error: error.message });
    }
};

/**
 * GET /api/app/track/:journey_id
 * Returns current location, polyline, and ETA.
 */
const loadTrackingJourneyContext = async (journeyId, populateInstance) => {
    if (!mongoose.Types.ObjectId.isValid(journeyId)) return { instance: null, journey: null };

    let instance = await populateInstance(JourneyInstance.findById(journeyId));
    const journey = instance
        ? await Schedule.findById(instance.scheduleId)
            .populate('routeId')
            .populate('busId')
            .populate('driverId', 'name isOnline')
        : await Schedule.findById(journeyId)
            .populate('routeId')
            .populate('busId')
            .populate('driverId', 'name isOnline');

    if (!instance && journey?.isRecurring) {
        instance = await populateInstance(
            JourneyInstance.findOne({ scheduleId: journey._id, status: 'ONGOING' })
                .sort({ plannedDepartureTime: -1 }),
        );
        if (!instance) {
            const today = getIndiaDayRange(new Date());
            if (today) {
                instance = await populateInstance(
                    JourneyInstance.findOne({
                        scheduleId: journey._id,
                        status: 'SCHEDULED',
                        plannedDepartureTime: { $gte: today.start, $lte: today.end },
                    }).sort({ plannedDepartureTime: 1 }),
                );
            }
        }
    }

    return { instance, journey };
};

const trackJourney = async (req, res) => {
    try {
        const { journey_id } = req.params;
        const { instance, journey } = await loadTrackingJourneyContext(
            journey_id,
            (query) => query
                .populate('routeId')
                .populate('busId')
                .populate('driverId', 'name isOnline'),
        );

        if (!journey) {
            return res.status(404).json({ success: false, message: 'Journey not found.' });
        }

        const departure = instance?.plannedDepartureTime || journey.departureDate;
        const trackingBooking = await findPassengerTrackingBooking({
            passengerId: req.user?._id,
            bookingId: req.query?.bookingId,
            reservationId: req.query?.reservationId,
            scheduleId: journey._id,
            journeyInstanceId: instance?._id || null,
            departure,
        });
        if (!trackingBooking) {
            return res.status(403).json({
                success: false,
                message: 'Live tracking is available only for your active booked trip.',
            });
        }

        const progress = getPassengerJourneyProgress(journey, instance);
        const location = getPassengerJourneyLocation(journey, instance);
        const route = instance?.routeId || journey.routeId;

        res.status(200).json({
            success: true,
            data: {
                journeyId: String(instance?._id || journey._id),
                scheduleId: String(journey._id),
                ...location,
                status: progress.scheduleStatus,
                polyline: route?.polylineData,
                route,
                routeId: route,
                source: route?.source,
                destination: route?.destination,
                departureDate: instance?.plannedDepartureTime || journey.departureDate,
                arrivalDate: instance?.plannedArrivalTime || journey.arrivalDate,
                driver: instance?.driverId || journey.driverId,
                bus: instance?.busId || journey.busId,
                stops: route?.stops || [],
                current_stop_index: progress.current_stop_index,
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to fetch tracking data.', error: error.message });
    }
};

/**
 * GET /api/app/trips/:tripId/route-data
 * Returns route details (stops, polyline) for a specific trip (Schedule).
 */
const getTripRouteData = async (req, res) => {
    try {
        const { tripId } = req.params;
        const { instance, journey: trip } = await loadTrackingJourneyContext(
            tripId,
            (query) => query.populate('routeId'),
        );

        if (!trip) {
            return res.status(404).json({ success: false, message: 'Trip not found.' });
        }

        const departure = instance?.plannedDepartureTime || trip.departureDate;
        const trackingBooking = await findPassengerTrackingBooking({
            passengerId: req.user?._id,
            bookingId: req.query?.bookingId,
            reservationId: req.query?.reservationId,
            scheduleId: trip._id,
            journeyInstanceId: instance?._id || null,
            departure,
        });
        if (!trackingBooking) {
            return res.status(403).json({
                success: false,
                message: 'Route tracking is available only for your active booked trip.',
            });
        }

        const route = instance?.routeId || trip.routeId;
        const routeStops = Array.isArray(route?.stops) ? route.stops : [];
        const progress = getPassengerJourneyProgress(trip, instance);
        const fallbackTotalTime = routeStops.reduce(
            (acc, s) => acc + (Math.max(0, Math.round(Number(s?.time_from_prev_mins) || 0))),
            0,
        );
        res.status(200).json({
            success: true,
            data: {
                route,
                routeId: route,
                source: route?.source,
                destination: route?.destination,
                stops: routeStops,
                totalTime: Number(route?.totalTime) || fallbackTotalTime,
                polyline: route?.polylineData,
                ...getPassengerJourneyLocation(trip, instance),
                current_stop_index: progress.current_stop_index,
                status: progress.scheduleStatus,
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to fetch trip route data.', error: error.message });
    }
};

// ═══════════════════════════════════════════════
//  MODULE 8: Quick Rebook — Recent Trips
// ═══════════════════════════════════════════════

// GET /api/app/my-bookings/recent
const getRecentBookings = async (req, res) => {
    try {
        const bookings = await Booking.find({
            customerId: req.user._id,
            bookingStatus: { $in: ['Confirmed', 'Boarded'] },
        })
            .sort({ createdAt: -1 })
            .limit(20)
            .populate({
                path: 'scheduleId',
                select: 'routeId departureDate',
                populate: { path: 'routeId', select: 'routeName source destination baseFare totalTime' },
            });

        // Deduplicate by routeId — keep most recent per route, max 3
        const seen = new Set();
        const recent = [];
        for (const b of bookings) {
            const rid = String(b.scheduleId?.routeId?._id || '');
            if (rid && !seen.has(rid)) {
                seen.add(rid);
                recent.push(b);
            }
            if (recent.length >= 3) break;
        }

        return res.status(200).json({ success: true, data: recent });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to fetch recent bookings.', error: error.message });
    }
};

module.exports = {
    searchBuses,
    getBusLayoutAndAvailability,
    createBooking,
    verifyPayment,
    createPaymentShareLink,
    getMyBookings,
    cancelTicket,
    changeBookingSeat,
    getAvailableRoutes,
    getScheduledTrips,
    getTicketByPNR,
    trackJourney,
    getTripRouteData,
    getRecentBookings,
};
