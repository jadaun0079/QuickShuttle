const { Reservation, BoardingClaim, SlotClaim, Outbox } = require('../models');
const { strictTransaction, lockAccount } = require('../transaction');
const { fail } = require('../errors');
const { move, activateNext } = require('./ledger');
const { requireCapability } = require('../config');
const boardReservation = async ({ reservationId, journeyInstanceId, driverId, operationKey, scannedAt, offline = false }) => {
  requireCapability('driverScan');
  if (typeof operationKey !== 'string' || operationKey.length < 8 || operationKey.length > 120) fail('IDEMPOTENCY_KEY_REQUIRED', 'A scan operation identifier is required.', 400);
  return strictTransaction(async (session) => {
    const r = await Reservation.findById(reservationId).session(session);
    if (!r) fail('NOT_FOUND', 'Reservation not found.', 404);
    await lockAccount(r.ownerId, session);
    const prior = await BoardingClaim.findOne({ reservationId }).session(session);
    if (prior) {
      if (String(prior.driverId) !== String(driverId) || String(prior.journeyInstanceId) !== String(journeyInstanceId)) fail('ALREADY_BOARDED', 'This ticket was already consumed.');
      return { alreadyBoarded: true, reservationId: r._id, bookingId: r.bookingId };
    }
    if (r.state !== 'CONFIRMED') fail('TICKET_NOT_USABLE', 'This dated ticket is not confirmed or was cancelled.');
    if (String(r.leg.journeyInstanceId) !== String(journeyInstanceId)) fail('WRONG_JOURNEY', 'This ticket belongs to another dated journey.');
    const bridge = require('../../utils/ridePlanBridge');
    const leg = await bridge.inspectLeg(r.leg, { ownerId: r.ownerId, session, forBoarding: true });
    if (String(leg.driverId) !== String(driverId)) fail('WRONG_DRIVER', 'You are not the assigned driver.', 403);
    const scan = scannedAt ? new Date(scannedAt) : new Date();
    if (!Number.isFinite(scan.getTime()) || scan > new Date(Date.now() + 60000) || !offline && scan < new Date(Date.now() - 60000)) fail('INVALID_SCAN_TIME', 'Refresh the dated manifest before scanning.');
    const instance = await require('../../models/JourneyInstance').findById(journeyInstanceId).session(session).lean();
    const scanError = require('../../utils/ticketBoarding').getJourneyScanError({ instance, scanTime: scan, offline });
    if (scanError) fail('TICKET_NOT_USABLE', scanError);
    await BoardingClaim.create([{ reservationId, journeyInstanceId, driverId, operationKey, scannedAt: scan, offline }], { session });
    r.state = 'BOARDED'; r.boardedAt = scan; r.version += 1; await r.save({ session });
    if (['ENTITLEMENT', 'COMPENSATION'].includes(r.fundingType)) {
      const e = await move(r.entitlementId, { reserved: -1, used: 1 }, { session, businessKey: `board:${r._id}`, event: 'RIDE_USED', reservationId: r._id });
      await activateNext(e, session);
    }
    await SlotClaim.updateOne({ reservationId }, { $set: { terminalUse: true, expiresAt: null } }, { session });
    await bridge.markBoardedProjection(r, { session, scannedAt: scan, driverId });
    await Outbox.create([{ businessKey: `board:${r._id}`, ownerId: r.ownerId, type: 'RIDE_BOARDED', payload: { reservationId } }], { session });
    return { reservationId: r._id, bookingId: r.bookingId, alreadyBoarded: false, state: r.state };
  });
};
module.exports = { boardReservation };
