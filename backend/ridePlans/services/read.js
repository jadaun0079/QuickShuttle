const mongoose = require('mongoose');
const { Entitlement, Reservation, Ledger, Purchase, Fee } = require('../models');
const { owned } = require('./quotes');
const { reservationDto } = require('./reservations');
const { fail } = require('../errors');
const page = async (Model, filter, query = {}, select = null) => {
  const limit = Math.min(100, Math.max(1, Math.floor(Number(query.limit) || 25)));
  if (query.cursor && !mongoose.isValidObjectId(query.cursor)) fail('INVALID_CURSOR', 'Invalid page cursor.', 400);
  const rows = await Model.find({ ...filter, ...(query.cursor ? { _id: { $lt: query.cursor } } : {}) })
    .sort({ _id: -1 }).limit(limit + 1).select(select || '').lean();
  const more = rows.length > limit; if (more) rows.pop();
  return { items: rows, nextCursor: more ? String(rows.at(-1)._id) : null };
};
const adminPeople = async (items) => {
  const ids = [...new Set(items.map((item) => String(item.ownerId || '')).filter((id) => mongoose.isValidObjectId(id)))];
  const people = ids.length ? await require('../../models/Passenger').find({ _id: { $in: ids } }).select('name phone email').lean() : [];
  const byId = new Map(people.map((person) => [String(person._id), person]));
  return items.map((item) => ({ ...item, passenger: byId.get(String(item.ownerId)) || null }));
};
const adminPage = async (Model, query = {}) => {
  if (query.ownerId && !mongoose.isValidObjectId(query.ownerId)) fail('INVALID_SELECTION', 'Select a valid passenger.', 400);
  const filter = { ...(query.ownerId ? { ownerId: query.ownerId } : {}),
    ...(query.search ? { _id: mongoose.isValidObjectId(query.search) ? query.search : null } : {}),
    ...(query.status ? { [Model === Entitlement ? 'status' : 'state']: query.status } : {}) };
  const result = await page(Model, filter, query, Model === Purchase ? '-payment' : null);
  return { ...result, items: await adminPeople(result.items) };
};
const adminDetail = async (Model, id, query = {}) => {
  const item = await Model.findById(id).select(Model === Purchase ? '-payment' : '').lean();
  if (!item) fail('NOT_FOUND', 'Record not found.', 404);
  const [record] = await adminPeople([item]);
  if (Model === Entitlement) {
    const history = await page(Ledger, { entitlementId: item._id }, query);
    return { ...record, ledger: history.items, ledgerNextCursor: history.nextCursor };
  }
  if (Model === Purchase) {
    const [refunds, policies] = await Promise.all([
      page(require('../models').RefundOperation, { purchaseId: item._id }, { limit: 100 }),
      page(require('../models').Acceptance, { purchaseId: item._id }, { limit: 100 }),
    ]);
    return { ...record, refunds: refunds.items, policies: policies.items };
  }
  return record;
};
const entitlements = (ownerId, query) => page(Entitlement, { ownerId }, query);
const entitlementDetail = async (ownerId, id) => {
  const entitlement = await owned(Entitlement, id, ownerId);
  const reservations = await Reservation.find({ ownerId, entitlementId: id }).sort({ 'leg.pickupAt': 1 }).limit(200).lean();
  return { entitlement, reservations: reservations.map(reservationDto),
    purchase: entitlement.purchaseId ? await Purchase.findOne({ _id: entitlement.purchaseId, ownerId }).lean() : null,
    fees: await Fee.find({ ownerId, state: { $in: ['ASSESSED', 'PARTIALLY_PAID'] } }).lean() };
};
const ledger = async (ownerId, id, query) => {
  await owned(Entitlement, id, ownerId);
  const result = await page(Ledger, { ownerId, entitlementId: id }, query, 'event deltas effectiveAt reason reservationId createdAt');
  return result;
};
const reservations = async (ownerId, query = {}) => {
  if (query.date && !/^\d{4}-\d{2}-\d{2}$/.test(query.date)) fail('INVALID_DATE', 'Use a service date in YYYY-MM-DD format.', 400);
  const result = await page(Reservation, { ownerId, ...(query.date ? { 'leg.serviceDateKey': query.date } : {}) }, query, '+qrCodeHash');
  return { ...result, items: result.items.map(reservationDto) };
};
const reservationDetail = async (ownerId, id) => {
  const r = await Reservation.findOne({ _id: id, ownerId }).select('+qrCodeHash');
  if (!r) fail('NOT_FOUND', 'Reservation not found.', 404);
  const snapshot = reservationDto(r);
  try {
    snapshot.actualAssignment = await require('../../utils/ridePlanBridge').inspectLeg(r.leg, { ownerId, forDisplay: true });
  } catch (error) { snapshot.assignmentUnavailable = true; }
  return snapshot;
};
const calendar = async (ownerId, id, query) => {
  await owned(Entitlement, id, ownerId);
  const from = new Date(query.from || Date.now()), to = new Date(query.to || from.getTime() + 31 * 86400000);
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || to <= from || to - from > 93 * 86400000) fail('INVALID_DATE_RANGE', 'Choose a calendar range of at most 93 days.', 400);
  const records = await Reservation.find({ ownerId, entitlementId: id, 'leg.pickupAt': { $gte: from, $lt: to } }).sort({ 'leg.pickupAt': 1 }).limit(200).lean();
  return { from, to, items: records.map(reservationDto) };
};
module.exports = { page, entitlements, entitlementDetail, ledger, reservations, reservationDetail, calendar, adminPeople, adminPage, adminDetail };
