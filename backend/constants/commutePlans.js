const COMMUTE_PLAN_TYPES = Object.freeze({
  ONE_WAY: 'ONE_WAY',
  RETURN: 'RETURN',
  MONTHLY: 'MONTHLY',
});

const COMMUTE_DIRECTIONS = Object.freeze({
  OUTBOUND: 'OUTBOUND',
  RETURN: 'RETURN',
  BOTH: 'BOTH',
  UNKNOWN: 'UNKNOWN',
});

const COMMUTE_FARE_KEYS = Object.freeze({
  [COMMUTE_PLAN_TYPES.ONE_WAY]: 'oneWay',
  [COMMUTE_PLAN_TYPES.RETURN]: 'returnTrip',
  [COMMUTE_PLAN_TYPES.MONTHLY]: 'monthly',
});

const INDIA_TIME_ZONE = 'Asia/Kolkata';
const INDIA_OFFSET_MINUTES = 330;
const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const normalizePlanType = (value) => {
  const normalized = String(value || COMMUTE_PLAN_TYPES.ONE_WAY)
    .trim()
    .toUpperCase();
  return Object.values(COMMUTE_PLAN_TYPES).includes(normalized)
    ? normalized
    : null;
};

const normalizeRunningDays = (days = []) => {
  if (!Array.isArray(days)) return [];
  if (days.includes('All Days')) return DAY_LABELS.slice(1).concat(DAY_LABELS[0]);
  return [...new Set(days.filter((day) => DAY_LABELS.includes(day)))];
};

const getIndiaDateParts = (value = new Date()) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: INDIA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  }).formatToParts(date);
  const read = (type) => parts.find((part) => part.type === type)?.value;
  return {
    year: Number(read('year')),
    month: Number(read('month')),
    day: Number(read('day')),
    weekday: read('weekday'),
  };
};

const getIndiaDateKey = (value = new Date()) => {
  const parts = getIndiaDateParts(value);
  if (!parts) return '';
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
};

const getIndiaDayLabel = (value = new Date()) => getIndiaDateParts(value)?.weekday || '';

const getIndiaDayRange = (value) => {
  const parts = getIndiaDateParts(value);
  if (!parts) return null;
  const startMs = Date.UTC(parts.year, parts.month - 1, parts.day) - INDIA_OFFSET_MINUTES * 60000;
  return {
    start: new Date(startMs),
    end: new Date(startMs + 86400000 - 1),
  };
};

const getCalendarMonthValidity = (value) => {
  const parts = getIndiaDateParts(value);
  if (!parts) return null;
  const startMs = Date.UTC(parts.year, parts.month - 1, 1) - INDIA_OFFSET_MINUTES * 60000;
  const nextMonthMs = Date.UTC(parts.year, parts.month, 1) - INDIA_OFFSET_MINUTES * 60000;
  return {
    validFrom: new Date(startMs),
    validUntil: new Date(nextMonthMs - 1),
  };
};

const getRollingMonthValidity = (value) => {
  const parts = getIndiaDateParts(value);
  if (!parts) return null;
  const nextMonthLastDay = new Date(Date.UTC(parts.year, parts.month + 1, 0)).getUTCDate();
  const from = Date.UTC(parts.year, parts.month - 1, parts.day) - INDIA_OFFSET_MINUTES * 60000;
  const until = Date.UTC(parts.year, parts.month, Math.min(parts.day, nextMonthLastDay)) -
    INDIA_OFFSET_MINUTES * 60000;
  return { validFrom: new Date(from), validUntil: new Date(until - 1) };
};

const normalizeStopKey = (value) => String(value || '').trim();

const normalizeOdFare = (value) => {
  if (value === '' || value == null) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
};

const normalizeCommuteFarePairs = (rows = []) => {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => ({
    fromStopKey: normalizeStopKey(row?.fromStopKey),
    toStopKey: normalizeStopKey(row?.toStopKey),
    oneWay: normalizeOdFare(row?.oneWay),
    returnTrip: normalizeOdFare(row?.returnTrip),
    monthly: normalizeOdFare(row?.monthly),
  }));
};

const validateRouteCommuteConfig = ({
  commutePlansEnabled,
  commuteFaresByPair,
  stops,
}) => {
  for (const row of Array.isArray(commuteFaresByPair) ? commuteFaresByPair : []) {
    for (const fareKey of Object.values(COMMUTE_FARE_KEYS)) {
      const raw = row?.[fareKey];
      if (raw === '' || raw == null) continue;
      const amount = Number(raw);
      if (!Number.isFinite(amount) || amount < 0) {
        return { error: 'Commute fares must be valid non-negative amounts.' };
      }
    }
  }

  const stopKeys = (Array.isArray(stops) ? stops : []).map((stop) =>
    normalizeStopKey(stop?.stopKey),
  );
  if (stopKeys.some((key) => !key) || new Set(stopKeys).size !== stopKeys.length) {
    return { error: 'Every route stop must have a unique stop key.' };
  }

  const stopIndexByKey = new Map(stopKeys.map((key, index) => [key, index]));
  const pairs = normalizeCommuteFarePairs(commuteFaresByPair);
  const seen = new Set();

  for (const pair of pairs) {
    const fromIndex = stopIndexByKey.get(pair.fromStopKey);
    const toIndex = stopIndexByKey.get(pair.toStopKey);
    if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex) || fromIndex >= toIndex) {
      return { error: 'Commute fares must reference a valid boarding stop and a later drop stop.' };
    }
    const pairKey = `${pair.fromStopKey}:${pair.toStopKey}`;
    if (seen.has(pairKey)) {
      return { error: 'Duplicate commute fare pair found.' };
    }
    seen.add(pairKey);
  }

  return {
    data: {
      commutePlansEnabled: commutePlansEnabled === true,
      commuteFaresByPair: pairs,
    },
  };
};

const getPointLabels = (point) => [
  point?.displayStopName,
  point?.stopName,
  point?.name,
  point?.label,
]
  .map((value) => String(value || '').trim().toLowerCase())
  .filter(Boolean);

const toCoordinate = (value) =>
  value === null || value === undefined || value === '' ? Number.NaN : Number(value);

const sameRoutePoint = (a, b) => {
  const aKey = normalizeStopKey(a?.stopKey);
  const bKey = normalizeStopKey(b?.stopKey);
  if (aKey && bKey && aKey === bKey) return true;

  const aLat = toCoordinate(a?.lat ?? a?.latitude ?? a?.location?.coordinates?.[1]);
  const aLng = toCoordinate(a?.lng ?? a?.longitude ?? a?.lon ?? a?.location?.coordinates?.[0]);
  const bLat = toCoordinate(b?.lat ?? b?.latitude ?? b?.location?.coordinates?.[1]);
  const bLng = toCoordinate(b?.lng ?? b?.longitude ?? b?.lon ?? b?.location?.coordinates?.[0]);
  const hasCoordinates = Number.isFinite(aLat) && Number.isFinite(aLng) &&
    Number.isFinite(bLat) && Number.isFinite(bLng);
  if (hasCoordinates) {
    return Math.abs(aLat - bLat) < 0.00001 && Math.abs(aLng - bLng) < 0.00001;
  }

  const aLabels = getPointLabels(a);
  const bLabels = getPointLabels(b);
  return aLabels.some((label) => bLabels.includes(label));
};

const getOrderedCommuteStops = (route = {}) => {
  const stops = Array.isArray(route?.stops) ? route.stops : [];
  const isFullChain = stops.length >= 2 &&
    sameRoutePoint(stops[0], route?.source) &&
    sameRoutePoint(stops[stops.length - 1], route?.destination);
  return isFullChain
    ? stops
    : [route?.source, ...stops, route?.destination].filter(Boolean);
};

const getCommuteOdFare = ({ route, boardingStop, dropStop, planType }) => {
  const fareKey = COMMUTE_FARE_KEYS[planType];
  if (route?.commutePlansEnabled !== true || !fareKey) return 0;

  const stops = getOrderedCommuteStops(route);
  const fromIndex = stops.findIndex((stop) => sameRoutePoint(stop, boardingStop));
  const toIndex = stops.findIndex(
    (stop, index) => index > fromIndex && sameRoutePoint(stop, dropStop),
  );
  if (fromIndex < 0 || toIndex <= fromIndex) return 0;

  const fromStopKey = normalizeStopKey(stops[fromIndex]?.stopKey);
  const toStopKey = normalizeStopKey(stops[toIndex]?.stopKey);
  if (!fromStopKey || !toStopKey) return 0;

  const pair = (Array.isArray(route?.commuteFaresByPair)
    ? route.commuteFaresByPair
    : []).find((row) =>
      normalizeStopKey(row?.fromStopKey) === fromStopKey &&
      normalizeStopKey(row?.toStopKey) === toStopKey,
    );
  return normalizeOdFare(pair?.[fareKey]) || 0;
};

const getCommuteOdAmount = ({ route, boardingStop, dropStop, planType, seatCount }) => {
  const farePerSeat = getCommuteOdFare({ route, boardingStop, dropStop, planType });
  if (farePerSeat <= 0) {
    return { error: 'Fare not configured for these stops.', amount: 0, farePerSeat: 0 };
  }
  const count = Math.max(1, Number(seatCount) || 1);
  return {
    amount: Math.round(farePerSeat * count * 100) / 100,
    farePerSeat,
  };
};

/** One Side fare for first stop → last stop (used as route list / baseFare when commute is on). */
const getCommuteFullRouteOneWayFare = (route = {}) => {
  if (route?.commutePlansEnabled !== true) return null;
  const stops = getOrderedCommuteStops(route);
  if (stops.length < 2) return null;
  const fare = getCommuteOdFare({
    route,
    boardingStop: stops[0],
    dropStop: stops[stops.length - 1],
    planType: COMMUTE_PLAN_TYPES.ONE_WAY,
  });
  return fare > 0 ? fare : null;
};

module.exports = {
  COMMUTE_DIRECTIONS,
  COMMUTE_PLAN_TYPES,
  INDIA_TIME_ZONE,
  getCalendarMonthValidity,
  getRollingMonthValidity,
  getCommuteFullRouteOneWayFare,
  getCommuteOdAmount,
  getCommuteOdFare,
  getIndiaDateKey,
  getIndiaDayLabel,
  getIndiaDayRange,
  normalizeCommuteFarePairs,
  normalizePlanType,
  normalizeRunningDays,
  validateRouteCommuteConfig,
};
