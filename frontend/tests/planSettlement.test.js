import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModule, hookRuntime } from './helpers/moduleRuntime.js';
const jsx = (type, props) => ({ type, props });
const flatten = node => Array.isArray(node) ? node.flatMap(flatten) : !node || typeof node !== 'object' ? [] : [node, ...flatten(node.props?.children)];
const text = node => Array.isArray(node) ? node.map(text).join('') : node == null || typeof node === 'boolean' ? '' : typeof node !== 'object' ? String(node) : text(node.props?.children);
const utils = loadModule('../users/walletSettlement.js');
const tick = () => new Promise(setImmediate);
const plan = { id: 'paid-pack', name: '20-Day Commute · 40 Rides', usedRides: 10, remainingRides: 30, remainingValuePaise: 150000 };
const preview = { plan, amountPaise: 150000, cancelledTickets: 2, previewVersion: 'a'.repeat(64) };
function fixture(record, overridePreview = preview) {
  const hooks = hookRuntime(), effects = [], calls = [], saved = [], notices = [];
  let first = true, closed = 0;
  let state = { ridePlanSummary: { plans: [plan], remainingValuePaise: 150000 }, planSettlementSummary: { amountPaise: 0, count: 0 }, records: [], totalPages: 1 };
  const react = { ...hooks.react, useEffect(callback) { hooks.react.useEffect(); if (first) effects.push(callback); } };
  const { PlanSettlementDialog } = loadModule('../users/PlanSettlementDialog.jsx', {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-hot-toast': { success: message => notices.push(message) },
    '@/lib/api': { adminApi: {
      getPlanSettlements: async () => ({ success: true, data: state }), previewPlanSettlement: async () => ({ success: true, data: overridePreview }),
      recordPlanSettlement: async (id, payload) => {
        calls.push({ id, payload });
        const data = record ? await record(payload) : { ridePlanSummary: { plans: [], remainingValuePaise: 0 }, planSettlementSummary: { amountPaise: payload.amountPaise, count: 1 }, record: { _id: 'saved-plan' } };
        state = { ...state, ...data }; return { success: true, data };
      },
    } }, '@/components/ui/button': { Button: 'Button' }, '@/components/ui/input': { Input: 'Input' },
    '@/common/components/LoadingSpinner': { LoadingSpinner: 'LoadingSpinner' },
    '@/components/ui/dialog': Object.fromEntries(['Dialog', 'DialogContent', 'DialogDescription', 'DialogHeader', 'DialogTitle'].map(name => [name, name])),
    './UserPlanBalances': { balanceAmount: paise => paise == null ? '—' : `₹${paise / 100}` },
    './PlanSettlementHistory': { PlanSettlementHistory: 'History' }, './walletSettlement': utils,
  });
  const render = () => { const tree = hooks.render(() => PlanSettlementDialog({ user: { _id: 'passenger', name: 'Alice' }, initialPlanId: plan.id,
    onClose() { closed++; }, onSaved: (...args) => saved.push(args) })); first = false; return tree; };
  return { render, calls, saved, notices, closed: () => closed, async mount() { render(); effects.forEach(run => run()); await tick(); },
    change(label, value) { flatten(render()).find(node => node.props?.['aria-label'] === label).props.onChange({ target: { value, checked: value } }); },
    submit: () => flatten(render()).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} }),
  };
}
test('plan settlement uses the exact preview, requires deliberate confirmation and keeps the wallet separate', async () => {
  const view = fixture(); await view.mount();
  const amount = flatten(view.render()).find(node => node.props?.['aria-label'] === 'Plan amount paid');
  assert.equal(amount.props.value, '1500.00'); assert.equal(amount.props.readOnly, true);
  assert.ok(text(view.render()).includes('cancels 2 remaining tickets'));
  view.change('Plan payment reference', 'UTR-PLAN-01'); view.change('Plan payment note', 'Refund already paid');
  await view.submit(); assert.equal(view.calls.length, 0);
  view.change('Confirm external plan refund', true); await view.submit();
  assert.equal(view.calls.length, 1); const { id, payload } = view.calls[0];
  assert.equal(id, 'passenger'); assert.equal(payload.entitlementId, plan.id); assert.equal(payload.amountPaise, 150000);
  assert.equal(payload.previewVersion, preview.previewVersion); assert.equal(payload.paymentReference, 'UTR-PLAN-01');
  assert.equal(view.saved[0][1].ridePlanSummary.remainingValuePaise, 0); assert.equal(view.saved[0][1].walletBalance, undefined);
  assert.ok(text(view.render()).includes('No current plans to settle.'));
});
test('a failed response preserves details/key for retry and saving blocks duplicate confirmations and dismissals', async () => {
  let attempts = 0, release;
  const view = fixture(async () => { if (++attempts === 1) throw new Error('Connection interrupted');
    return new Promise(resolve => { release = resolve; }); });
  await view.mount(); view.change('Plan payment reference', 'UTR-PLAN-02'); view.change('Plan payment note', 'Already refunded externally'); view.change('Confirm external plan refund', true);
  await view.submit(); assert.ok(text(view.render()).includes('Connection interrupted')); assert.equal(view.saved.length, 0);
  const pending = view.submit(); await view.submit();
  flatten(view.render()).find(node => node.type === 'Dialog').props.onOpenChange(false);
  assert.equal(view.closed(), 0); assert.equal(view.calls.length, 2);
  assert.equal(view.calls[0].payload.idempotencyKey, view.calls[1].payload.idempotencyKey);
  release({ ridePlanSummary: { plans: [], remainingValuePaise: 0 }, planSettlementSummary: { amountPaise: 150000, count: 1 } });
  await pending; assert.equal(view.saved.length, 1);
});
test('refresh and changing the plan clear confirmation; invalid references cannot be recorded', async () => {
  const view = fixture(); await view.mount();
  view.change('Plan payment reference', 'bad ref'); view.change('Plan payment note', 'Paid manually'); view.change('Confirm external plan refund', true);
  await view.submit(); assert.equal(view.calls.length, 0);
  await flatten(view.render()).find(node => node.type === 'Button' && node.props.children === 'Refresh plan preview').props.onClick();
  assert.equal(flatten(view.render()).find(node => node.props?.['aria-label'] === 'Confirm external plan refund').props.checked, false);
  view.change('Passenger plan', 'another-pack');
  assert.equal(flatten(view.render()).some(node => node.props?.['aria-label'] === 'Plan amount paid'), false);
});
test('zero value closes the plan with no payment reference and history retains the selected plan', async () => {
  const view = fixture(null, { ...preview, amountPaise: 0 }); await view.mount();
  assert.equal(flatten(view.render()).some(node => node.props?.['aria-label'] === 'Plan payment reference'), false);
  view.change('Plan payment note', 'No paid rides remain'); view.change('Confirm external plan refund', true); await view.submit();
  assert.equal(view.calls[0].payload.amountPaise, 0);
  const { PlanSettlementHistory } = loadModule('../users/PlanSettlementHistory.jsx', {
    'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/ui/button': { Button: 'Button' }, './UserPlanBalances': { balanceAmount: value => `₹${value / 100}` }, './walletSettlement': utils,
  });
  const tree = PlanSettlementHistory({ data: { records: [{ _id: 'saved', planName: plan.name, amountPaise: 150000, method: 'UPI', paymentReference: 'UTR-1234', usedRides: 10, remainingRides: 30, cancelledTickets: 2, recordedByName: 'Finance', note: 'Already paid', createdAt: '2026-11-24T08:00:00Z' }], planSettlementSummary: { count: 1 }, totalPages: 1 } });
  for (const expected of [plan.name, '₹1500', 'UTR-1234', 'Finance', '10 rides used', '2 tickets cancelled']) assert.ok(text(tree).includes(expected));
});
