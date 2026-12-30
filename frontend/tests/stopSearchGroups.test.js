import test from 'node:test';
import assert from 'node:assert/strict';
import { routeStopSearchGroups } from '../src/pages/admin/routes/stopSearchGroups.js';
import { routeToEditorStops } from '../src/pages/admin/routes/routeUtils.js';

const point = (stopKey, label, extra = {}) => ({ stopKey, stopName: label, displayStopName: label, city: 'Gurugram', lat: 28.48, lng: 77.07, ...extra });
test('admin catalogue reuses legacy shared keys, supports explicit mappings and distinguishes unrelated same names', () => {
  const groups = routeStopSearchGroups([
    { routeName: 'Outbound', source: point('a', 'Sector 17'), stops: [point('a', 'Sector 17')], destination: point('b', 'Office') },
    { routeName: 'Return', source: point('b', 'Office'), stops: [point('return-a', 'Sector 17 opposite', { stopGroupId: 'a' })] },
    { routeName: 'Other city', source: point('separate', 'Sector 17', { city: 'Noida' }) },
  ]);
  assert.equal(groups.length, 3); assert.equal(groups.filter((group) => group.id === 'a').length, 1);
  assert.ok(groups.some((group) => group.id === 'separate' && group.city === 'Noida'));
});
test('editing both full-chain and legacy routes preserves independent physical keys and linked search IDs', () => {
  const a = point('physical-a', 'Home', { stopGroupId: 'shared-home' }), b = point('physical-b', 'Office', { stopGroupId: 'shared-office' });
  for (const route of [{ source: a, destination: b, stops: [a, b] }, { source: a, destination: b, stops: [] }]) {
    const rows = routeToEditorStops(route);
    assert.equal(rows[0].stopKey, 'physical-a'); assert.equal(rows[0].stopGroupId, 'shared-home'); assert.equal(rows[0].lat, 28.48);
    assert.equal(rows.at(-1).stopKey, 'physical-b'); assert.equal(rows.at(-1).stopGroupId, 'shared-office');
  }
});
