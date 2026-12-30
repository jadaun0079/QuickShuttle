const JourneyInstance = require('../models/JourneyInstance');
const Booking = require('../models/Booking');
const { canUseBookingJourney } = require('./bookingJourneyEligibility');
const {
    combineServiceDateAndClock,
    getServiceDateKey,
    startOfServiceDay,
} = require('./serviceDate');

const DAY_TO_INDEX = {
    mon: 1,
    monday: 1,
    tue: 2,
    tues: 2,
    tuesday: 2,
    wed: 3,
    wednesday: 3,
    thu: 4,
    thur: 4,
    thurs: 4,
    thursday: 4,
    fri: 5,
    friday: 5,
    sat: 6,
    saturday: 6,
    sun: 0,
    sunday: 0,
};

const normalizeDayToken = (value) => String(value || '').trim().toLowerCase();

const getRecurringDaySet = (recurringDays) => {
    const rawDays = Array.isArray(recurringDays) ? recurringDays : [];
    const normalized = rawDays.map(normalizeDayToken).filter(Boolean);

    if (normalized.includes('all days')) {
        return new Set([0, 1, 2, 3, 4, 5, 6]);
    }

    const daySet = new Set();
    normalized.forEach((dayToken) => {
        const idx = DAY_TO_INDEX[dayToken];
        if (Number.isInteger(idx)) daySet.add(idx);
    });
    return daySet;
};

const sameReference = (left, right) =>
    String(left?._id || left || '') === String(right?._id || right || '');

const minuteValue = (value) => {
    const time = new Date(value).getTime();
    return Number.isFinite(time) ? Math.floor(time / 60_000) : null;
};

const buildRecurringInstancePatch = ({
    existing,
    schedule,
    dateOnly,
    serviceDateKey,
    plannedDepartureTime,
    plannedArrivalTime,
    previousSchedule = null,
}) => {
    const patch = {};
    const hasCustomScheduleTime = existing.hasCustomScheduleTime === true;
    const effectiveDateKey = hasCustomScheduleTime
        ? getServiceDateKey(existing.plannedDepartureTime)
        : serviceDateKey;
    if (String(existing.serviceDateKey || '') !== effectiveDateKey) {
        patch.serviceDateKey = effectiveDateKey;
    }

    const journeyStatus = String(existing.status || '').toUpperCase();
    const dutyStatus = String(existing.dutyStatus || '').toUpperCase();
    const canRefreshTemplate =
        journeyStatus === 'SCHEDULED' &&
        !['ACCEPTED', 'COMPLETED', 'CANCELLED_BY_SYSTEM'].includes(dutyStatus);
    if (!canRefreshTemplate) return patch;

    const assignmentPatch = {};
    for (const field of ['routeId', 'busId', 'driverId']) {
        if (previousSchedule && !existing.assignmentOverrides?.includes(field) &&
            sameReference(existing[field], previousSchedule[field]) &&
            !sameReference(existing[field], schedule[field])) {
            assignmentPatch[field] = schedule[field];
        }
    }
    const timingChanged = !hasCustomScheduleTime &&
        Number(existing.scheduleTimingVersion || 0) <= Number(schedule.timingVersion || 0) &&
        !(Number(schedule.timingVersion || 0) > 0 && new Date(existing.plannedDepartureTime) < new Date()) &&
        (minuteValue(existing.plannedDepartureTime) !== minuteValue(plannedDepartureTime) ||
            minuteValue(existing.plannedArrivalTime) !== minuteValue(plannedArrivalTime));
    if (!Object.keys(assignmentPatch).length && !timingChanged) return patch;

    Object.assign(patch, {
        ...assignmentPatch,
        ...(timingChanged ? { date: dateOnly, plannedDepartureTime, plannedArrivalTime, scheduleTimingVersion: schedule.timingVersion || 0 } : {}),
        dutyStatus: 'PENDING',
        attemptCount: 0,
        lastAlertSentAt: null,
        escalationCallPlacedAt: null,
        escalationCallAttemptCount: 0,
        escalationCallSid: null,
        escalationCallStatus: null,
        escalationCallErrorCode: null,
        escalationCallErrorMessage: null,
        escalationCallNextRetryAt: null,
        escalationCallInFlightAt: null,
        escalationChannel: null,
    });
    return patch;
};

const buildRecurringInstanceLookup = (scheduleId, serviceDateKey, dateOnly) => ({
    scheduleId,
    $or: [
        { serviceDateKey },
        { recurrenceDateKey: serviceDateKey },
        { date: dateOnly },
        {
            serviceDateKey: { $in: [null, ''] },
            date: { $gte: dateOnly, $lt: new Date(dateOnly.getTime() + 86400000) },
        },
    ],
});

/**
 * Generate per-day JourneyInstance docs for the next `windowDays` days.
 * Existing instances for the same (scheduleId, date) are preserved (no duplicates).
 */
const generateInstancesForSchedule = async (schedule, opts = {}) => {
    if (!schedule) throw new Error('Schedule is required');

    const {
        windowDays = 14,
        referenceDate = new Date(),
        previousSchedule = null,
    } = opts;

    const masterStatus = String(schedule.status || '').toUpperCase();
    if (masterStatus !== 'ACTIVE') {
        return {
            createdCount: 0,
            skippedCount: 0,
            instances: [],
            reason: 'MASTER_SCHEDULE_INACTIVE',
        };
    }

    const daySet = getRecurringDaySet(schedule.recurringDays);
    if (!daySet.size) {
        return {
            createdCount: 0,
            skippedCount: 0,
            instances: [],
            reason: 'NO_RECURRING_DAYS',
        };
    }

    if (!schedule.departureDate || !schedule.arrivalDate) {
        throw new Error('Schedule must include departureDate and arrivalDate');
    }

    const today = startOfServiceDay(referenceDate);
    const validFrom = schedule.validFrom ? startOfServiceDay(schedule.validFrom) : today;
    const configuredValidUntil = schedule.validUntil
        ? startOfServiceDay(schedule.validUntil)
        : null;
    const validUntil = configuredValidUntil && configuredValidUntil >= validFrom
        ? configuredValidUntil
        : null;

    const startDate = validFrom > today ? validFrom : today;
    const instances = [];
    let createdCount = 0;
    let skippedCount = 0;
    let removedCount = 0;

    for (let offset = 0; offset < windowDays; offset += 1) {
        const dayDate = new Date(startDate.getTime() + offset * 86400000);
        const serviceDateKey = getServiceDateKey(dayDate);

        if (validUntil && dayDate > validUntil) break;
        if (!daySet.has(new Date(serviceDateKey).getUTCDay())) {
            skippedCount += 1;
            continue;
        }

        const dateOnly = startOfServiceDay(dayDate);
        const plannedDepartureTime = combineServiceDateAndClock(
            serviceDateKey,
            schedule.departureDate,
        );
        const templateDurationMs =
            new Date(schedule.arrivalDate).getTime() -
            new Date(schedule.departureDate).getTime();
        const plannedArrivalTime = new Date(
            plannedDepartureTime.getTime() + templateDurationMs,
        );

        const existing = await JourneyInstance.findOne(
            buildRecurringInstanceLookup(schedule._id, serviceDateKey, dateOnly),
        ).select(
            '_id serviceDateKey routeId busId driverId date plannedDepartureTime plannedArrivalTime hasCustomScheduleTime assignmentOverrides status dutyStatus scheduleTimingVersion',
        );

        if (existing) {
            const patch = buildRecurringInstancePatch({
                existing,
                schedule,
                dateOnly,
                serviceDateKey,
                plannedDepartureTime,
                plannedArrivalTime,
                previousSchedule,
            });
            if (Object.keys(patch).length) {
                await JourneyInstance.updateOne({
                    _id: existing._id,
                    plannedDepartureTime: existing.plannedDepartureTime,
                    plannedArrivalTime: existing.plannedArrivalTime,
                }, { $set: patch });
            }
            skippedCount += 1;
            continue;
        }

        const update = {
            $setOnInsert: {
                scheduleId: schedule._id,
                scheduleTimingVersion: schedule.timingVersion || 0,
                serviceDateKey,
                shiftKey: schedule.ridePlanService?.shiftKey || schedule.shiftKey || null,
                routeId: schedule.routeId,
                busId: schedule.busId,
                driverId: schedule.driverId,
                date: dateOnly,
                plannedDepartureTime,
                plannedArrivalTime,
                status: 'SCHEDULED',
                dutyStatus: 'PENDING',
                lastAlertSentAt: null,
                attemptCount: 0,
                escalationCallPlacedAt: null,
                escalationCallAttemptCount: 0,
                escalationCallSid: null,
                escalationCallStatus: null,
                escalationCallErrorCode: null,
                escalationCallErrorMessage: null,
                escalationCallNextRetryAt: null,
                escalationCallInFlightAt: null,
                escalationChannel: null,
            },
        };

        let writeResult;
        try {
            writeResult = await JourneyInstance.updateOne(
                { scheduleId: schedule._id, serviceDateKey },
                update,
                { upsert: true },
            );
        } catch (error) {
            if (Number(error?.code) !== 11000) throw error;
            writeResult = await JourneyInstance.updateOne(
                buildRecurringInstanceLookup(schedule._id, serviceDateKey, dateOnly),
                update,
            );
        }

        const inserted = Boolean(writeResult.upsertedCount);
        if (inserted) {
            createdCount += 1;
        } else {
            skippedCount += 1;
        }
    }

    // Remove stale future scheduled instances that no longer match recurring day config.
    // This keeps admin/day dropdown aligned with current recurringDays selection.
    const endDate = new Date(startDate.getTime() + (windowDays - 1) * 86400000);
    const candidates = await JourneyInstance.find({
        scheduleId: schedule._id,
        date: { $gte: startDate, $lt: new Date(endDate.getTime() + 86400000) },
        status: 'SCHEDULED',
        dutyStatus: 'PENDING',
        hasCustomScheduleTime: { $ne: true },
    }).select('_id date plannedDepartureTime');

    const staleIds = candidates
        .filter((item) => {
            const itemDate = startOfServiceDay(item.date);
            if (validUntil && itemDate > validUntil) return true;
            return !daySet.has(new Date(getServiceDateKey(itemDate)).getUTCDay());
        })
        .map((item) => item._id);

    if (staleIds.length > 0) {
        const bookingState = {
            paymentStatus: 'Completed',
            bookingStatus: { $in: ['Confirmed', 'Boarded'] },
        };
        const [bookedInstanceIds, bookedReturnInstanceIds, monthlyBookings] = await Promise.all([
            Booking.distinct('journeyInstanceId', {
                ...bookingState,
                journeyInstanceId: { $in: staleIds },
            }),
            Booking.distinct('returnJourneyInstanceId', {
                ...bookingState,
                returnJourneyInstanceId: { $in: staleIds },
            }),
            Booking.find({ ...bookingState, planType: 'MONTHLY',
                validUntil: { $gte: startDate }, validFrom: { $lte: endDate },
                $or: [{ scheduleId: schedule._id }, { returnScheduleId: schedule._id }] }).lean(),
        ]);
        const protectedIds = new Set(
            [...bookedInstanceIds, ...bookedReturnInstanceIds].map(String),
        );
        for (const candidate of candidates) {
            if (monthlyBookings.some((booking) => canUseBookingJourney(booking, schedule._id,
                candidate.plannedDepartureTime || candidate.date))) protectedIds.add(String(candidate._id));
        }
        const deletableIds = staleIds.filter((id) => !protectedIds.has(String(id)));
        const deleteResult = await JourneyInstance.deleteMany({
            _id: { $in: deletableIds },
        });
        removedCount = Number(deleteResult.deletedCount) || 0;
    }

    if (createdCount > 0) {
        const created = await JourneyInstance.find({
            scheduleId: schedule._id,
            date: { $gte: startDate, $lt: new Date(endDate.getTime() + 86400000) },
        }).sort({ date: 1 });
        instances.push(...created);
    }

    return {
        createdCount,
        skippedCount,
        removedCount,
        instances,
    };
};

/**
 * Ensures a single JourneyInstance exists for a non-recurring (one-off) master schedule.
 * Driver APIs list journeys from JourneyInstance only; without this row one-off trips never appear.
 */
const ensureOneOffJourneyInstanceForSchedule = async (schedule, { previousSchedule = null } = {}) => {
    if (!schedule) throw new Error('Schedule is required');
    if (schedule.isRecurring) {
        return { ok: true, reason: 'RECURRING_SKIPPED' };
    }

    const masterStatus = String(schedule.status || '').trim().toUpperCase();
    const dateOnly = startOfServiceDay(schedule.departureDate);

    if (masterStatus !== 'ACTIVE') {
        return { ok: true, reason: 'MASTER_INACTIVE_SKIPPED' };
    }

    if (!schedule.departureDate || !schedule.arrivalDate) {
        throw new Error('Schedule must include departureDate and arrivalDate');
    }

    const plannedDepartureTime = new Date(schedule.departureDate);
    const plannedArrivalTime = new Date(schedule.arrivalDate);
    const serviceDateKey = getServiceDateKey(plannedDepartureTime);
    const existing = await JourneyInstance.findOne({ scheduleId: schedule._id })
        .sort({ createdAt: 1 }).lean();
    if (existing) {
        if (previousSchedule && existing.status === 'SCHEDULED' &&
            !['ACCEPTED', 'COMPLETED', 'CANCELLED_BY_SYSTEM'].includes(existing.dutyStatus)) {
            const customTime = minuteValue(existing.plannedDepartureTime) !== minuteValue(previousSchedule.departureDate) ||
                minuteValue(existing.plannedArrivalTime) !== minuteValue(previousSchedule.arrivalDate);
            const patch = buildRecurringInstancePatch({
                existing: { ...existing, hasCustomScheduleTime: customTime },
                schedule, previousSchedule, dateOnly, serviceDateKey, plannedDepartureTime, plannedArrivalTime,
            });
            if (Object.keys(patch).length) await JourneyInstance.updateOne({ _id: existing._id,
                plannedDepartureTime: existing.plannedDepartureTime,
                plannedArrivalTime: existing.plannedArrivalTime }, { $set: patch });
        }
        return { ok: true, reason: 'PRESERVED' };
    }
    await JourneyInstance.updateOne(
        { scheduleId: schedule._id, date: dateOnly },
        {
            $setOnInsert: {
                scheduleTimingVersion: schedule.timingVersion || 0,
                routeId: schedule.routeId,
                busId: schedule.busId,
                driverId: schedule.driverId,
                shiftKey: schedule.ridePlanService?.shiftKey || schedule.shiftKey || null,
                plannedDepartureTime,
                plannedArrivalTime,
                serviceDateKey,
                status: 'SCHEDULED',
                dutyStatus: String(schedule.dutyStatus || 'PENDING').toUpperCase(),
                lastAlertSentAt: schedule.lastAlertSentAt || null,
                attemptCount: Number(schedule.attemptCount) || 0,
                escalationCallPlacedAt: null,
                escalationCallAttemptCount: 0,
                escalationCallSid: null,
                escalationCallStatus: null,
                escalationCallErrorCode: null,
                escalationCallErrorMessage: null,
                escalationCallNextRetryAt: null,
                escalationCallInFlightAt: null,
                escalationChannel: null,
            },
        },
        { upsert: true },
    );

    return { ok: true, reason: 'UPSERTED' };
};

module.exports = {
    buildRecurringInstanceLookup,
    buildRecurringInstancePatch,
    generateInstancesForSchedule,
    ensureOneOffJourneyInstanceForSchedule,
};
