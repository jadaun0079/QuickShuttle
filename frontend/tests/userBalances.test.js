import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModule, hookRuntime } from './helpers/moduleRuntime.js';

const jsx = (type, props) => ({ type, props });
const flatten = node => Array.isArray(node) ? node.flatMap(flatten) : !node || typeof node !== 'object' ? [] : [node, ...flatten(node.props?.children)];
const text = node => Array.isArray(node) ? node.map(text).join('') : node == null || typeof node === 'boolean' ? '' : typeof node !== 'object' ? String(node) : text(node.props?.children);
const plan = { id: 'pack', name: '40 rides', status: 'ACTIVE', paidAmountPaise: 200000,
  totalRides: 40, usedRides: 10, remainingRides: 30, reservedRides: 3, remainingValuePaise: 150000,
  valuation: 'PAID_PRICE_PER_RIDE', expiresAt: '2030-01-01' };
function fixture(user) {
  const hooks = hookRuntime();
  const mod = loadModule('../users/UserPlanBalances.jsx', {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/ui/button': { Button: 'Button' },
    '@/components/ui/dialog': Object.fromEntries(['Dialog', 'DialogContent', 'DialogDescription', 'DialogHeader', 'DialogTitle'].map(name => [name, name])),
  });
  return { ...mod, render: () => hooks.render(() => mod.UserPlanBalances({ user })) };
}
const user = { name: 'Passenger', walletBalance: 300, ridePlanSummary: { plans: [plan], remainingValuePaise: 150000 } };

test('INR amounts handle zero, paise, missing data and invalid values without NaN', () => {
  const { balanceAmount } = fixture(user);
  assert.equal(balanceAmount(150000), '₹1,500.00'); assert.equal(balanceAmount(0), '₹0.00');
  assert.equal(balanceAmount(11957), '₹119.57'); assert.equal(balanceAmount(null), '—');
  assert.equal(balanceAmount(undefined), '—'); assert.equal(balanceAmount(NaN), '—');
});
test('plan details expose purchased price, real usage and reserved credits, and open/close per user', () => {
  const view = fixture(user);
  let nodes = flatten(view.render());
  assert.equal(nodes.find(n => n.type === 'Dialog').props.open, false);
  const trigger = nodes.find(n => n.type === 'Button');
  assert.equal(trigger.props['aria-label'], 'View plans for Passenger'); trigger.props.onClick();
  nodes = flatten(view.render());
  assert.equal(nodes.find(n => n.type === 'Dialog').props.open, true);
  const details = text(nodes.find(n => n.type === 'section'));
  for (const expected of ['40 rides', '₹2,000.00', 'Used rides10', 'Remaining rides30', 'Included reserved / held3', '₹1,500.00', 'Paid price ÷ included rides']) assert.ok(details.includes(expected), expected);
  assert.ok(text(view.render()).includes('₹300.00'));
  nodes.find(n => n.type === 'Dialog').props.onOpenChange(false);
  assert.equal(flatten(view.render()).find(n => n.type === 'Dialog').props.open, false);
});
test('unverifiable and legacy plans request review and unknown old API data is not called zero', () => {
  const review = fixture({ ...user, ridePlanSummary: { plans: [{ ...plan, reviewRequired: true, remainingValuePaise: null }], reviewRequired: true, remainingValuePaise: 0 } });
  const content = text(review.render());
  assert.ok(content.includes('Review required')); assert.ok(!content.includes('₹0.00'));
  assert.ok(content.includes('needs a record check'));
  const missing = text(fixture({ name: 'Old response' }).render());
  assert.ok(missing.includes('Balance unavailable')); assert.ok(!missing.includes('No current plans'));
});
test('multiple plans include Flexi allocation explanation and existing refund amounts', () => {
  const view = fixture({ ...user, ridePlanSummary: { plans: [plan, { ...plan, id: 'flexi', name: 'Flexi',
    valuation: 'DATED_RIDE_ALLOCATIONS', refundedPaise: 5000, pendingRefundPaise: 1000 }], remainingValuePaise: 300000 } });
  const content = text(view.render());
  assert.ok(content.includes('View 2 plans')); assert.ok(content.includes('₹3,000.00'));
  assert.ok(content.includes('paid allocations of unused Flexi journeys'));
  assert.ok(content.includes('Already refunded₹50.00')); assert.ok(content.includes('Refund processing / review₹10.00'));
});
