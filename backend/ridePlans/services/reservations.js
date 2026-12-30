const crypto = require('crypto');
const Booking = require('../../models/Booking');
const Passenger = require('../../models/Passenger');
const { Reservation, Entitlement, Group, SlotClaim, InventoryClaim, Outbox, Quote, Purchase, Fee } = require('../models');
const { command } = require('../transaction');
const { owned, validQuote, noFees, inspectLegs } = require('./quotes');
const { move, activateNext } = require('./ledger');
const { requireCapability } = require('../config');
const { validateEntitlementLeg, cancellation, addDays } = require('../rules');
const { fail } = require('../errors');
const { getPaymentHoldMinutes } = require('../../constants/paymentConstants');
const { allocate } = require('../money');
const bridge = () => require('../../utils/ridePlanBridge');
const reservationDto = (reservation) => {
  const plain = reservation?.toObject ? reservation.toObject() : { ...reservation };
  if (!['CONFIRMED', 'BOARDED'].includes(plain.state)) delete plain.qrCodeHash;
  return { ...plain, reservationId: plain._id, entitlementVersion: 2, canCancel: ['CONFIRMED', 'HELD'].includes(plain.state),
    canReschedule: plain.state === 'CONFIRMED' && new Date(plain.leg.pickupAt) > new Date(), funding: plain.fundingType };
};
const acquireSlot = async (reservation, session) => {
  if (!['ENTITLEMENT', 'COMPENSATION', 'FLEXI'].includes(reservation.fundingType)) return;
  await SlotClaim.updateMany({ ownerId: reservation.ownerId, live: true, terminalUse: false, expiresAt: { $lte: new Date() } }, { $set: { live: false } }, { session });
  if (await SlotClaim.exists({ ownerId: reservation.ownerId, serviceDateKey: reservation.leg.serviceDateKey,
    shiftKey: reservation.leg.shiftKey, live: true }).session(session)) fail('SHIFT_LIMIT', 'You already have a ride or recorded use in this service shift.');
  await SlotClaim.create([{ ownerId: reservation.ownerId, reservationId: reservation._id, serviceDateKey: reservation.leg.serviceDateKey,
    shiftKey: reservation.leg.shiftKey, live: true, expiresAt: reservation.state === 'HELD' ? reservation.holdExpiresAt : null }], { session });
};
const overlap = async (ownerId, leg, session, ignoreId) => {
  if (await Reservation.exists({ ownerId, ...(ignoreId ? { _id: { $ne: ignoreId } } : {}), state: { $in: ['HELD', 'CONFIRMED', 'BOARDED'] },
    'leg.pickupAt': { $lt: new Date(leg.dropAt) }, 'leg.dropAt': { $gt: new Date(leg.pickupAt) },
    $or: [{ state: { $ne: 'HELD' } }, { holdExpiresAt: { $gt: new Date() } }] }).session(session))
    fail('TRAVEL_OVERLAP', 'You already have an overlapping journey.');
};
const makeReservations = async (ownerId, snapshot, { session, purchase, hold = false, flexi = false } = {}) => {
  const legs = await inspectLegs(ownerId, snapshot.legs, session, { allowProductScope: flexi });
  if (legs.some((leg, i) => snapshot.legs[i].assignmentVersion !== leg.assignmentVersion)) fail('VERSION_CONFLICT', 'This journey assignment changed. Refresh the quote.', 409, 'REQUOTE');
  const entitlement = snapshot.funding?.entitlementId ? await owned(Entitlement, snapshot.funding.entitlementId, ownerId, session) : null;
  if (entitlement) legs.forEach((leg) => validateEntitlementLeg(entitlement, leg));
  const fundingType = flexi ? 'FLEXI' : entitlement?.kind === 'COMPENSATION' ? 'COMPENSATION' : entitlement ? 'ENTITLEMENT' : 'CASH';
  const values = snapshot.allocations || (fundingType === 'CASH' ? legs.map((leg) => leg.farePaise) : legs.map(() => 0));
  const [group] = await Group.create([{ ownerId, purchaseId: purchase?._id, kind: flexi ? 'FLEXI' : legs.length === 2 ? 'ROUND_TRIP' : 'SINGLE',
    state: hold ? 'HELD' : 'CONFIRMED', amountPaise: snapshot.amountPaise, allocations: values }], { session });

  const now = new Date();
  await InventoryClaim.updateMany({ live: true, expiresAt: { $lte: now } }, { $set: { live: false } }, { session });

  if (legs.length > 1) {
    const holdExpiresAt = hold ? new Date(now.getTime() + getPaymentHoldMinutes() * 60000) : null;

    // 1. Overlap check in batch
    const existingReservations = await Reservation.find({
      ownerId,
      state: { $in: ['HELD', 'CONFIRMED', 'BOARDED'] },
      $or: [{ state: { $ne: 'HELD' } }, { holdExpiresAt: { $gt: now } }],
    }).session(session).lean();

    for (const leg of legs) {
      const pTime = new Date(leg.pickupAt).getTime();
      const dTime = new Date(leg.dropAt).getTime();
      const hasOverlap = existingReservations.some((r) => {
        const rp = new Date(r.leg?.pickupAt).getTime();
        const rd = new Date(r.leg?.dropAt).getTime();
        return rp < dTime && rd > pTime;
      });
      if (hasOverlap) fail('TRAVEL_OVERLAP', 'You already have an overlapping journey.');
    }

    // 2. Slot claims check in batch
    if (['ENTITLEMENT', 'COMPENSATION', 'FLEXI'].includes(fundingType)) {
      await SlotClaim.updateMany(
        { ownerId, live: true, terminalUse: false, expiresAt: { $lte: now } },
        { $set: { live: false } },
        { session }
      );
      const existingClaims = await SlotClaim.find({ ownerId, live: true }).session(session).lean();
      const claimKeys = new Set(existingClaims.map((c) => `${c.serviceDateKey}:${c.shiftKey}`));
      for (const leg of legs) {
        const key = `${leg.serviceDateKey}:${leg.shiftKey}`;
        if (claimKeys.has(key)) fail('SHIFT_LIMIT', 'You already have a ride or recorded use in this service shift.');
        claimKeys.add(key);
      }
    }

    const passenger = await Passenger.findById(ownerId).select('name').session(session).lean();
    const instanceIds = [...new Set(legs.map((l) => l.journeyInstanceId).filter(Boolean))];
    await bridge().lockJourneyInventory(instanceIds, session);

    const reservationsToCreate = [];
    const bookingsToCreate = [];
    const slotClaimsToCreate = [];
    const inventoryClaimsToCreate = [];

    for (const [index, leg] of legs.entries()) {
      const id = new (require('mongoose').Types.ObjectId)();
      const bookingId = new (require('mongoose').Types.ObjectId)();
      const pnrNumber = `RP${crypto.randomBytes(7).toString('hex').toUpperCase()}`;
      const qrCodeHash = crypto.randomBytes(32).toString('hex');

      const reservationData = {
        _id: id,
        ownerId,
        purchaseId: purchase?._id || entitlement?.purchaseId,
        entitlementId: entitlement?._id,
        groupId: group._id,
        fundingType,
        state: hold ? 'HELD' : 'CONFIRMED',
        leg,
        amountPaise: values[index],
        supplementPaise: flexi ? 0 : leg.supplementPaise || 0,
        paymentSources: purchase ? [{ purchaseId: purchase._id, amountPaise: values[index] + (flexi ? 0 : leg.supplementPaise || 0) }] : [],
        sourceSnapshot: flexi ? {
          ...snapshot.product,
          validFrom: snapshot.validFrom,
          expiresAt: snapshot.expiresAt,
          policies: snapshot.policies,
          extensionDays: snapshot.product.rules?.extensionDays || (snapshot.product.operatingDateCount === 5 ? 30 : 75),
        } : entitlement ? {
          ...entitlement.productSnapshot,
          validFrom: entitlement.validFrom,
          expiresAt: entitlement.expiresAt,
        } : snapshot,
        policyIds: (snapshot.policies || []).map((p) => p.id),
        pnrNumber,
        qrCodeHash,
        bookingId,
        holdExpiresAt,
      };

      const bookingData = bridge().projectionValues(
        reservationData,
        leg,
        passenger,
        !hold
      );
      bookingData._id = bookingId;
      bookingData.lockedUntil = hold ? holdExpiresAt : null;

      reservationsToCreate.push(reservationData);
      bookingsToCreate.push(bookingData);

      if (['ENTITLEMENT', 'COMPENSATION', 'FLEXI'].includes(fundingType)) {
        slotClaimsToCreate.push({
          ownerId,
          reservationId: id,
          serviceDateKey: leg.serviceDateKey,
          shiftKey: leg.shiftKey,
          live: true,
          expiresAt: hold ? holdExpiresAt : null,
        });
      }

      inventoryClaimsToCreate.push({
        reservationId: id,
        journeyInstanceId: leg.journeyInstanceId,
        inventoryKey: `${leg.journeyInstanceId}:${leg.openSeating ? `token:${id}` : leg.seatId}`,
        expiresAt: hold ? holdExpiresAt : null,
      });
    }

    if (entitlement) {
      await move(entitlement._id, { available: -legs.length, [hold ? 'held' : 'reserved']: legs.length },
        { session, businessKey: `reserve-group:${group._id}`, event: hold ? 'RIDE_HELD' : 'RIDE_RESERVED', count: legs.length });
    }

    await Booking.create(bookingsToCreate, { session, ordered: true });
    const createdReservations = await Reservation.create(reservationsToCreate, { session, ordered: true });
    if (slotClaimsToCreate.length) await SlotClaim.create(slotClaimsToCreate, { session, ordered: true });
    if (inventoryClaimsToCreate.length) await InventoryClaim.create(inventoryClaimsToCreate, { session, ordered: true });

    group.reservationIds = createdReservations.map((r) => r._id);
    await group.save({ session });
    return createdReservations;
  }

  const reservations = [];
  for (const [index, leg] of legs.entries()) {
    await overlap(ownerId, leg, session);
    const id = new (require('mongoose').Types.ObjectId)();
    const [reservation] = await Reservation.create([{ _id: id, ownerId, purchaseId: purchase?._id || entitlement?.purchaseId,
      entitlementId: entitlement?._id, groupId: group._id, fundingType, state: hold ? 'HELD' : 'CONFIRMED', leg,
      amountPaise: values[index], supplementPaise: flexi ? 0 : leg.supplementPaise || 0,
      paymentSources: purchase ? [{ purchaseId: purchase._id, amountPaise: values[index] + (flexi ? 0 : leg.supplementPaise || 0) }] : [],
      sourceSnapshot: flexi ? { ...snapshot.product, validFrom: snapshot.validFrom, expiresAt: snapshot.expiresAt, policies: snapshot.policies,
        extensionDays: snapshot.product.rules?.extensionDays || (snapshot.product.operatingDateCount === 5 ? 30 : 75) }
        : entitlement ? { ...entitlement.productSnapshot, validFrom: entitlement.validFrom, expiresAt: entitlement.expiresAt } : snapshot,
      policyIds: (snapshot.policies || []).map((p) => p.id), pnrNumber: `RP${crypto.randomBytes(7).toString('hex').toUpperCase()}`,
      qrCodeHash: crypto.randomBytes(32).toString('hex'), holdExpiresAt: hold ? new Date(Date.now() + getPaymentHoldMinutes() * 60000) : null }], { session });
    if (entitlement) await move(entitlement._id, { available: -1, [hold ? 'held' : 'reserved']: 1 },
      { session, businessKey: `reserve:${id}`, event: hold ? 'RIDE_HELD' : 'RIDE_RESERVED', reservationId: id });
    await acquireSlot(reservation, session);
    const booking = await bridge().acquireProjection(reservation, { session,
      expiresAt: reservation.holdExpiresAt || new Date(Date.now() + getPaymentHoldMinutes() * 60000), allowProductScope: flexi });
    reservation.bookingId = booking?._id || booking?.bookingId || booking;
    await reservation.save({ session });
    if (!hold) await bridge().confirmProjection(reservation, { session });
    await InventoryClaim.create([{ reservationId: id, journeyInstanceId: leg.journeyInstanceId,
      inventoryKey: `${leg.journeyInstanceId}:${leg.openSeating ? `token:${id}` : leg.seatId}`, expiresAt: reservation.holdExpiresAt }], { session });
    reservations.push(reservation);
  }
  group.reservationIds = reservations.map((r) => r._id); await group.save({ session });
  return reservations;
};
const confirmReservationsBatch = async (reservations, entitlementId, session) => {
  if (!reservations?.length) return;
  const now = new Date();
  if (reservations.some((r) => r.state !== 'HELD' || r.holdExpiresAt <= now)) {
    fail('FULFILMENT_FAILED', 'The quoted calendar hold expired.');
  }
  const reservationIds = reservations.map((r) => r._id);

  // 1. Confirm bookings in batch
  await bridge().confirmProjectionsBatch(reservations, { session });

  // 2. Confirm reservations in batch
  await Reservation.updateMany(
    { _id: { $in: reservationIds } },
    { $set: { entitlementId, state: 'CONFIRMED', holdExpiresAt: null }, $inc: { version: 1 } },
    { session }
  );

  // 3. Confirm slot claims
  await SlotClaim.updateMany(
    { reservationId: { $in: reservationIds }, live: true },
    { $set: { expiresAt: null } },
    { session }
  );

  // 4. Confirm inventory claims
  await InventoryClaim.updateMany(
    { reservationId: { $in: reservationIds }, live: true },
    { $set: { expiresAt: null } },
    { session }
  );
};
const confirmReservation = async (reservation, session) => {
  if (reservation.state !== 'HELD' || reservation.holdExpiresAt <= new Date()) fail('FULFILMENT_FAILED', 'This ride hold expired.');
  await bridge().confirmProjection(reservation, { session });
  if (['ENTITLEMENT', 'COMPENSATION'].includes(reservation.fundingType)) await move(reservation.entitlementId, { held: -1, reserved: 1 },
    { session, businessKey: `confirm:${reservation._id}`, event: 'RIDE_CONFIRMED', reservationId: reservation._id });
  reservation.state = 'CONFIRMED'; reservation.holdExpiresAt = null; reservation.version += 1; await reservation.save({ session });
  await SlotClaim.updateOne({ reservationId: reservation._id, live: true }, { $set: { expiresAt: null } }, { session });
  await InventoryClaim.updateOne({ reservationId: reservation._id, live: true }, { $set: { expiresAt: null } }, { session });
};
const reserve = async (ownerId, input) => {
  const result = await command(ownerId, 'RESERVE', input.idempotencyKey, input, async (session) => {
    await noFees(ownerId, session); const quote = await validQuote(input.quoteId, ownerId, 'RIDE', session);
    requireCapability(quote.snapshot.funding?.type === 'CASH' ? 'cashReservations' : 'redemption');
    if (quote.snapshot.paymentAllocation?.walletPaise > 0 && input.walletConsent !== true) fail('WALLET_CONSENT_REQUIRED', 'Confirm the displayed wallet allocation before payment.', 400);
    const hold = quote.amountPaise > 0;
    const purchase = hold ? await require('./purchases').createOrder({ ownerId, kind: 'RIDE_ORDER', amountPaise: quote.amountPaise,
      snapshot: quote.snapshot, quote, session }) : null;
    if (purchase) await require('./purchases').acceptPolicies(ownerId, purchase._id, quote, input.acceptedPolicyVersions, session);
    const reservations = await makeReservations(ownerId, quote.snapshot, { session, purchase, hold });
    if (purchase) { purchase.reservationIds = reservations.map((r) => r._id); await purchase.save({ session }); }
    quote.consumedAt = new Date(); await quote.save({ session });
    await Outbox.create([{ businessKey: `reservation-group:${reservations[0].groupId}`, type: hold ? 'RIDES_HELD' : 'RIDES_CONFIRMED',
      ownerId, payload: { reservationIds: reservations.map((r) => r._id) } }], { session });
    return { reservationIds: reservations.map((r) => r._id), purchaseId: purchase?._id, entitlementId: quote.entitlementId };
  });
  const checkout = result.purchaseId ? await require('./purchases').initializePayment(result.purchaseId, ownerId, input.phonePeCheckoutMode) : {};
  const reservations = await Reservation.find({ _id: { $in: result.reservationIds }, ownerId }).select('+qrCodeHash');
  return { ...checkout, reservations: reservations.map(reservationDto), bookings: reservations.map((r) => ({ _id: r.bookingId, rideReservationId: r._id })),
    entitlement: result.entitlementId ? await Entitlement.findById(result.entitlementId) : null };
};
const expirePurchaseHolds = async (purchase, session) => {
  const reservations = await Reservation.find({ purchaseId: purchase._id, state: 'HELD' }).session(session);
  if (!reservations.length) return;
  const reservationIds = reservations.map((r) => r._id);
  await Reservation.updateMany(
    { _id: { $in: reservationIds } },
    { $set: { state: 'HOLD_EXPIRED' }, $inc: { version: 1 } },
    { session }
  );
  await Booking.updateMany(
    { rideReservationId: { $in: reservationIds }, bookingStatus: { $ne: 'Boarded' } },
    { $set: { bookingStatus: 'Cancelled', reservationState: 'HOLD_EXPIRED', ticketStatus: 'Expired', lockedUntil: null, 'seatNumbers.$[].status': 'Cancelled' } },
    { session }
  );
  await SlotClaim.updateMany({ reservationId: { $in: reservationIds } }, { $set: { live: false } }, { session });
  await InventoryClaim.updateMany({ reservationId: { $in: reservationIds } }, { $set: { live: false } }, { session });
};
const executeCancel = async (r, preview, { session, businessKey, operator = false }) => {
  if (!['HELD', 'CONFIRMED'].includes(r.state)) fail(r.state === 'BOARDED' ? 'ALREADY_BOARDED' : 'VERSION_CONFLICT', 'This reservation is no longer cancellable.');
  const wasHeld = r.state === 'HELD';
  r.state = operator ? 'CANCELLED_OPERATOR' : 'CANCELLED_PASSENGER'; r.cancelledAt = new Date(); r.version += 1; r.cancellation = preview;
  await r.save({ session }); await bridge().releaseProjection(r, { session });
  await InventoryClaim.updateOne({ reservationId: r._id }, { $set: { live: false } }, { session });
  await SlotClaim.updateOne({ reservationId: r._id }, { $set: { live: !(preview.early || wasHeld || operator), terminalUse: !preview.early && !wasHeld && !operator } }, { session });
  let entitlement = null, fee = null, refund = null, refunds = [];
  if (['ENTITLEMENT', 'COMPENSATION'].includes(r.fundingType)) {
    entitlement = await Entitlement.findById(r.entitlementId).session(session);
    const expired = new Date(entitlement.expiresAt) <= new Date(), restore = preview.restoreUnits || wasHeld;
    entitlement = await move(entitlement._id, { [wasHeld ? 'held' : 'reserved']: -1, [restore ? expired ? 'expired' : 'available' : 'forfeited']: 1 },
      { session, businessKey: `${businessKey}:credit`, event: operator ? 'OPERATOR_CANCELLATION' : restore ? 'CANCELLATION_RESTORED' : 'CANCELLATION_FORFEITED', reservationId: r._id });
    if (operator && restore && expired) await require('./remedies').compensate(r, entitlement, businessKey, session);
    await activateNext(entitlement, session);
  }
  if (!wasHeld && preview.feePaise > 0) [fee] = await Fee.create([{ ownerId: r.ownerId, reservationId: r._id,
    businessKey: `${businessKey}:fee`, grossPaise: preview.feePaise, basePaise: preview.feeBasePaise, taxPaise: preview.feeTaxPaise, policyIds: r.policyIds,
    state: preview.feePayablePaise > 0 ? 'ASSESSED' : 'PAID', paidPaise: preview.feePayablePaise > 0 ? 0 : preview.feePaise,
    paymentPurchaseId: preview.feePayablePaise > 0 ? null : r.purchaseId }], { session });
  if (fee?.state === 'ASSESSED') await Outbox.create([{ businessKey: `fee-outstanding:${fee._id}`, type: 'FEE_OUTSTANDING', ownerId: r.ownerId,
    payload: { feeId: fee._id, reservationId: r._id, amountPaise: fee.grossPaise } }], { session });
  if (!wasHeld && preview.refundablePaise > 0 && r.purchaseId) {
    refunds = await require('./refunds').queueReservationRefund(r, preview.refundablePaise, {
      businessKey: `${businessKey}:refund`, reason: operator ? 'Operator cancelled journey.' : 'Eligible passenger cancellation.', session });
    refund = refunds[0] || null;
  }
  await Outbox.create([{ businessKey: `${businessKey}:notice`, ownerId: r.ownerId, type: operator ? 'OPERATOR_CANCELLATION' : 'RIDE_CANCELLED',
    payload: { reservationId: r._id, feeId: fee?._id, refundId: refund?._id, restoreUnits: preview.restoreUnits } }], { session });
  return { reservation: reservationDto(r), entitlement, fee, refund, refunds };
};
const cancel = (ownerId, id, input) => command(ownerId, 'CANCEL', input.idempotencyKey, { id, ...input }, async (session) => {
  requireCapability('cancellation'); const q = await validQuote(input.quoteId, ownerId, 'CANCEL', session);
  const r = await owned(Reservation, id, ownerId, session);
  if (String(q.reservationId) !== String(r._id) || q.snapshot.reservationVersion !== r.version) fail('VERSION_CONFLICT', 'Your ride changed. Refresh the cancellation preview.');
  const latest = cancellation(r);
  if (latest.early !== q.snapshot.early) fail('QUOTE_EXPIRED', 'The cancellation deadline changed. Refresh the preview.');
  const result = await executeCancel(r, latest, { session, businessKey: `cancel:${r._id}` });
  q.consumedAt = new Date(); await q.save({ session }); return result;
});
const moveReservation = async (r, q, session) => {
  if (r.state !== 'CONFIRMED' || r.version !== q.snapshot.reservationVersion || new Date(r.leg.pickupAt) <= new Date()) fail('VERSION_CONFLICT', 'The original ride can no longer be moved.');
  const [leg] = await inspectLegs(r.ownerId, [q.snapshot.leg], session);
  if (leg.assignmentVersion !== q.snapshot.leg.assignmentVersion) fail('VERSION_CONFLICT', 'The target assignment changed.');
  await overlap(r.ownerId, leg, session, r._id);
  await bridge().moveProjection(r, leg, { session });
  await SlotClaim.updateOne({ reservationId: r._id }, { $set: { live: false } }, { session });
  if (q.snapshot.refundLock && !r.passengerRefundLockedAt) { r.passengerRefundLockedAt = new Date(); r.refundLockReason = 'Rescheduled inside original cancellation deadline.'; }
  r.reassignmentLineage.push({ journeyInstanceId: r.leg.journeyInstanceId, pickupAt: r.leg.pickupAt, changedAt: new Date(), actor: 'PASSENGER' });
  r.leg = leg; r.supplementPaise = leg.supplementPaise || 0; r.version += 1;
  await acquireSlot(r, session); await r.save({ session });
  await InventoryClaim.updateOne({ reservationId: r._id, live: true }, { $set: { journeyInstanceId: leg.journeyInstanceId,
    inventoryKey: `${leg.journeyInstanceId}:${leg.openSeating ? `token:${r._id}` : leg.seatId}` } }, { session });
  q.consumedAt = new Date(); await q.save({ session }); return { reservation: reservationDto(r) };
};
const reschedule = async (ownerId, id, input) => {
  const result = await command(ownerId, 'RESCHEDULE', input.idempotencyKey, { id, ...input }, async (session) => {
    const q = await validQuote(input.quoteId, ownerId, 'RESCHEDULE', session), r = await owned(Reservation, id, ownerId, session);
    if (String(q.reservationId) !== String(r._id)) fail('INVALID_QUOTE', 'This replacement quote belongs to another ride.', 400);
    if (q.amountPaise > 0) {
      if (r.state !== 'CONFIRMED' || r.version !== q.snapshot.reservationVersion || new Date(r.leg.pickupAt) <= new Date()) fail('VERSION_CONFLICT', 'This ride is no longer changeable.');
      const order = await require('./purchases').createOrder({ ownerId, kind: 'RESCHEDULE', amountPaise: q.amountPaise,
        snapshot: { quoteId: q._id, reservationId: r._id, fareTax: q.snapshot.leg.fareTax }, quote: q, session });
      const [target] = await inspectLegs(ownerId, [q.snapshot.leg], session);
      await overlap(ownerId, target, session, r._id);
      const [replacement] = await Reservation.create([{ ownerId, purchaseId: order._id, replacementForId: r._id, fundingType: 'CASH', state: 'HELD', leg: target,
        amountPaise: 0, supplementPaise: 0, sourceSnapshot: { replacementForId: r._id },
        pnrNumber: `RH${crypto.randomBytes(7).toString('hex').toUpperCase()}`, qrCodeHash: crypto.randomBytes(32).toString('hex'), holdExpiresAt: order.holdExpiresAt }], { session });
      const projection = await bridge().acquireProjection(replacement, { session, expiresAt: order.holdExpiresAt });
      replacement.bookingId = projection._id || projection.bookingId; await replacement.save({ session });
      await InventoryClaim.create([{ reservationId: replacement._id, journeyInstanceId: target.journeyInstanceId,
        inventoryKey: `${target.journeyInstanceId}:${target.openSeating ? `token:${replacement._id}` : target.seatId}`, expiresAt: order.holdExpiresAt }], { session });
      order.reservationIds = [replacement._id]; await order.save({ session });
      return { purchaseId: order._id, reservation: reservationDto(r) };
    }
    const moved = await moveReservation(r, q, session);
    if (q.snapshot.differencePaise < 0) {
      await require('./refunds').queueReservationRefund(r, -q.snapshot.differencePaise, { businessKey: `reschedule-refund:${q._id}`,
        reason: 'Reduced seat supplement.', session });
    }
    return moved;
  });
  return result.purchaseId ? { ...result, ...await require('./purchases').initializePayment(result.purchaseId, ownerId, input.phonePeCheckoutMode) } : result;
};
const settleReschedule = async (purchase, session) => {
  const q = await Quote.findById(purchase.snapshot.quoteId).session(session), r = await Reservation.findById(purchase.snapshot.reservationId).session(session);
  if (!q || !r) fail('FULFILMENT_FAILED', 'Replacement reservation was not found.');
  const hold = await Reservation.findOne({ purchaseId: purchase._id, replacementForId: r._id }).session(session);
  if (!hold || hold.state !== 'HELD' || hold.holdExpiresAt <= new Date()) fail('FULFILMENT_FAILED', 'The replacement seat hold expired.');
  hold.state = 'HOLD_EXPIRED'; hold.version += 1; await hold.save({ session });
  await bridge().releaseProjection(hold, { session });
  await InventoryClaim.updateOne({ reservationId: hold._id }, { $set: { live: false } }, { session });
  const result = await moveReservation(r, q, session);
  r.paymentSources.push({ purchaseId: purchase._id, amountPaise: purchase.amountPaise }); await r.save({ session });
  return result;
};
module.exports = { reservationDto, acquireSlot, overlap, makeReservations, confirmReservation, confirmReservationsBatch, reserve, expirePurchaseHolds,
  executeCancel, cancel, moveReservation, reschedule, settleReschedule };
