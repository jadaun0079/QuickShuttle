const test = require('node:test');
const assert = require('node:assert/strict');

const {
  TRIP_DIRECTIONS,
  TRIP_TYPES,
  buildReverseRoutePayload,
  buildReturnScheduleConfig,
  shiftRecurringDays,
  validateScheduleWindow,
} = require('../constants/scheduleTrip');

test('validateScheduleWindow supports overnight arrivals and rejects reversed dates', () => {
  assert.equal(
    validateScheduleWindow('2026-09-09T18:30:00.000Z', '2026-09-10T01:30:00.000Z').error,
    undefined,
  );
  assert.equal(
    validateScheduleWindow('2026-09-10T01:30:00.000Z', '2026-09-09T18:30:00.000Z').error,
    'Arrival date and time must be after departure.',
  );
});

test('shiftRecurringDays keeps same-day and shifts next-day services', () => {
  assert.deepEqual(shiftRecurringDays(['Mon', 'Wed'], 0), ['Mon', 'Wed']);
  assert.deepEqual(shiftRecurringDays(['Mon', 'Wed'], 1), ['Tue', 'Thu']);
  assert.deepEqual(shiftRecurringDays(['All Days'], 1), ['All Days']);
});

test('buildReverseRoutePayload reverses every stop and commute pair', () => {
  const result = buildReverseRoutePayload({
    routeName: 'Home to Office',
    source: { stopKey: 's1' },
    destination: { stopKey: 's3' },
    stops: [
      { stopKey: 's1', stopName: 'Home', displayStopName: 'Home', city: 'Delhi', lat: 1, lng: 1 },
      { stopKey: 's2', stopName: 'Middle', displayStopName: 'Middle', city: 'Delhi', lat: 2, lng: 2, distance_from_prev: 4, time_from_prev_mins: 10, price_from_prev: 20 },
      { stopKey: 's3', stopName: 'Office', displayStopName: 'Office', city: 'Gurgaon', lat: 3, lng: 3, distance_from_prev: 6, time_from_prev_mins: 15, price_from_prev: 30 },
    ],
    commutePlansEnabled: true,
    commuteFaresByPair: [
      { fromStopKey: 's1', toStopKey: 's3', oneWay: 120, returnTrip: 190, monthly: 3000 },
      { fromStopKey: 's2', toStopKey: 's3', oneWay: 80, returnTrip: 140, monthly: 2200 },
    ],
  });

  assert.equal(result.error, undefined);
  assert.deepEqual(result.data.stops.map((stop) => stop.stopKey), ['s3', 's2', 's1']);
  assert.deepEqual(
    result.data.stops.map((stop) => stop.time_from_prev_mins || 0),
    [0, 15, 10],
  );
  assert.deepEqual(result.data.commuteFaresByPair[0], {
    fromStopKey: 's3',
    toStopKey: 's1',
    oneWay: 120,
    returnTrip: 190,
    monthly: 3000,
  });
  assert.equal(result.data.source.stopKey, 's3');
  assert.equal(result.data.destination.stopKey, 's1');
});

test('buildReturnScheduleConfig creates a linked same-bus return schedule', () => {
  const result = buildReturnScheduleConfig({
    outbound: {
      routeId: 'outbound-route',
      busId: 'same-bus',
      driverId: 'outbound-driver',
      departureDate: '2026-09-09T03:30:00.000Z',
      arrivalDate: '2026-09-09T05:30:00.000Z',
      isCancellationAllowed: false,
      reverseRouteId: 'reverse-route',
    },
    returnSchedule: {
      routeId: 'return-route',
      driverId: 'return-driver',
      departureDate: '2026-09-09T07:30:00.000Z',
      arrivalDate: '2026-09-09T09:30:00.000Z',
    },
    recurringConfig: { isRecurring: true, recurringDays: ['Mon', 'Wed'] },
  });

  assert.equal(result.error, undefined);
  assert.equal(result.data.routeId, 'reverse-route');
  assert.equal(result.data.busId, 'same-bus');
  assert.equal(result.data.driverId, 'return-driver');
  assert.equal(result.data.tripType, TRIP_TYPES.ROUND_TRIP);
  assert.equal(result.data.tripDirection, TRIP_DIRECTIONS.RETURN);
  assert.equal(result.data.isCancellationAllowed, false);
  assert.equal(result.data.validUntil, null);
  assert.deepEqual(result.data.recurringDays, ['Mon', 'Wed']);
});

test('buildReturnScheduleConfig shifts recurring days using India service dates', () => {
  const result = buildReturnScheduleConfig({
    outbound: {
      busId: 'same-bus',
      departureDate: '2026-09-08T19:00:00.000Z',
      arrivalDate: '2026-09-08T21:00:00.000Z',
      validUntil: '2026-09-29T18:29:59.999Z',
      reverseRouteId: 'reverse-route',
    },
    returnSchedule: {
      routeId: 'return-route',
      driverId: 'return-driver',
      departureDate: '2026-09-09T18:45:00.000Z',
      arrivalDate: '2026-09-09T20:00:00.000Z',
    },
    recurringConfig: { isRecurring: true, recurringDays: ['Wed'] },
  });

  assert.equal(result.error, undefined);
  assert.deepEqual(result.data.recurringDays, ['Thu']);
  assert.equal(result.data.validUntil.toISOString(), '2026-09-30T18:29:59.999Z');
});

test('return bus can be assigned independently from the outbound default', () => {
  const result = buildReturnScheduleConfig({ outbound: { busId: 'out-bus', reverseRouteId: 'reverse',
    departureDate: '2026-11-02T03:30:00Z', arrivalDate: '2026-11-02T05:30:00Z' },
  returnSchedule: { busId: 'back-bus', driverId: 'back-driver',
    departureDate: '2026-11-02T12:30:00Z', arrivalDate: '2026-11-02T14:30:00Z' },
  recurringConfig: { isRecurring: false, recurringDays: [] } });
  assert.equal(result.error, undefined);
  assert.equal(result.data.busId, 'back-bus');
});

test('buildReturnScheduleConfig rejects invalid return timing', () => {
  const result = buildReturnScheduleConfig({
    outbound: {
      busId: 'same-bus',
      departureDate: '2026-09-09T03:30:00.000Z',
      arrivalDate: '2026-09-09T05:30:00.000Z',
      reverseRouteId: 'reverse-route',
    },
    returnSchedule: {
      routeId: 'return-route',
      driverId: 'return-driver',
      departureDate: '2026-09-09T05:00:00.000Z',
      arrivalDate: '2026-09-09T07:00:00.000Z',
    },
    recurringConfig: { isRecurring: false, recurringDays: [] },
  });

  assert.equal(result.error, 'Return departure must be after the outbound arrival.');
});
