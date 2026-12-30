const mongoose = require('mongoose');
const M = require('../../ridePlans/models');
const Schedule = require('../../models/Schedule');
const Journey = require('../../models/JourneyInstance');
const Booking = require('../../models/Booking');
const Route = require('../../models/Route');
const Bus = require('../../models/Bus');
const Driver = require('../../models/Driver');
const Passenger = require('../../models/Passenger');
const bridge = require('../../utils/ridePlanBridge');
const { strictTransaction } = require('../../ridePlans/transaction');
const { getServiceDateKey, combineServiceDateAndClock, startOfServiceDay } = require('../../utils/serviceDate');
const oid = () => new mongoose.Types.ObjectId();
const day = (offset, clock = '17:45') => combineServiceDateAndClock(getServiceDateKey(new Date(Date.now() + offset * 86400000)), `2030-01-01T${clock}:00+05:30`);

async function fixture() {
  for (const Model of [...Object.values(M), Schedule, Journey, Booking, Route, Bus, Driver, Passenger]) await Model.deleteMany({});
  const routeId = oid(), busId = oid(), driverId = oid(), ownerId = oid();
  const stops = [{ stopKey: 'A', stopName: 'Home', lat: 28, lng: 77, time_from_prev_mins: 0, price_from_prev: 0 },
    { stopKey: 'B', stopName: 'Office', lat: 29, lng: 78, time_from_prev_mins: 120, price_from_prev: 100 }];
  await Route.collection.insertOne({ _id: routeId, routeName: 'Timing test', ridePlanEligible: true,
    source: { ...stops[0], name: 'Home' }, destination: { ...stops[1], name: 'Office' }, stops, baseFare: 100 });
  await Bus.collection.insertOne({ _id: busId, totalCapacity: 4, isShuttle: false,
    seatLayout: ['L1', 'L2', 'L3', 'L4'].map((seatNumber) => ({ seatNumber })) });
  await Driver.collection.insertOne({ _id: driverId, name: 'Local Test Driver' });
  await Passenger.collection.insertOne({ _id: ownerId, name: 'Local Test Passenger', fcmToken: 'test-android', expoPushToken: 'test-ios' });
  const schedule = await Schedule.create({ routeId, busId, driverId, departureDate: day(1), arrivalDate: day(1, '19:45'),
    isRecurring: true, recurringDays: ['All Days'], status: 'ACTIVE', validFrom: day(-5),
    ridePlanService: { enabled: true, cityId: 'test-city', serviceCategory: 'COMMUTE', shiftKey: 'EVENING', timezone: 'Asia/Kolkata' } });
  const makeJourney = (offset, patch = {}) => Journey.create({ scheduleId: schedule._id, routeId, busId, driverId,
    date: startOfServiceDay(day(offset)), serviceDateKey: getServiceDateKey(day(offset)),
    recurrenceDateKey: getServiceDateKey(day(offset)), plannedDepartureTime: day(offset), plannedArrivalTime: day(offset, '19:45'), ...patch });
  const first = await makeJourney(1), far = await makeJourney(35), accepted = await makeJourney(4, { dutyStatus: 'ACCEPTED' });
  const custom = await makeJourney(3, { hasCustomScheduleTime: true, plannedDepartureTime: day(3, '18:00'), plannedArrivalTime: day(3, '20:00') });
  const running = await makeJourney(-1, { status: 'ONGOING', actualDepartureTime: day(-1) });
  const completed = await makeJourney(-2, { status: 'COMPLETED', dutyStatus: 'COMPLETED' });
  const cancelled = await makeJourney(5, { status: 'CANCELLED' });
  const entitlement = await M.Entitlement.create({ ownerId, kind: 'SCHEDULED_FLEXI', status: 'ACTIVE', creditCap: 5, granted: 5,
    balances: { available: 3, reserved: 2 }, validFrom: day(-1), expiresAt: day(65), productSnapshot: { name: 'Purchased test pass' } });
  const reserve = async (instance, patch = {}) => {
    const leg = await bridge.inspectLeg({ journeyInstanceId: instance._id, pickupStopKey: 'A', dropStopKey: 'B', seatId: 'L1' });
    return strictTransaction(async (session) => {
      const [r] = await M.Reservation.create([{ ownerId, entitlementId: entitlement._id, fundingType: 'FLEXI', state: 'CONFIRMED',
        leg, amountPaise: 10000, pnrNumber: `TIMING${oid()}`, qrCodeHash: String(oid()), sourceSnapshot: entitlement.productSnapshot,
        ...patch }], { session });
      const b = await bridge.acquireProjection(r, { session, expiresAt: new Date(Date.now() + 600000) });
      r.bookingId = b._id; await r.save({ session });
      if (r.state === 'CONFIRMED') await bridge.confirmProjection(r, { session });
      await M.InventoryClaim.create([{ reservationId: r._id, journeyInstanceId: leg.journeyInstanceId, inventoryKey: leg.inventoryKey }], { session });
      await M.SlotClaim.create([{ ownerId: r.ownerId, serviceDateKey: leg.serviceDateKey, shiftKey: leg.shiftKey, reservationId: r._id }], { session });
      return r;
    });
  };
  const rows = [await reserve(first), await reserve(far)];
  await M.Ledger.create({ ownerId, entitlementId: entitlement._id, businessKey: `fixture:${entitlement._id}`, event: 'RIDE_RESERVED', deltas: { available: -2, reserved: 2 } });
  const payload = { routeId, busId, driverId, departureDate: day(1, '17:20').toISOString(), arrivalDate: day(1, '19:20').toISOString(),
    status: 'ACTIVE', isRecurring: true, recurringDays: ['All Days'], isCancellationAllowed: true,
    ridePlanService: schedule.toObject().ridePlanService, returnTripEnabled: false };
  return { schedule, first, far, accepted, custom, running, completed, cancelled, entitlement, rows, payload, ownerId, reserve, makeJourney };
}
module.exports = { fixture, oid, day };
