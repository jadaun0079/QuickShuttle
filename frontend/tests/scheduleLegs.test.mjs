import test from 'node:test';
import assert from 'node:assert/strict';
import { findScheduleLeg, getScheduleLegs, pairedInstanceDateKey, selectDatedInstance } from '../src/pages/admin/schedules/scheduleLegs.js';

const outbound = { _id: 'out', departureDate: '2026-07-02T08:00:00+05:30' };
const returning = { _id: 'ret', departureDate: '2026-07-03T02:00:00+05:30' };
const parent = { ...outbound, pairedScheduleId: returning };

test('return editing resolves the linked schedule ID rather than outbound ID', () => {
  assert.equal(getScheduleLegs(parent).length, 2);
  assert.equal(findScheduleLeg([parent], 'ret').schedule, returning);
  assert.equal(findScheduleLeg([parent], 'ret').parent, parent);
  assert.equal(findScheduleLeg([parent], 'missing').schedule, null);
});

test('exact instance selection distinguishes two Mondays and keeps saved selection', () => {
  const instances = [
    { _id: 'first', plannedDepartureTime: '2026-07-06T08:00:00+05:30', serviceDateKey: '2026-07-06' },
    { _id: 'second', plannedDepartureTime: '2026-07-13T08:00:00+05:30', serviceDateKey: '2026-07-13' },
  ];
  assert.equal(selectDatedInstance(instances, 'second')._id, 'second');
  assert.equal(selectDatedInstance(instances, '', '2026-07-13')._id, 'second');
  assert.equal(selectDatedInstance(instances, '', '2026-07-20'), null);
});

test('overnight return and a moved outbound retain their original linked occurrence', () => {
  assert.equal(pairedInstanceDateKey(outbound, returning, { serviceDateKey: '2026-07-09' }), '2026-07-10');
  assert.equal(pairedInstanceDateKey(outbound, returning, { recurrenceDateKey: '2026-07-09', serviceDateKey: '2026-07-10' }), '2026-07-10');
  assert.equal(pairedInstanceDateKey(returning, outbound, { serviceDateKey: '2026-07-10' }), '2026-07-09');
  assert.equal(pairedInstanceDateKey(null, returning, null), '');
});
