const Booking = require('../models/Booking');
const JourneyInstance = require('../models/JourneyInstance');
const Bus = require('../models/Bus');
const Driver = require('../models/Driver');
const Route = require('../models/Route');
const { canUseBookingJourney, bookingJourneyDirection } = require('./bookingJourneyEligibility');
const { combineServiceDateAndClock, getServiceDateKey } = require('./serviceDate');

const idOf = (value) => String(value?._id || value || '');
const activeSeats = (booking) => (booking.seatNumbers || []).filter((seat) => seat.status !== 'Cancelled');
const assignmentError = (instance, bus, driver, route, bookings) => {
  if (!bus || !driver || !route) return 'Select a valid bus, driver and route.';
  const eligible = bookings.filter((booking) => {
    if (!canUseBookingJourney(booking, instance.scheduleId, instance.plannedDepartureTime)) return false;
    if (booking.planType === 'MONTHLY') return true;
    if (instance.virtual) return false;
    const reference = bookingJourneyDirection(booking, instance.scheduleId) === 'RETURN'
      ? booking.returnJourneyInstanceId : booking.journeyInstanceId;
    return !reference || idOf(reference) === idOf(instance);
  });
  const seats = eligible.flatMap(activeSeats);
  if (seats.length > Number(bus.totalCapacity || 0)) {
    return 'The selected bus does not have enough capacity for the booked passengers.';
  }
  if (!bus.isShuttle) {
    const available = new Set((bus.seatLayout || []).map((seat) => String(seat.seatNumber)));
    if (seats.some((seat) => !available.has(String(seat.seatNumber)))) {
      return 'The selected bus does not contain every booked seat. Choose a compatible bus.';
    }
  }
  const labels = new Set([route.source, ...(route.stops || []), route.destination]
    .filter(Boolean).flatMap((stop) => [stop.name, stop.stopName, stop.displayStopName])
    .filter(Boolean).map((value) => String(value).trim().toLowerCase()));
  if (eligible.some((booking) => [booking.boardingStop, booking.dropStop].some((stop) =>
    !labels.has(String(stop?.name || '').trim().toLowerCase())))) {
    return 'The selected route must include the boarding and drop stops of every booked passenger.';
  }
  return null;
};

const validateJourneyAssignments = async (instances, suppliedBookings = null) => {
  if (!instances.length) return null;
  const ids = (field) => [...new Set(instances.map((item) => idOf(item[field])).filter(Boolean))];
  const [buses, drivers, routes, bookings] = await Promise.all([
    Bus.find({ _id: { $in: ids('busId') } }).select('totalCapacity isShuttle seatLayout').lean(),
    Driver.find({ _id: { $in: ids('driverId') } }).select('_id').lean(),
    Route.find({ _id: { $in: ids('routeId') } }).select('source destination stops').lean(),
    suppliedBookings || Booking.find({ paymentStatus: 'Completed', bookingStatus: { $in: ['Confirmed', 'Boarded'] },
      $or: [{ scheduleId: { $in: ids('scheduleId') } }, { returnScheduleId: { $in: ids('scheduleId') } }] }).lean(),
  ]);
  const byId = (rows) => new Map(rows.map((row) => [idOf(row), row]));
  const busById = byId(buses), driverById = byId(drivers), routeById = byId(routes);
  for (const instance of instances) {
    const error = assignmentError(instance, busById.get(idOf(instance.busId)),
      driverById.get(idOf(instance.driverId)), routeById.get(idOf(instance.routeId)), bookings);
    if (error) return error;
  }
  return null;
};

const validateScheduleAssignmentChange = async (before, after) => {
  const fields = ['routeId', 'busId', 'driverId'].filter((field) => idOf(before[field]) !== idOf(after[field]));
  if (!fields.length) return null;
  const [instances, bookings] = await Promise.all([
    JourneyInstance.find({ scheduleId: before._id, status: 'SCHEDULED',
      dutyStatus: { $nin: ['ACCEPTED', 'COMPLETED', 'CANCELLED_BY_SYSTEM'] } }).lean(),
    Booking.find({ paymentStatus: 'Completed', bookingStatus: { $in: ['Confirmed', 'Boarded'] },
      $or: [{ scheduleId: before._id }, { returnScheduleId: before._id }] }).lean(),
  ]);
  const candidates = instances.map((instance) => {
    const next = { ...instance };
    for (const field of fields) {
      if (!instance.assignmentOverrides?.includes(field) && idOf(instance[field]) === idOf(before[field])) next[field] = after[field];
    }
    return next;
  });
  const days = new Set();
  for (const booking of bookings.filter((item) => item.planType === 'MONTHLY' && new Date(item.validUntil) >= new Date())) {
    const start = new Date(Math.max(Date.now(), new Date(booking.validFrom).getTime()));
    for (let offset = 0; offset < 7; offset += 1) {
      const key = getServiceDateKey(new Date(start.getTime() + offset * 86400000));
      if (days.has(key)) continue;
      days.add(key);
      candidates.push({ ...after, _id: null, scheduleId: before._id, virtual: true,
        plannedDepartureTime: combineServiceDateAndClock(key, after.departureDate) });
    }
  }
  if (!candidates.length) candidates.push({ ...after, _id: null, scheduleId: before._id,
    plannedDepartureTime: after.departureDate });
  return validateJourneyAssignments(candidates, bookings);
};

module.exports = { assignmentError, validateJourneyAssignment: (instance) => validateJourneyAssignments([instance]),
  validateScheduleAssignmentChange };
