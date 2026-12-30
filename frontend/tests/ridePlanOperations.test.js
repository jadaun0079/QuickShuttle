import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModule, hookRuntime } from './helpers/moduleRuntime.js';
import { operationPayload, recordStatuses } from '../src/pages/admin/ridePlans/operationFormAdapters.js';

const jsx = (type, props) => ({ type, props });
const flatten = (node) => Array.isArray(node) ? node.flatMap(flatten) : !node || typeof node !== 'object' ? [] : [node, ...flatten(node.props?.children), ...flatten(node.props?.footer)];
const shared = Object.fromEntries(['EditorDialog', 'Failure', 'Field', 'Panel', 'RecordSummary', 'RequiredNote', 'Choice', 'StatusBadge', 'Toggle'].map((name) => [name, name]));
const adapters = loadModule('../ridePlans/ridePlanAdapters.js');
const dateAdapters = { ...loadModule('../ridePlans/ridePlanFormAdapters.js'), focusField() {} };

test('operational payload allows expiry-only IST extension and preserves signed adjustments', () => {
  const expiry = operationPayload('adjustments', { units: '', expiresAt: '2026-12-03T00:00', reason: 'Extend approved validity' }, 'operation-key');
  assert.equal(expiry.expiresAt, '2026-12-02T18:30:00.000Z');
  assert.equal('units' in expiry, false);
  const removal = operationPayload('adjustments', { units: '-1', expiresAt: '', reason: 'Remove unused duplicate grant' }, 'operation-key');
  assert.equal(removal.units, -1);
  assert.equal(removal.idempotencyKey, 'operation-key');
});

test('replacement and waiver payloads enforce their distinct requirements', () => {
  for (const form of [
    { units: '', validityDays: '7', reason: 'Support replacement' },
    { units: '301', validityDays: '7', reason: 'Support replacement' },
    { units: '1.5', validityDays: '7', reason: 'Support replacement' },
    { units: '1', validityDays: '181', reason: 'Support replacement' },
  ]) assert.throws(() => operationPayload('compensation', form, 'operation-key'), (error) => Boolean(error.field));
  assert.deepEqual(operationPayload('waive', { units: '9999', reason: ' Approved fee waiver ' }, 'operation-key'), { reason: 'Approved fee waiver', idempotencyKey: 'operation-key' });
  assert.throws(() => operationPayload('adjustments', { units: '1', reason: ' ' }, 'operation-key'), { field: 'reason' });
  assert.ok(recordStatuses['fee-obligations'].includes('PARTIALLY_PAID'));
  assert.ok(!recordStatuses.entitlements.includes('PAYMENT_PENDING'));
});

test('adjustment UI requires fresh impact preview after every field change', async () => {
  const hooks = hookRuntime(), calls = [];
  const { OperationAction } = loadModule('../ridePlans/OperationAction.jsx', {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/ui/button': { Button: 'Button' },
    '@/lib/api': { ridePlansApi: { operation: async (...args) => { calls.push(args); return { data: { currentAvailable: 5, resultingAvailable: 6 } }; } } },
    './RidePlanShared': shared, './ridePlanAdapters': adapters, './ridePlanFormAdapters': dateAdapters,
    './operationFormAdapters': { operationPayload },
  });
  let closed = false;
  const render = () => flatten(hooks.render(() => OperationAction({ target: { collection: 'entitlements', id: 'entitlement', action: 'adjustments' }, onClose() { closed = true; }, onSaved() {} })));
  const button = (label) => render().find((node) => node.type === 'Button' && node.props.children === label);
  const field = (label) => render().find((node) => node.type === 'Field' && node.props.label === label);
  assert.equal(button('Confirm audited operation').props.disabled, true);
  field('Ride adjustment').props.onChange({ target: { value: '1' } });
  field('Reason for this operation').props.onChange({ target: { value: 'Approved support adjustment' } });
  await button('Preview impact').props.onClick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][2], 'adjustments/preview');
  assert.equal(button('Confirm audited operation').props.disabled, false);
  field('Ride adjustment').props.onChange({ target: { value: '2' } });
  assert.equal(button('Confirm audited operation').props.disabled, true);
  await button('Preview impact').props.onClick();
  await button('Confirm audited operation').props.onClick();
  assert.equal(calls.at(-1)[2], 'adjustments');
  assert.equal(calls.at(-1)[3].units, 2);
  assert.equal(calls.at(-1)[3].idempotencyKey, calls.at(-2)[3].idempotencyKey);
  assert.equal(closed, true);
});

test('finance policy publication requires fresh preview and retains supported unallocated mode', async () => {
  const hooks = hookRuntime(), calls = [];
  const { FinancePolicyEditor } = loadModule('../ridePlans/FinancePolicyEditor.jsx', {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/ui/button': { Button: 'Button' },
    '@/lib/api': { ridePlansApi: { financePolicies: async () => ({ data: { items: [] } }), financePolicyPreview: async (payload) => { calls.push(['preview', payload]); return { data: { missing: [] } }; }, saveFinancePolicy: async (payload) => { calls.push(['save', payload]); } } },
    './RidePlanShared': shared, './ridePlanAdapters': adapters, './ridePlanFormAdapters': dateAdapters,
  });
  const render = () => flatten(hooks.render(() => FinancePolicyEditor({ canConfigure: true })));
  const button = (label) => render().find((node) => node.type === 'Button' && node.props.children === label);
  render().find((node) => node.type === 'Field' && node.props.label === 'Reason for revision').props.onChange({ target: { value: 'Owner approved unallocated receipts' } });
  await button('Preview supported impact').props.onClick();
  assert.equal(button('Create immutable policy revision').props.disabled, false);
  render().find((node) => node.type === 'Choice').props.onChange('PUBLISHED');
  assert.equal(button('Create immutable policy revision').props.disabled, true);
  render().find((node) => node.type === 'Toggle').props.onChange(true);
  await button('Preview supported impact').props.onClick();
  await button('Create immutable policy revision').props.onClick();
  assert.equal(calls.at(-1)[0], 'save');
  assert.equal(calls.at(-1)[1].mode, 'UNALLOCATED');
  assert.equal(calls.at(-1)[1].status, 'PUBLISHED');
  assert.equal(calls.at(-1)[1].ownerConfigured, true);
  assert.equal(Object.keys(calls.at(-1)[1].rules).length, 0);
});

test('refund recovery does not send a provider command until the reviewed action is confirmed', async () => {
  const hooks = hookRuntime(), calls = [];
  const { RecoveryControls } = loadModule('../ridePlans/RecoveryControls.jsx', {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/ui/button': { Button: 'Button' },
    '@/lib/api': { ridePlansApi: { retryRefund: async (...args) => calls.push(args) } },
    './RidePlanShared': shared, './ridePlanAdapters': adapters, './ridePlanFormAdapters': dateAdapters,
  });
  const render = () => flatten(hooks.render(() => RecoveryControls({ selectedRefundId: '6ae9be2234e26396b2d73d36', canRefund: true, canRunJobs: false, onSaved() {} })));
  const button = (label) => render().find((node) => node.type === 'Button' && node.props.children === label);
  render().find((node) => node.type === 'Field' && node.props.label === 'Recovery reason').props.onChange({ target: { value: 'Reconcile timed out provider response' } });
  button('Review recovery action').props.onClick();
  assert.equal(calls.length, 0);
  await button('Confirm recovery action').props.onClick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '6ae9be2234e26396b2d73d36');
});

test('selecting the same report refund again refreshes the recovery selection event', () => {
  const hooks = hookRuntime();
  const { default: RideReports } = loadModule('../ridePlans/RideReports.jsx', {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/ui/button': { Button: 'Button' },
    '@/components/dashboard/Header': { Header: 'Header' }, '@/lib/api': { ridePlansApi: {} },
    './useRidePlanAccess': { useRidePlanAccess: () => ({ can: () => true }) },
    './RidePlanShared': { ...shared, RidePlanNav: 'RidePlanNav' },
    './FinancePolicyEditor': { FinancePolicyEditor: 'FinancePolicyEditor' },
    './RideReportContent': { ReadinessSummary: 'ReadinessSummary', RideReportContent: 'RideReportContent' },
    './RecoveryControls': { RecoveryControls: 'RecoveryControls' },
  });
  const render = () => flatten(hooks.render(RideReports));
  const select = () => render().find((node) => node.type === 'RideReportContent').props.onRefundSelect('6ae9be2234e26396b2d73d36');
  select();
  const first = render().find((node) => node.type === 'RecoveryControls').props;
  select();
  const second = render().find((node) => node.type === 'RecoveryControls').props;
  assert.equal(second.selectedRefundId, first.selectedRefundId);
  assert.equal(second.selectionVersion, first.selectionVersion + 1);
});

test('reselecting a refund replaces manually edited recovery reference and invalidates old review', () => {
  const hooks = hookRuntime();
  let lastDeps, effect, selectionVersion = 1;
  const react = { ...hooks.react, useEffect(work, deps) {
    hooks.react.useEffect();
    if (!lastDeps || deps.some((value, index) => !Object.is(value, lastDeps[index]))) { lastDeps = deps; effect = work; }
  } };
  const { RecoveryControls } = loadModule('../ridePlans/RecoveryControls.jsx', {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/ui/button': { Button: 'Button' },
    '@/lib/api': { ridePlansApi: {} }, './RidePlanShared': shared,
    './ridePlanAdapters': adapters, './ridePlanFormAdapters': dateAdapters,
  });
  const selectedRefundId = '6ae9be2234e26396b2d73d36', editedRefundId = '6ae9be2234e26396b2d73d37';
  const render = () => {
    const tree = hooks.render(() => RecoveryControls({ selectedRefundId, selectionVersion, canRefund: true, canRunJobs: false, onSaved() {} }));
    if (effect) { const work = effect; effect = null; work(); }
    return flatten(tree);
  };
  const field = (label) => render().find((node) => node.type === 'Field' && node.props.label === label);
  render();
  field('Refund operation reference').props.onChange({ target: { value: editedRefundId } });
  field('Recovery reason').props.onChange({ target: { value: 'Review pending provider operation' } });
  render().find((node) => node.type === 'Button' && node.props.children === 'Review recovery action').props.onClick();
  assert.equal(field('Refund operation reference').props.value, editedRefundId);
  assert.ok(render().some((node) => node.type === 'Button' && node.props.children === 'Confirm recovery action'));
  selectionVersion += 1;
  render();
  assert.equal(field('Refund operation reference').props.value, selectedRefundId);
  assert.equal(render().some((node) => node.type === 'Button' && node.props.children === 'Confirm recovery action'), false);
});

test('entitlement details load older ledger entries by bounded cursor without duplicating history', async () => {
  const hooks = hookRuntime(), calls = [];
  const { OperationDetails } = loadModule('../ridePlans/OperationDetails.jsx', {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/ui/button': { Button: 'Button' },
    '@/lib/api': { ridePlansApi: { record: async (...args) => { calls.push(args); return { data: { ledger: [{ _id: 'older', event: 'RIDE_RESERVED' }, { _id: 'newest', event: 'GRANT' }], ledgerNextCursor: null } }; } } },
    './RidePlanShared': { ...shared, friendly: (value) => value }, './ridePlanAdapters': adapters,
    './operationFormAdapters': { recordName: () => 'Test pack', recordAmount: () => undefined },
  });
  const record = { _id: 'entitlement-id', kind: 'FLEXIBLE_PACK', ledger: [{ _id: 'newest', event: 'GRANT' }], ledgerNextCursor: 'cursor-id' };
  const render = () => flatten(hooks.render(() => OperationDetails({ record })));
  await render().find((node) => node.type === 'Button' && node.props.children === 'Load older credit activity').props.onClick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'entitlements');
  assert.equal(calls[0][1], 'entitlement-id');
  assert.equal(calls[0][2].cursor, 'cursor-id');
  assert.equal(calls[0][2].limit, 25);
  const ledger = render().find((node) => node.type === 'RecordSummary' && Array.isArray(node.props.value)).props.value;
  assert.equal(ledger.length, 2);
  assert.equal(render().some((node) => node.type === 'Button' && node.props.children === 'Load older credit activity'), false);
});
