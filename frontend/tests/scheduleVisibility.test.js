import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModule, hookRuntime } from './helpers/moduleRuntime.js';
const presentation = loadModule('schedulePresentation.js');
const timing = loadModule('scheduleTiming.js');
const legs = loadModule('scheduleLegs.js');

async function fixture() {
  const hooks = hookRuntime();
  const writes = [], errors = [], successes = [];
  const records = [{ _id: 'trip', isEnabled: true, status: 'ACTIVE', dutyStatus: 'ACCEPTED', departureDate: new Date().toISOString() },
    { _id: 'other', status: 'ACTIVE', departureDate: new Date().toISOString() }];
  const api = Object.fromEntries(['getAllRoutes', 'getAllBuses', 'getAllDrivers'].map((key) => [key, async () => ({ success: true, data: [] })]));
  api.getAllSchedules = async () => ({ success: true, data: records });
  const f = { writes, errors, successes, reply: async (id, isEnabled) => ({ success: true, message: 'Updated', data: { isEnabled, affectedScheduleIds: [id] } }) };
  api.updateScheduleVisibility = async (...args) => { writes.push(args); return f.reply(...args); };
  const { useSchedules } = loadModule('useSchedules.js', {
    react: hooks.react, '@/lib/api': { adminApi: api }, 'react-hot-toast': { toast: { error: (message) => errors.push(message), success: (message) => successes.push(message) } },
    '@/lib/socket': {}, './scheduleTiming': timing, './schedulePresentation': presentation, './scheduleLegs': legs,
    '../ridePlans/eligibilityState': loadModule('../ridePlans/eligibilityState.js'),
  });
  f.render = () => hooks.render(useSchedules);
  await f.render().fetchAllData();
  return f;
}

test('On/Off waits for server confirmation, blocks duplicate clicks and preserves other schedule fields', async () => {
  const f = await fixture();
  let finish;
  f.reply = () => new Promise((resolve) => { finish = resolve; });
  const request = f.render().handleVisibilityChange('trip', false);
  await f.render().handleVisibilityChange('trip', false);
  assert.equal(f.writes.length, 1);
  assert.equal(f.render().schedules[0].isEnabled, true);
  assert.equal(f.render().visibilityUpdating.trip, true);
  finish({ success: true, message: 'Trip turned Off.', data: { isEnabled: false, affectedScheduleIds: ['trip'] } });
  await request;
  const state = f.render();
  assert.equal(state.schedules[0].isEnabled, false);
  assert.equal(state.schedules[0].status, 'ACTIVE');
  assert.equal(state.schedules[0].dutyStatus, 'ACCEPTED');
  assert.equal(state.schedules[1].isEnabled, undefined);
  assert.equal(state.visibilityUpdating.trip, false);
});

test('a failed visibility update leaves the row unchanged and allows a safe retry', async () => {
  const f = await fixture();
  f.reply = async () => { throw new Error('Connection unavailable'); };
  await f.render().handleVisibilityChange('trip', false);
  assert.equal(f.render().schedules[0].isEnabled, true);
  assert.equal(f.render().visibilityUpdating.trip, false);
  assert.equal(f.errors[0], 'Connection unavailable');
  f.reply = async (id, isEnabled) => ({ success: true, message: 'Updated', data: { isEnabled, affectedScheduleIds: [id] } });
  await f.render().handleVisibilityChange('trip', false);
  assert.equal(f.render().schedules[0].isEnabled, false);
});

test('existing edit, copy, delete and daily actions keep their targets alongside the new switch', async () => {
  const calls = [];
  const jsx = (type, props) => ({ type, props });
  const { ScheduleActions } = loadModule('ScheduleActions.jsx', {
    'react/jsx-runtime': { jsx, jsxs: jsx }, 'lucide-react': { Loader2: 'Loader', Pencil: 'Pencil', Trash2: 'Trash' },
    '@/lib/api': { adminApi: { copySchedule: async (id) => calls.push(['copy', id]) } },
    '@/components/ui/button': { Button: 'Button' }, '@/components/ui/switch': { Switch: 'Switch' },
    '@/components/dashboard/CopyActionButton': { CopyActionButton: 'Copy' },
  });
  const model = { visibilityUpdating: {}, selectedInstanceIdBySchedule: { trip: 'day' }, getScheduleRouteName: () => 'Route',
    handleVisibilityChange: (...args) => calls.push(['visibility', ...args]),
    ...Object.fromEntries(['handleOpenEditSelectedDay', 'handleOpenDailyStatusModal', 'handleEditClick', 'handleDeleteTrip', 'fetchAllData']
      .map((key) => [key, (...args) => calls.push([key, ...args.map((item) => item?._id || item)])])) };
  const schedule = { _id: 'trip', isRecurring: true };
  const flatten = (node) => Array.isArray(node) ? node.flatMap(flatten) : !node || typeof node !== 'object' ? [] : [node, ...flatten(node.props?.children)];
  const nodes = flatten(ScheduleActions({ schedule, model }));
  const toggle = nodes.find((node) => node.type === 'Switch');
  assert.equal(toggle.props.checked, true);
  toggle.props.onCheckedChange(false);
  nodes.filter((node) => node.type === 'Button').forEach((node) => node.props.onClick());
  await nodes.find((node) => node.type === 'Copy').props.onCopy();
  assert.deepEqual(calls.map((call) => call[0]), ['visibility', 'handleOpenEditSelectedDay', 'handleOpenDailyStatusModal', 'handleEditClick', 'handleDeleteTrip', 'copy']);
  assert.deepEqual(calls[0], ['visibility', 'trip', false]);
  assert.ok(calls.slice(1).every((call) => call[1] === 'trip'));
});
