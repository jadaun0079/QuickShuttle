const Offer = require('../models/Offer');
const Passenger = require('../models/Passenger');
const Booking = require('../models/Booking');
const { createPassengerNotification, NOTIFICATION_TYPES } = require('../utils/passengerNotificationHelper');

const normalizePromoCode = (value) => String(value || '').trim().toUpperCase();

const toNumberOrUndefined = (value) => {
    if (value === undefined) return undefined;
    if (value === null || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : value;
};

const buildOfferPayload = (body = {}) => {
    const payload = {};

    if (body.offerName !== undefined) payload.offerName = String(body.offerName).trim();
    if (body.promoCode !== undefined) payload.promoCode = normalizePromoCode(body.promoCode);
    if (body.discountType !== undefined) payload.discountType = body.discountType;

    const discountValue = toNumberOrUndefined(body.discountValue);
    if (discountValue !== undefined) payload.discountValue = discountValue;

    const maxDiscountAmount = toNumberOrUndefined(body.maxDiscountAmount);
    if (maxDiscountAmount !== undefined) payload.maxDiscountAmount = maxDiscountAmount;

    const minJourneyValue = toNumberOrUndefined(body.minJourneyValue);
    if (minJourneyValue !== undefined) payload.minJourneyValue = minJourneyValue;

    if (body.targetAudience !== undefined) payload.targetAudience = body.targetAudience;

    if (body.applicableUsers !== undefined) {
        if (Array.isArray(body.applicableUsers)) {
            payload.applicableUsers = body.applicableUsers.filter(Boolean);
        } else {
            payload.applicableUsers = [];
        }
    }

    const usageLimitPerUser = toNumberOrUndefined(body.usageLimitPerUser);
    if (usageLimitPerUser !== undefined) payload.usageLimitPerUser = usageLimitPerUser;

    if (body.validFrom !== undefined) payload.validFrom = body.validFrom;
    if (body.validTo !== undefined) payload.validTo = body.validTo;

    if (body.isActive !== undefined) payload.isActive = Boolean(body.isActive);

    if (body.validRoutes !== undefined) {
        payload.validRoutes = Array.isArray(body.validRoutes)
            ? body.validRoutes.filter(Boolean)
            : [];
    }

    const maxTotalUses = toNumberOrUndefined(body.maxTotalUses);
    if (maxTotalUses !== undefined) payload.maxTotalUses = maxTotalUses;

    return payload;
};

const validateFlatDiscountRange = (offerData = {}) => {
    if (offerData.discountType !== 'FLAT') return null;

    const discountValue = Number(offerData.discountValue);
    const minJourneyValue = Number(offerData.minJourneyValue || 0);

    if (!Number.isFinite(discountValue) || discountValue <= 0) return null;
    if (!Number.isFinite(minJourneyValue) || minJourneyValue <= discountValue) {
        return 'For FLAT offers, minimum journey value must be greater than discount value.';
    }

    return null;
};

const buildOfferProjection = () =>
    'offerName promoCode discountType discountValue maxDiscountAmount minJourneyValue validFrom validTo targetAudience applicableUsers validRoutes maxTotalUses currentTotalUses usageLimitPerUser isActive createdAt updatedAt';

const buildOfferNotificationContent = (offer) => ({
    title: 'New Offer Available',
    message: `${offer.offerName || 'Special offer'} - use code ${offer.promoCode}`,
});

/** Full snapshot on each passenger notification so the app can render offer details without an extra fetch. */
const buildOfferNotificationData = (offerDoc) => {
    const o = offerDoc.toObject ? offerDoc.toObject() : { ...offerDoc };
    const id = o._id || offerDoc._id;
    return {
        offerId: String(id),
        promoCode: o.promoCode,
        offerName: o.offerName || '',
        discountType: o.discountType,
        discountValue: o.discountValue,
        maxDiscountAmount: o.maxDiscountAmount ?? null,
        minJourneyValue: o.minJourneyValue ?? 0,
        validFrom: o.validFrom ? new Date(o.validFrom).toISOString() : null,
        validTo: o.validTo ? new Date(o.validTo).toISOString() : null,
        usageLimitPerUser: o.usageLimitPerUser ?? null,
        targetAudience: o.targetAudience || 'ALL',
        isActive: o.isActive !== false,
        createdAt: o.createdAt ? new Date(o.createdAt).toISOString() : null,
        updatedAt: o.updatedAt ? new Date(o.updatedAt).toISOString() : null,
    };
};

const OFFER_NOTIFICATION_BATCH_SIZE = 25;

const resolveOfferAudiencePassengers = async (offerDoc) => {
    const targetAudience = String(offerDoc?.targetAudience || 'ALL').toUpperCase();
    const activeQuery = { isActive: true };

    if (targetAudience === 'SPECIFIC') {
        const targetIds = (offerDoc.applicableUsers || []).map((id) => String(id)).filter(Boolean);
        if (!targetIds.length) return [];
        return Passenger.find({ ...activeQuery, _id: { $in: targetIds } }).select('_id offerPushEnabled').lean();
    }

    if (targetAudience === 'NEW_USERS') {
        const bookedIds = await Booking.distinct('customerId', {
            bookingStatus: { $in: ['Confirmed', 'Boarded'] },
            customerId: { $ne: null },
        });
        return Passenger.find({ ...activeQuery, _id: { $nin: bookedIds } }).select('_id offerPushEnabled').lean();
    }

    if (targetAudience === 'REGULAR_USERS') {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        const rows = await Booking.aggregate([
            {
                $match: {
                    bookingStatus: { $in: ['Confirmed', 'Boarded'] },
                    createdAt: { $gte: thirtyDaysAgo },
                    customerId: { $ne: null },
                },
            },
            { $group: { _id: '$customerId', count: { $sum: 1 } } },
            { $match: { count: { $gte: 2 } } },
        ]);
        const ids = rows.map((row) => row._id).filter(Boolean);
        if (!ids.length) return [];
        return Passenger.find({ ...activeQuery, _id: { $in: ids } }).select('_id offerPushEnabled').lean();
    }

    if (targetAudience === 'DORMANT_USERS') {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        const [everBookedIds, recentlyBookedIds] = await Promise.all([
            Booking.distinct('customerId', {
                bookingStatus: { $in: ['Confirmed', 'Boarded'] },
                customerId: { $ne: null },
            }),
            Booking.distinct('customerId', {
                bookingStatus: { $in: ['Confirmed', 'Boarded'] },
                createdAt: { $gte: thirtyDaysAgo },
                customerId: { $ne: null },
            }),
        ]);
        return Passenger.find({
            ...activeQuery,
            _id: { $in: everBookedIds, $nin: recentlyBookedIds },
        }).select('_id offerPushEnabled').lean();
    }

    return Passenger.find(activeQuery).select('_id offerPushEnabled').lean();
};

const notifyPassengersForOffer = async (offerDoc) => {
    if (!offerDoc?.isActive) {
        return { targeted: 0, created: 0, pushSent: 0, pushDisabled: 0, missingToken: 0, pushFailed: 0 };
    }

    const { title, message } = buildOfferNotificationContent(offerDoc);
    const data = buildOfferNotificationData(offerDoc);
    const passengers = await resolveOfferAudiencePassengers(offerDoc);
    let created = 0;
    let pushSent = 0;
    let pushDisabled = 0;
    let missingToken = 0;
    let pushFailed = 0;
    const failureReasons = {};

    for (let i = 0; i < passengers.length; i += OFFER_NOTIFICATION_BATCH_SIZE) {
        const batch = passengers.slice(i, i + OFFER_NOTIFICATION_BATCH_SIZE);
        const results = await Promise.allSettled(
            batch.map((passenger) => createPassengerNotification({
                passengerId: passenger._id,
                type: NOTIFICATION_TYPES.OFFER,
                title,
                message,
                data,
                deeplink: `/offers/${encodeURIComponent(String(data.offerId))}`,
                push: passenger.offerPushEnabled === true,
            })),
        );
        results.forEach((result) => {
            if (result.status !== 'fulfilled' || !result.value) {
                pushFailed += 1;
                const reason = result.reason?.message || 'notification-create-failed';
                failureReasons[reason] = (failureReasons[reason] || 0) + 1;
                return;
            }

            created += 1;
            const delivery = result.value?.$locals?.pushDelivery;
            if (delivery?.reason === 'disabled') {
                pushDisabled += 1;
                return;
            }
            if (!delivery?.hasToken) {
                missingToken += 1;
                return;
            }
            if (delivery.sent) {
                pushSent += 1;
                return;
            }
            pushFailed += 1;
            const reason = delivery.reason || 'push-failed';
            failureReasons[reason] = (failureReasons[reason] || 0) + 1;
        });
    }

    return {
        targeted: passengers.length,
        created,
        pushSent,
        pushDisabled,
        missingToken,
        pushFailed,
        failureReasons,
    };
};

/**
 * Behavioral segmentation check — validates user eligibility based on booking history.
 * Returns null if eligible, or an error string if not.
 */
const checkBehavioralSegmentation = async (targetAudience, userId) => {
    if (!userId) return 'User ID is required for this offer.';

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
            Booking.countDocuments({
                customerId: userId,
                bookingStatus: { $in: ['Confirmed', 'Boarded'] },
            }),
            Booking.countDocuments({
                customerId: userId,
                bookingStatus: { $in: ['Confirmed', 'Boarded'] },
                createdAt: { $gte: thirtyDaysAgo },
            }),
        ]);
        if (totalCount === 0) return 'This offer is only for returning users.';
        if (recentCount > 0) return 'This offer is for users who haven\'t booked recently.';
        return null;
    }

    return null;
};

const calculateDiscount = (offer, bookingAmount) => {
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

// POST /api/offers
const createOffer = async (req, res) => {
    try {
        const payload = buildOfferPayload(req.body);
        const flatDiscountError = validateFlatDiscountRange(payload);
        if (flatDiscountError) {
            return res.status(400).json({
                success: false,
                message: flatDiscountError,
            });
        }

        const offer = await Offer.create(payload);
        let notificationSummary = {
            targeted: 0,
            created: 0,
            pushSent: 0,
            pushDisabled: 0,
            missingToken: 0,
            pushFailed: 0,
        };
        try {
            notificationSummary = await notifyPassengersForOffer(offer);
        } catch (notificationError) {
            notificationSummary = {
                targeted: 0,
                created: 0,
                pushSent: 0,
                pushDisabled: 0,
                missingToken: 0,
                pushFailed: 0,
                error: notificationError.message,
            };
            console.warn('[Offers] Passenger notification broadcast failed:', notificationError.message);
        }

        res.status(201).json({
            success: true,
            message: 'Offer created successfully.',
            data: offer,
            notificationSummary,
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: 'Promo code already exists. Please use a different code.',
            });
        }

        if (error.name === 'ValidationError' || error.name === 'CastError') {
            return res.status(400).json({
                success: false,
                message: error.message,
            });
        }

        res.status(500).json({
            success: false,
            message: 'Failed to create offer.',
            error: error.message,
        });
    }
};

// GET /api/offers/admin
const getAllOffersForAdmin = async (req, res) => {
    try {
        const offers = await Offer.find()
            .populate('applicableUsers', 'name phone email')
            .populate('validRoutes', 'routeName source destination')
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            count: offers.length,
            data: offers,
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to fetch offers.',
            error: error.message,
        });
    }
};

// PUT /api/offers/:id
const updateOffer = async (req, res) => {
    try {
        const payload = buildOfferPayload(req.body);
        const existingOffer = await Offer.findById(req.params.id).lean();

        if (!existingOffer) {
            return res.status(404).json({
                success: false,
                message: 'Offer not found.',
            });
        }

        const flatDiscountError = validateFlatDiscountRange({
            ...existingOffer,
            ...payload,
        });
        if (flatDiscountError) {
            return res.status(400).json({
                success: false,
                message: flatDiscountError,
            });
        }

        const offer = await Offer.findByIdAndUpdate(req.params.id, payload, {
            returnDocument: 'after',
            runValidators: true,
        });

        res.status(200).json({
            success: true,
            message: 'Offer updated successfully.',
            data: offer,
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: 'Promo code already exists. Please use a different code.',
            });
        }

        if (error.name === 'ValidationError' || error.name === 'CastError') {
            return res.status(400).json({
                success: false,
                message: error.message,
            });
        }

        res.status(500).json({
            success: false,
            message: 'Failed to update offer.',
            error: error.message,
        });
    }
};

// DELETE /api/offers/:id
const deleteOffer = async (req, res) => {
    try {
        const offer = await Offer.findByIdAndDelete(req.params.id);

        if (!offer) {
            return res.status(404).json({
                success: false,
                message: 'Offer not found.',
            });
        }

        res.status(200).json({
            success: true,
            message: 'Offer deleted successfully.',
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to delete offer.',
            error: error.message,
        });
    }
};

// PATCH /api/offers/:id/toggle
const toggleOfferStatus = async (req, res) => {
    try {
        const offer = await Offer.findById(req.params.id);

        if (!offer) {
            return res.status(404).json({
                success: false,
                message: 'Offer not found.',
            });
        }

        offer.isActive = !offer.isActive;
        await offer.save();

        res.status(200).json({
            success: true,
            message: `Offer ${offer.isActive ? 'enabled' : 'disabled'} successfully.`,
            data: offer,
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to toggle offer status.',
            error: error.message,
        });
    }
};

// POST /api/offers/validate
const validateOffer = async (req, res) => {
    try {
        const { userId, bookingAmount, routeId } = req.body;
        const promoCode = normalizePromoCode(req.body.promoCode);
        const amount = Number(bookingAmount);

        if (!promoCode) {
            return res.status(400).json({
                success: false,
                message: 'Promo code is required.',
            });
        }

        if (!Number.isFinite(amount) || amount <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Booking amount must be a valid positive number.',
            });
        }

        const offer = await Offer.findOne({ promoCode });
        if (!offer) {
            return res.status(404).json({
                success: false,
                message: 'Invalid promo code.',
            });
        }

        if (!offer.isActive) {
            return res.status(400).json({
                success: false,
                message: 'This offer is currently inactive.',
            });
        }

        const now = new Date();
        if (offer.validFrom && now < offer.validFrom) {
            return res.status(400).json({
                success: false,
                message: 'This offer is not active yet.',
            });
        }

        if (offer.validTo && now > offer.validTo) {
            return res.status(400).json({
                success: false,
                message: 'This offer has expired.',
            });
        }

        // ── Global cap check ──
        if (offer.maxTotalUses != null && offer.currentTotalUses >= offer.maxTotalUses) {
            return res.status(400).json({
                success: false,
                message: 'Offer fully claimed.',
            });
        }

        // ── Route check ──
        if (Array.isArray(offer.validRoutes) && offer.validRoutes.length > 0) {
            const normalizedRouteId = String(routeId || '').trim();
            if (!normalizedRouteId) {
                return res.status(400).json({
                    success: false,
                    message: 'Route information is required to apply this offer.',
                });
            }
            const isRouteValid = offer.validRoutes.some(
                (rid) => String(rid) === normalizedRouteId
            );
            if (!isRouteValid) {
                return res.status(400).json({
                    success: false,
                    message: 'Offer not applicable on this route.',
                });
            }
        }

        // ── Behavioral segmentation check ──
        if (['NEW_USERS', 'REGULAR_USERS', 'DORMANT_USERS'].includes(offer.targetAudience)) {
            const segError = await checkBehavioralSegmentation(offer.targetAudience, userId);
            if (segError) {
                return res.status(403).json({
                    success: false,
                    message: segError,
                });
            }
        }

        if (offer.targetAudience === 'SPECIFIC') {
            const normalizedUserId = String(userId || '').trim();
            if (!normalizedUserId) {
                return res.status(400).json({
                    success: false,
                    message: 'User ID is required for this promo code.',
                });
            }

            const isAllowedUser = offer.applicableUsers.some(
                (id) => String(id) === normalizedUserId
            );

            if (!isAllowedUser) {
                return res.status(403).json({
                    success: false,
                    message: 'This promo code is not applicable for this passenger.',
                });
            }
        }

        if (amount < Number(offer.minJourneyValue || 0)) {
            return res.status(400).json({
                success: false,
                message: `Minimum journey value of ₹${offer.minJourneyValue} is required for this offer.`,
            });
        }

        if (userId && Number(offer.usageLimitPerUser) > 0) {
            const usageCount = await Booking.countDocuments({
                customerId: userId,
                appliedPromoCode: offer.promoCode,
                bookingStatus: { $in: ['Confirmed', 'Boarded'] },
            });

            if (usageCount >= Number(offer.usageLimitPerUser)) {
                return res.status(400).json({
                    success: false,
                    message: 'Promo code usage limit reached for this passenger.',
                });
            }
        }

        const { discountAmount, finalAmount } = calculateDiscount(offer, amount);

        res.status(200).json({
            success: true,
            message: 'Offer applied successfully.',
            data: {
                offerId: offer._id,
                offerName: offer.offerName,
                promoCode: offer.promoCode,
                discountType: offer.discountType,
                discountValue: offer.discountValue,
                bookingAmount: Number(amount.toFixed(2)),
                discountAmount,
                finalAmount,
            },
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to validate offer.',
            error: error.message,
        });
    }
};

// GET /api/app/offers  (public, no auth)
const getPublicOffers = async (req, res) => {
    try {
        const now = new Date();
        const offers = await Offer.find({
            isActive: true,
            validTo: { $gte: now },
            targetAudience: 'ALL',
        })
            .select(buildOfferProjection())
            .populate('validRoutes', 'routeName source destination')
            .sort({ createdAt: -1 });

        const filtered = offers.filter((o) => {
            if (o.maxTotalUses == null) return true;
            return (o.currentTotalUses || 0) < o.maxTotalUses;
        });

        return res.status(200).json({ success: true, data: filtered });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to fetch offers.', error: error.message });
    }
};

// GET /api/app/offers/me (auth) — dynamic behavioral filtering
const getPassengerOffers = async (req, res) => {
    try {
        const now = new Date();
        const passengerId = String(req.user?._id || '').trim();
        if (!passengerId) {
            return res.status(401).json({ success: false, message: 'Unauthorized.' });
        }

        // Fetch all active, non-expired offers
        const allOffers = await Offer.find({
            isActive: true,
            validTo: { $gte: now },
        })
            .select(buildOfferProjection())
            .populate('validRoutes', 'routeName source destination')
            .sort({ createdAt: -1 });

        // Pre-compute booking counts for behavioral segmentation
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        const [totalBookings, recentBookings] = await Promise.all([
            Booking.countDocuments({
                customerId: req.user._id,
                bookingStatus: { $in: ['Confirmed', 'Boarded'] },
            }),
            Booking.countDocuments({
                customerId: req.user._id,
                bookingStatus: { $in: ['Confirmed', 'Boarded'] },
                createdAt: { $gte: thirtyDaysAgo },
            }),
        ]);

        const isNewUser = totalBookings === 0;
        const isRegularUser = recentBookings >= 2;
        const isDormantUser = totalBookings > 0 && recentBookings === 0;

        const eligible = allOffers.filter((offer) => {
            // Global cap check
            if (offer.maxTotalUses != null && (offer.currentTotalUses || 0) >= offer.maxTotalUses) {
                return false;
            }

            const ta = offer.targetAudience;

            if (ta === 'ALL') return true;
            if (ta === 'NEW_USERS') return isNewUser;
            if (ta === 'REGULAR_USERS') return isRegularUser;
            if (ta === 'DORMANT_USERS') return isDormantUser;
            if (ta === 'SPECIFIC') {
                return (offer.applicableUsers || []).some(
                    (id) => String(id) === passengerId
                );
            }
            return false;
        });

        // ── Per-user usage limit check ─────────────────────────────────────
        // Count how many times this user has already used each promo code.
        const usedBookings = await Booking.find({
            customerId: req.user._id,
            bookingStatus: { $in: ['Confirmed', 'Boarded'] },
            appliedPromoCode: { $exists: true, $ne: null },
        }).select('appliedPromoCode').lean();

        const usageByCode = {};
        usedBookings.forEach((b) => {
            if (b.appliedPromoCode) {
                usageByCode[b.appliedPromoCode] = (usageByCode[b.appliedPromoCode] || 0) + 1;
            }
        });

        const eligibleWithFlags = eligible.map((offer) => {
            const obj = offer.toObject ? offer.toObject() : { ...offer._doc, ...offer };
            const limit = Number(offer.usageLimitPerUser);
            const used = usageByCode[offer.promoCode] || 0;
            obj.isExhaustedForUser = limit > 0 && used >= limit;
            return obj;
        });

        return res.status(200).json({ success: true, data: eligibleWithFlags });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to fetch offers.', error: error.message });
    }
};

const getPassengerBookingStats = async (passengerId) => {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const [totalBookings, recentBookings] = await Promise.all([
        Booking.countDocuments({
            customerId: passengerId,
            bookingStatus: { $in: ['Confirmed', 'Boarded'] },
        }),
        Booking.countDocuments({
            customerId: passengerId,
            bookingStatus: { $in: ['Confirmed', 'Boarded'] },
            createdAt: { $gte: thirtyDaysAgo },
        }),
    ]);

    return { totalBookings, recentBookings };
};

const getPassengerPromoUsage = async (passengerId) => {
    const usedBookings = await Booking.find({
        customerId: passengerId,
        bookingStatus: { $in: ['Confirmed', 'Boarded'] },
        appliedPromoCode: { $exists: true, $ne: null },
    })
        .select('appliedPromoCode')
        .lean();

    const usageByCode = {};
    usedBookings.forEach((booking) => {
        if (booking.appliedPromoCode) {
            usageByCode[booking.appliedPromoCode] = (usageByCode[booking.appliedPromoCode] || 0) + 1;
        }
    });

    return usageByCode;
};

const resolvePassengerOfferAvailability = (offer, { passengerId, totalBookings, recentBookings, usageByCode }) => {
    const now = new Date();

    if (offer.isActive === false) return 'inactive';
    if (offer.validTo && now > new Date(offer.validTo)) return 'expired';
    if (offer.validFrom && now < new Date(offer.validFrom)) return 'not_started';
    if (offer.maxTotalUses != null && (offer.currentTotalUses || 0) >= offer.maxTotalUses) return 'exhausted';

    const isNewUser = totalBookings === 0;
    const isRegularUser = recentBookings >= 2;
    const isDormantUser = totalBookings > 0 && recentBookings === 0;
    const audience = offer.targetAudience;

    if (audience === 'NEW_USERS' && !isNewUser) return 'unavailable';
    if (audience === 'REGULAR_USERS' && !isRegularUser) return 'unavailable';
    if (audience === 'DORMANT_USERS' && !isDormantUser) return 'unavailable';
    if (audience === 'SPECIFIC') {
        const isTargeted = (offer.applicableUsers || []).some((userId) => String(userId) === String(passengerId));
        if (!isTargeted) return 'unavailable';
    }

    const limit = Number(offer.usageLimitPerUser);
    const used = usageByCode[offer.promoCode] || 0;
    if (limit > 0 && used >= limit) return 'exhausted';

    return 'available';
};

// GET /api/app/offers/:id (auth) — single offer with availability status
const getPassengerOfferById = async (req, res) => {
    try {
        const offerId = String(req.params.id || '').trim();
        if (!offerId) {
            return res.status(400).json({
                success: false,
                reason: 'removed',
                message: 'Invalid offer link.',
            });
        }

        const offer = await Offer.findById(offerId)
            .select(buildOfferProjection())
            .populate('validRoutes', 'routeName source destination');

        if (!offer) {
            return res.status(404).json({
                success: false,
                reason: 'removed',
                message: 'This offer has been removed or is no longer available.',
            });
        }

        const passengerId = req.user?._id;
        const [stats, usageByCode] = await Promise.all([
            getPassengerBookingStats(passengerId),
            getPassengerPromoUsage(passengerId),
        ]);

        const availability = resolvePassengerOfferAvailability(offer, {
            passengerId: String(passengerId),
            ...stats,
            usageByCode,
        });

        const payload = offer.toObject ? offer.toObject() : offer;

        return res.status(200).json({
            success: true,
            data: {
                offer: payload,
                availability,
            },
        });
    } catch (error) {
        if (error.name === 'CastError') {
            return res.status(404).json({
                success: false,
                reason: 'removed',
                message: 'This offer has been removed or is no longer available.',
            });
        }

        res.status(500).json({
            success: false,
            message: 'Failed to fetch offer.',
            error: error.message,
        });
    }
};

// GET /api/offers/users
const getCustomerUsers = async (req, res) => {
    try {
        const users = await Passenger.find({ isActive: true })
            .select('name phone email')
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            count: users.length,
            data: users,
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to fetch passengers.',
            error: error.message,
        });
    }
};

module.exports = {
    createOffer,
    getAllOffersForAdmin,
    updateOffer,
    deleteOffer,
    toggleOfferStatus,
    validateOffer,
    getCustomerUsers,
    getPublicOffers,
    getPassengerOffers,
    getPassengerOfferById,
};
