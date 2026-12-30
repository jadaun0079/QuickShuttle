const test = require('node:test');
const assert = require('node:assert/strict');
const {
  presentPassengerRoute,
  resolvePassengerDisplayBaseFare,
} = require('../utils/presentPassengerRoute');

test('passenger display baseFare uses Start→End One Side when commute is enabled', () => {
  const route = {
    commutePlansEnabled: true,
    fareFromStart: false,
    baseFare: 9999,
    source: { stopKey: 'p1', name: 'Point 1' },
    destination: { stopKey: 'p3', name: 'Point 3' },
    stops: [
      { stopKey: 'p1', stopName: 'Point 1', price_from_prev: 0 },
      { stopKey: 'p2', stopName: 'Point 2', price_from_prev: 500 },
      { stopKey: 'p3', stopName: 'Point 3', price_from_prev: 500 },
    ],
    commuteFaresByPair: [
      { fromStopKey: 'p1', toStopKey: 'p2', oneWay: 80 },
      { fromStopKey: 'p2', toStopKey: 'p3', oneWay: 90 },
      { fromStopKey: 'p1', toStopKey: 'p3', oneWay: 2090 },
    ],
  };

  assert.equal(resolvePassengerDisplayBaseFare(route), 2090);
  const presented = presentPassengerRoute(route);
  assert.equal(presented.baseFare, 2090);
  assert.equal(presented.fareFromStart, true);
  assert.equal(presented.stops[1].price_from_prev, 0);
  assert.equal(presented.stops[2].price_from_start, 2090);
});

test('non-commute passenger display baseFare uses full-chain stop fares', () => {
  const route = {
    commutePlansEnabled: false,
    baseFare: 1,
    stops: [
      { stopKey: 'a', price_from_prev: 0, price_from_start: 0 },
      { stopKey: 'b', price_from_prev: 100, price_from_start: 100 },
      { stopKey: 'c', price_from_prev: 50, price_from_start: 150 },
    ],
  };
  assert.equal(resolvePassengerDisplayBaseFare(route), 150);
  assert.equal(presentPassengerRoute(route).baseFare, 150);
});
