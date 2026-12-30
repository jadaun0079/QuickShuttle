const test = require('node:test');
const assert = require('node:assert/strict');
const Booking = require('../models/Booking');
const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const { buildJourneyEntitlementClauses } = require('../utils/bookingEntitlementScope');

const OUT = '507f1f77bcf86cd799439011', BACK = '507f1f77bcf86cd799439012';
const FIRST = '507f1f77bcf86cd799439021', RETURN = '507f1f77bcf86cd799439022', NEXT = '507f1f77bcf86cd799439023';
const friday = new Date('2027-07-02T03:30:00Z'), saturday = new Date('2027-07-03T03:30:00Z');
const query = (value) => {
  const result = { then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
  for (const name of ['select', 'populate', 'lean', 'sort', 'limit', 'session']) result[name] = () => result;
  result.distinct = (field) => Promise.resolve(value.map((row) => row[field]));
  return result;
};
const response = () => ({ code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, set() {} });
const load = (t) => {
  const path = require.resolve('../controllers/customerController');
  delete require.cache[path];
  t.after(() => delete require.cache[path]);
  return require(path);
};
const matches = (record, filter) => Object.entries(filter).every(([field, condition]) => {
  if (field === '$or') return condition.some((item) => matches(record, item));
  const value = field.split('.').reduce((object, key) => object?.[key], record);
  if (!condition || typeof condition !== 'object' || condition instanceof Date) return String(value) === String(condition);
  const values = Array.isArray(value) ? value : [value];
  return Object.entries(condition).every(([operator, expected]) => {
    if (operator === '$in') return values.some((item) => expected.includes(item));
    if (operator === '$ne') return values.every((item) => item !== expected);
    if (operator === '$lte') return new Date(value) <= expected;
    if (operator === '$gte') return new Date(value) >= expected;
    if (operator === '$exists') return (value !== undefined) === expected;
    throw new Error(`Unsupported query operator ${operator}`);
  });
});
const pass = () => ({
  _id: 'monthly', customerId: 'passenger', scheduleId: OUT, returnScheduleId: BACK,
  planType: 'MONTHLY', commuteDirection: 'BOTH', paymentStatus: 'Completed', bookingStatus: 'Confirmed',
  validFrom: '2027-07-01T18:30:00Z', validUntil: '2027-08-01T18:29:59Z',
  runningDaysSnapshot: ['Fri'], returnRunningDaysSnapshot: ['Sat'], cancelledDirections: [],
  seatNumbers: [{ seatNumber: '2', status: 'Confirmed' }],
});

test('dated monthly scopes use direction weekdays and only fall back when return weekdays are empty', () => {
  const booking = pass();
  const outbound = buildJourneyEntitlementClauses({ scheduleId: OUT, journeyInstanceId: FIRST, entitlementDate: friday });
  const fridayReturn = buildJourneyEntitlementClauses({ scheduleId: BACK, journeyInstanceId: RETURN, entitlementDate: friday });
  const saturdayReturn = buildJourneyEntitlementClauses({ scheduleId: BACK, journeyInstanceId: RETURN, entitlementDate: saturday });
  assert.equal(matches(booking, { $or: outbound }), true);
  assert.equal(matches(booking, { $or: fridayReturn }), false);
  assert.equal(matches(booking, { $or: saturdayReturn }), true);
  booking.returnRunningDaysSnapshot = [];
  assert.equal(matches(booking, { $or: fridayReturn }), true);
  assert.equal(matches(booking, { $or: saturdayReturn }), false);
  delete booking.returnRunningDaysSnapshot;
  assert.equal(matches(booking, { $or: fridayReturn }), true);
  assert.equal(matches(booking, { $or: buildJourneyEntitlementClauses({ scheduleId: OUT }) }), true);
});

test('discovery recounts each selected journey without reviving cancelled directions or off-day passes', async (t) => {
  const masters = [{ _id: OUT, isRecurring: true }, { _id: BACK, isRecurring: true }];
  const journeys = [
    { _id: FIRST, scheduleId: masters[0], plannedDepartureTime: friday },
    { _id: RETURN, scheduleId: masters[1], plannedDepartureTime: friday },
    { _id: NEXT, scheduleId: masters[0], plannedDepartureTime: saturday },
  ].map((item, index) => ({ ...item, status: 'SCHEDULED', date: item.plannedDepartureTime,
    routeId: { _id: `route-${index}` }, busId: { totalCapacity: 10 } }));
  t.mock.method(Schedule, 'find', (filter) => query(filter.isRecurring === true ? [] : masters));
  t.mock.method(JourneyInstance, 'find', () => query(journeys));
  const bookings = [
    { ...pass(), returnRunningDaysSnapshot: ['Fri'] },
    { ...pass(), _id: 'two-way', planType: 'RETURN', cancelledDirections: ['RETURN'],
      journeyInstanceId: FIRST, returnJourneyInstanceId: RETURN, seatNumbers: [{ seatNumber: '1', status: 'Confirmed' }] },
  ];
  t.mock.method(Booking, 'find', () => query(bookings));
  const res = response();
  await load(t).getScheduledTrips({ query: { sortBy: 'earliest' } }, res);
  assert.equal(res.code, 200, JSON.stringify(res.body));
  const counts = Object.fromEntries(res.body.data.trips.map((journey) => [journey._id, journey.bookedCount]));
  assert.deepEqual(counts, { [FIRST]: 2, [RETURN]: 1, [NEXT]: 0 });
});

test('layout capacity excludes an old pass on a newly added running weekday', async (t) => {
  const route = { _id: 'route', source: { name: 'Home', lat: 28, lng: 77 },
    destination: { name: 'Office', lat: 29, lng: 78 }, stops: [] };
  const schedule = { _id: OUT, isRecurring: true, status: 'ACTIVE', routeId: route,
    busId: { _id: 'bus', totalCapacity: 10, seatLayout: [] } };
  t.mock.method(Schedule, 'findById', () => query(schedule));
  t.mock.method(JourneyInstance, 'findOne', () => query({ _id: NEXT, scheduleId: OUT, routeId: 'route', busId: 'bus',
    plannedDepartureTime: saturday, plannedArrivalTime: new Date(saturday.getTime() + 3600000), status: 'SCHEDULED' }));
  t.mock.method(Booking, 'find', (filter) => query([pass()].filter((booking) => matches(booking, filter))));
  const res = response();
  await load(t).getBusLayoutAndAvailability({ params: { id: OUT }, query: { journeyInstanceId: NEXT } }, res);
  assert.equal(res.code, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.bookedCount, 0);
  assert.equal(res.body.data.availableCount, 10);
});
