import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModule, hookRuntime } from './helpers/moduleRuntime.js';
import * as dates from '../src/pages/admin/ridePlans/ridePlanFormAdapters.js';
import * as lifecycle from '../src/pages/admin/ridePlans/productLifecycle.js';
const adapters = loadModule('../ridePlans/ridePlanAdapters.js');
const jsx = (type, props) => ({ type, props });
const flatten = (node) => Array.isArray(node) ? node.flatMap(flatten) : !node || typeof node !== 'object' ? [] : [node, ...flatten(node.props?.children)];
const product = { _id: '20-day-version', name: '20-Day Commute · 40 Rides', version: 1, status: 'PUBLISHED',
  saleFrom: '2026-11-03T19:12:00.000Z', saleUntil: '2026-11-18T19:12:00.000Z' };
const ui = { 'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/ui/button': { Button: 'Button' } };
const event = { preventDefault() {} };
function dialog(api, value = product) {
  const hooks = hookRuntime(); let closed = 0, saved = 0;
  const { ProductSaleExpiryDialog } = loadModule('../ridePlans/ProductSaleExpiryDialog.jsx', { ...ui, react: hooks.react,
    '@/components/ui/dialog': Object.fromEntries(['Dialog', 'DialogContent', 'DialogDescription', 'DialogFooter', 'DialogHeader', 'DialogTitle'].map((name) => [name, name])),
    '@/lib/api': { ridePlansApi: api }, './RidePlanShared': { Failure: 'Failure', Field: 'Field', Toggle: 'Toggle' },
    './ridePlanAdapters': { ...adapters, operationKey: () => 'expiry-operation-key' }, './ridePlanFormAdapters': dates,
  });
  return { nodes: () => flatten(hooks.render(() => ProductSaleExpiryDialog({ product: value, onClose() { closed++; }, onSaved() { saved++; } }))),
    counts: () => ({ saved, closed }) };
}
const field = (view, label) => view.nodes().find((node) => node.type === 'Field' && node.props.label === label);
const submit = (view) => view.nodes().find((node) => node.type === 'form').props.onSubmit(event);
const reason = (view) => field(view, 'Reason for this change').props.onChange({ target: { value: ' Extend existing sale ' } });

test('same-version sale expiry converts IST correctly and submits only the expiry command', async () => {
  const calls = [], view = dialog({ updateProductSaleExpiry: async (...args) => calls.push(args) });
  assert.equal(field(view, 'Sale ends (IST)').props.value, '2026-11-19T00:42:00');
  const future = new Date(Date.now() + 86400000).toISOString();
  field(view, 'Sale ends (IST)').props.onChange({ target: { value: dates.toLocalDateTime(future) } }); reason(view);
  await submit(view);
  assert.equal(calls[0][0], product._id);
  assert.deepEqual(Object.keys(calls[0][1]).sort(), ['expectedSaleUntil', 'idempotencyKey', 'reason', 'saleUntil']);
  assert.equal(calls[0][1].saleUntil, dates.fromLocalDateTime(dates.toLocalDateTime(future)));
  assert.equal(calls[0][1].expectedSaleUntil, product.saleUntil);
  assert.equal(calls[0][1].reason, 'Extend existing sale'); assert.deepEqual(view.counts(), { saved: 1, closed: 1 });
});
test('no expiry removes the deadline with null, and unchanged forms cannot be saved', async () => {
  const calls = [], view = dialog({ updateProductSaleExpiry: async (...args) => calls.push(args) });
  const save = () => view.nodes().find((node) => node.type === 'Button' && node.props.type === 'submit');
  reason(view); assert.equal(save().props.disabled, true);
  view.nodes().find((node) => node.type === 'Toggle').props.onChange(true);
  assert.equal(field(view, 'Sale ends (IST)'), undefined); assert.equal(save().props.disabled, false);
  await submit(view); assert.equal(calls[0][1].saleUntil, null);
  const none = dialog({}, { ...product, saleUntil: null });
  assert.equal(none.nodes().find((node) => node.type === 'Toggle').props.checked, true);
});
test('past/invalid dates and missing reasons do not reach the API', async () => {
  let calls = 0;
  const view = dialog({ updateProductSaleExpiry: async () => { calls++; } });
  await submit(view); assert.equal(calls, 0); reason(view);
  for (const date of ['', '2026-02-30T10:00', dates.toLocalDateTime(new Date(Date.now() - 86400000))]) {
    field(view, 'Sale ends (IST)').props.onChange({ target: { value: date } }); await submit(view);
    assert.ok(view.nodes().find((node) => node.type === 'Failure').props.error); assert.equal(calls, 0);
  }
});
test('duplicate clicks and dismissals are blocked while saving; server errors stay visible for retry', async () => {
  let release, calls = 0;
  const view = dialog({ updateProductSaleExpiry: async () => { calls++; await new Promise((resolve) => { release = resolve; }); throw new Error('Sale expiry changed. Refresh the plans and try again.'); } });
  view.nodes().find((node) => node.type === 'Toggle').props.onChange(true); reason(view);
  const pending = submit(view); await submit(view);
  view.nodes().find((node) => node.type === 'Dialog').props.onOpenChange(false);
  assert.equal(calls, 1); assert.deepEqual(view.counts(), { saved: 0, closed: 0 });
  assert.equal(view.nodes().find((node) => node.type === 'DialogContent').props['aria-busy'], true);
  release(); await pending;
  assert.match(view.nodes().find((node) => node.type === 'Failure').props.error.message, /Refresh/);
  assert.equal(view.nodes().find((node) => node.type === 'DialogContent').props['aria-busy'], false);
});
test('expiry action is available only to sales managers on published or paused plans of either family', () => {
  const { ProductTable } = loadModule('../ridePlans/ProductTable.jsx', { ...ui, './RidePlanShared': { StatusBadge: 'StatusBadge' },
    './ridePlanAdapters': adapters, './productLifecycle': lifecycle, '@/components/ui/switch': { Switch: 'Switch' }, 'lucide-react': { AlertTriangle: 'Icon' } });
  for (const family of ['RIDE_PACK', 'FLEXI']) for (const status of Object.values(lifecycle.PRODUCT_STATUS)) for (const canPublish of [true, false]) {
    let chosen;
    const row = { ...product, status, productFamily: family };
    const nodes = flatten(ProductTable({ items: [row], canPublish, onSaleExpiry: (p) => { chosen = p; } }));
    const button = nodes.find((node) => node.type === 'Button' && node.props.children === 'Sale expiry');
    assert.equal(Boolean(button), canPublish && ['PUBLISHED', 'PAUSED'].includes(status));
    if (button) { button.props.onClick(); assert.equal(chosen, row); }
  }
});
