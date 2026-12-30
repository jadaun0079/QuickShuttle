const test = require('node:test');
const assert = require('node:assert/strict');
const Route = require('../../models/Route');
const Schedule = require('../../models/Schedule');
const Passenger = require('../../models/Passenger');
const M = require('../models');
const { lookups, escape, options, routeItem } = require('../services/adminLookups');
const { adminPage } = require('../services/read');
const admin = { adminRole: 'superadmin' };
const a = '000000000000000000000001', b = '000000000000000000000002';
const req = (query, user = admin) => ({ query, user });
const chain = (rows, capture = {}) => ({
  select(value) { capture.select = value; return this; }, sort(value) { capture.sort = value; return this; },
  skip(value) { capture.skip = value; return this; }, limit(value) { capture.limit = value; return this; },
  lean: async () => rows,
});

test('lookup access is checked before querying passenger or catalogue data', async (t) => {
  t.mock.method(Passenger, 'find', () => assert.fail('Unauthorized passenger lookup reached database'));
  t.mock.method(Route, 'find', () => assert.fail('Unauthorized route lookup reached database'));
  await assert.rejects(lookups(req({ type: 'passengers' }, { ridePlanPermissions: ['ride_catalogue_read'] })), { code: 'PERMISSION_DENIED', status: 403 });
  await assert.rejects(lookups(req({ type: 'routes' }, { ridePlanPermissions: ['ride_operations'] })), { code: 'PERMISSION_DENIED', status: 403 });
  await assert.rejects(lookups(req({ type: 'unknown' })), { code: 'INVALID_LOOKUP', status: 400 });
});

test('lookup limits are bounded and literal search syntax cannot become a regex expression', () => {
  assert.deepEqual(options({ page: 5000, limit: 1000, q: 'a.*[b]' }), { page: 1000, limit: 50, ids: [], q: 'a\\.\\*\\[b\\]' });
  assert.equal(escape('  [  '), '\\[');
  assert.equal(options({ ids: 'a,a,b', limit: -2, page: -1 }).limit, 1);
  assert.deepEqual(options({ ids: 'a,a,b' }).ids, ['a', 'b']);
});

test('route lookup hydrates saved selections separately from paged search', async (t) => {
  const calls = [], first = { _id: a, routeName: 'New route', source: { stopKey: 'A', name: 'Home' }, destination: { stopKey: 'B', name: 'Office' }, stops: [] };
  const saved = { ...first, _id: b, routeName: 'Saved inactive route', isActive: false, ridePlanEligible: false };
  t.mock.method(Route, 'find', (filter) => {
    const capture = { filter }; calls.push(capture);
    return chain(filter._id ? [saved] : [first, { ...first, _id: b }], capture);
  });
  const result = await lookups(req({ type: 'routes', q: 'New.*', ids: b, page: 2, limit: 1 }));
  assert.equal(result.items.length, 1); assert.equal(result.hasMore, true); assert.equal(result.page, 2);
  assert.equal(result.items[0].value, a); assert.equal(result.selected[0].value, b); assert.equal(result.selected[0].active, false);
  assert.deepEqual(result.items[0].stops.map((point) => point.value), ['A', 'B']);
  assert.equal(calls[0].filter.$or[0].routeName.$regex, 'New\\.\\*');
  assert.equal(calls[0].skip, 1); assert.equal(calls[0].limit, 2);
  assert.deepEqual(calls[1].filter, { _id: { $in: [b] } });
  assert.equal(calls[1].limit, 100);
});

test('canonical route stop selection does not duplicate included endpoints', () => {
  const source = { stopKey: 'A', displayStopName: 'Home' }, destination = { stopKey: 'C', displayStopName: 'Office' };
  const result = routeItem({ _id: a, source, destination, stops: [source, { stopKey: 'B', displayStopName: 'Metro' }, destination] });
  assert.deepEqual(result.stops.map(({ value, index }) => [value, index]), [['A', 0], ['B', 1], ['C', 2]]);
});

test('published policy search retains a saved draft selection for visible correction', async (t) => {
  const calls = [];
  t.mock.method(M.Policy, 'find', (filter) => {
    calls.push(filter);
    return chain([{ _id: filter._id ? b : a, title: 'Plan terms', type: 'ride-pack', locale: 'en', version: 'v1', status: filter._id ? 'DRAFT' : 'PUBLISHED' }]);
  });
  const result = await lookups(req({ type: 'policies', ids: b, q: 'terms' }));
  assert.equal(calls[0].status, 'PUBLISHED');
  assert.equal(result.items[0].status, 'PUBLISHED');
  assert.equal(result.selected[0].status, 'DRAFT');
  assert.match(result.items[0].label, /English · v1/);
});

test('calendar lookups use published latest code identities and hydrate separate saved codes', async (t) => {
  const pipelines = [];
  t.mock.method(M.Calendar, 'aggregate', async (pipeline) => {
    pipelines.push(pipeline);
    return [{ _id: a, code: 'GURUGRAM', version: 3, status: 'PUBLISHED', timezone: 'Asia/Kolkata' }];
  });
  const result = await lookups(req({ type: 'calendars', ids: 'GURUGRAM', q: 'GURU' }));
  assert.equal(result.items[0].value, 'GURUGRAM');
  assert.equal(result.selected[0].version, 3);
  assert.equal(pipelines[0][0].$match.status, 'PUBLISHED');
  assert.deepEqual(pipelines[1][0].$match, { code: { $in: ['GURUGRAM'] } });
});

test('city and category options union schedule-only overrides before search, grouping and pagination', async (t) => {
  const calls = [];
  t.mock.method(Route, 'aggregate', async (pipeline) => { calls.push(pipeline); return [{ _id: 'schedule-only' }]; });
  for (const [type, routeField, scheduleField] of [['cities', 'ridePlanCityId', 'ridePlanService.cityId'], ['categories', 'ridePlanCategory', 'ridePlanService.serviceCategory']]) {
    calls.length = 0;
    const result = await lookups(req({ type, ids: 'schedule-only', q: '[schedule]', page: 2, limit: 3 }));
    assert.deepEqual(calls[0][0], { $project: { value: { $ifNull: [`$${routeField}`, ''] } } });
    const union = { $unionWith: { coll: Schedule.collection.name, pipeline: [{ $project: { value: { $ifNull: [`$${scheduleField}`, ''] } } }] } };
    assert.deepEqual(calls[0][1], union); assert.deepEqual(calls[1][1], union);
    assert.equal(calls[0][2].$match.value.$regex, '\\[schedule\\]');
    assert.deepEqual(calls[0].slice(-3), [{ $sort: { _id: 1 } }, { $skip: 3 }, { $limit: 4 }]);
    assert.deepEqual(calls[1][2], { $match: { value: { $in: ['schedule-only'] } } });
    assert.equal(result.selected[0].value, 'schedule-only');
  }
});

test('invalid selected record IDs fail without attempting a model query', async (t) => {
  t.mock.method(Route, 'find', () => assert.fail('Invalid saved selection queried'));
  await assert.rejects(lookups(req({ type: 'routes', ids: 'invalid-id' })), { code: 'INVALID_SELECTION' });
});

test('operations pagination enriches passengers in one safe batch and retains exact record filtering', async (t) => {
  const writes = [], people = [];
  t.mock.method(M.Purchase, 'find', (filter) => { const capture = { filter }; writes.push(capture); return chain([{ _id: b, ownerId: a, state: 'FULFILLED' }], capture); });
  t.mock.method(Passenger, 'find', (filter) => { const capture = { filter }; people.push(capture); return chain([{ _id: a, name: 'Passenger', phone: '9999999999' }], capture); });
  const result = await adminPage(M.Purchase, { ownerId: a, status: 'FULFILLED', search: b, limit: 10 });
  assert.deepEqual(writes[0].filter, { ownerId: a, _id: b, state: 'FULFILLED' });
  assert.equal(writes[0].select, '-payment'); assert.equal(writes[0].limit, 11);
  assert.equal(people.length, 1); assert.equal(people[0].select, 'name phone email');
  assert.equal(result.items[0].passenger.name, 'Passenger');
  await assert.rejects(adminPage(M.Purchase, { ownerId: 'bad' }), { code: 'INVALID_SELECTION' });
});

test('product search remains bounded and batches prices and policies instead of per-product queries', async (t) => {
  const filters = [], prices = [], policyCalls = [];
  const products = [a, b].map((_id) => ({ _id, code: `PACK_${_id}`, name: 'Pack [one]', status: 'DRAFT', productFamily: 'RIDE_PACK',
    creditCap: 10, validityDays: 30, scope: { type: 'ALL_ELIGIBLE' }, policyIds: [a], rules: {} }));
  t.mock.method(M.ProductVersion, 'find', (filter) => { const capture = { filter }; filters.push(capture); return chain(products, capture); });
  t.mock.method(M.PriceVersion, 'find', (filter) => { prices.push(filter); return chain(products.map((p) => ({ productVersionId: p._id,
    amountPaise: 10000, tax: { configured: true, inclusive: true, rateBps: 0, code: 'TEST_ONLY' }, scope: { type: 'ALL_ELIGIBLE' } }))); });
  t.mock.method(M.Policy, 'find', (filter) => { policyCalls.push(filter); return chain([{ _id: a, status: 'PUBLISHED', legalConfigured: true }]); });
  const result = await require('../services/admin').productList(req({ q: '[one]', status: 'DRAFT', family: 'RIDE_PACK', cursor: b, limit: 10 }));
  assert.equal(filters[0].limit, 11); assert.deepEqual(filters[0].sort, { _id: -1 });
  assert.equal(filters[0].filter.$and[0].$or[0].name.$regex, '\\[one\\]');
  assert.equal(filters[0].filter._id.$lt, b);
  assert.equal(prices.length, 1); assert.equal(policyCalls.length, 1);
  assert.equal(result.items.length, 2); assert.equal(result.items[0].price.amountPaise, 10000);
  assert.equal(result.items[0].configuredPrices.length, 1); assert.equal(result.items[0].readiness.ready, true);
});
