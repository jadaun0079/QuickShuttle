const Booking = require('../models/Booking');
const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const Route = require('../models/Route');
const { canUseBookingJourney } = require('../utils/bookingJourneyEligibility');
const { startOfServiceDay, getServiceDateKey } = require('../utils/serviceDate');
const { generateInstancesForSchedule } = require('../utils/generateInstancesForSchedule');
const { buildJourneyEntitlementScope } = require('../utils/bookingEntitlementScope');
const { validateJourneyAssignment } = require('../utils/journeyAssignment');
const { capabilities } = require('../ridePlans/config');
const { fail } = require('../ridePlans/errors');
const idOf = (value) => String(value?._id || value || '');
const range = (query = {}) => {
  const from = startOfServiceDay(query.from || new Date());
  const to = startOfServiceDay(query.to || new Date(from.getTime() + 30 * 86400000));
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || to < from || to - from > 92 * 86400000) {
    fail('INVALID_DATE_RANGE', 'Select a date range of at most 93 days.', 400);
  }
  return { from, to: new Date(to.getTime() + 86400000) };
};
const legDto = (instance, schedule = instance.scheduleId) => ({
  _id: instance._id, journeyInstanceId: instance._id, journeyId: instance._id,
  scheduleId: schedule?._id || schedule, direction: schedule?.tripDirection || 'OUTBOUND',
  departureDate: instance.plannedDepartureTime, arrivalDate: instance.plannedArrivalTime,
  route: instance.routeId, bus: instance.busId, driver: instance.driverId, status: instance.status,
  oneWayFare: instance.routeId?.baseFare || null,
});

async function pairedOptions(req) {
  if (!capabilities().independentReturn) fail('FEATURE_NOT_READY', 'Independent return booking is not enabled.', 503);
  const selected = await JourneyInstance.findById(req.params.id).populate('scheduleId').lean();
  if (!selected?.scheduleId || !selected.scheduleId.pairedScheduleId) return { items: [] };
  const paired = await Schedule.findById(selected.scheduleId.pairedScheduleId).lean();
  if (!paired || paired.isEnabled === false || paired.status === 'CANCELLED') return { items: [] };
  const { from, to } = range(req.query);
  if (paired.isRecurring) await generateInstancesForSchedule(paired, { referenceDate: from,
    windowDays: Math.ceil((to - from) / 86400000) });
  const after = new Date(Math.max(Date.now(), new Date(selected.plannedArrivalTime).getTime(), from.getTime()));
  const items = await JourneyInstance.find({ scheduleId: paired._id, status: 'SCHEDULED',
    plannedDepartureTime: { $gt: after, $lt: to } }).sort({ plannedDepartureTime: 1 })
    .populate('routeId').populate('busId', 'busName busNumber busType seatLayout totalCapacity isShuttle')
    .populate('driverId', 'name').limit(100).lean();
  return { items: items.map((item) => legDto(item, paired)), from, to };
}

async function entitlementCalendar(req) {
  const booking = await Booking.findOne({ _id: req.params.id, customerId: req.user._id })
    .populate('scheduleId').populate('returnScheduleId').lean();
  if (!booking) return require('../ridePlans/services/read').calendar(req.user._id, req.params.id, req.query);
  const { from, to } = range(req.query);
  const monthly = booking.planType === 'MONTHLY';
  const schedules = [booking.scheduleId, booking.returnScheduleId].filter(Boolean);
  if (monthly) {
    const start = new Date(Math.max(from.getTime(), new Date(booking.validFrom).getTime()));
    const end = new Date(Math.min(to.getTime(), new Date(booking.validUntil).getTime() + 1));
    if (end > start) await Promise.all(schedules.filter((schedule) => schedule.isRecurring).map((schedule) =>
      generateInstancesForSchedule(schedule, { referenceDate: start, windowDays: Math.ceil((end - start) / 86400000) })));
  }
  const instances = await JourneyInstance.find({ scheduleId: { $in: schedules.map((schedule) => schedule._id) },
    plannedDepartureTime: { $gte: from, $lt: to },
    ...(!monthly ? { _id: { $in: [booking.journeyInstanceId, booking.returnJourneyInstanceId].filter(Boolean) } } : {}) })
    .sort({ plannedDepartureTime: 1 }).populate('routeId').populate('busId', 'busName busNumber busType totalCapacity isShuttle')
    .populate('driverId', 'name').lean();
  const items = new Map();
  for (const instance of instances) {
    if (!canUseBookingJourney(booking, instance.scheduleId, instance.plannedDepartureTime)) continue;
    const date = getServiceDateKey(instance.plannedDepartureTime);
    if (!items.has(date)) items.set(date, { date, journeyLegs: [] });
    const schedule = schedules.find((value) => idOf(value) === idOf(instance.scheduleId));
    items.get(date).journeyLegs.push(legDto(instance, schedule));
  }
  return { bookingId: booking._id, entitlementVersion: booking.entitlementVersion || 1,
    items: [...items.values()], from, to };
}

async function journeyImpact(req) {
  const instance = await JourneyInstance.findOne({ _id: req.params.instanceId, scheduleId: req.params.id }).lean();
  if (!instance) fail('NOT_FOUND', 'Dated journey not found.', 404);
  const bookings = await Booking.find({ ...buildJourneyEntitlementScope({ scheduleId: instance.scheduleId,
    journeyInstanceId: instance._id, entitlementDate: instance.plannedDepartureTime }),
    paymentStatus: 'Completed', bookingStatus: { $in: ['Confirmed', 'Boarded'] } }).lean();
  const eligible = bookings.filter((booking) => canUseBookingJourney(booking, instance.scheduleId, instance.plannedDepartureTime));
  const fields = ['routeId', 'busId', 'driverId', 'plannedDepartureTime', 'plannedArrivalTime', 'status'];
  const patch = Object.fromEntries(fields.filter((field) => req.body[field] != null).map((field) => [field, req.body[field]]));
  const incompatibility = patch.status === 'CANCELLED' ? null : await validateJourneyAssignment({ ...instance, ...patch });
  const materialPickupChange = patch.plannedDepartureTime &&
    Math.abs(new Date(patch.plannedDepartureTime) - new Date(instance.plannedDepartureTime)) > 10 * 60000;
  const v2Reservations = eligible.filter((booking) => booking.entitlementVersion === 2).length;
  const ongoing = instance.status === 'ONGOING' && fields.filter((field) => field !== 'status')
    .some((field) => req.body[field] != null && idOf(req.body[field]) !== idOf(instance[field]));
  return { journeyInstanceId: instance._id, assignmentVersion: instance.assignmentVersion || 1,
    affectedBookings: eligible.length, legacyPasses: eligible.filter((booking) => booking.planType === 'MONTHLY').length,
    v2Reservations, notificationCount: new Set(eligible.map((booking) => idOf(booking.customerId))).size,
    incompatibilities: [incompatibility, ongoing ? 'An ongoing journey cannot be reassigned or rescheduled.' : null].filter(Boolean),
    materialPickupChange: Boolean(materialPickupChange), safeToApply: !incompatibility && !ongoing,
    remedies: v2Reservations && (materialPickupChange || patch.status === 'CANCELLED')
      ? [{ type: 'OPERATOR_CANCELLATION', feePaise: 0 }] : [] };
}

async function configureService(req) {
  const input = req.body || {};
  if (input.timezone && input.timezone !== 'Asia/Kolkata') fail('INVALID_TIMEZONE', 'Select Asia/Kolkata for this release.', 400);
  if (input.enabled && (!input.shiftKey || !input.cityId || !input.serviceCategory)) {
    fail('INVALID_SERVICE_CONFIG', 'City, service category and authoritative shift key are required.', 400);
  }
  const values = Object.fromEntries(['enabled', 'cityId', 'serviceCategory', 'timezone', 'shiftKey']
    .filter((field) => input[field] != null).map((field) => [field, input[field]]));
  const schedule = await Schedule.findByIdAndUpdate(req.params.id, { $set: { ridePlanService: values } },
    { returnDocument: 'after', runValidators: true }).select('ridePlanService');
  if (!schedule) fail('NOT_FOUND', 'Schedule not found.', 404);
  return schedule;
}

async function configureRoute(req) {
  const values = Object.fromEntries(['ridePlanEligible', 'ridePlanCityId', 'ridePlanCategory', 'ridePlanFareTax']
    .filter((field) => req.body[field] != null).map((field) => [field, req.body[field]]));
  const route = await Route.findByIdAndUpdate(req.params.id, { $set: values }, { returnDocument: 'after', runValidators: true });
  if (!route) fail('NOT_FOUND', 'Route not found.', 404);
  return route;
}
module.exports = { pairedOptions, entitlementCalendar, journeyImpact, configureService, configureRoute, legDto };
