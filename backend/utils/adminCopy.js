const Route = require('../models/Route');

const pick = (source, fields) => Object.fromEntries(
  fields.filter((field) => source[field] !== undefined).map((field) => [field, source[field]]),
);
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const createRouteCopy = async (source) => {
  const routeName = source.routeName.trim();
  const baseName = source.copyBaseName && routeName === `${source.copyBaseName} ${source.copySequence}`
    ? source.copyBaseName : routeName;
  const pattern = new RegExp(`^${escapeRegex(baseName)} (\\d+)$`);
  const fields = pick(source, [
    'source', 'destination', 'baseFare', 'fareFromStart', 'stops', 'commutePlansEnabled',
    'commuteFaresByPair', 'totalTime', 'polylineData', 'isActive',
  ]);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const siblings = await Route.find({ $or: [
      { routeName: pattern }, { copyBaseName: baseName },
    ] }).select('routeName copyBaseName copySequence').lean();
    const sequence = siblings.reduce((max, route) => Math.max(max,
      Number(route.routeName.match(pattern)?.[1]) || 0,
      route.copyBaseName === baseName ? Number(route.copySequence) || 0 : 0,
    ), 1) + 1;
    try {
      return await Route.create({
        ...fields,
        routeName: `${baseName} ${sequence}`,
        copyBaseName: baseName,
        copySequence: sequence,
      });
    } catch (error) {
      if (error.code !== 11000 || !error.keyPattern?.copySequence) throw error;
    }
  }
  const error = new Error('Another route copy is being created. Please try again.');
  error.statusCode = 409;
  throw error;
};

const buildScheduleCopy = (source) => pick(source, [
  'routeId', 'busId', 'driverId', 'departureDate', 'arrivalDate', 'isRecurring',
  'recurringDays', 'validFrom', 'validUntil', 'isCancellationAllowed',
  'commutePlansEnabled', 'commuteFares', 'tripType', 'tripDirection',
]);

module.exports = { createRouteCopy, buildScheduleCopy };
