const test = require('node:test');
const assert = require('node:assert/strict');
const Booking = require('../models/Booking');
const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const Bus = require('../models/Bus');
const Driver = require('../models/Driver');
const Route = require('../models/Route');
const { assignmentError, validateScheduleAssignmentChange } = require('../utils/journeyAssignment');
const { buildRecurringInstancePatch, ensureOneOffJourneyInstanceForSchedule } = require('../utils/generateInstancesForSchedule');

const query = (value) => {
  const result = { then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
  for (const method of ['select', 'populate', 'sort', 'lean']) result[method] = () => result;
  return result;
};
const instance = { _id: 'day', scheduleId: 'master', driverId: 'driver', routeId: 'route', busId: 'old-bus',
  status: 'SCHEDULED', dutyStatus: 'PENDING', plannedDepartureTime: new Date('2026-11-02T04:00:00Z'),
  plannedArrivalTime: new Date('2026-11-02T05:00:00Z') };
const route = { _id: 'route', source: { name: 'Start' }, destination: { name: 'End' } };
const booking = { _id: 'booking', scheduleId: 'master', journeyInstanceId: 'day', planType: 'RETURN',
  paymentStatus: 'Completed', bookingStatus: 'Confirmed', commuteDirection: 'BOTH',
  seatNumbers: [{ seatNumber: 'A1', status: 'Confirmed' }], boardingStop: { name: 'Start' }, dropStop: { name: 'End' } };
const bus = { _id: 'bus', totalCapacity: 1, seatLayout: [{ seatNumber: 'A1' }] };

test('assignment validation protects paid seat mapping, capacity and boarding stops', () => {
  assert.equal(assignmentError(instance, bus, {}, route, [booking]), null);
  assert.match(assignmentError(instance, { ...bus, totalCapacity: 0 }, {}, route, [booking]), /capacity/);
  assert.match(assignmentError(instance, { ...bus, seatLayout: [{ seatNumber: 'B1' }] }, {}, route, [booking]), /every booked seat/);
  assert.match(assignmentError(instance, bus, {}, { ...route, destination: { name: 'Other' } }, [booking]), /boarding and drop/);
  assert.equal(assignmentError(instance, { ...bus, totalCapacity: 0 }, {}, route,
    [{ ...booking, cancelledDirections: ['OUTBOUND'] }]), null);
});

test('default return bus changes validate the return instance and protect booked seats before saving', async (t) => {
  const before = { _id: 'return-master', routeId: 'route', busId: 'old-bus', driverId: 'driver', departureDate: instance.plannedDepartureTime };
  t.mock.method(JourneyInstance, 'find', () => query([{ ...instance, scheduleId: before._id }]));
  t.mock.method(Booking, 'find', () => query([{ ...booking, returnScheduleId: before._id, returnJourneyInstanceId: 'day' }]));
  t.mock.method(Bus, 'find', () => query([{ ...bus, _id: 'small-bus', seatLayout: [{ seatNumber: 'B1' }] }]));
  t.mock.method(Driver, 'find', () => query([{ _id: 'driver' }]));
  t.mock.method(Route, 'find', () => query([route]));
  const error = await validateScheduleAssignmentChange(before, { ...before, busId: 'small-bus' });
  assert.match(error, /every booked seat/);
});

test('explicit daily assignments and custom clocks survive master and routine generation', () => {
  const existing = { ...instance, assignmentOverrides: ['busId', 'driverId'], hasCustomScheduleTime: true };
  for (const previousSchedule of [null, instance]) {
    const patch = buildRecurringInstancePatch({ existing, previousSchedule,
      schedule: { ...instance, driverId: 'new-driver', busId: 'new-bus' },
      serviceDateKey: '2026-11-02', dateOnly: new Date('2026-11-01T18:30:00Z'),
      plannedDepartureTime: new Date('2026-11-02T06:00:00Z'), plannedArrivalTime: new Date('2026-11-02T07:00:00Z') });
    for (const key of ['driverId', 'busId', 'plannedDepartureTime', 'plannedArrivalTime']) assert.equal(patch[key], undefined);
  }
});

test('one-off backfill and inactive templates preserve dated assignments and existing paid ticket ID', async (t) => {
  const schedule = { _id: 'master', isRecurring: false, status: 'ACTIVE', routeId: 'route', busId: 'old-bus',
    driverId: 'driver', departureDate: instance.plannedDepartureTime, arrivalDate: instance.plannedArrivalTime };
  const daily = { ...instance, busId: 'daily-bus', driverId: 'daily-driver' };
  t.mock.method(JourneyInstance, 'findOne', () => query(daily));
  t.mock.method(JourneyInstance, 'updateOne', async () => assert.fail('routine GET must not overwrite daily assignment'));
  t.mock.method(JourneyInstance, 'deleteMany', async () => assert.fail('must preserve dated ticket references'));
  assert.equal((await ensureOneOffJourneyInstanceForSchedule(schedule)).reason, 'PRESERVED');
  assert.equal((await ensureOneOffJourneyInstanceForSchedule({ ...schedule, status: 'CANCELLED' })).reason, 'MASTER_INACTIVE_SKIPPED');
  assert.equal(daily._id, 'day');
});

test('active monthly passes prevent recurring weekday removal before master persistence', async (t) => {
  const before = { _id: 'master', isRecurring: true, status: 'ACTIVE', recurringDays: ['Mon', 'Tue'],
    routeId: 'route', driverId: 'driver', busId: 'bus' };
  t.mock.method(Schedule, 'findById', () => query(before));
  t.mock.method(Booking, 'exists', async () => ({ _id: 'active-monthly' }));
  t.mock.method(Schedule, 'findByIdAndUpdate', () => assert.fail('must validate before persistence'));
  const controllerPath = require.resolve('../controllers/adminController');
  delete require.cache[controllerPath];
  t.after(() => delete require.cache[controllerPath]);
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await require(controllerPath).updateSchedule({ params: { id: 'master' }, body: { recurringDays: ['Mon'] } }, res);
  assert.equal(res.code, 409, JSON.stringify(res.body));
  assert.match(res.body.message, /active monthly passes/);
});
