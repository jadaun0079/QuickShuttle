const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const Booking = require('../models/Booking');
const { strictTransaction, fingerprint } = require('../ridePlans/transaction');
const { permissions } = require('../ridePlans/rbac');
const { fail } = require('../ridePlans/errors');
const { Outbox, Audit } = require('../ridePlans/models');
const { retimeReservations } = require('../ridePlans/services/retimeReservations');
const { canUseBookingJourney, bookingJourneyDirection } = require('./bookingJourneyEligibility');
const { COMMUTE_PLAN_TYPES, COMMUTE_DIRECTIONS } = require('../constants/commutePlans');
const { scheduleTimingPlan, instanceTiming, idOf } = require('./scheduleTimingPlan');
const { DUTY_STATUS, BOOKING_STATUS, PAYMENT_STATUS, JOURNEY_STATUS, DUTY_ALERT_RESET_PATCH } = require('../constants/scheduleTiming');
const { getServiceDateKey } = require('./serviceDate');

async function updateScheduleTiming(req, before, payload, paired, returnInput, returnEnabled) {
  const plan = scheduleTimingPlan(before, payload, paired, returnInput, returnEnabled);
  if (!plan) return null;
  if (!permissions(req.user).includes('ride_operations')) fail('PERMISSION_DENIED', 'Changing purchased ride operations requires ride operations permission.', 403);
  return strictTransaction(async (session) => {
    const now = new Date(), schedules = [];
    const sources = [before, paired].filter(Boolean);
    await Schedule.updateMany({ _id: { $in: sources.map((row) => row._id) } }, { $inc: { __v: 1 } }, { session, timestamps: false });
    const current = await Schedule.find({ _id: { $in: sources.map((row) => row._id) } }).session(session);
    const byId = new Map(current.map((row) => [idOf(row), row]));
    for (const source of sources) {
      const schedule = byId.get(idOf(source));
      if (!schedule || fingerprint(schedule.updatedAt ?? null) !== fingerprint(source.updatedAt ?? null)) fail('VERSION_CONFLICT', 'The schedule changed. Refresh and try again.');
    }
    for (const row of plan) {
      const schedule = byId.get(idOf(row.before));
      schedule.departureDate = row.after.departureDate; schedule.arrivalDate = row.after.arrivalDate;
      schedule.timingVersion = (schedule.timingVersion || 0) + 1;
      if (![DUTY_STATUS.ACCEPTED, DUTY_STATUS.COMPLETED].includes(schedule.dutyStatus)) Object.assign(schedule, DUTY_ALERT_RESET_PATCH);
      await schedule.save({ session }); schedules.push({ before: row.before, after: schedule });
    }
    const masters = new Map(schedules.map((row) => [idOf(row.after), row.after]));
    const instances = await JourneyInstance.find({ scheduleId: { $in: [...masters.keys()] },
      status: JOURNEY_STATUS.SCHEDULED, actualDepartureTime: null, plannedDepartureTime: { $gte: now },
      hasCustomScheduleTime: { $ne: true }, dutyStatus: { $nin: [DUTY_STATUS.COMPLETED, DUTY_STATUS.CANCELLED] } }).session(session).lean();
    const changes = new Map(), preserved = [];
    for (const instance of instances) {
      const schedule = masters.get(idOf(instance.scheduleId)), times = instanceTiming(instance, schedule);
      if (times.plannedDepartureTime < now) { preserved.push(instance._id); continue; }
      if (new Date(instance.plannedDepartureTime).getTime() === times.plannedDepartureTime.getTime() &&
        new Date(instance.plannedArrivalTime).getTime() === times.plannedArrivalTime.getTime()) continue;
      changes.set(idOf(instance), { before: instance, after: { ...instance, ...times,
        assignmentVersion: (instance.assignmentVersion || 1) + 1, scheduleTimingVersion: schedule.timingVersion,
        ...(instance.dutyStatus !== DUTY_STATUS.ACCEPTED ? DUTY_ALERT_RESET_PATCH : {}) } });
    }
    const reservationCount = changes.size ? await retimeReservations(changes, session, now) : 0;
    for (const { after } of changes.values()) await JourneyInstance.updateOne({ _id: after._id }, { $set: {
      plannedDepartureTime: after.plannedDepartureTime, plannedArrivalTime: after.plannedArrivalTime,
      assignmentVersion: after.assignmentVersion, scheduleTimingVersion: after.scheduleTimingVersion,
      ...(after.dutyStatus !== DUTY_STATUS.ACCEPTED ? DUTY_ALERT_RESET_PATCH : {}),
    } }, { session });
    if (preserved.length) await JourneyInstance.updateMany({ _id: { $in: preserved } }, { $set: { hasCustomScheduleTime: true } }, { session });
    const bookings = await Booking.find({ $and: [
      { $or: [{ paymentStatus: PAYMENT_STATUS.COMPLETED, bookingStatus: { $in: [BOOKING_STATUS.CONFIRMED, BOOKING_STATUS.BOARDED] } },
        { paymentStatus: PAYMENT_STATUS.PENDING, bookingStatus: BOOKING_STATUS.PENDING, lockedUntil: { $gt: now } }] },
      { $or: [{ scheduleId: { $in: [...masters.keys()] } }, { returnScheduleId: { $in: [...masters.keys()] } }] },
    ] }).session(session).lean();
    const recipients = new Map();
    for (const booking of bookings) for (const change of changes.values()) {
      const instance = change.before, direction = bookingJourneyDirection(booking, instance.scheduleId);
      const ref = direction === COMMUTE_DIRECTIONS.RETURN ? booking.returnJourneyInstanceId : booking.journeyInstanceId;
      const eligibleBooking = booking.bookingStatus === BOOKING_STATUS.PENDING
        ? { ...booking, bookingStatus: BOOKING_STATUS.CONFIRMED, paymentStatus: PAYMENT_STATUS.COMPLETED } : booking;
      if (!canUseBookingJourney(eligibleBooking, instance.scheduleId, instance.plannedDepartureTime) ||
        booking.planType !== COMMUTE_PLAN_TYPES.MONTHLY && (ref ? idOf(ref) !== idOf(instance) :
          masters.get(idOf(instance.scheduleId)).isRecurring && booking.serviceDateKey !== getServiceDateKey(instance.plannedDepartureTime))) continue;
      if (!recipients.has(idOf(booking.customerId))) recipients.set(idOf(booking.customerId), { bookingId: booking._id,
        journeyInstanceId: instance._id, scheduleId: instance.scheduleId, updatedDeparture: change.after.plannedDepartureTime });
    }
    const version = schedules.map((row) => `${row.after._id}:${row.after.timingVersion}`).join(':');
    if (recipients.size) await Outbox.create([...recipients].map(([ownerId, data]) => ({ ownerId, type: 'TRIP_TIME_CHANGED',
      businessKey: `series-time:${version}:${ownerId}`, payload: { ...data, affectedJourneys: changes.size } })), { session, ordered: true });
    await Audit.create([{ actorId: req.user._id, role: req.user.adminRole, action: 'SCHEDULE_TIMING_UPDATED', targetId: before._id,
      before: schedules.map((row) => ({ id: row.before._id, departureDate: row.before.departureDate, arrivalDate: row.before.arrivalDate })),
      after: schedules.map((row) => ({ id: row.after._id, departureDate: row.after.departureDate, arrivalDate: row.after.arrivalDate })),
      reason: 'Admin updated future trip timings.', correlationId: req.id }], { session });
    return { schedules, journeyIds: [...changes.keys()], updatedJourneys: changes.size,
      preservedJourneys: preserved.length, updatedReservations: reservationCount, notificationCount: recipients.size };
  });
}
module.exports = { updateScheduleTiming };
