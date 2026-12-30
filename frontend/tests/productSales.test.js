import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModule, hookRuntime } from './helpers/moduleRuntime.js';
import * as lifecycle from '../src/pages/admin/ridePlans/productLifecycle.js';

const jsx = (type, props) => ({ type, props });
const flatten = (node) => Array.isArray(node) ? node.flatMap(flatten) : !node || typeof node !== 'object' ? [] : [node, ...flatten(node.props?.children)];
const product = { _id: 'version', name: 'Commute plan', version: 1, status: 'PUBLISHED', productFamily: 'RIDE_PACK' };
const ui = { 'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/ui/button': { Button: 'Button' }, './productLifecycle': lifecycle };
function table(props = {}) {
  const actions = [];
  const { ProductTable } = loadModule('../ridePlans/ProductTable.jsx', { ...ui,
    '@/components/ui/switch': { Switch: 'Switch' }, './RidePlanShared': { StatusBadge: 'StatusBadge' },
    './ridePlanAdapters': { money: (value) => String(value) }, 'lucide-react': { AlertTriangle: 'AlertTriangle' },
  });
  return { actions, nodes: flatten(ProductTable({ items: [product], canEdit: true, canPublish: true, loading: false,
    onEdit() {}, onSalesAction: (...args) => actions.push(args), ...props })) };
}
test('both plan families expose controlled On/Off and Delete without enabling unpublished versions', () => {
  for (const productFamily of ['RIDE_PACK', 'FLEXI']) for (const status of ['PUBLISHED', 'PAUSED', 'DRAFT', 'ARCHIVED']) {
    const row = { ...product, productFamily, status }, view = table({ items: [row] });
    const toggle = view.nodes.find((node) => node.type === 'Switch');
    assert.equal(toggle.props.checked, status === 'PUBLISHED');
    assert.equal(toggle.props.disabled, !['PUBLISHED', 'PAUSED'].includes(status));
    if (!toggle.props.disabled) { toggle.props.onCheckedChange(); assert.equal(view.actions[0][1], status === 'PUBLISHED' ? 'pause' : 'resume'); }
    view.nodes.find((node) => node.type === 'Button' && node.props.children === 'Delete').props.onClick();
    assert.equal(view.actions.at(-1)[1], 'delete');
  }
  const readOnly = table({ canPublish: false });
  assert.equal(readOnly.nodes.find((node) => node.type === 'Switch').props.disabled, true);
  assert.equal(readOnly.nodes.some((node) => node.type === 'Button' && node.props.children === 'Delete'), false);
  assert.equal(table({ loading: true }).nodes.find((node) => node.type === 'Switch').props.disabled, true);
});

function dialog(action, api) {
  const hooks = hookRuntime(); let closed = 0, saved = 0;
  const components = ['Dialog', 'DialogContent', 'DialogDescription', 'DialogFooter', 'DialogHeader', 'DialogTitle'];
  const { ProductSalesDialog } = loadModule('../ridePlans/ProductSalesDialog.jsx', { ...ui, react: hooks.react,
    '@/components/ui/dialog': Object.fromEntries(components.map((name) => [name, name])),
    '@/lib/api': { ridePlansApi: api }, './RidePlanShared': { Failure: 'Failure', Field: 'Field' },
    './ridePlanAdapters': { operationKey: () => 'stable-operation-key' },
  });
  return { render: () => flatten(hooks.render(() => ProductSalesDialog({ selection: { product, action }, onClose() { closed++; }, onSaved() { saved++; } }))),
    counts: () => ({ closed, saved }) };
}
test('audited sales actions use the right endpoint, keep errors visible and block duplicate submissions', async () => {
  for (const action of ['pause', 'resume', 'delete']) {
    const calls = []; let release;
    const api = { productAction: async (...args) => { calls.push(args); await new Promise((resolve) => { release = resolve; }); },
      deleteProduct: async (...args) => { calls.push(args); await new Promise((resolve) => { release = resolve; }); } };
    const view = dialog(action, api), submit = () => view.render().find((node) => node.type === 'form').props.onSubmit({ preventDefault() {} });
    await submit(); assert.equal(calls.length, 0);
    view.render().find((node) => node.type === 'Field').props.onChange({ target: { value: ' Stop future sales ' } });
    const pending = submit(); await submit(); assert.equal(calls.length, 1);
    const payload = calls[0].at(-1);
    assert.equal(payload.reason, 'Stop future sales'); assert.equal(payload.idempotencyKey, 'stable-operation-key');
    assert.equal(calls[0].length, action === 'delete' ? 2 : 3);
    if (action !== 'delete') assert.equal(calls[0][1], action);
    release(); await pending; assert.deepEqual(view.counts(), { saved: 1, closed: 1 });
  }
  const failure = new Error('Sales could not be updated');
  const view = dialog('pause', { productAction: async () => { throw failure; } });
  view.render().find((node) => node.type === 'Field').props.onChange({ target: { value: 'Disable sales' } });
  await view.render().find((node) => node.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(view.render().find((node) => node.type === 'Failure').props.error, failure);
  assert.deepEqual(view.counts(), { saved: 0, closed: 0 });
});
