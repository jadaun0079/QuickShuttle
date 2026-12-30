const test = require('node:test');
const assert = require('node:assert/strict');
const {
  COMMUTE_PLAN_TYPES,
  getCalendarMonthValidity,
  getCommuteFullRouteOneWayFare,
  getCommuteOdAmount,
  getCommuteOdFare,
  getIndiaDateKey,
  normalizeRunningDays,
  validateRouteCommuteConfig,
} = require('../constants/commutePlans');
const {
  buildJourneyEntitlementClauses,
  buildMonthlyScheduleEntitlementClauses,
} = require('../utils/bookingEntitlementScope');

test('calendar-month commute validity uses Asia/Kolkata month boundaries', () => {
  const validity = getCalendarMonthValidity('2026-09-04T10:25:00.000Z');
  assert.equal(validity.validFrom.toISOString(), '2026-08-31T18:30:00.000Z');
  assert.equal(validity.validUntil.toISOString(), '2026-09-30T18:29:59.999Z');
  assert.equal(getIndiaDateKey(validity.validUntil), '2026-09-30');
});

test('route commute fares use the exact admin-defined stop pair without summing legs', () => {
  const route = {
    commutePlansEnabled: true,
    source: { stopKey: 'p1', name: 'Point 1' },
    destination: { stopKey: 'p3', name: 'Point 3' },
    stops: [
      { stopKey: 'p1', stopName: 'Point 1' },
      { stopKey: 'p2', stopName: 'Point 2' },
      { stopKey: 'p3', stopName: 'Point 3' },
    ],
    commuteFaresByPair: [
      { fromStopKey: 'p1', toStopKey: 'p2', oneWay: 80, returnTrip: 140, monthly: 3000 },
      { fromStopKey: 'p2', toStopKey: 'p3', oneWay: 90, returnTrip: 150, monthly: 3200 },
      { fromStopKey: 'p1', toStopKey: 'p3', oneWay: 200, returnTrip: 350, monthly: 7000 },
    ],
  };

  assert.equal(
    getCommuteOdFare({
      route,
      boardingStop: { stopKey: 'p1' },
      dropStop: { stopKey: 'p3' },
      planType: COMMUTE_PLAN_TYPES.ONE_WAY,
    }),
    200,
  );
  assert.deepEqual(
    getCommuteOdAmount({
      route,
      boardingStop: { stopKey: 'p1' },
      dropStop: { stopKey: 'p3' },
      planType: COMMUTE_PLAN_TYPES.RETURN,
      seatCount: 2,
    }),
    { amount: 700, farePerSeat: 350 },
  );
  assert.equal(
    getCommuteOdFare({
      route,
      boardingStop: { stopKey: 'p1' },
      dropStop: { stopKey: 'p3' },
      planType: COMMUTE_PLAN_TYPES.MONTHLY,
    }),
    7000,
  );
  assert.deepEqual(normalizeRunningDays(['Mon', 'Mon', 'Fri']), ['Mon', 'Fri']);
});

test('route endpoint copies with stale keys still resolve to their matching full-chain stops', () => {
  const route = {
    commutePlansEnabled: true,
    source: { stopKey: 'old-source', name: 'Sukhraili', lat: 28.46, lng: 77.05 },
    destination: { stopKey: 'old-destination', name: 'Pari Chowk', lat: 28.47, lng: 77.51 },
    stops: [
      { stopKey: 'p1', stopName: 'Sukhraili', lat: 28.46, lng: 77.05 },
      { stopKey: 'p2', stopName: 'Pari Chowk', lat: 28.47, lng: 77.51 },
    ],
    commuteFaresByPair: [
      { fromStopKey: 'p1', toStopKey: 'p2', oneWay: 200 },
    ],
  };

  assert.equal(
    getCommuteOdFare({
      route,
      boardingStop: route.source,
      dropStop: route.destination,
      planType: COMMUTE_PLAN_TYPES.ONE_WAY,
    }),
    200,
  );
  assert.equal(getCommuteFullRouteOneWayFare(route), 200);
});

test('route commute configuration validates ordered unique pairs and missing fares stay unavailable', () => {
  const stops = [{ stopKey: 'p1' }, { stopKey: 'p2' }, { stopKey: 'p3' }];
  const result = validateRouteCommuteConfig({
    commutePlansEnabled: true,
    stops,
    commuteFaresByPair: [
      { fromStopKey: 'p1', toStopKey: 'p2', oneWay: '50', returnTrip: '', monthly: 0 },
    ],
  });
  assert.deepEqual(result.data.commuteFaresByPair[0], {
    fromStopKey: 'p1',
    toStopKey: 'p2',
    oneWay: 50,
    returnTrip: null,
    monthly: null,
  });
  assert.match(
    validateRouteCommuteConfig({
      commutePlansEnabled: true,
      stops,
      commuteFaresByPair: [{ fromStopKey: 'p3', toStopKey: 'p1', oneWay: 100 }],
    }).error,
    /later drop stop/i,
  );

  const missing = getCommuteOdAmount({
    route: {
      commutePlansEnabled: true,
      stops,
      commuteFaresByPair: result.data.commuteFaresByPair,
    },
    boardingStop: { stopKey: 'p1' },
    dropStop: { stopKey: 'p3' },
    planType: COMMUTE_PLAN_TYPES.ONE_WAY,
    seatCount: 1,
  });
  assert.equal(missing.amount, 0);
  assert.match(missing.error, /fare not configured/i);
});

test('journey entitlement includes exact, return and reusable monthly scopes', () => {
  assert.deepEqual(
    buildJourneyEntitlementClauses({ scheduleId: 'schedule-1', journeyInstanceId: 'instance-1' }),
    [
      { scheduleId: 'schedule-1', journeyInstanceId: 'instance-1', planType: { $ne: 'MONTHLY' }, cancelledDirections: { $ne: 'OUTBOUND' } },
      { returnScheduleId: 'schedule-1', returnJourneyInstanceId: 'instance-1', planType: { $ne: 'MONTHLY' }, cancelledDirections: { $ne: 'RETURN' } },
      { planType: 'MONTHLY', scheduleId: 'schedule-1', cancelledDirections: { $ne: 'OUTBOUND' } },
      { planType: 'MONTHLY', returnScheduleId: 'schedule-1', cancelledDirections: { $ne: 'RETURN' } },
    ],
  );
});

test('journey entitlement limits monthly passes to the selected trip date', () => {
  const entitlementDate = new Date('2026-09-14T04:30:00.000Z');
  const clauses = buildJourneyEntitlementClauses({
    scheduleId: 'schedule-1',
    journeyInstanceId: 'instance-1',
    entitlementDate,
  });

  assert.deepEqual(clauses[2], {
    planType: 'MONTHLY',
    cancelledDirections: { $ne: 'OUTBOUND' },
    scheduleId: 'schedule-1',
    validFrom: { $lte: entitlementDate },
    validUntil: { $gte: entitlementDate },
    runningDaysSnapshot: { $in: ['Mon', 'All Days'] },
  });
  assert.deepEqual(clauses[3], {
    planType: 'MONTHLY',
    cancelledDirections: { $ne: 'RETURN' },
    returnScheduleId: 'schedule-1',
    validFrom: { $lte: entitlementDate },
    validUntil: { $gte: entitlementDate },
    $or: [
      { returnRunningDaysSnapshot: { $in: ['Mon', 'All Days'] } },
      { 'returnRunningDaysSnapshot.0': { $exists: false }, runningDaysSnapshot: { $in: ['Mon', 'All Days'] } },
    ],
  });
});

test('monthly entitlement covers existing rides in its validity window', () => {
  const validFrom = new Date('2026-08-31T18:30:00.000Z');
  const validUntil = new Date('2026-09-30T18:29:59.999Z');
  const clauses = buildMonthlyScheduleEntitlementClauses({
    scheduleId: 'schedule-1',
    journeyInstanceIds: ['instance-1', 'instance-2'],
    validFrom,
    validUntil,
  });

  assert.deepEqual(clauses[0], {
    planType: 'MONTHLY',
    cancelledDirections: { $ne: 'OUTBOUND' },
    scheduleId: 'schedule-1',
    validFrom: { $lte: validUntil },
    validUntil: { $gte: validFrom },
  });
  assert.deepEqual(clauses[4], {
    scheduleId: 'schedule-1',
    planType: { $ne: 'MONTHLY' },
    cancelledDirections: { $ne: 'OUTBOUND' },
    journeyInstanceId: { $in: ['instance-1', 'instance-2'] },
  });
});
