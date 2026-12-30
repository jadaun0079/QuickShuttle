const Passenger = require('../models/Passenger');
const Booking = require('../models/Booking');
const Schedule = require('../models/Schedule');
const Journey = require('../models/JourneyInstance');
const { Entitlement } = require('../ridePlans/models');
const { Suppression } = require('./models');
const { DAY, EMAIL } = require('./constants');
const v = require('./validation');

async function pipeline(input, options = {}) {
  const filter = v.audience(input), now = options.now || new Date(), cutoff = options.cutoff || now;
  const match = { isActive: true, createdAt: { $lte: cutoff }, email: { $type: 'string', $regex: EMAIL } };
  if (filter.city) match.city = { $regex: `^${v.escapeRegex(filter.city)}$`, $options: 'i' };
  if (filter.joinedFrom) match.createdAt.$gte = new Date(`${filter.joinedFrom}T00:00:00+05:30`);
  if (filter.joinedTo) match.createdAt.$lte = new Date(Math.min(cutoff.getTime(), new Date(`${filter.joinedTo}T23:59:59.999+05:30`).getTime()));
  if (filter.segment === 'NEW_7') match.createdAt.$gte = new Date(Math.max(match.createdAt.$gte?.getTime() || 0, now.getTime() - 7 * DAY));
  const selection = v.ids(options.selectedIds), exclusions = v.ids(options.excludedIds);
  const stages = [{ $match: match }];
  const bookings = ['TRIP', 'NEVER_BOOKED', 'BOOKED', 'INACTIVE_7', 'INACTIVE_30', 'RECENT_7', 'CANCELLED'];
  if (bookings.includes(filter.segment)) {
    const bookingMatch = { bookingStatus: { $in: ['Confirmed', 'Boarded'] }, createdAt: { $lte: cutoff } };
    if (filter.segment === 'CANCELLED') bookingMatch.bookingStatus = 'Cancelled';
    if (filter.segment === 'TRIP') {
      const trip = v.objectId(filter.tripId);
      const legs = [{ scheduleId: trip, cancelledDirections: { $ne: 'OUTBOUND' } }, { returnScheduleId: trip, cancelledDirections: { $ne: 'RETURN' } }];
      if (filter.travelDate) {
        const start = new Date(`${filter.travelDate}T00:00:00+05:30`), end = new Date(start.getTime() + DAY);
        const journeys = await Journey.find({ scheduleId: trip, date: { $gte: start, $lt: end } }).select('_id').lean();
        legs.splice(0, legs.length,
          { scheduleId: trip, cancelledDirections: { $ne: 'OUTBOUND' }, $or: [{ serviceDateKey: filter.travelDate }, { journeyInstanceId: { $in: journeys.map((row) => row._id) } }] },
          { returnScheduleId: trip, cancelledDirections: { $ne: 'RETURN' }, returnJourneyInstanceId: { $in: journeys.map((row) => row._id) } });
        const schedule = await Schedule.findById(trip).select('departureDate isRecurring').lean();
        if (schedule && !schedule.isRecurring && schedule.departureDate >= start && schedule.departureDate < end) {
          legs.splice(0, legs.length, { scheduleId: trip, cancelledDirections: { $ne: 'OUTBOUND' } }, { returnScheduleId: trip, cancelledDirections: { $ne: 'RETURN' } });
        }
      }
      bookingMatch.$or = legs;
    }
    stages.push({ $lookup: { from: Booking.collection.name, localField: '_id', foreignField: 'customerId',
      pipeline: [{ $match: bookingMatch }, { $group: { _id: null, lastBookedAt: { $max: '$createdAt' } } }], as: 'booking' } });
    const hasBooking = filter.segment === 'NEVER_BOOKED' ? false : true;
    stages.push({ $match: { 'booking.0': { $exists: hasBooking } } });
    if (filter.segment.startsWith('INACTIVE') || filter.segment === 'RECENT_7') {
      const days = filter.segment === 'INACTIVE_30' ? 30 : 7;
      stages.push({ $match: { 'booking.lastBookedAt': { [filter.segment === 'RECENT_7' ? '$gte' : '$lt']: new Date(now.getTime() - days * DAY) } } });
    }
  }
  if (['ACTIVE_PLAN', 'EXPIRING_PLAN'].includes(filter.segment)) {
    stages.push({ $lookup: { from: Entitlement.collection.name, localField: '_id', foreignField: 'ownerId', pipeline: [
      { $match: { status: 'ACTIVE', expiresAt: { $gt: now, ...(filter.segment === 'EXPIRING_PLAN' && { $lte: new Date(now.getTime() + 7 * DAY) }) } } }, { $limit: 1 }, { $project: { _id: 1 } },
    ], as: 'plan' } }, { $match: { 'plan.0': { $exists: true } } });
  }
  stages.push({ $set: { normalizedEmail: { $toLower: { $trim: { input: '$email' } } } } },
    { $lookup: { from: Suppression.collection.name, localField: 'normalizedEmail', foreignField: 'email', as: 'suppression' } },
    { $match: { 'suppression.0': { $exists: false } } },
    { $sort: { _id: 1 } }, { $group: { _id: '$normalizedEmail', passengerId: { $first: '$_id' }, name: { $first: '$name' }, phone: { $first: '$phone' }, city: { $first: '$city' } } },
    { $project: { _id: '$passengerId', email: '$_id', name: 1, phone: 1, city: 1 } });
  if (options.selectionMode === 'MANUAL' || selection.length || exclusions.length) stages.push({ $match: { _id: {
    ...((options.selectionMode === 'MANUAL' || selection.length) && { $in: selection.map(v.objectId) }), ...(exclusions.length && { $nin: exclusions.map(v.objectId) }),
  } } });
  return stages;
}
async function preview(input, query = {}, options = {}) {
  const stages = await pipeline(input, options), { page, limit } = v.pagination(query);
  if (query.q) {
    const search = { $regex: v.escapeRegex(v.text(query.q, 100, 'Search')), $options: 'i' };
    stages.push({ $match: { $or: [{ name: search }, { email: search }, { phone: search }] } });
  }
  const [result] = await Passenger.aggregate([...stages, { $facet: { items: [{ $sort: { name: 1, _id: 1 } }, { $skip: (page - 1) * limit }, { $limit: limit }], count: [{ $count: 'total' }] } }]).allowDiskUse(true).option({ maxTimeMS: 20000 });
  return { items: result?.items || [], total: result?.count?.[0]?.total || 0, page, limit };
}
async function trips(q = '', selectedId = '') {
  const query = {};
  if (q) {
    const Route = require('../models/Route');
    const Bus = require('../models/Bus'), search = v.text(q, 100, 'Search');
    const [routes, buses] = await Promise.all([
      Route.find({ name: { $regex: v.escapeRegex(search), $options: 'i' } }).select('_id').limit(100).lean(),
      Bus.find({ busNumber: { $regex: v.escapeRegex(search.replace(/\s+/g, '')), $options: 'i' } }).select('_id').limit(100).lean(),
    ]);
    query.$or = [{ routeId: { $in: routes.map((route) => route._id) } }, { busId: { $in: buses.map((bus) => bus._id) } }];
  }
  const fields = 'routeId busId departureDate isEnabled';
  const items = await Schedule.find(query).select(fields).populate('routeId', 'name').populate('busId', 'busNumber').sort({ isEnabled: -1, createdAt: -1 }).limit(100).lean();
  if (selectedId && !items.some((row) => String(row._id) === selectedId)) {
    const selected = await Schedule.findById(v.objectId(selectedId)).select(fields).populate('routeId', 'name').populate('busId', 'busNumber').lean();
    if (selected) items.unshift(selected);
  }
  return items;
}
module.exports = { pipeline, preview, trips };
