const Schedule = require('../../models/Schedule');
const JourneyInstance = require('../../models/JourneyInstance');
const { ProductVersion, Entitlement, Reservation } = require('../models');
const { purchaseQuote, saveQuote, inspectLegs, owned, validQuote } = require('./quotes');
const { allocate } = require('../money');
const { command } = require('../transaction');
const { startDay, addDays, scopeEligible, cancellation } = require('../rules');
const { requireCapability } = require('../config');
const { fail } = require('../errors');
const { generateInstancesForSchedule } = require('../../utils/generateInstancesForSchedule');
const { isOnSale } = require('./productSales');
const flexiQuote = async (ownerId, input) => {
  requireCapability('flexiSales');
  const product = await ProductVersion.findById(input.productVersionId).lean();
  if (!isOnSale(product) || product.productFamily !== 'FLEXI') fail('PRODUCT_PAUSED', 'This Flexi product is not available.');
  const allowed = product.rules?.weekendEnabled ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  const weekdays = [...new Set(input.weekdays || [])];
  if (weekdays.length < 3 || weekdays.some((day) => !allowed.includes(day))) fail('INVALID_CALENDAR', 'Choose at least three permitted operating weekdays.', 400);
  const start = startDay(input.startDate), extensionDays = product.rules?.extensionDays || (product.operatingDateCount === 5 ? 30 : 75);
  if (!Number.isFinite(start.getTime()) || start < startDay(new Date())) fail('INVALID_CALENDAR', 'Choose a current or future start date.', 400);
  const specs = [input.outbound, ...(product.journeyMode === 'ROUND_TRIP' ? [input.returnLeg] : [])];
  if (specs.some((spec) => !spec?.scheduleId)) fail('INVALID_CALENDAR', 'Select each direction and its stops and seat.', 400);
  const schedules = await Promise.all(specs.map((spec) => Schedule.findById(spec.scheduleId).lean()));
  if (schedules.some((s) => !s || !s.isRecurring)) fail('INVALID_CALENDAR', 'Flexi requires published recurring services.');
  if (schedules.length === 2) {
    const routes = await Promise.all(schedules.map((schedule) =>
      require('../../models/Route').findById(schedule.routeId).select('routeName source destination reverseRouteId generatedFromRouteId').lean()
    ));
    const clean = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const s0 = schedules[0], s1 = schedules[1];
    const r0 = routes[0] || {}, r1 = routes[1] || {};

    const isPaired = (s0.pairedScheduleId && String(s0.pairedScheduleId) === String(s1._id)) ||
      (s1.pairedScheduleId && String(s1.pairedScheduleId) === String(s0._id));
    const isReverseRoute = (r0.reverseRouteId && String(r0.reverseRouteId) === String(s1.routeId)) ||
      (r1.reverseRouteId && String(r1.reverseRouteId) === String(s0.routeId));
    const isGenerated = (r0.generatedFromRouteId && String(r0.generatedFromRouteId) === String(s1.routeId)) ||
      (r1.generatedFromRouteId && String(r1.generatedFromRouteId) === String(s0.routeId));
    const isReverseCorridor = Boolean(
      r0.source && r1.destination &&
      (clean(r0.source).includes(clean(r1.destination)) || clean(r1.destination).includes(clean(r0.source))) &&
      r0.destination && r1.source &&
      (clean(r0.destination).includes(clean(r1.source)) || clean(r1.source).includes(clean(r0.destination)))
    );
    const isScopeEligible = product.scope?.type === 'ALL_ELIGIBLE' ||
      [product.scope?.routeIds || []].flat().map(String).includes(String(s1.routeId));

    if (!isPaired && !isReverseRoute && !isGenerated && !isReverseCorridor && !isScopeEligible) {
      fail('INVALID_ROUND_TRIP', 'Choose a compatible reverse service for this corridor.');
    }
  }
  let selectedReturnOffset = null;
  if (specs.length === 2 && (specs[1].serviceDateKey || specs[1].journeyInstanceId)) {
    const selected = await Promise.all(specs.map((spec) => spec.journeyInstanceId ? JourneyInstance.findOne({ _id: spec.journeyInstanceId, scheduleId: spec.scheduleId }).lean() : null));
    if (specs.some((spec, index) => spec.journeyInstanceId && !selected[index])) fail('INVALID_CALENDAR', 'A selected initial journey does not belong to the chosen service.');
    const dateKey = (instance) => instance ? require('../rules').indiaDateKey(instance.plannedDepartureTime) : null;
    const firstOut = specs[0].serviceDateKey || dateKey(selected[0]) || require('../rules').indiaDateKey(start);
    const firstReturn = specs[1].serviceDateKey || dateKey(selected[1]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(firstOut) || !/^\d{4}-\d{2}-\d{2}$/.test(firstReturn) ||
      selected[1] && dateKey(selected[1]) !== firstReturn) fail('INVALID_CALENDAR', 'The selected return date does not match that actual journey.');
    selectedReturnOffset = (Date.parse(firstReturn) - Date.parse(firstOut)) / 86400000;
    if (!Number.isInteger(selectedReturnOffset) || selectedReturnOffset < 0 || selectedReturnOffset >= extensionDays)
      fail('INVALID_CALENDAR', 'Choose a future return date within the pass calendar.');
  }
  const neededWindow = Math.min(extensionDays, Math.max(product.validityDays || 30, Math.ceil((product.operatingDateCount || 23) * 1.8)) + 14);
  const existingCount = await JourneyInstance.countDocuments({
    scheduleId: { $in: schedules.map((s) => s._id) },
    plannedDepartureTime: { $gte: start, $lt: addDays(start, neededWindow) },
    status: { $nin: ['CANCELLED', 'COMPLETED'] }
  });
  if (existingCount < product.operatingDateCount * schedules.length) {
    await Promise.all(schedules.map((schedule) => generateInstancesForSchedule(schedule, { windowDays: neededWindow + 1, referenceDate: start })));
  }
  const candidates = await JourneyInstance.find({ scheduleId: { $in: schedules.map((s) => s._id) },
    plannedDepartureTime: { $gte: start, $lt: addDays(start, neededWindow) }, status: { $nin: ['CANCELLED', 'COMPLETED'] } })
    .populate('scheduleId').populate('routeId').populate('busId').populate('driverId', 'name').sort({ plannedDepartureTime: 1 }).lean();
  const Booking = require('../../models/Booking');
  const candidateIds = candidates.map((c) => c._id);
  const allBookings = await Booking.find({
    $or: [{ journeyInstanceId: { $in: candidateIds } }, { returnJourneyInstanceId: { $in: candidateIds } }],
    $and: [{ $or: [{ paymentStatus: 'Completed', bookingStatus: { $in: ['Confirmed', 'Boarded'] } },
      { paymentStatus: 'Pending', bookingStatus: 'Pending', lockedUntil: { $gt: new Date() } }] }]
  }).select('journeyInstanceId returnJourneyInstanceId scheduleId returnScheduleId seatNumbers paymentStatus bookingStatus lockedUntil planType').lean();
  const bookingsByInstance = new Map();
  for (const b of allBookings) {
    const jId = String(b.journeyInstanceId || ''), rId = String(b.returnJourneyInstanceId || '');
    if (jId) { if (!bookingsByInstance.has(jId)) bookingsByInstance.set(jId, []); bookingsByInstance.get(jId).push(b); }
    if (rId) { if (!bookingsByInstance.has(rId)) bookingsByInstance.set(rId, []); bookingsByInstance.get(rId).push(b); }
  }
  const weekday = (date) => new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short' }).format(new Date(date));
  const outbound = candidates.filter((c) => String(c.scheduleId?._id || c.scheduleId) === String(schedules[0]._id) && weekdays.includes(weekday(c.plannedDepartureTime)));
  const calendar = await require('../models').Calendar.findOne({ status: 'PUBLISHED', ...(product.rules?.calendarCode ? { code: product.rules.calendarCode } : {}) })
    .sort({ version: -1 }).lean();
  const rows = [], skipped = [], alternatives = []; let alternativeDates = 0;
  for (const out of outbound) {
    if (rows.length + alternativeDates >= product.operatingDateCount) break;
    if (calendar?.holidays?.includes(require('../rules').indiaDateKey(out.plannedDepartureTime))) { skipped.push({ date: out.plannedDepartureTime, reason: 'Published service holiday.' }); continue; }
    const alternative = (instance, spec) => {
      const accepted = (input.acceptedAlternatives || []).find((a) => String(a.journeyInstanceId) === String(instance._id) && a.accepted === true);
      return { ...spec, journeyInstanceId: instance._id, instance, ...(accepted ? { seatId: accepted.seatId } : {}) };
    };
    const picks = [alternative(out, specs[0])];
    if (specs.length === 2) {
      const targetKey = selectedReturnOffset == null ? require('../../utils/pairedJourney').pairedOccurrenceKey(schedules[0], schedules[1], out)
        : new Date(Date.parse(require('../rules').indiaDateKey(out.plannedDepartureTime)) + selectedReturnOffset * 86400000).toISOString().slice(0, 10);
      const matching = candidates.find((c) => String(c.scheduleId?._id || c.scheduleId) === String(schedules[1]._id) &&
        (selectedReturnOffset == null ? c.recurrenceDateKey || c.serviceDateKey || require('../rules').indiaDateKey(c.plannedDepartureTime)
          : require('../rules').indiaDateKey(c.plannedDepartureTime)) === targetKey &&
        new Date(c.plannedDepartureTime) > new Date(out.plannedDepartureTime));
      if (!matching) { skipped.push({ date: out.plannedDepartureTime, reason: 'No matching return service.' }); continue; }
      picks.push(alternative(matching, specs[1]));
    }
    try {
      const legs = await inspectLegs(ownerId, picks, null, { allowProductScope: true });
      for (const leg of legs) {
        const legBookings = bookingsByInstance.get(String(leg.journeyInstanceId)) || [];
        await require('../../utils/ridePlanBridge').assertLegInventory(leg, { bookings: legBookings });
      }
      if (legs.some((leg) => !scopeEligible(product.scope, leg))) fail('SCOPE_NOT_ELIGIBLE', 'Selected calendar lies outside the product coverage.');
      rows.push(legs);
    } catch (error) {
      if (!['SEAT_UNAVAILABLE', 'INVALID_STOP_PAIR', 'PICKUP_CUTOFF_PASSED'].includes(error.code)) throw error;
      const before = alternatives.length;
      if (error.code === 'SEAT_UNAVAILABLE') for (const pick of picks) {
        const instance = candidates.find((c) => String(c._id) === String(pick.journeyInstanceId));
        const bus = instance?.busId;
        if (!bus || bus.isShuttle) continue;
        const bookings = bookingsByInstance.get(String(instance._id)) || [];
        const occupied = new Set(bookings.filter((booking) => require('../../utils/bookingJourneyEligibility').canUseBookingJourney(
          booking.paymentStatus === 'Pending' ? { ...booking, paymentStatus: 'Completed', bookingStatus: 'Confirmed' } : booking,
          instance.scheduleId?._id || instance.scheduleId, instance.plannedDepartureTime)).flatMap((booking) => booking.seatNumbers.filter((seat) => seat.status !== 'Cancelled').map((seat) => seat.seatNumber)));
        const available = (bus.seatLayout || []).filter((seat) => seat.type !== 'No-Seat' && !occupied.has(seat.seatNumber)).map((seat) => seat.seatNumber);
        if (available.length && !available.includes(pick.seatId))
          alternatives.push({ journeyInstanceId: pick.journeyInstanceId, serviceDateKey: require('../rules').indiaDateKey(instance.plannedDepartureTime),
            direction: String(instance.scheduleId?._id || instance.scheduleId) === String(schedules[0]._id) ? 'OUTBOUND' : 'RETURN', requestedSeatId: pick.seatId,
            seatIds: available, availabilityCheckedAt: new Date() });
      }
      if (alternatives.length > before) alternativeDates += 1;
      skipped.push({ date: out.plannedDepartureTime, reason: error.message });
    }
  }
  if (alternatives.length) return { requiresAlternatives: true, alternatives, skippedDates: skipped,
    message: 'Choose and accept the displayed date-specific seats before receiving a payable Flexi quote.' };
  if (rows.length !== product.operatingDateCount) fail('CALENDAR_UNFULFILLABLE', 'There are not enough available operating dates for this pass.');
  const legs = rows.flat(), initial = await purchaseQuote(ownerId, { ...input, context: { ...(input.context || {}), ...legs[0] } });
  const allocations = allocate(initial.amountPaise, legs.map((leg) => leg.farePaise || 1));
  const snapshot = { ...initial.snapshot, legs, allocations, weekdays, skippedDates: skipped, validFrom: start,
    expiresAt: addDays(startDay(legs.at(-1).dropAt), 1), finalOperatingDate: legs.at(-1).serviceDateKey, amountPaise: initial.amountPaise };
  return saveQuote(ownerId, 'FLEXI', input, snapshot, { productVersionId: product._id });
};
const closureQuote = async (ownerId, entitlementId) => {
  const e = await owned(Entitlement, entitlementId, ownerId);
  if (e.kind !== 'SCHEDULED_FLEXI') fail('INVALID_PASS', 'Select a scheduled Flexi Pass.', 400);
  const hasUsedRides = await Reservation.exists({ entitlementId, ownerId, state: { $in: ['BOARDED', 'COMPLETED'] } });
  if (hasUsedRides) fail('PLAN_ALREADY_USED', 'This ride plan cannot be cancelled or refunded after using ride credits. Please use your remaining rides before validity expires.', 409, 'CANNOT_CANCEL_USED_PLAN');
  const rides = await Reservation.find({ entitlementId, ownerId, state: 'CONFIRMED' }).sort({ 'leg.pickupAt': 1 });
  const previews = rides.map((r) => ({ reservationId: r._id, version: r.version, ...cancellation(r) }));
  const planFeePaise = 5900;
  const rawRefundable = previews.reduce((sum, p) => sum + p.refundablePaise, 0);
  const refundablePaise = Math.max(0, rawRefundable - planFeePaise);
  return saveQuote(ownerId, 'FLEXI_CLOSE', { entitlementId }, { previews, amountPaise: 0,
    feePaise: planFeePaise, refundablePaise }, { entitlementId });
};
const close = (ownerId, entitlementId, input) => command(ownerId, 'FLEXI_CLOSE', input.idempotencyKey, { entitlementId, ...input }, async (session) => {
  const q = await validQuote(input.quoteId, ownerId, 'FLEXI_CLOSE', session), e = await owned(Entitlement, entitlementId, ownerId, session);
  if (String(q.entitlementId) !== String(e._id)) fail('INVALID_QUOTE', 'This preview belongs to another pass.', 400);
  e.autoGenerationClosed = true; e.status = 'CLOSED'; await e.save({ session });
  const results = [];
  for (const p of q.snapshot.previews) {
    const r = await owned(Reservation, p.reservationId, ownerId, session);
    if (r.version !== p.version || cancellation(r).early !== p.early) fail('VERSION_CONFLICT', 'One ride changed. Refresh the whole-pass preview.');
    results.push(await require('./reservations').executeCancel(r, cancellation(r), { session, businessKey: `cancel:${r._id}` }));
  }
  q.consumedAt = new Date(); await q.save({ session }); return { entitlement: e, results };
});
module.exports = { flexiQuote, closureQuote, close };
