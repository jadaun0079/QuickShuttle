const Booking = require('../models/Booking');
const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const { haversineKm } = require('./geoUtils');
const { buildJourneyEntitlementScope } = require('./bookingEntitlementScope');
const { bookingJourneyDirection, canUseBookingJourney } = require('./bookingJourneyEligibility');
const { getIndiaDateKey, getIndiaDayRange } = require('../constants/commutePlans');

const PICKUP_APPROACHING_1KM = 'PICKUP_APPROACHING_1KM';
const PICKUP_ARRIVED = 'PICKUP_ARRIVED';
const APPROACHING_RADIUS_KM = Number(process.env.PASSENGER_PICKUP_APPROACH_RADIUS_KM) || 1;
const ARRIVAL_MATCH_RADIUS_KM = Number(process.env.PASSENGER_PICKUP_ARRIVAL_RADIUS_KM) || 0.25;
const idOf = (value) => String(value?._id || value || '');
const getStopName = (stop) => String(stop?.displayStopName || stop?.stopName || stop?.name || 'your pickup point').trim();
const normalizeName = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');

const isSameStop = (a, b) => {
  if (!a || !b) return false;
  if (normalizeName(getStopName(a)) === normalizeName(getStopName(b))) return true;
  const coordinates = [a.lat, a.lng, b.lat, b.lng].map(Number);
  return coordinates.every(Number.isFinite) && haversineKm(...coordinates) <= ARRIVAL_MATCH_RADIUS_KM;
};

const loadJourneyContext = async (reference) => {
  if (!reference) return null;
  let instance = await JourneyInstance.findById(reference)
    .populate('routeId', 'routeName source destination stops').populate('busId', 'busName busNumber').lean();
  const schedule = await Schedule.findById(instance?.scheduleId || reference)
    .populate('routeId', 'routeName source destination stops')
    .populate('busId', 'busName busNumber').lean();
  if (!schedule || schedule.isEnabled === false) return null;
  if (!instance && schedule.isRecurring) {
    const day = getIndiaDayRange(new Date());
    instance = await JourneyInstance.findOne({ scheduleId: schedule._id, status: 'ONGOING',
      plannedDepartureTime: { $gte: day.start, $lte: day.end } })
      .populate('routeId', 'routeName source destination stops').populate('busId', 'busName busNumber').lean();
  }
  if (schedule.isRecurring && !instance) return null;
  if (!['ONGOING', 'IN_TRANSIT', 'HALTED_AT_STOP', 'EMERGENCY'].includes(instance?.status || schedule.status)) return null;
  if (instance?.routeId?.source) schedule.routeId = instance.routeId;
  if (instance?.busId?.busName) schedule.busId = instance.busId;
  return { schedule, instance, departure: instance?.plannedDepartureTime || schedule.departureDate };
};

const isPendingForJourney = (booking, direction, date, journeyId) => {
  const activeSeats = (booking.seatNumbers || []).filter((seat) => seat.status !== 'Cancelled');
  if (!['MONTHLY', 'RETURN'].includes(booking.planType)) return activeSeats.some((seat) => seat.status !== 'Boarded');
  return activeSeats.some((seat) => !(booking.boardingLogs || []).some((log) =>
    log.direction === direction && (!log.seatNumber || String(log.seatNumber) === String(seat.seatNumber)) &&
    (booking.planType !== 'MONTHLY' || log.date === date ||
      (log.journeyInstanceId && idOf(log.journeyInstanceId) === idOf(journeyId)))));
};

const sendPickupAlerts = async ({ scheduleId, busLat, busLng, arrivedStop }) => {
  if (!arrivedStop && ![Number(busLat), Number(busLng)].every(Number.isFinite)) return { sent: 0 };
  const context = await loadJourneyContext(scheduleId);
  if (!context) return { sent: 0 };
  const { schedule, instance, departure } = context;
  const date = getIndiaDateKey(departure);
  const bookings = await Booking.find({
    ...buildJourneyEntitlementScope({ scheduleId: schedule._id,
      journeyInstanceId: schedule.isRecurring ? instance?._id : null, entitlementDate: departure }),
    paymentStatus: 'Completed', bookingStatus: { $in: ['Confirmed', 'Boarded'] },
  }).lean();
  const alertKind = arrivedStop ? PICKUP_ARRIVED : PICKUP_APPROACHING_1KM;
  const { createPassengerNotification, NOTIFICATION_TYPES } = require('./passengerNotificationHelper');
  let sent = 0;
  for (const booking of bookings) {
    if (!canUseBookingJourney(booking, schedule._id, departure)) continue;
    const direction = bookingJourneyDirection(booking, schedule._id);
    if (!isPendingForJourney(booking, direction, date, instance?._id)) continue;
    const stop = direction === 'RETURN' ? booking.dropStop : booking.boardingStop;
    const distanceKm = arrivedStop ? 0 : haversineKm(Number(busLat), Number(busLng), Number(stop?.lat), Number(stop?.lng));
    if (arrivedStop ? !isSameStop(stop, arrivedStop) : !Number.isFinite(distanceKm) || distanceKm > APPROACHING_RADIUS_KM) continue;
    const key = `${idOf(instance || schedule)}:${date}:${direction}:${alertKind}`;
    const notification = await createPassengerNotification({
      passengerId: booking.customerId, type: NOTIFICATION_TYPES.ETA_ALERT,
      dedupeKey: `pickup:${idOf(booking)}:${key}`,
      title: arrivedStop ? 'Bus has reached your stop' : 'Bus is 1 km away',
      message: arrivedStop
        ? `Your bus has arrived at ${getStopName(stop)}. Please board now and keep your QR ticket ready.`
        : `Your bus is about ${Math.max(50, Math.round(distanceKm * 1000 / 50) * 50)}m from ${getStopName(stop)}. Please be ready at the pickup point.`,
      data: { alertKind, bookingId: idOf(booking), scheduleId: idOf(instance || schedule),
        masterScheduleId: idOf(schedule), direction, pnr: booking.pnrNumber || '', pnrNumber: booking.pnrNumber || '',
        boardingStop: getStopName(stop), stopName: getStopName(stop), routeName: schedule.routeId?.routeName || '',
        busNumber: schedule.busId?.busNumber || '', busName: schedule.busId?.busName || '',
        seats: (booking.seatNumbers || []).filter((seat) => seat.status !== 'Cancelled').map((seat) => seat.seatNumber).join(', '),
        distanceMeters: Math.max(0, Math.round(distanceKm * 1000)), type: NOTIFICATION_TYPES.ETA_ALERT },
    });
    if (notification) {
      sent += 1;
      const { emitToPassenger } = require('./socketService');
      emitToPassenger(idOf(booking.customerId), 'eta:alert', {
        notificationId: idOf(notification), type: notification.type,
        title: notification.title, message: notification.message,
        data: notification.data, deeplink: notification.deeplink, createdAt: notification.createdAt,
      });
    }
  }
  return { sent };
};

const sendPickupApproachAlerts = (payload) => sendPickupAlerts(payload);
const sendPickupArrivedAlerts = (payload) => sendPickupAlerts(payload);

module.exports = { PICKUP_APPROACHING_1KM, PICKUP_ARRIVED, sendPickupApproachAlerts, sendPickupArrivedAlerts };
