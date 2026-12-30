const Booking = require('../models/Booking');
const JourneyInstance = require('../models/JourneyInstance');
const Passenger = require('../models/Passenger');
const Schedule = require('../models/Schedule');
const { buildJourneyEntitlementScope } = require('./bookingEntitlementScope');
const { canUseBookingJourney } = require('./bookingJourneyEligibility');
const { getIndiaDateKey, getCommuteOdAmount } = require('../constants/commutePlans');
const { withRouteCumulativeFares } = require('./routeFare');
const { isScheduleEnabled } = require('./scheduleVisibility');
const { getPassengerJourneyProgress, getCrossedStopIndexSet } = require('./passengerJourneyProgress');
const { BOOKABLE_JOURNEY_STATUSES } = require('../constants/passengerJourney');
const { isTripUnavailableForPayment } = require('./bookingTripAvailability');
const { fail } = require('../ridePlans/errors');
const sharedInventoryEnabled = () => ['SALES', 'REDEMPTION', 'FLEXI'].some((flag) =>
  String(process.env[`RIDE_PLANS_${flag}`]).toLowerCase() === 'true');
const hasV2Inventory = async () => sharedInventoryEnabled() || require('mongoose').connection.readyState === 1 &&
  Boolean(await Booking.exists({ entitlementVersion: 2, bookingStatus: { $in: ['Pending', 'Confirmed', 'Boarded'] } }));

const idOf = (value) => String(value?._id || value || '');
const requireSession = (session) => {
  if (!session?.inTransaction?.()) fail('TRANSACTIONS_REQUIRED', 'Ride inventory requires a MongoDB replica-set transaction.', 503);
};
const attach = (query, session) => session ? query.session(session) : query;
const stopKey = (stop) => idOf(stop?.stopKey || stop?.key);
const stopName = (stop) => String(stop?.displayStopName || stop?.stopName || stop?.name || '');
const orderedPoints = (route) => {
  const stops = route.stops || [];
  const same = (a, b) => a && b && (stopKey(a) && stopKey(a) === stopKey(b) || stopName(a) === stopName(b));
  const complete = same(stops[0], route.source) && same(stops[stops.length - 1], route.destination);
  const destination = route.destination ? { ...route.destination, price_from_prev: Math.max(0,
    Number(route.baseFare || 0) - stops.reduce((sum, stop) => sum + Number(stop.price_from_prev || 0), 0)) } : null;
  return withRouteCumulativeFares(complete ? stops : [route.source, ...stops, destination].filter(Boolean), route.fareFromStart);
};
const stopSnapshot = (stop) => ({ stopKey: stopKey(stop), name: stopName(stop),
  lat: Number(stop.lat), lng: Number(stop.lng), city: stop.city || '' });

async function inspectLeg(input, { session = null, forBoarding = false, forDisplay = false, allowProductScope = false, instance: preloadedInstance = null } = {}) {
  const readOnly = forBoarding || forDisplay;
  const instance = input.instance || preloadedInstance || (await attach(JourneyInstance.findById(input.journeyInstanceId)
    .populate('scheduleId').populate('routeId').populate('busId').populate('driverId', 'name'), session).lean());
  if (!instance || (forDisplay ? false : forBoarding ? instance.status === 'CANCELLED' : !BOOKABLE_JOURNEY_STATUSES.includes(instance.status)) ||
    !instance.scheduleId || !readOnly && (!isScheduleEnabled(instance.scheduleId) ||
      isTripUnavailableForPayment({ schedule: instance.scheduleId, instance }))) {
    fail('JOURNEY_UNAVAILABLE', 'Select an available dated journey.');
  }
  const schedule = instance.scheduleId, route = instance.routeId, bus = instance.busId;
  const config = schedule.ridePlanService || {};
  if (!readOnly && !allowProductScope && (!config.enabled || route?.ridePlanEligible !== true || route.isActive === false)) fail('SCOPE_NOT_ELIGIBLE', 'This service is not enabled for ride plans.');
  const { departureShift } = require('../ridePlans/services/eligibilityDefaults');
  const shiftKey = instance.shiftKey || config.shiftKey || departureShift(instance.plannedDepartureTime || schedule.departureDate) || (readOnly && input.shiftKey);
  if (!shiftKey) fail('SHIFT_NOT_CONFIGURED', 'The service shift must be configured before ride-plan bookings.', 409);
  if ((config.timezone || 'Asia/Kolkata') !== 'Asia/Kolkata') fail('TIMEZONE_NOT_CONFIGURED', 'This service timezone is not yet supported.');
  const points = orderedPoints(route);
  const find = (key, supplied) => points.findIndex((point) => key ? stopKey(point) === String(key)
    : stopKey(supplied) ? stopKey(point) === stopKey(supplied) : stopName(point) === stopName(supplied));
  const from = find(input.pickupStopKey, input.pickupStop || input.boardingStop);
  const to = find(input.dropStopKey, input.dropStop);
  if (from < 0 || to <= from) fail('INVALID_STOP_PAIR', 'Choose pickup and drop points in the route travel order.', 400);
  const minutes = (index) => points.slice(0, index + 1).reduce((sum, point) => sum + Math.max(0, Number(point.time_from_prev_mins) || 0), 0);
  const pickupAt = new Date(new Date(instance.plannedDepartureTime).getTime() + minutes(from) * 60000);
  const dropAt = new Date(new Date(instance.plannedDepartureTime).getTime() + minutes(to) * 60000);
  const crossed = getCrossedStopIndexSet(getPassengerJourneyProgress(schedule, instance));
  const rawIndex = (point, fallback) => {
    const index = (route.stops || []).findIndex((stop) => stopKey(point)
      ? stopKey(point) === stopKey(stop) : stopName(point) === stopName(stop));
    return index < 0 ? fallback : index;
  };
  const pickupAvailable = BOOKABLE_JOURNEY_STATUSES.includes(instance.status) &&
    !isTripUnavailableForPayment({ schedule, instance }) &&
    !crossed.has(rawIndex(points[from], from)) &&
    !crossed.has(rawIndex(points[to], Math.max(0, (route.stops || []).length - 1)));
  if (!readOnly && !pickupAvailable) fail('PICKUP_CUTOFF_PASSED', 'The bus has already passed the selected pickup or drop point.');
  const openSeating = bus?.isShuttle === true;
  const seatId = openSeating ? null : String(input.seatId || input.seatNumber || '').trim();
  const seat = !openSeating && (bus?.seatLayout || []).find((row) => row.seatNumber === seatId && row.type !== 'No-Seat');
  if (!openSeating && !seat) fail('SEAT_UNAVAILABLE', 'Choose a seat on the actual assigned bus.');
  let fare = points[to].__cumulativeFare - points[from].__cumulativeFare;
  if (readOnly) fare = Number(input.farePaise || 0) / 100;
  else if (route.commutePlansEnabled) {
    const priced = getCommuteOdAmount({ route, boardingStop: points[from], dropStop: points[to], planType: 'ONE_WAY', seatCount: 1 });
    if (priced.error) fail('NO_APPLICABLE_PRICE', priced.error);
    fare = priced.amount;
  }
  if (!(fare > 0)) fail('NO_APPLICABLE_PRICE', 'A fare for these stops must be configured.');
  const farePaise = Math.round(fare * 100);
  return { journeyInstanceId: instance._id, scheduleId: schedule._id,
    isRecurring: schedule.isRecurring === true,
    direction: schedule.tripDirection || 'OUTBOUND', serviceDateKey: getIndiaDateKey(instance.plannedDepartureTime),
    shiftKey, timezone: config.timezone || 'Asia/Kolkata', pickupAt, dropAt,
    routeId: route._id, cityId: config.cityId || route.ridePlanCityId,
    serviceCategory: config.serviceCategory || route.ridePlanCategory,
    busId: bus._id, driverId: instance.driverId?._id || instance.driverId,
    bus: { busName: bus.busName, busNumber: bus.busNumber, busType: bus.busType },
    driver: { name: instance.driverId?.name }, seatId, openSeating,
    inventoryKey: `${instance._id}:${openSeating ? 'OPEN' : seatId}`, capacity: Number(bus.totalCapacity),
    farePaise, fareTax: route.ridePlanFareTax,
    supplementPaise: Math.max(0, Math.round(farePaise * ((Number(seat?.priceMultiplier) || 1) - 1))),
    assignmentVersion: instance.assignmentVersion || 1,
    pickupStop: stopSnapshot(points[from]), dropStop: stopSnapshot(points[to]),
    pickupStopKey: stopKey(points[from]), dropStopKey: stopKey(points[to]),
    plannedDepartureTime: instance.plannedDepartureTime, plannedArrivalTime: instance.plannedArrivalTime,
    journeyStatus: instance.status, serviceEnabled: isScheduleEnabled(schedule), pickupAvailable,
    departureAt: instance.plannedDepartureTime, arrivalAt: instance.plannedArrivalTime };
}

async function lockJourneyInventory(ids, session) {
  requireSession(session);
  const ordered = [...new Set(ids.filter(Boolean).map(idOf))].sort();
  if (!ordered.length) return;
  if (ordered.length === 1) {
    const result = await JourneyInstance.updateOne({ _id: ordered[0] }, { $inc: { inventoryVersion: 1 } }, { session });
    if (!result.matchedCount) fail('JOURNEY_UNAVAILABLE', 'The dated journey is unavailable.');
    return;
  }
  const result = await JourneyInstance.updateMany({ _id: { $in: ordered } }, { $inc: { inventoryVersion: 1 } }, { session });
  if (result.matchedCount !== ordered.length) fail('JOURNEY_UNAVAILABLE', 'The dated journey is unavailable.');
}

async function assertLegacyInventory(booking, session) {
  if (!await hasV2Inventory()) return;
  requireSession(session);
  const scheduleIds = [booking.scheduleId, booking.returnScheduleId].filter(Boolean);
  const monthly = booking.planType === 'MONTHLY';
  const instances = await JourneyInstance.find({ scheduleId: { $in: scheduleIds },
    ...(monthly ? { plannedDepartureTime: { $gte: new Date(booking.validFrom), $lte: new Date(booking.validUntil) },
      status: { $nin: ['CANCELLED', 'COMPLETED'] } } : { $or: [
      { _id: { $in: [booking.journeyInstanceId, booking.returnJourneyInstanceId].filter(Boolean) } },
      ...(!booking.journeyInstanceId ? [{ scheduleId: booking.scheduleId }] : []),
      ...(booking.returnScheduleId && !booking.returnJourneyInstanceId ? [{ scheduleId: booking.returnScheduleId }] : []),
    ] }) }).populate('busId').populate('scheduleId', 'isRecurring').session(session).lean();
  if (!instances.length) fail('JOURNEY_UNAVAILABLE', 'Refresh the dated journey before booking.');
  await lockJourneyInventory(instances.map((instance) => instance._id), session);
  const seats = (booking.seatNumbers || []).filter((seat) => seat.status !== 'Cancelled').map((seat) => String(seat.seatNumber));
  for (const instance of instances) {
    if (!canUseBookingJourney({ ...booking, paymentStatus: 'Completed', bookingStatus: 'Confirmed' },
      instance.scheduleId, instance.plannedDepartureTime)) continue;
    const leg = { scheduleId: instance.scheduleId?._id || instance.scheduleId,
      isRecurring: instance.scheduleId?.isRecurring === true, journeyInstanceId: instance._id,
      plannedDepartureTime: instance.plannedDepartureTime, openSeating: instance.busId?.isShuttle,
      capacity: Number(instance.busId?.totalCapacity || 0) };
    if (!leg.openSeating && seats.some((number) => !(instance.busId?.seatLayout || [])
      .some((seat) => seat.seatNumber === number && seat.type !== 'No-Seat'))) {
      fail('SEAT_UNAVAILABLE', 'A selected seat is unavailable on one of the actual dated buses.');
    }
    await assertLegInventory(leg, { session, ignoreBookingId: booking._id || null, quantity: seats.length, seatIds: seats });
  }
}

async function quoteRoundTrip(legs, { session = null } = {}) {
  if (legs.length !== 2 || new Date(legs[1].pickupAt) <= new Date(legs[0].dropAt)) {
    fail('INVALID_ROUND_TRIP', 'Choose two compatible journeys in future travel order.', 400);
  }
  const schedule = await attach(Schedule.findById(legs[0].scheduleId).populate('routeId'), session).lean();
  if (idOf(schedule?.pairedScheduleId) !== idOf(legs[1].scheduleId)) fail('INVALID_ROUND_TRIP', 'Choose the linked reverse service.');
  const paired = getCommuteOdAmount({ route: schedule.routeId, boardingStop: legs[0].pickupStop,
    dropStop: legs[0].dropStop, planType: 'RETURN', seatCount: 1 });
  if (paired.error) fail('NO_APPLICABLE_PRICE', 'The paired fare for this selected direction must be configured.');
  const amountPaise = Math.round(paired.amount * 100);
  if (amountPaise < legs[0].farePaise) fail('NO_APPLICABLE_PRICE', 'The paired fare cannot be below the retained first-leg fare.');
  return { amountPaise, allocations: [legs[0].farePaise, amountPaise - legs[0].farePaise] };
}

async function assertLegInventory(leg, { session, ignoreBookingId = null, quantity = 1, seatIds = null, bookings = null } = {}) {
  const now = new Date();
  let eligible = bookings;
  if (!eligible) {
    const scope = buildJourneyEntitlementScope({ scheduleId: leg.scheduleId,
      journeyInstanceId: leg.journeyInstanceId, entitlementDate: leg.plannedDepartureTime || leg.pickupAt });
    if (leg.isRecurring === false) scope.$or.push(
      { scheduleId: leg.scheduleId, journeyInstanceId: null, planType: { $ne: 'MONTHLY' }, cancelledDirections: { $ne: 'OUTBOUND' } },
      { returnScheduleId: leg.scheduleId, returnJourneyInstanceId: null, planType: { $ne: 'MONTHLY' }, cancelledDirections: { $ne: 'RETURN' } });
    const fetched = await Booking.find({ ...scope,
      ...(ignoreBookingId ? { _id: { $ne: ignoreBookingId } } : {}),
      $and: [{ $or: [{ paymentStatus: 'Completed', bookingStatus: { $in: ['Confirmed', 'Boarded'] } },
        { paymentStatus: 'Pending', bookingStatus: 'Pending', lockedUntil: { $gt: now } }] }] })
      .session(session).lean();
    eligible = fetched.filter((booking) => canUseBookingJourney(
      booking.paymentStatus === 'Pending' ? { ...booking, paymentStatus: 'Completed', bookingStatus: 'Confirmed' } : booking,
      leg.scheduleId, leg.plannedDepartureTime || leg.pickupAt));
  }
  const seats = eligible.flatMap((booking) => (booking.seatNumbers || []).filter((seat) => seat.status !== 'Cancelled'));
  if (seats.length + quantity > leg.capacity) fail('SEAT_UNAVAILABLE', 'This journey does not have enough capacity.');
  const wanted = seatIds || [leg.seatId];
  if (!leg.openSeating && seats.some((seat) => wanted.includes(String(seat.seatNumber)))) {
    fail('SEAT_UNAVAILABLE', 'The selected seat is no longer available.');
  }
}

const projectionValues = (reservation, leg, passenger, confirmed) => ({
  entitlementVersion: 2, sourceType: 'RIDE_RESERVATION', rideReservationId: reservation._id,
  productPurchaseId: reservation.purchaseId || null, rideEntitlementId: reservation.entitlementId || null,
  fundingType: reservation.fundingType, productLabel: reservation.productLabel || reservation.sourceSnapshot?.name || '',
  reservationState: confirmed ? 'CONFIRMED' : 'HELD', customerId: reservation.ownerId,
  scheduleId: leg.scheduleId, journeyInstanceId: leg.journeyInstanceId,
  returnScheduleId: null, returnJourneyInstanceId: null, planType: 'ONE_WAY', commuteDirection: 'OUTBOUND',
  pnrNumber: reservation.pnrNumber, qrCodeHash: reservation.qrCodeHash,
  isShuttle: leg.openSeating, seatNumbers: [{ seatNumber: leg.seatId || `OPEN-${reservation._id}`,
    passengerName: passenger?.name || 'Passenger', status: confirmed ? 'Confirmed' : 'Pending',
    pnr: reservation.pnrNumber, qrCodeHash: reservation.qrCodeHash }],
  boardingStop: leg.pickupStop, dropStop: leg.dropStop, passengerPickupAt: leg.pickupAt,
  passengerDropAt: leg.dropAt, serviceDateKey: leg.serviceDateKey, shiftKey: leg.shiftKey,
  totalAmount: Number(reservation.amountPaise || 0) / 100, amountPaid: confirmed ? Number(reservation.amountPaise || 0) / 100 : 0,
  paymentStatus: confirmed ? 'Completed' : 'Pending', bookingStatus: confirmed ? 'Confirmed' : 'Pending',
  lockedUntil: confirmed ? null : reservation.holdExpiresAt,
  earningDriverId: null, earningRecognizedAt: null,
});

async function acquireProjection(reservation, { session, expiresAt, allowProductScope = false } = {}) {
  requireSession(session);
  const prior = await Booking.findOne({ rideReservationId: reservation._id }).session(session);
  if (prior) return prior;
  const leg = reservation.leg;
  await lockJourneyInventory([leg.journeyInstanceId], session);
  const fresh = await inspectLeg({ ...leg, pickupStopKey: leg.pickupStop.stopKey, dropStopKey: leg.dropStop.stopKey }, { session, allowProductScope });
  if (fresh.assignmentVersion !== leg.assignmentVersion || idOf(fresh.busId) !== idOf(leg.busId) ||
    new Date(fresh.pickupAt).getTime() !== new Date(leg.pickupAt).getTime()) fail('VERSION_CONFLICT', 'The journey changed. Refresh your quote.');
  await assertLegInventory(fresh, { session });
  const passenger = await Passenger.findById(reservation.ownerId).select('name').session(session).lean();
  const plain = reservation.toObject ? reservation.toObject() : reservation;
  const [booking] = await Booking.create([projectionValues({ ...plain, holdExpiresAt: expiresAt || reservation.holdExpiresAt }, fresh, passenger, false)], { session });
  return booking;
}

async function confirmProjection(reservation, { session } = {}) {
  requireSession(session);
  await lockJourneyInventory([reservation.leg.journeyInstanceId], session);
  const booking = await Booking.findOne({ rideReservationId: reservation._id }).session(session);
  if (!booking || booking.bookingStatus === 'Cancelled') fail('SEAT_UNAVAILABLE', 'The reservation hold is unavailable.');
  if (booking.bookingStatus === 'Confirmed' || booking.bookingStatus === 'Boarded') return booking;
  if (!booking.lockedUntil || booking.lockedUntil <= new Date()) fail('HOLD_EXPIRED', 'The seat hold expired.');
  const actual = await inspectLeg(reservation.leg, { session, forDisplay: true });
  if (!actual.pickupAvailable || !actual.serviceEnabled ||
    actual.assignmentVersion !== reservation.leg.assignmentVersion) {
    fail('FULFILMENT_FAILED', 'The selected dated journey changed or became unavailable before fulfilment.');
  }
  await assertLegInventory(reservation.leg, { session, ignoreBookingId: booking._id });
  booking.paymentStatus = 'Completed'; booking.bookingStatus = 'Confirmed'; booking.lockedUntil = null;
  booking.reservationState = 'CONFIRMED'; booking.amountPaid = Number(reservation.amountPaise || 0) / 100;
  booking.seatNumbers.forEach((seat) => { seat.status = 'Confirmed'; });
  await booking.save({ session });
  return booking;
}

async function releaseProjection(reservation, { session } = {}) {
  requireSession(session);
  return Booking.updateOne({ rideReservationId: reservation._id, bookingStatus: { $ne: 'Boarded' } },
    { $set: { bookingStatus: 'Cancelled', reservationState: reservation.state || 'CANCELLED_PASSENGER',
      ticketStatus: 'Expired', lockedUntil: null, 'seatNumbers.$[].status': 'Cancelled' } }, { session });
}

async function moveProjection(reservation, targetLeg, { session } = {}) {
  requireSession(session);
  await lockJourneyInventory([reservation.leg.journeyInstanceId, targetLeg.journeyInstanceId], session);
  const booking = await Booking.findOne({ rideReservationId: reservation._id }).session(session);
  if (!booking || booking.bookingStatus !== 'Confirmed') fail('VERSION_CONFLICT', 'Only a confirmed unused ride can be moved.');
  await assertLegInventory(targetLeg, { session, ignoreBookingId: booking._id });
  const passenger = { name: booking.seatNumbers[0]?.passengerName };
  const values = projectionValues({ ...(reservation.toObject ? reservation.toObject() : reservation),
    pnrNumber: booking.pnrNumber, qrCodeHash: booking.qrCodeHash }, targetLeg, passenger, true);
  delete values.earningDriverId; delete values.earningRecognizedAt;
  Object.assign(booking, values); await booking.save({ session });
  return booking;
}

async function markBoardedProjection(reservation, { session, scannedAt, driverId } = {}) {
  requireSession(session);
  return Booking.updateOne({ rideReservationId: reservation._id, bookingStatus: 'Confirmed' },
    { $set: { bookingStatus: 'Boarded', boardingStatus: 'Boarded', reservationState: 'BOARDED',
      ticketStatus: 'Expired', scannedAt, 'seatNumbers.$[].status': 'Boarded' },
    $push: { boardingLogs: { date: reservation.leg.serviceDateKey, direction: reservation.leg.direction,
      journeyInstanceId: reservation.leg.journeyInstanceId, scheduleId: reservation.leg.scheduleId,
      scannedAt, scannedByDriverId: driverId, seatNumber: reservation.leg.seatId || null } } }, { session });
}

async function completeProjection(reservation, { session } = {}) {
  requireSession(session);
  return Booking.updateOne({ rideReservationId: reservation._id, bookingStatus: 'Boarded' },
    { $set: { reservationState: 'COMPLETED' } }, { session });
}

async function confirmProjectionsBatch(reservations, { session } = {}) {
  requireSession(session);
  if (!reservations?.length) return [];
  const reservationIds = reservations.map((r) => r._id);
  const now = new Date();
  const bookings = await Booking.find({ rideReservationId: { $in: reservationIds } }).session(session);
  if (bookings.length !== reservations.length) fail('SEAT_UNAVAILABLE', 'Some reservation holds are missing.');
  for (const booking of bookings) {
    if (booking.bookingStatus === 'Cancelled') fail('SEAT_UNAVAILABLE', 'The reservation hold is unavailable.');
    if (!['Confirmed', 'Boarded'].includes(booking.bookingStatus) && (!booking.lockedUntil || booking.lockedUntil <= now)) {
      fail('HOLD_EXPIRED', 'The seat hold expired.');
    }
  }

  await Booking.updateMany(
    { rideReservationId: { $in: reservationIds }, bookingStatus: { $nin: ['Confirmed', 'Boarded'] } },
    {
      $set: {
        paymentStatus: 'Completed',
        bookingStatus: 'Confirmed',
        lockedUntil: null,
        reservationState: 'CONFIRMED',
        'seatNumbers.$[].status': 'Confirmed',
      },
    },
    { session }
  );

  return bookings;
}

module.exports = { inspectLeg, acquireProjection, confirmProjection, confirmProjectionsBatch, releaseProjection, moveProjection,
  markBoardedProjection, completeProjection, lockJourneyInventory, assertLegInventory, orderedPoints, requireSession,
  assertLegacyInventory, sharedInventoryEnabled, hasV2Inventory, quoteRoundTrip, projectionValues };
