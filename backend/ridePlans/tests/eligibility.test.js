const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Route = require('../../models/Route');
const Schedule = require('../../models/Schedule');
const { requirePermission } = require('../rbac');
const { departureShift, routeDefaults, serviceDefaults } = require('../services/eligibilityDefaults');
const { setRouteEligibility, setServiceEligibility } = require('../services/eligibility');
const routeId = '000000000000000000000001';
const scheduleId = '000000000000000000000002';
const date = (clock) => `2026-11-10T${clock}+05:30`;
const req = (enabled, id = scheduleId) => ({ params: { id }, body: { enabled } });
const chain = (record) => ({ select() { return this; }, session() { return this; }, lean: async () => record });
const route = () => ({ _id: routeId, source: { city: ' Gurugram ' }, ridePlanEligible: false });
const schedule = () => ({ _id: scheduleId, routeId, departureDate: date('08:00:00'), ridePlanService: { enabled: false } });

function transaction(t) {
  const events = [];
  const session = { withTransaction: async (work) => {
    try { await work(); events.push('commit'); } catch (error) { events.push('abort'); throw error; }
  }, endSession: async () => events.push('end') };
  t.mock.method(mongoose.connection, 'getClient', () => ({ topology: { description: { type: 'ReplicaSetWithPrimary' } } }));
  t.mock.method(mongoose, 'startSession', async () => session);
  return { session, events };
}

test('default shifts use IST and include only the agreed time windows', () => {
  for (const clock of ['06:00:00', '08:30:00', '12:00:00']) assert.equal(departureShift(date(clock)), 'MORNING');
  for (const clock of ['16:00:00', '18:30:00', '23:00:00']) assert.equal(departureShift(date(clock)), 'EVENING');
  for (const clock of ['00:00:00', '05:59:59', '12:00:01', '15:59:59', '23:00:01']) assert.equal(departureShift(date(clock)), null);
  assert.equal(departureShift('2026-11-10T00:30:00Z'), 'MORNING');
  assert.equal(departureShift('2026-11-10T17:30:00Z'), 'EVENING');
  for (const value of [null, '', 'bad-date']) assert.equal(departureShift(value), null);
});

test('missing fields get defaults without inventing tax verification or mutating input', () => {
  const current = route();
  const result = routeDefaults(current);
  assert.equal(result.ridePlanCityId, 'gurugram');
  assert.equal(result.ridePlanCategory, 'COMMUTE');
  assert.deepEqual(result.ridePlanFareTax, { rateBps: 1800, inclusive: true, configured: false });
  assert.equal(current.ridePlanEligible, false);
  assert.equal(current.ridePlanFareTax, undefined);
  const service = serviceDefaults(schedule(), result);
  assert.deepEqual(service, { enabled: true, cityId: 'gurugram', serviceCategory: 'COMMUTE', timezone: 'Asia/Kolkata', shiftKey: 'MORNING' });
  assert.throws(() => routeDefaults({}), { code: 'CITY_REQUIRED' });
});

test('manual values including zero tax and shift overrides are preserved', () => {
  const current = { ...route(), ridePlanCityId: 'NCR', ridePlanCategory: 'PREMIUM',
    ridePlanFareTax: { rateBps: 0, inclusive: false, configured: true, code: 'verified-code' } };
  const result = routeDefaults(current);
  assert.equal(result.ridePlanCityId, 'NCR');
  assert.equal(result.ridePlanCategory, 'PREMIUM');
  assert.deepEqual(result.ridePlanFareTax, current.ridePlanFareTax);
  const saved = { cityId: 'noida', serviceCategory: 'BUS', shiftKey: 'EVENING', timezone: 'Asia/Kolkata', enabled: false };
  const service = serviceDefaults({ ...schedule(), departureDate: date('13:00:00'), ridePlanService: saved }, result);
  assert.deepEqual(service, { ...saved, enabled: true });
  assert.throws(() => serviceDefaults({ ...schedule(), departureDate: date('13:00:00') }, result), { code: 'SHIFT_REQUIRED' });
  assert.throws(() => serviceDefaults({ ...schedule(), ridePlanService: { timezone: 'UTC' } }, result), { code: 'INVALID_TIMEZONE' });
  assert.equal(routeDefaults({ ...current, ridePlanFareTax: { rateBps: 1800, configured: true, code: '' } }).ridePlanFareTax.configured, false);
});

test('strict boolean and ID validation happens before any database work', async (t) => {
  t.mock.method(mongoose, 'startSession', () => assert.fail('Unexpected transaction'));
  for (const enabled of ['true', 1, null, undefined]) {
    await assert.rejects(setRouteEligibility(req(enabled, routeId)), { code: 'INVALID_ENABLED' });
    await assert.rejects(setServiceEligibility(req(enabled)), { code: 'INVALID_ENABLED' });
  }
  await assert.rejects(setServiceEligibility(req(true, 'invalid')), { code: 'INVALID_ID' });
});

test('trip On enables only its own service and route in the same transaction', async (t) => {
  const tx = transaction(t), writes = [];
  t.mock.method(Schedule, 'findById', () => chain(schedule()));
  t.mock.method(Route, 'findById', () => chain(route()));
  t.mock.method(Route, 'updateOne', async (...args) => writes.push(['route', ...args]));
  t.mock.method(Schedule, 'updateOne', async (...args) => writes.push(['schedule', ...args]));
  const result = await setServiceEligibility(req(true));
  assert.equal(result.route.ridePlanEligible, true);
  assert.equal(result.schedules.length, 1);
  assert.equal(result.schedules[0].ridePlanService.shiftKey, 'MORNING');
  assert.equal(result.warnings.length, 1);
  assert.equal(writes.length, 2);
  for (const write of writes) assert.equal(write[3].session, tx.session);
  assert.deepEqual(tx.events, ['commit', 'end']);
});

test('trip Off preserves editable configuration and does not modify its route or sibling', async (t) => {
  transaction(t);
  const current = { ...schedule(), ridePlanService: { enabled: true, cityId: 'ncr', shiftKey: 'EVENING' } };
  t.mock.method(Schedule, 'findById', () => chain(current));
  t.mock.method(Route, 'findById', () => assert.fail('Off must not require a route'));
  let update;
  t.mock.method(Schedule, 'updateOne', async (filter, values) => { update = values; });
  const result = await setServiceEligibility(req(false));
  assert.equal(result.route, null);
  assert.deepEqual(update.$set.ridePlanService, { ...current.ridePlanService, enabled: false });
});

test('route On connects upcoming/recurring enabled services with separate morning and evening shifts', async (t) => {
  const tx = transaction(t);
  const returnId = '000000000000000000000003';
  let filter, operations;
  t.mock.method(Route, 'findById', () => chain(route()));
  t.mock.method(Schedule, 'find', (query) => { filter = query; return chain([schedule(), { ...schedule(), _id: returnId, departureDate: date('18:00:00') }]); });
  t.mock.method(Route, 'updateOne', async () => ({}));
  t.mock.method(Schedule, 'bulkWrite', async (ops, opts) => { operations = ops; assert.equal(opts.session, tx.session); });
  const result = await setRouteEligibility(req(true, routeId));
  assert.equal(filter.routeId, routeId);
  assert.deepEqual(filter.isEnabled, { $ne: false });
  assert.deepEqual(filter.status, { $ne: 'CANCELLED' });
  assert.equal(filter.$or[0].isRecurring, true);
  assert.ok(filter.$or[1].departureDate.$gte instanceof Date);
  assert.deepEqual(result.schedules.map((item) => item.ridePlanService.shiftKey), ['MORNING', 'EVENING']);
  assert.equal(operations.length, 2);
  assert.deepEqual(tx.events, ['commit', 'end']);
});

test('invalid trip aborts route activation before writes and closes session', async (t) => {
  const tx = transaction(t);
  t.mock.method(Route, 'findById', () => chain(route()));
  t.mock.method(Schedule, 'find', () => chain([schedule(), { ...schedule(), departureDate: date('14:00:00') }]));
  t.mock.method(Route, 'updateOne', () => assert.fail('Invalid configuration must not be written'));
  t.mock.method(Schedule, 'bulkWrite', () => assert.fail('No partial service updates'));
  await assert.rejects(setRouteEligibility(req(true, routeId)), { code: 'SHIFT_REQUIRED' });
  assert.deepEqual(tx.events, ['abort', 'end']);
});

test('write failure propagates to transaction abort instead of reporting successful eligibility', async (t) => {
  const tx = transaction(t);
  t.mock.method(Schedule, 'findById', () => chain(schedule()));
  t.mock.method(Route, 'findById', () => chain(route()));
  t.mock.method(Route, 'updateOne', async () => ({}));
  t.mock.method(Schedule, 'updateOne', async () => { throw new Error('write failed'); });
  await assert.rejects(setServiceEligibility(req(true)), /write failed/);
  assert.deepEqual(tx.events, ['abort', 'end']);
});

test('route Off only pauses eligibility and leaves manual defaults and schedules alone', async (t) => {
  transaction(t);
  t.mock.method(Route, 'findById', () => chain(route()));
  t.mock.method(Schedule, 'find', () => assert.fail('No service edits for route Off'));
  let update;
  t.mock.method(Route, 'updateOne', async (filter, values) => { update = values; });
  const result = await setRouteEligibility(req(false, routeId));
  assert.deepEqual(update, { $set: { ridePlanEligible: false } });
  assert.deepEqual(result.schedules, []);
});

test('eligibility mutation requires catalogue edit permission', () => {
  const guard = requirePermission('ride_catalogue_edit');
  let status, payload, next = false;
  const res = { status(value) { status = value; return this; }, json(value) { payload = value; } };
  guard({ user: { ridePlanPermissions: ['ride_catalogue_read'] } }, res, () => { next = true; });
  assert.equal(status, 403); assert.equal(payload.code, 'PERMISSION_DENIED'); assert.equal(next, false);
  guard({ user: { ridePlanPermissions: ['ride_catalogue_edit'] } }, res, () => { next = true; });
  assert.equal(next, true);
});

test('list updates merge return legs and shared route flags without losing bus/driver fields', async () => {
  const { mergeScheduleEligibility, mergeRouteEligibility } = await import('../../../frontend/src/pages/admin/ridePlans/eligibilityState.js');
  const otherId = '000000000000000000000003';
  const rows = [{ _id: scheduleId, routeId: { _id: routeId, routeName: 'Office', ridePlanEligible: false }, busId: { busNumber: 'ABC' },
    pairedScheduleId: { _id: otherId, routeId: { _id: routeId }, driverId: { name: 'Driver' } } }];
  const change = { route: { _id: routeId, ridePlanEligible: true }, schedules: [{ _id: otherId, ridePlanService: { enabled: true, shiftKey: 'EVENING' } }] };
  const updated = mergeScheduleEligibility(rows, change);
  assert.equal(updated[0].routeId.ridePlanEligible, true);
  assert.equal(updated[0].routeId.routeName, 'Office');
  assert.equal(updated[0].busId.busNumber, 'ABC');
  assert.equal(updated[0].pairedScheduleId.driverId.name, 'Driver');
  assert.equal(updated[0].pairedScheduleId.ridePlanService.shiftKey, 'EVENING');
  assert.equal(rows[0].routeId.ridePlanEligible, false);
  assert.equal(mergeRouteEligibility([rows[0].routeId], change)[0].routeName, 'Office');
});
