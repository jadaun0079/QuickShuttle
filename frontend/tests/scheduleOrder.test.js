import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModule, hookRuntime } from './helpers/moduleRuntime.js';

const presentation = loadModule('schedulePresentation.js');
const ids = (rows) => Array.from(rows, (row) => row._id);
const record = (_id, createdAt, isEnabled = true) => ({ _id, createdAt, isEnabled,
  status: 'ACTIVE', departureDate: '2026-11-02T11:50:00.000Z', routeId: { routeName: 'Shared route' } });
const fixture = async (records) => {
  const hooks = hookRuntime();
  const api = Object.fromEntries(['getAllRoutes', 'getAllBuses', 'getAllDrivers'].map((name) =>
    [name, async () => ({ success: true, data: [] })]));
  api.getAllSchedules = async () => ({ success: true, data: records });
  api.updateScheduleVisibility = async (id, isEnabled) => ({ success: true, data: { isEnabled, affectedScheduleIds: [id] } });
  const { useSchedules } = loadModule('useSchedules.js', {
    react: hooks.react,
    '@/lib/api': { adminApi: api }, 'react-hot-toast': { toast: { error() {}, success() {} } }, '@/lib/socket': {},
    '../ridePlans/eligibilityState': loadModule('../ridePlans/eligibilityState.js'),
    './scheduleTiming': loadModule('scheduleTiming.js'), './schedulePresentation': presentation, './scheduleLegs': loadModule('scheduleLegs.js'),
  });
  const render = () => hooks.render(useSchedules);
  await render().fetchAllData();
  return render;
};

test('On trips precede newer Off trips and each group uses creation time rather than departure or update time', async () => {
  const records = Object.freeze([
    record('off-new', '2026-11-17T07:00:00Z', false),
    { ...record('on-old', '2026-11-01T07:00:00Z'), updatedAt: '2026-11-17T09:00:00Z', departureDate: '2026-12-01T07:00:00Z' },
    record('off-old', '2026-11-02T07:00:00Z', false),
    record('on-new', '2026-11-16T07:00:00Z'),
    { ...record('legacy-on', '2026-11-15T07:00:00Z'), isEnabled: undefined },
  ]);
  const render = await fixture(records);
  assert.deepEqual(ids(render().filteredSchedules), ['on-new', 'legacy-on', 'on-old', 'off-new', 'off-old']);
  assert.deepEqual(ids(render().schedules), ids(records));
  assert.equal(records[1].updatedAt, '2026-11-17T09:00:00Z');
});

test('confirmed On/Off changes reorder the full filtered list before slicing pages', async () => {
  const records = Array.from({ length: 12 }, (_, index) => record(`trip-${index}`, new Date(Date.UTC(2026, 10, 17, 0, index)).toISOString(), false));
  const render = await fixture(records);
  render().setPageSize(5);
  await render().handleVisibilityChange('trip-0', true);
  assert.deepEqual(ids(render().paginatedSchedules), ['trip-0', 'trip-11', 'trip-10', 'trip-9', 'trip-8']);
  render().setCurrentPage(2);
  assert.deepEqual(ids(render().paginatedSchedules), ['trip-7', 'trip-6', 'trip-5', 'trip-4', 'trip-3']);
  await render().handleVisibilityChange('trip-0', false);
  assert.equal(ids(render().filteredSchedules).at(-1), 'trip-0');
  render().setSearchTerm('no matching route');
  assert.equal(render().filteredSchedules.length, 0);
  render().setSearchTerm('shared route');
  assert.equal(render().filteredSchedules.length, 12);
});

test('legacy records fall back to their MongoDB creation timestamp and unavailable timestamps remain stable', () => {
  const records = [record('unknown-a', undefined), record('650000000000000000000000', 'invalid'),
    record('unknown-b', null), record('660000000000000000000000', undefined)];
  assert.deepEqual(ids(presentation.sortSchedulesForDisplay(records)), ['660000000000000000000000', '650000000000000000000000', 'unknown-a', 'unknown-b']);
  assert.deepEqual(ids(records), ['unknown-a', '650000000000000000000000', 'unknown-b', '660000000000000000000000']);
});
