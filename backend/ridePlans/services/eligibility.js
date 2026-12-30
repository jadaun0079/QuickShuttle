const mongoose = require('mongoose');
const Route = require('../../models/Route');
const Schedule = require('../../models/Schedule');
const { fail } = require('../errors');
const { strictTransaction } = require('../transaction');
const { routeDefaults, serviceDefaults } = require('./eligibilityDefaults');

function input(req) {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) fail('INVALID_ID', 'Select a valid route or trip.', 400);
  if (typeof req.body?.enabled !== 'boolean') fail('INVALID_ENABLED', 'Ride Packs must be either on or off.', 400);
  return req.body.enabled;
}

const routeFields = 'ridePlanEligible ridePlanCityId ridePlanCategory ridePlanFareTax source.city';
const routePatch = (route, values) => ({ _id: route._id, ...values });
const warnings = (enabled, route) => enabled && !route.ridePlanFareTax?.configured
  ? ['Eligibility saved. Verify the route fare tax and invoice code in Edit route before using paid ride checkout.'] : [];

async function setRouteEligibility(req) {
  const enabled = input(req);
  return strictTransaction(async (session) => {
    const route = await Route.findById(req.params.id).select(routeFields).session(session).lean();
    if (!route) fail('NOT_FOUND', 'Route not found.', 404);
    const values = enabled ? routeDefaults(route) : { ridePlanEligible: false };
    const schedules = enabled ? await Schedule.find({ routeId: route._id, isEnabled: { $ne: false },
      status: { $ne: 'CANCELLED' }, $or: [{ isRecurring: true }, { departureDate: { $gte: new Date() } }] })
      .select('ridePlanService departureDate').session(session).lean() : [];
    const patches = schedules.map((schedule) => ({ _id: schedule._id, ridePlanService: serviceDefaults(schedule, values) }));
    await Route.updateOne({ _id: route._id }, { $set: values }, { session, runValidators: true });
    if (patches.length) await Schedule.bulkWrite(patches.map(({ _id, ridePlanService }) => ({
      updateOne: { filter: { _id }, update: { $set: { ridePlanService } } },
    })), { session });
    return { route: routePatch(route, values), schedules: patches, warnings: warnings(enabled, values) };
  });
}

async function setServiceEligibility(req) {
  const enabled = input(req);
  return strictTransaction(async (session) => {
    const schedule = await Schedule.findById(req.params.id).select('routeId ridePlanService departureDate').session(session).lean();
    if (!schedule) fail('NOT_FOUND', 'Trip not found.', 404);
    let route = null;
    let service = { ...(schedule.ridePlanService || {}), enabled: false };
    if (enabled) {
      const current = await Route.findById(schedule.routeId).select(routeFields).session(session).lean();
      if (!current) fail('NOT_FOUND', 'This trip’s route was not found.', 404);
      const values = routeDefaults(current);
      service = serviceDefaults(schedule, values);
      await Route.updateOne({ _id: current._id }, { $set: values }, { session, runValidators: true });
      route = routePatch(current, values);
    }
    await Schedule.updateOne({ _id: schedule._id }, { $set: { ridePlanService: service } }, { session, runValidators: true });
    return { route, schedules: [{ _id: schedule._id, ridePlanService: service }], warnings: warnings(enabled, route) };
  });
}

module.exports = { setRouteEligibility, setServiceEligibility };
