const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const JourneyInstance = require('../models/JourneyInstance');
const { sharedInventoryEnabled, lockJourneyInventory } = require('./ridePlanBridge');
const { buildJourneyEntitlementScope } = require('./bookingEntitlementScope');
const { assignmentError } = require('./journeyAssignment');
const Bus = require('../models/Bus');
const Route = require('../models/Route');
const Driver = require('../models/Driver');

async function v2InScope(instance) {
  if (sharedInventoryEnabled()) return true;
  if (mongoose.connection.readyState !== 1) return false;
  return Boolean(await Booking.exists({ entitlementVersion: 2, journeyInstanceId: instance._id }));
}

async function persistJourneyOperation(instance, before = null, reason = 'Journey updated by operator.') {
  if (!await v2InScope(instance)) return instance.save();
  return require('../ridePlans/transaction').strictTransaction(async (session) => {
    await lockJourneyInventory([instance._id], session);
    const current = await JourneyInstance.findById(instance._id).session(session).lean();
    if (current.status === 'ONGOING' && ['routeId', 'busId', 'driverId', 'plannedDepartureTime', 'plannedArrivalTime']
      .some((field) => String(current[field]) !== String(instance[field]?._id || instance[field]))) {
      require('../ridePlans/errors').fail('JOURNEY_ONGOING', 'Finish the ongoing journey before changing its assignment or time.');
    }
    const expectedVersion = before?.assignmentVersion ?? instance.assignmentVersion ?? 1;
    if ((current.assignmentVersion || 1) !== expectedVersion) {
      require('../ridePlans/errors').fail('VERSION_CONFLICT', 'The journey changed. Refresh before editing.');
    }
    const [bus, route, driver, bookings] = await Promise.all([
      Bus.findById(instance.busId).session(session).lean(), Route.findById(instance.routeId).session(session).lean(),
      Driver.findById(instance.driverId).select('_id').session(session).lean(),
      Booking.find({ ...buildJourneyEntitlementScope({ scheduleId: instance.scheduleId,
        journeyInstanceId: instance._id, entitlementDate: current.plannedDepartureTime }),
        $and: [{ $or: [{ paymentStatus: 'Completed', bookingStatus: { $in: ['Confirmed', 'Boarded'] } },
          { paymentStatus: 'Pending', bookingStatus: 'Pending', lockedUntil: { $gt: new Date() } }] }] }).session(session).lean(),
    ]);
    const paid = bookings.map((booking) => booking.paymentStatus === 'Pending'
      ? { ...booking, paymentStatus: 'Completed', bookingStatus: 'Confirmed' } : booking);
    const error = assignmentError(instance, bus, driver, route, paid);
    if (error && instance.status !== 'CANCELLED') require('../ridePlans/errors').fail('INCOMPATIBLE_ASSIGNMENT', error);
    const points = require('./ridePlanBridge').orderedPoints(route || {});
    const materialChange = Math.abs(new Date(instance.plannedDepartureTime) - new Date(current.plannedDepartureTime)) > 10 * 60000 ||
      paid.some((booking) => {
        if (booking.entitlementVersion !== 2 || !booking.passengerPickupAt) return false;
        const name = String(booking.boardingStop?.name || '').trim().toLowerCase();
        const index = points.findIndex((point) => [point.name, point.stopName, point.displayStopName]
          .some((value) => String(value || '').trim().toLowerCase() === name));
        const minutes = points.slice(0, index + 1).reduce((total, point) => total + Math.max(0, Number(point.time_from_prev_mins) || 0), 0);
        return index >= 0 && Math.abs(new Date(instance.plannedDepartureTime).getTime() + minutes * 60000 -
          new Date(booking.passengerPickupAt).getTime()) > 10 * 60000;
      });
    instance.assignmentVersion = expectedVersion + 1;
    await instance.save({ session });
    const eventId = `journey:${instance._id}:${instance.assignmentVersion}`;
    await require('../ridePlans/models').Outbox.create([{ businessKey: eventId, type: 'JOURNEY_OPERATION_CHANGED',
      payload: { journeyInstanceId: instance._id, reason, cancelled: instance.status === 'CANCELLED',
        materialChange, assignmentVersion: instance.assignmentVersion, eventId } }], { session });
    return instance;
  });
}

async function enqueueCancelledJourney(instanceId, reason) {
  if (!sharedInventoryEnabled() && mongoose.connection.readyState !== 1) return;
  const instance = await JourneyInstance.findById(instanceId).select('status updatedAt assignmentVersion').lean();
  if (!instance || instance.status !== 'CANCELLED') return;
  if (!sharedInventoryEnabled() && !await Booking.exists({ entitlementVersion: 2, journeyInstanceId: instanceId })) return;
  const eventId = `journey-cancel:${instanceId}:${instance.updatedAt?.getTime() || instance.assignmentVersion || 1}`;
  await require('../ridePlans/models').Outbox.updateOne({ businessKey: eventId }, { $setOnInsert: {
    type: 'JOURNEY_OPERATION_CHANGED', payload: { journeyInstanceId: instanceId, cancelled: true, reason, eventId } } }, { upsert: true });
}
module.exports = { persistJourneyOperation, enqueueCancelledJourney };
