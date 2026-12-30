const test = require('node:test');
const assert = require('node:assert/strict');
const Route = require('../models/Route');
const { createRouteCopy } = require('../utils/adminCopy');

const source = {
  _id: 'original', routeName: 'Delhi to Lucknow',
  source: { stopKey: 'a', name: 'Delhi' }, destination: { stopKey: 'c', name: 'Lucknow' },
  stops: [{ stopKey: 'a', price_from_start: 0 }, { stopKey: 'b', price_from_start: 120 },
    { stopKey: 'c', price_from_start: 190, time_from_prev_mins: 60 }],
  commuteFaresByPair: [{ fromStopKey: 'a', toStopKey: 'c', oneWay: 190, returnTrip: 350, monthly: 7000 }],
  baseFare: 190, fareFromStart: true, commutePlansEnabled: true, totalTime: 120,
  polylineData: 'stored-polyline', isActive: false,
  reverseRouteId: 'original-reverse', generatedFromRouteId: 'original-parent',
  isSystemGeneratedReverse: false, createdAt: new Date(), updatedAt: new Date(), __v: 4,
};

const setupRoutes = (t, initial = [source]) => {
  const rows = structuredClone(initial);
  t.mock.method(Route, 'find', (filter) => ({ select() { return this; }, lean: async () =>
    structuredClone(rows.filter((row) => filter.$or.some((clause) =>
      clause.routeName ? clause.routeName.test(row.routeName) : row.copyBaseName === clause.copyBaseName))),
  }));
  t.mock.method(Route, 'create', async (payload) => {
    if (rows.some((row) => row.copyBaseName === payload.copyBaseName && row.copySequence === payload.copySequence)) {
      throw Object.assign(new Error('Duplicate copy'), { code: 11000, keyPattern: { copyBaseName: 1, copySequence: 1 } });
    }
    const copy = structuredClone({ ...payload, _id: `copy-${rows.length}` });
    rows.push(copy);
    return copy;
  });
  return rows;
};

test('copying originals and copies increments the same route-name family', async (t) => {
  setupRoutes(t);
  const second = await createRouteCopy(source);
  const third = await createRouteCopy(second);
  const fourth = await createRouteCopy(source);
  assert.deepEqual([second.routeName, third.routeName, fourth.routeName], [
    'Delhi to Lucknow 2', 'Delhi to Lucknow 3', 'Delhi to Lucknow 4',
  ]);
});

test('route copy retains every configurable field, stop key and fare without old IDs or reverse links', async (t) => {
  const rows = setupRoutes(t);
  const snapshot = structuredClone(source);
  const copy = await createRouteCopy(source);
  for (const key of ['source', 'destination', 'stops', 'baseFare', 'fareFromStart',
    'commuteFaresByPair', 'commutePlansEnabled', 'totalTime', 'polylineData', 'isActive']) {
    assert.deepEqual(copy[key], source[key]);
  }
  for (const key of ['reverseRouteId', 'generatedFromRouteId', 'isSystemGeneratedReverse', 'createdAt', 'updatedAt', '__v']) {
    assert.equal(copy[key], undefined);
  }
  assert.notEqual(copy._id, source._id);
  copy.stops[1].price_from_start = 500;
  assert.deepEqual(source, snapshot);
  assert.deepEqual(rows[0], snapshot);
});

test('natural numbers in route names stay intact and regex characters are treated literally', async (t) => {
  const route = { ...source, routeName: 'Delhi (A+) to Sector 135' };
  setupRoutes(t, [route, { routeName: `${route.routeName} 8` }, { routeName: 'Delhi A to Sector 135 99' }]);
  const copy = await createRouteCopy(route);
  assert.equal(copy.routeName, 'Delhi (A+) to Sector 135 9');
  assert.equal((await createRouteCopy(copy)).routeName, 'Delhi (A+) to Sector 135 10');
});

test('renaming a copy starts numbering under its new name', async (t) => {
  const renamed = { ...source, routeName: 'New route', copyBaseName: source.routeName, copySequence: 2 };
  setupRoutes(t, [source, renamed]);
  assert.equal((await createRouteCopy(renamed)).routeName, 'New route 2');
  assert.equal((await createRouteCopy(source)).routeName, 'Delhi to Lucknow 3');
});

test('simultaneous copy requests retry numbering collisions without duplicate names', async (t) => {
  setupRoutes(t);
  const copies = await Promise.all([createRouteCopy(source), createRouteCopy(source)]);
  assert.deepEqual(copies.map((copy) => copy.routeName).sort(), ['Delhi to Lucknow 2', 'Delhi to Lucknow 3']);
});

test('copy numbering uses a unique partial database index without restricting legacy route names', () => {
  const index = Route.schema.indexes().find(([keys]) => keys.copyBaseName && keys.copySequence);
  assert.equal(index[1].unique, true);
  assert.deepEqual(index[1].partialFilterExpression, {
    copyBaseName: { $type: 'string' }, copySequence: { $type: 'number' },
  });
});

test('database failures are not retried as name conflicts', async (t) => {
  setupRoutes(t);
  const write = t.mock.method(Route, 'create', async () => { throw new Error('Database unavailable'); });
  await assert.rejects(createRouteCopy(source), /Database unavailable/);
  assert.equal(write.mock.callCount(), 1);
});
