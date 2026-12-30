const { Reservation, Entitlement } = require('../models');
const Booking = require('../../models/Booking');
const { lockAccount } = require('../transaction');
const { lockJourneyInventory } = require('../../utils/ridePlanBridge');
const { RESERVATION, LIVE, DEFAULTS } = require('../constants');
const { fail } = require('../errors');

const retimedLeg = (leg, before, after) => {
  const delta = new Date(after.plannedDepartureTime) - new Date(before.plannedDepartureTime);
  const move = (value) => new Date(new Date(value).getTime() + delta);
  const dropAt = new Date(leg.dropAt).getTime() === new Date(before.plannedArrivalTime).getTime()
    ? new Date(after.plannedArrivalTime) : move(leg.dropAt);
  return { ...leg, pickupAt: move(leg.pickupAt), dropAt, plannedDepartureTime: after.plannedDepartureTime,
    plannedArrivalTime: after.plannedArrivalTime, departureAt: after.plannedDepartureTime,
    arrivalAt: after.plannedArrivalTime, assignmentVersion: after.assignmentVersion };
};

async function retimeReservations(changes, session, now) {
  const ids = [...changes.values()].map(({ before }) => before._id);
  const rows = await Reservation.find({ 'leg.journeyInstanceId': { $in: ids }, state: { $in: LIVE },
    $or: [{ state: { $ne: RESERVATION.HELD } }, { holdExpiresAt: { $gt: now } }] }).session(session);
  if (rows.some((row) => row.state === RESERVATION.BOARDED)) fail('JOURNEY_ALREADY_BOARDED', 'A passenger has already boarded an affected journey. Use Daily Status for that journey.');
  const owners = [...new Set(rows.map((row) => String(row.ownerId)))].sort();
  for (const owner of owners) await lockAccount(owner, session);
  await lockJourneyInventory(ids, session);
  const proposed = new Map(rows.map((row) => { const change = changes.get(String(row.leg.journeyInstanceId));
    return [String(row._id), retimedLeg(row.leg, change.before, change.after)]; }));
  const entitlements = await Entitlement.find({ _id: { $in: rows.map((row) => row.entitlementId).filter(Boolean) } }).session(session).lean();
  const byId = new Map(entitlements.map((row) => [String(row._id), row]));
  const siblings = owners.length ? await Reservation.find({ ownerId: { $in: owners }, state: { $in: LIVE },
    $or: [{ state: { $ne: RESERVATION.HELD } }, { holdExpiresAt: { $gt: now } }] }).session(session).lean() : [];
  const overlaps = (a, b) => new Date(a.pickupAt) < new Date(b.dropAt) && new Date(b.pickupAt) < new Date(a.dropAt);
  for (const row of rows) {
    const leg = proposed.get(String(row._id)), entitlement = byId.get(String(row.entitlementId));
    if (leg.pickupAt <= now || leg.dropAt <= leg.pickupAt) fail('INVALID_PICKUP_TIME', 'The new timing must keep every reserved pickup in the future and before its drop.');
    if (entitlement && (leg.pickupAt < new Date(entitlement.validFrom) || leg.pickupAt >= new Date(entitlement.expiresAt)))
      fail('PURCHASED_VALIDITY_CONFLICT', 'The new timing falls outside a passenger’s purchased validity.');
    if (siblings.some((other) => String(other.ownerId) === String(row.ownerId) && String(other._id) !== String(row._id) &&
      overlaps(leg, proposed.get(String(other._id)) || other.leg) && !overlaps(row.leg, other.leg)))
      fail('TRAVEL_OVERLAP', 'The new timing overlaps another reserved journey for an affected passenger.');
  }
  for (const row of rows) {
    const leg = proposed.get(String(row._id)), previousPickup = new Date(row.leg.pickupAt);
    const material = Math.abs(leg.pickupAt - previousPickup) > DEFAULTS.materialChangeMinutes * 60000;
    if (row.state === RESERVATION.CONFIRMED && (material || row.operatorRemedy?.eligible)) row.operatorRemedy = {
      ...row.operatorRemedy, eligible: true, reason: 'Recurring trip timing updated by operator.', flaggedAt: now,
      changedPickupAt: leg.pickupAt, eventId: `series-time:${leg.journeyInstanceId}:${leg.assignmentVersion}` };
    row.leg = leg; row.markModified('leg'); row.version += 1;
    await row.save({ session });
    await Booking.updateOne({ rideReservationId: row._id }, { $set: { passengerPickupAt: leg.pickupAt, passengerDropAt: leg.dropAt } }, { session });
  }
  return rows.length;
}
module.exports = { retimeReservations, retimedLeg };
