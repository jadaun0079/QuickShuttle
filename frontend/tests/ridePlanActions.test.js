import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModule, hookRuntime } from './helpers/moduleRuntime.js';
import * as productAdapters from '../src/pages/admin/ridePlans/productFormAdapters.js';
const adapters = loadModule('../ridePlans/ridePlanAdapters.js');
const jsx = (type, props) => ({ type, props });
const flatten = (node) => Array.isArray(node) ? node.flatMap(flatten) : !node || typeof node !== 'object' ? [] : [node, ...flatten(node.props?.children), ...flatten(node.props?.footer)];
function editorSetup(record, api) {
  const hooks = hookRuntime();
  const names = ['Choice', 'EditorDialog', 'Failure', 'Field', 'JsonField', 'Panel', 'RecordSummary'];
  const { ProductEditor } = loadModule('../ridePlans/ProductEditor.jsx', {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/ui/button': { Button: 'Button' },
    '@/lib/api': { ridePlansApi: api }, './RidePlanShared': Object.fromEntries(names.map((name) => [name, name])),
    './ridePlanAdapters': adapters, './ridePlanFormAdapters': { focusField() {} }, './productFormAdapters': productAdapters,
    './CoverageFields': { coverageError: () => '' }, './coverageValidation': { verifyStopPairs: async () => {} },
    './ProductFields': { ProductFields: 'ProductFields' }, './ProductReview': { ProductReview: 'ProductReview' }, './ProductPrices': { ProductPrices: 'ProductPrices' },
  });
  return { render: () => flatten(hooks.render(() => ProductEditor({ product: record, canEdit: true, canPublish: true, onClose() {}, onSaved() {} }))) };
}
test('published editor has no draft save and publish requires a fresh authoritative preview', async () => {
  const record = { _id: 'v2', code: 'RIDES', name: 'Pack', status: 'DRAFT', creditCap: 5, validityDays: 30 };
  const api = { productAction: async () => ({ data: { ready: true, missing: [] } }) };
  const draft = editorSetup(record, api);
  const review = (editor) => editor.render().find((node) => node.type === 'button' && node.props.children?.at(-1) === 'Review & publish').props.onClick();
  review(draft);
  const publish = () => draft.render().find((node) => node.type === 'Button' && node.props.children === 'Publish ready version');
  assert.equal(publish().props.disabled, true);
  await draft.render().find((node) => node.type === 'Button' && node.props.children === 'Preview checkout & readiness').props.onClick();
  assert.equal(publish().props.disabled, false);
  draft.render().find((node) => node.type === 'ProductPrices').props.onDirty(true);
  draft.render().find((node) => node.type === 'ProductPrices').props.onDirty(false);
  assert.equal(publish().props.disabled, true);
  await draft.render().find((node) => node.type === 'Button' && node.props.children === 'Preview checkout & readiness').props.onClick();
  assert.equal(publish().props.disabled, false);
  draft.render().find((node) => node.type === 'Field' && node.props.name === 'reason').props.onChange({ target: { value: 'Approved publication review' } });
  assert.equal(publish().props.disabled, false);
  draft.render().find((node) => node.type === 'ProductFields').props.set('creditCap', '10');
  assert.equal(publish().props.disabled, true);
  const published = editorSetup({ ...record, status: 'PUBLISHED' }, api);
  review(published);
  assert.equal(published.render().some((node) => node.type === 'Button' && node.props.children === 'Save draft'), false);
});
test('daily status mutation waits for impact review and rejects unsafe confirmation', async () => {
  const hooks = hookRuntime(), writes = [];
  let safe = false;
  const { useSchedules } = loadModule('useSchedules.js', {
    react: hooks.react, '@/lib/api': { adminApi: {
      previewScheduleInstance: async (_scheduleId, instanceId) => ({ data: { journeyInstanceId: instanceId, safeToApply: safe, assignmentVersion: 3 } }),
      updateScheduleInstanceStatus: async (...args) => { writes.push(args); return { success: true }; },
    } }, 'react-hot-toast': { toast: { error() {}, success() {} } }, '@/lib/socket': {},
    './scheduleTiming': loadModule('scheduleTiming.js'), './schedulePresentation': loadModule('schedulePresentation.js'), './scheduleLegs': loadModule('scheduleLegs.js'),
    '../ridePlans/eligibilityState': loadModule('../ridePlans/eligibilityState.js'),
  });
  const render = () => hooks.render(useSchedules);
  await render().handleInstanceStatusChange('return-schedule', 'exact-return-day', 'CANCELLED');
  assert.equal(writes.length, 0);
  await render().confirmInstanceImpact();
  assert.equal(writes.length, 0);
  safe = true;
  await render().handleInstanceStatusChange('return-schedule', 'exact-return-day', 'CANCELLED');
  await render().confirmInstanceImpact();
  assert.deepEqual(writes[0], ['return-schedule', 'exact-return-day', 'CANCELLED', 3]);
});
