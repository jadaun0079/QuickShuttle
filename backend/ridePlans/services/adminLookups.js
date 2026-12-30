const mongoose = require('mongoose');
const Route = require('../../models/Route');
const Schedule = require('../../models/Schedule');
const Passenger = require('../../models/Passenger');
const { Policy, Calendar } = require('../models');
const { fail } = require('../errors');
const { permissions } = require('../rbac');

const escape = (value) => String(value || '').trim().slice(0, 120).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const options = (query = {}) => ({ page: Math.min(1000, Math.max(1, Math.floor(Number(query.page) || 1))),
  limit: Math.min(50, Math.max(1, Math.floor(Number(query.limit) || 20))),
  ids: [...new Set(String(query.ids || '').split(',').map((id) => id.trim()).filter(Boolean))].slice(0, 100),
  q: escape(query.q) });
const requireIds = (ids) => {
  if (ids.some((id) => !mongoose.isValidObjectId(id))) fail('INVALID_SELECTION', 'A saved selection has an invalid record identifier.', 400);
  return ids;
};
const permissionFor = (type) => type === 'passengers' ? 'ride_operations' : 'ride_catalogue_read';
const allowed = ['routes', 'stops', 'cities', 'categories', 'policies', 'calendars', 'passengers'];
const pointLabel = (point) => point.displayStopName || point.stopName || point.name || 'Unnamed stop';
const routeItem = (route) => ({ value: String(route._id), label: route.routeName || `${pointLabel(route.source || {})} → ${pointLabel(route.destination || {})}`,
  routeName: route.routeName, active: route.isActive !== false, eligible: route.ridePlanEligible === true,
  cityId: route.ridePlanCityId || '', serviceCategory: route.ridePlanCategory || '', reverseRouteId: route.reverseRouteId ? String(route.reverseRouteId) : null,
  stops: require('../../utils/ridePlanBridge').orderedPoints(route).map((point, index) => ({
    value: String(point.stopKey || point.key || ''), key: String(point.stopKey || point.key || ''), label: pointLabel(point), index,
  })).filter((point) => point.value) });
const policyItem = (policy) => ({ value: String(policy._id), label: `${policy.title || policy.type} · ${policy.locale === 'en' ? 'English' : policy.locale === 'hi' ? 'Hindi' : policy.locale} · ${policy.version}`,
  title: policy.title, type: policy.type, locale: policy.locale, version: policy.version, status: policy.status, legalConfigured: policy.legalConfigured === true });
const passengerItem = (passenger) => ({ value: String(passenger._id), label: `${passenger.name || 'Passenger'} · ${passenger.phone || ''}`,
  name: passenger.name, phone: passenger.phone, email: passenger.email, active: passenger.isActive !== false });
const calendarItem = (calendar) => ({ value: calendar.code, label: `${calendar.code} · v${calendar.version}`, id: String(calendar._id),
  code: calendar.code, version: calendar.version, status: calendar.status, timezone: calendar.timezone });
const paged = async (Model, filter, opts, select, map, selectedFilter, sort = { _id: -1 }) => {
  const [rows, selected] = await Promise.all([
    Model.find(filter).select(select).sort(sort).skip((opts.page - 1) * opts.limit).limit(opts.limit + 1).lean(),
    opts.ids.length ? Model.find(selectedFilter).select(select).limit(100).lean() : [],
  ]);
  return { items: rows.slice(0, opts.limit).map(map), selected: selected.map(map), page: opts.page, hasMore: rows.length > opts.limit };
};
const distinctValues = async (field, opts) => {
  const project = { value: { $ifNull: [`$${field}`, ''] } };
  const scheduleField = field === 'ridePlanCityId' ? 'ridePlanService.cityId' : 'ridePlanService.serviceCategory';
  const sources = [{ $project: project }, { $unionWith: { coll: Schedule.collection.name,
    pipeline: [{ $project: { value: { $ifNull: [`$${scheduleField}`, ''] } } }] } }];
  const pipeline = [...sources, { $match: { value: { $nin: ['', null], ...(opts.q ? { $regex: opts.q, $options: 'i' } : {}) } } },
    { $group: { _id: '$value' } }, { $sort: { _id: 1 } }, { $skip: (opts.page - 1) * opts.limit }, { $limit: opts.limit + 1 }];
  const [rows, saved] = await Promise.all([Route.aggregate(pipeline), opts.ids.length ? Route.aggregate([
    ...sources, { $match: { value: { $in: opts.ids } } }, { $group: { _id: '$value' } }, { $limit: 100 },
  ]) : []]);
  const map = (row) => ({ value: row._id, label: row._id });
  return { items: rows.slice(0, opts.limit).map(map), selected: saved.map(map), page: opts.page, hasMore: rows.length > opts.limit };
};
const calendarLookup = async (opts) => {
  const latest = [{ $sort: { version: -1, _id: -1 } }, { $group: { _id: '$code', record: { $first: '$$ROOT' } } }, { $replaceRoot: { newRoot: '$record' } }];
  const [rows, selected] = await Promise.all([
    Calendar.aggregate([{ $match: { status: 'PUBLISHED', ...(opts.q ? { code: { $regex: opts.q, $options: 'i' } } : {}) } }, ...latest,
      { $sort: { code: 1 } }, { $skip: (opts.page - 1) * opts.limit }, { $limit: opts.limit + 1 }]),
    opts.ids.length ? Calendar.aggregate([{ $match: { code: { $in: opts.ids } } },
      { $addFields: { publishedRank: { $cond: [{ $eq: ['$status', 'PUBLISHED'] }, 1, 0] } } },
      { $sort: { publishedRank: -1, version: -1, _id: -1 } }, { $group: { _id: '$code', record: { $first: '$$ROOT' } } },
      { $replaceRoot: { newRoot: '$record' } }, { $limit: 100 }]) : [],
  ]);
  return { items: rows.slice(0, opts.limit).map(calendarItem), selected: selected.map(calendarItem), page: opts.page, hasMore: rows.length > opts.limit };
};
const lookups = async (req) => {
  const type = req.query.type;
  if (!allowed.includes(type)) fail('INVALID_LOOKUP', 'Choose a supported selection type.', 400);
  if (!permissions(req.user).includes(permissionFor(type))) fail('PERMISSION_DENIED', 'This selection requires an authorized administrator.', 403);
  const opts = options(req.query);
  if (type === 'cities' || type === 'categories') return distinctValues(type === 'cities' ? 'ridePlanCityId' : 'ridePlanCategory', opts);
  if (type === 'calendars') return calendarLookup(opts);
  if (type === 'stops') {
    if (!mongoose.isValidObjectId(req.query.routeId)) fail('INVALID_SELECTION', 'Select a route before choosing its stops.', 400);
    const route = await Route.findById(req.query.routeId).select('source destination stops baseFare fareFromStart').lean();
    if (!route) return { items: [], selected: [], page: opts.page, hasMore: false };
    const points = routeItem(route).stops, matching = points.filter((point) => !opts.q || new RegExp(opts.q, 'i').test(point.label));
    const start = (opts.page - 1) * opts.limit;
    return { items: matching.slice(start, start + opts.limit), selected: points.filter((point) => opts.ids.includes(point.value)), page: opts.page, hasMore: matching.length > start + opts.limit };
  }
  const selectedFilter = { _id: { $in: requireIds(opts.ids) } };
  if (type === 'routes') return paged(Route, opts.q ? { $or: [{ routeName: { $regex: opts.q, $options: 'i' } },
    { 'source.displayStopName': { $regex: opts.q, $options: 'i' } }, { 'destination.displayStopName': { $regex: opts.q, $options: 'i' } }] } : {}, opts,
  'routeName source destination stops baseFare fareFromStart isActive ridePlanEligible ridePlanCityId ridePlanCategory reverseRouteId', routeItem, selectedFilter);
  if (type === 'policies') return paged(Policy, { status: 'PUBLISHED', ...(opts.q ? { $or: [
    { title: { $regex: opts.q, $options: 'i' } }, { type: { $regex: opts.q, $options: 'i' } }, { version: { $regex: opts.q, $options: 'i' } },
  ] } : {}) }, opts, 'title type version locale status legalConfigured', policyItem, selectedFilter);
  return paged(Passenger, opts.q ? { $or: ['name', 'phone', 'email'].map((field) => ({ [field]: { $regex: opts.q, $options: 'i' } })) } : {}, opts,
    'name phone email isActive', passengerItem, selectedFilter);
};
module.exports = { lookups, escape, options, permissionFor, routeItem };
