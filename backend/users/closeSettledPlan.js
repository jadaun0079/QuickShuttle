const Booking = require('../models/Booking');
const { Entitlement, Reservation, InventoryClaim, SlotClaim } = require('../ridePlans/models');
const { move, activateNext } = require('../ridePlans/services/ledger');
const { fail } = require('../ridePlans/errors');

async function closeSettledPlan({ entitlement, remaining }, settlement, session) {
  entitlement.status = 'CANCELLED'; entitlement.autoGenerationClosed = true;
  entitlement.version += 1; await entitlement.save({ session });
  const ids = remaining.map(r => r._id);
  const cancellation = { operator: true, early: true, adminSettlementId: settlement._id, feePaise: 0,
    refundablePaise: 0, restoreUnits: 0, refundDestination: 'EXTERNAL_PAYMENT', reason: settlement.note };
  if (ids.length) {
    const changed = await Reservation.updateMany({ _id: { $in: ids }, state: 'CONFIRMED' }, {
      $set: { state: 'CANCELLED_OPERATOR', cancelledAt: new Date(), cancellation,
        operatorRemedy: { eligible: false, appliedAt: new Date(), reason: 'Plan settled externally by admin.' } },
      $inc: { version: 1 },
    }, { session });
    if (changed.modifiedCount !== ids.length) fail('VERSION_CONFLICT', 'A reserved trip changed. Refresh the plan preview.');
    await Booking.updateMany({ rideReservationId: { $in: ids }, bookingStatus: { $ne: 'Boarded' } }, { $set: {
      bookingStatus: 'Cancelled', reservationState: 'CANCELLED_OPERATOR', ticketStatus: 'Expired', lockedUntil: null,
      'seatNumbers.$[].status': 'Cancelled',
    } }, { session });
    await InventoryClaim.updateMany({ reservationId: { $in: ids } }, { $set: { live: false } }, { session });
    await SlotClaim.updateMany({ reservationId: { $in: ids } }, { $set: { live: false, terminalUse: false } }, { session });
  }
  const deltas = {}, balances = entitlement.balances;
  const retired = ['available', 'held', 'reserved'].reduce((sum, bucket) => {
    if (balances[bucket]) deltas[bucket] = -balances[bucket];
    return sum + (balances[bucket] || 0);
  }, 0);
  if (retired) { deltas.expired = retired; await move(entitlement._id, deltas, { session,
    businessKey: `admin-plan-settlement:${settlement._id}:credits`, event: 'ADMIN_PLAN_SETTLED',
    actorId: settlement.recordedBy, reason: settlement.note }); }
  const closed = await Entitlement.findById(entitlement._id).session(session);
  if (closed.kind === 'FLEXIBLE_PACK' && ['ACTIVE', 'EXPIRED', 'EXHAUSTED'].includes(settlement.before.status)) await activateNext(closed, session);
  return closed;
}
module.exports = { closeSettledPlan };
