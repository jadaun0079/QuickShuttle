const TRIP_TYPES = Object.freeze({
  ONE_WAY: 'ONE_WAY',
  ROUND_TRIP: 'ROUND_TRIP',
});

const TRIP_DIRECTIONS = Object.freeze({
  OUTBOUND: 'OUTBOUND',
  RETURN: 'RETURN',
});

const DAY_ORDER = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const { reverseEncodedPolyline } = require('../utils/googleShortestRoute');

const parseDate = (value) => {
  if (value == null || String(value).trim() === '') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const validateScheduleWindow = (departureDate, arrivalDate) => {
  const departure = parseDate(departureDate);
  const arrival = parseDate(arrivalDate);
  if (!departure || !arrival) {
    return { error: 'Valid departure and arrival dates are required.' };
  }
  if (arrival <= departure) {
    return { error: 'Arrival date and time must be after departure.' };
  }
  return { data: { departureDate: departure, arrivalDate: arrival } };
};

const getIndiaDateSerial = (value) => {
  const date = parseDate(value);
  if (!date) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)) / 86400000;
};

const shiftRecurringDays = (days = [], offset = 0) => {
  if (!Array.isArray(days) || !days.length || offset === 0) return days;
  if (days.includes('All Days')) return ['All Days'];
  const normalizedOffset = ((offset % 7) + 7) % 7;
  return [...new Set(days.map((day) => {
    const index = DAY_ORDER.indexOf(day);
    return index < 0 ? day : DAY_ORDER[(index + normalizedOffset) % 7];
  }))];
};

const buildReverseRoutePayload = (route) => {
  const originalStops = Array.isArray(route?.stops)
    ? route.stops.map((stop) => (
        typeof stop?.toObject === 'function' ? stop.toObject() : { ...stop }
      ))
    : [];
  if (originalStops.length < 2) {
    return { error: 'Outbound route must contain at least two stops.' };
  }

  let cumulativeFare = 0;
  const reversedStops = [...originalStops].reverse().map((stop, index) => {
    if (index === 0) {
      return {
        ...stop,
        distance_from_prev: 0,
        time_from_prev_mins: 0,
        price_from_prev: 0,
        price_from_start: 0,
      };
    }
    const originalLegEnd = originalStops[originalStops.length - index];
    const priceFromPrev = Math.max(0, Number(originalLegEnd?.price_from_prev) || 0);
    cumulativeFare += priceFromPrev;
    return {
      ...stop,
      distance_from_prev: Math.max(0, Number(originalLegEnd?.distance_from_prev) || 0),
      time_from_prev_mins: Math.max(0, Number(originalLegEnd?.time_from_prev_mins) || 0),
      price_from_prev: priceFromPrev,
      price_from_start: cumulativeFare,
    };
  });

  const first = reversedStops[0];
  const last = reversedStops[reversedStops.length - 1];
  const endpoint = (stop) => ({
    stopKey: stop.stopKey,
    stopGroupId: stop.stopGroupId || '',
    name: stop.stopName,
    displayStopName: stop.displayStopName,
    city: stop.city,
    lat: stop.lat,
    lng: stop.lng,
  });
  const reversePairs = (Array.isArray(route?.commuteFaresByPair)
    ? route.commuteFaresByPair
    : []).map((pair) => ({
      fromStopKey: pair.toStopKey,
      toStopKey: pair.fromStopKey,
      oneWay: pair.oneWay ?? null,
      returnTrip: pair.returnTrip ?? null,
      monthly: pair.monthly ?? null,
    }));

  return {
    data: {
      routeName: `${String(route?.routeName || 'Route').trim()} · Return`,
      source: endpoint(first),
      destination: endpoint(last),
      stops: reversedStops,
      baseFare: Math.max(0, Number(route?.baseFare) || 0),
      fareFromStart: route?.fareFromStart === true,
      commutePlansEnabled: route?.commutePlansEnabled === true,
      commuteFaresByPair: reversePairs,
      totalTime: Math.max(0, Number(route?.totalTime) || 0),
      polylineData: reverseEncodedPolyline(route?.polylineData),
      isActive: route?.isActive !== false,
    },
  };
};

const buildReturnScheduleConfig = ({ outbound, returnSchedule, recurringConfig }) => {
  const outboundDeparture = parseDate(outbound?.departureDate);
  const outboundArrival = parseDate(outbound?.arrivalDate);
  const returnDeparture = parseDate(returnSchedule?.departureDate);
  const returnArrival = parseDate(returnSchedule?.arrivalDate);

  if (!outbound?.reverseRouteId || !returnSchedule?.driverId || !returnDeparture || !returnArrival) {
    return { error: 'Reverse route, return driver, departure and arrival are required.' };
  }
  if (!outboundDeparture || !outboundArrival || outboundArrival <= outboundDeparture) {
    return { error: 'Outbound arrival must be after outbound departure.' };
  }
  if (returnDeparture <= outboundArrival) {
    return { error: 'Return departure must be after the outbound arrival.' };
  }
  if (returnArrival <= returnDeparture) {
    return { error: 'Return arrival must be after return departure.' };
  }

  const outboundDay = getIndiaDateSerial(outboundDeparture);
  const returnDay = getIndiaDateSerial(returnDeparture);
  const dayOffset = returnDay - outboundDay;
  if (!Number.isInteger(dayOffset) || dayOffset < 0 || dayOffset > 1) {
    return { error: 'Return departure must be on the outbound date or the next date.' };
  }
  const outboundValidUntil = parseDate(outbound.validUntil);
  const returnValidUntil = outboundValidUntil
    ? new Date(outboundValidUntil.getTime() + (dayOffset * 86400000))
    : null;

  return {
    data: {
      routeId: outbound.reverseRouteId,
      busId: returnSchedule.busId || outbound.busId,
      driverId: returnSchedule.driverId,
      ridePlanService: returnSchedule.ridePlanService || undefined,
      departureDate: returnDeparture,
      arrivalDate: returnArrival,
      status: 'ACTIVE',
      validFrom: returnDeparture,
      validUntil: returnValidUntil,
      current_stop_index: 0,
      isCancellationAllowed: outbound.isCancellationAllowed !== false,
      isEnabled: outbound.isEnabled !== false,
      isRecurring: recurringConfig.isRecurring,
      recurringDays: recurringConfig.isRecurring
        ? shiftRecurringDays(recurringConfig.recurringDays, dayOffset)
        : [],
      tripType: TRIP_TYPES.ROUND_TRIP,
      tripDirection: TRIP_DIRECTIONS.RETURN,
    },
  };
};

module.exports = {
  TRIP_DIRECTIONS,
  TRIP_TYPES,
  buildReverseRoutePayload,
  buildReturnScheduleConfig,
  shiftRecurringDays,
  validateScheduleWindow,
};
