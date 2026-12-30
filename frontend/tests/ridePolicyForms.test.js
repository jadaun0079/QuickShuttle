import test from 'node:test';
import assert from 'node:assert/strict';
import { policyDraft, policyPayload, calendarDraft, calendarPayload } from '../src/pages/admin/ridePlans/policyFormAdapters.js';
import * as policyAdapters from '../src/pages/admin/ridePlans/policyFormAdapters.js';
import { loadModule, hookRuntime } from './helpers/moduleRuntime.js';

const reason = 'Reviewed approved operating terms';
const policy = { _id: 'policy-1', type: 'cancellation', version: 'v1', locale: 'en', title: 'Cancellation terms', body: 'Approved complete terms.',
  rules: { feePaise: 5900, cutoffMinutes: 30, customDisclosure: { retained: true } }, legalConfigured: true, status: 'DRAFT', effectiveAt: '2026-11-03T12:34:56.789Z' };
const calendar = { _id: 'calendar-1', code: 'CITY_COMMUTE', version: 1, timezone: 'Asia/Kolkata', status: 'DRAFT',
  shifts: [{ key: 'MORNING', startTime: '06:00', endTime: '12:00', customMetadata: { retained: true } }], holidays: ['2026-12-25'] };

test('policy editing preserves exact effective timestamp and unknown structured rules', () => {
  const payload = policyPayload({ ...policyDraft(policy), reason }, policy);
  assert.equal(payload.effectiveAt, policy.effectiveAt);
  assert.deepEqual(payload.rules, policy.rules);
  assert.equal(payload.legalConfigured, true);
  const incompleteLegal = policyPayload({ ...policyDraft(policy), legalConfigured: false, reason }, policy);
  assert.equal(incompleteLegal.legalConfigured, false);
});
test('cancellation draft save explicitly aligns executable fee without losing other metadata', () => {
  const existing = { ...policy, rules: { ...policy.rules, feePaise: 0, cutoffMinutes: 60 } };
  const payload = policyPayload({ ...policyDraft(existing), reason }, existing);
  assert.equal(payload.rules.feePaise, 5900);
  assert.equal(payload.rules.cutoffMinutes, 30);
  assert.deepEqual(payload.rules.customDisclosure, { retained: true });
  assert.equal(existing.rules.feePaise, 0);
});
test('policy validation identifies exact empty or invalid form field without erasing draft', () => {
  for (const [field, value] of [['version', '  '], ['body', '  '], ['reason', '   '], ['effectiveAt', '2026-99-03T20:00']]) {
    assert.throws(() => policyPayload({ ...policyDraft(policy), reason, [field]: value }, policy), (error) => error.field === field);
  }
});
test('calendar forms preserve shift metadata and use an explicit publication state', () => {
  const draft = { ...calendarDraft(calendar), reason };
  const saved = calendarPayload(draft);
  assert.equal(saved.status, 'DRAFT');
  assert.deepEqual(saved.shifts, calendar.shifts);
  assert.equal(calendarPayload(draft, 'PUBLISHED').status, 'PUBLISHED');
  draft.shifts[0].key = 'EVENING';
  assert.equal(calendar.shifts[0].key, 'MORNING');
});
test('calendar date/shift validation keeps malformed holiday and duplicate shift out of payload', () => {
  for (const date of ['', '2026-02-30', '2026-99-25']) {
    assert.throws(() => calendarPayload({ ...calendarDraft(calendar), holidays: [date], reason }), (error) => error.field === 'holiday-0');
  }
  assert.throws(() => calendarPayload({ ...calendarDraft(calendar), shifts: [{ key: 'MORNING' }, { key: 'MORNING' }], reason }), (error) => error.field === 'shift-1-key');
  assert.throws(() => calendarPayload({ ...calendarDraft(calendar), shifts: [], reason }), (error) => error.field === 'shifts');
});

const jsx = (type, props) => ({ type, props });
const flatten = (node) => Array.isArray(node) ? node.flatMap(flatten) : !node || typeof node !== 'object' ? [] : [node, ...flatten(node.props?.children), ...flatten(node.props?.footer)];
function editorSetup(name, props, api) {
  const hooks = hookRuntime();
  const shared = Object.fromEntries(['Choice', 'EditorDialog', 'Failure', 'Field', 'Panel', 'RequiredNote', 'StatusBadge', 'Toggle'].map((key) => [key, key]));
  const component = loadModule(`../ridePlans/${name}.jsx`, { react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@/components/ui/button': { Button: 'Button' }, '@/lib/api': { ridePlansApi: api }, './RidePlanShared': shared,
    './ridePlanAdapters': { operationKey: (() => { let key = 0; return () => `operation-${++key}`; })(), dateLabel: (value) => value }, './policyFormAdapters': policyAdapters,
  })[name];
  const render = () => {
    const tree = flatten(hooks.render(() => component({ ...props, onClose() {}, onSaved() {} })));
    const form = tree.find((node) => node.type === 'form');
    form.props.ref.current = { reportValidity: () => true, elements: { namedItem: () => null } };
    return tree;
  };
  return { render, field: (name) => render().find((node) => node.type === 'Field' && node.props.name === name),
    button: (label) => render().find((node) => node.type === 'Button' && node.props.children === label) };
}
test('policy publish waits for saved edits and retains publication permission boundaries', async () => {
  const writes = [], publishes = [];
  const editor = editorSetup('PolicyEditor', { policy, canEdit: true, canPublish: true }, {
    savePolicy: async (payload, id) => { writes.push(payload); return { data: { ...policy, ...payload, _id: id } }; },
    publishPolicy: async (...args) => { publishes.push(args); },
  });
  editor.render().find((node) => node.type === 'textarea').props.onChange({ target: { value: 'Updated approved terms.' } });
  editor.field('reason').props.onChange({ target: { value: reason } });
  assert.equal(editor.button('Publish saved policy').props.disabled, true);
  await editor.button('Save policy draft').props.onClick();
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].rules.customDisclosure, { retained: true });
  assert.equal(editor.button('Publish saved policy').props.disabled, false);
  await editor.button('Publish saved policy').props.onClick();
  assert.equal(publishes[0][0], policy._id);
  const published = editorSetup('PolicyEditor', { policy: { ...policy, status: 'PUBLISHED' }, canEdit: true, canPublish: true }, {});
  assert.equal(published.button('Save policy draft'), undefined);
  assert.equal(published.button('Publish saved policy'), undefined);
  assert.equal(published.render().find((node) => node.type === 'textarea').props.disabled, true);
});
test('calendar draft save never publishes implicitly and changed calendar must be saved first', async () => {
  const writes = [];
  const editor = editorSetup('ServiceCalendarEditor', { calendar, canEdit: true }, {
    saveCalendar: async (payload, id) => { writes.push(payload); return { data: { ...calendar, ...payload, _id: id } }; },
  });
  editor.field('reason').props.onChange({ target: { value: reason } });
  editor.field('shift-0-key').props.onChange({ target: { value: 'EVENING' } });
  assert.equal(editor.button('Publish saved calendar').props.disabled, true);
  await editor.button('Save calendar draft').props.onClick();
  assert.equal(writes[0].status, 'DRAFT');
  assert.equal(editor.button('Publish saved calendar').props.disabled, false);
  await editor.button('Publish saved calendar').props.onClick();
  assert.equal(writes[1].status, 'PUBLISHED');
  assert.notEqual(writes[0].idempotencyKey, writes[1].idempotencyKey);
});
