const test = require('node:test');
const assert = require('node:assert/strict');
const { getFullRouteFare, withRouteCumulativeFares } = require('../utils/routeFare');

test('previous-stop mode adds each route leg', () => {
  const stops = [
    { price_from_prev: 0 },
    { price_from_prev: 20 },
    { price_from_prev: 20 },
  ];

  const points = withRouteCumulativeFares(stops, false);

  assert.deepEqual(points.map((point) => point.cumulative_price), [0, 20, 40]);
  assert.equal(getFullRouteFare(stops, false), 40);
});

test('route-start mode uses each stop cumulative fare without summing', () => {
  const stops = [
    { price_from_start: 0 },
    { price_from_start: 20 },
    { price_from_start: 20 },
  ];

  const points = withRouteCumulativeFares(stops, true);

  assert.deepEqual(points.map((point) => point.cumulative_price), [0, 20, 20]);
  assert.equal(points[2].cumulative_price - points[0].cumulative_price, 20);
  assert.equal(getFullRouteFare(stops, true), 20);
});
