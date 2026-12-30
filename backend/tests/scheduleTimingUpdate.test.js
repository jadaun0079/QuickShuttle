const test = require('node:test');
const assert = require('node:assert/strict');
const { scheduleTimingPlan, instanceTiming } = require('../utils/scheduleTimingPlan');
const { retimedLeg } = require('../ridePlans/services/retimeReservations');
const { buildRecurringInstancePatch } = require('../utils/generateInstancesForSchedule');
const Schedule = require('../models/Schedule');
const { Types } = require('mongoose');
const before = { _id: 'master', routeId: { _id: 'route' }, busId: 'bus', driverId: 'driver', status: 'ACTIVE',
  isRecurring: true, recurringDays: ['Mon', 'Tue'], isCancellationAllowed: true,
  departureDate: '2030-11-18T17:45:00+05:30', arrivalDate: '2030-11-18T19:45:00+05:30' };
const input = { departureDate: '2030-11-18T17:20:00+05:30', arrivalDate: '2030-11-18T19:20:00+05:30' };

test('unchanged form fields allow a time edit while assignment, weekday and status edits retain dated review', () => {
  const full = { ...input, routeId: 'route', busId: 'bus', driverId: 'driver', status: 'ACTIVE',
    isRecurring: true, recurringDays: ['Tue', 'Mon'], isCancellationAllowed: true, ridePlanService: { enabled: false } };
  assert.equal(scheduleTimingPlan(before, full, null, null, false).length, 1);
  for (const extra of [{ busId: 'other' }, { driverId: 'other' }, { routeId: 'other' }, { recurringDays: ['Mon'] },
    { status: 'CANCELLED' }, { isRecurring: false }, { isCancellationAllowed: false }, { unknown: 'change' }]) {
    assert.equal(scheduleTimingPlan(before, { ...full, ...extra }, null, null, false), null);
  }
  assert.equal(scheduleTimingPlan(before, input, null, null, true), null);
  assert.equal(scheduleTimingPlan(before, { departureDate: '2030-11-19T17:20:00+05:30', arrivalDate: '2030-11-19T19:20:00+05:30' }, null, null, false), null);
  assert.throws(() => scheduleTimingPlan(before, { ...input, arrivalDate: input.departureDate }, null, null, false), { code: 'INVALID_TIMING' });
});

test('every dated occurrence keeps its IST service date and overnight duration', () => {
  const instance = { plannedDepartureTime: '2030-12-25T17:45:00+05:30' };
  const next = instanceTiming(instance, { ...before, ...input });
  assert.equal(next.plannedDepartureTime.toISOString(), '2030-12-25T11:50:00.000Z');
  assert.equal(next.plannedArrivalTime.toISOString(), '2030-12-25T13:50:00.000Z');
  const overnight = instanceTiming(instance, { ...before, departureDate: '2030-11-18T23:20:00+05:30', arrivalDate: '2030-11-19T01:20:00+05:30' });
  assert.equal(overnight.plannedArrivalTime.toISOString(), '2030-12-25T19:50:00.000Z');
});

test('GET-populated service defaults do not turn legacy timing-only edits into configuration changes', () => {
  const oid = () => new Types.ObjectId();
  for (const ridePlanService of [undefined, { enabled: true, shiftKey: 'EVENING', serviceCategory: 'COMMUTE' }]) {
    const raw = { ...before, _id: oid(), routeId: oid(), busId: oid(), driverId: oid(), ...(ridePlanService ? { ridePlanService } : {}) };
    const displayed = Schedule.hydrate(raw).toObject();
    const payload = { ...input, ridePlanService: displayed.ridePlanService };
    assert.equal(scheduleTimingPlan(raw, payload, null, null, false).length, 1);
    for (const change of [{ enabled: !displayed.ridePlanService.enabled }, { timezone: 'UTC' }, { shiftKey: 'MORNING' }, { cityId: 'different-city' }])
      assert.equal(scheduleTimingPlan(raw, { ...payload, ridePlanService: { ...payload.ridePlanService, ...change } }, null, null, false), null);
    const paired = { ...raw, _id: oid(), departureDate: '2030-11-18T20:00:00+05:30', arrivalDate: '2030-11-18T22:00:00+05:30' };
    assert.equal(scheduleTimingPlan(raw, input, paired, { ridePlanService: displayed.ridePlanService }, true).length, 1);
  }
});

test('retiming keeps the original stop offsets, seat, amount and identity on the same journey', () => {
  const previous = { plannedDepartureTime: before.departureDate, plannedArrivalTime: before.arrivalDate };
  const next = { plannedDepartureTime: new Date(input.departureDate), plannedArrivalTime: new Date(input.arrivalDate), assignmentVersion: 2 };
  const leg = { pickupAt: '2030-11-18T18:00:00+05:30', dropAt: before.arrivalDate,
    farePaise: 11000, seatId: 'L1', journeyInstanceId: 'dated', pickupStopKey: 'a', dropStopKey: 'b' };
  const moved = retimedLeg(leg, previous, next);
  assert.equal(moved.pickupAt.toISOString(), '2030-11-18T12:05:00.000Z');
  assert.equal(moved.dropAt.toISOString(), '2030-11-18T13:50:00.000Z');
  for (const field of ['farePaise', 'seatId', 'journeyInstanceId', 'pickupStopKey', 'dropStopKey']) assert.equal(moved[field], leg[field]);
  assert.equal(moved.assignmentVersion, 2);
});

test('stale generators, past journeys and daily overrides cannot undo a committed series timing', () => {
  const row = { _id: 'day', plannedDepartureTime: new Date('2030-11-18T11:50:00Z'), plannedArrivalTime: new Date('2030-11-18T13:50:00Z'),
    status: 'SCHEDULED', dutyStatus: 'PENDING', scheduleTimingVersion: 2, serviceDateKey: '2030-11-18' };
  const config = { schedule: { ...before, timingVersion: 1 }, serviceDateKey: '2030-11-18', dateOnly: new Date('2030-11-17T18:30:00Z'),
    plannedDepartureTime: new Date('2030-11-18T12:15:00Z'), plannedArrivalTime: new Date('2030-11-18T14:15:00Z') };
  assert.equal(buildRecurringInstancePatch({ ...config, existing: row }).plannedDepartureTime, undefined);
  assert.equal(buildRecurringInstancePatch({ ...config, existing: { ...row, hasCustomScheduleTime: true, scheduleTimingVersion: 0 } }).plannedDepartureTime, undefined);
  assert.equal(buildRecurringInstancePatch({ ...config, existing: { ...row, status: 'ONGOING', scheduleTimingVersion: 0 } }).plannedDepartureTime, undefined);
  assert.equal(buildRecurringInstancePatch({ ...config, existing: { ...row, plannedDepartureTime: new Date('2020-01-01'), scheduleTimingVersion: 0 } }).plannedDepartureTime, undefined);
});
