import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModule, hookRuntime } from './helpers/moduleRuntime.js';

const utils = loadModule('../users/walletSettlement.js');
const jsx = (type, props) => ({ type, props });
const flatten = node => Array.isArray(node) ? node.flatMap(flatten) : !node || typeof node !== 'object' ? [] : [node, ...flatten(node.props?.children)];
const text = node => Array.isArray(node) ? node.map(text).join('') : node == null || typeof node === 'boolean' ? '' : typeof node !== 'object' ? String(node) : text(node.props?.children);
const tick = () => new Promise(setImmediate);
function fixture(record) {
  const hooks = hookRuntime(), effects = [], calls = [], saved = [], notices = [];
  let first = true, closed = 0, state = { walletBalance: 1500, walletSettlementSummary: { amountPaise: 0, count: 0 }, records: [], page: 1, totalPages: 1 };
  const react = { ...hooks.react, useEffect(callback) { hooks.react.useEffect(); if (first) effects.push(callback); } };
  const { WalletSettlementDialog } = loadModule('../users/WalletSettlementDialog.jsx', {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-hot-toast': { success: message => notices.push(message) },
    '@/lib/api': { adminApi: { getWalletSettlements: async () => ({ success: true, data: state }), recordWalletSettlement: async (id, payload) => {
      calls.push({ id, payload });
      const data = record ? await record(payload) : { walletBalance: 500, walletSettlementSummary: { amountPaise: 100000, count: 1 }, record: { _id: 'saved' }, replayed: false };
      state = { ...state, ...data }; return { success: true, data };
    } } },
    '@/components/ui/button': { Button: 'Button' }, '@/components/ui/input': { Input: 'Input' },
    '@/common/components/LoadingSpinner': { LoadingSpinner: 'LoadingSpinner' },
    '@/components/ui/dialog': Object.fromEntries(['Dialog', 'DialogContent', 'DialogDescription', 'DialogHeader', 'DialogTitle'].map(name => [name, name])),
    './UserPlanBalances': { balanceAmount: value => value == null ? '—' : `₹${value / 100}` }, './walletSettlement': utils,
  });
  const render = () => { const tree = hooks.render(() => WalletSettlementDialog({ user: { _id: 'passenger', name: 'Alice', phone: '9000000000' }, onClose: () => { closed++; }, onSaved: (...args) => saved.push(args) })); first = false; return tree; };
  return { render, calls, saved, notices, closed: () => closed, async mount() { render(); effects.forEach(run => run()); await tick(); },
    change(label, value) { flatten(render()).find(node => node.props?.['aria-label'] === label).props.onChange({ target: { value } }); },
    submit: () => flatten(render()).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} }),
  };
}
test('money input accepts only positive exact paise amounts', () => {
  assert.equal(utils.paymentPaise('1000'), 100000); assert.equal(utils.paymentPaise('0.01'), 1);
  assert.equal(utils.paymentPaise('12.30'), 1230);
  for (const value of ['0', '-10', '1e3', '1.234', '', '0x10', 'abc', '9999999999999999999']) assert.equal(utils.paymentPaise(value), null);
});
test('one confirm records the chosen user, amount, reference and stable request key while blocking double clicks and close', async () => {
  let resolve;
  const view = fixture(() => new Promise(done => { resolve = done; })); await view.mount();
  view.change('Amount paid', '1000'); view.change('UTR or receipt reference', 'UTR-10001');
  assert.ok(text(view.render()).includes('Wallet after recording: ₹500'));
  const pending = view.submit(); await view.submit();
  flatten(view.render()).find(node => node.type === 'Dialog').props.onOpenChange(false);
  assert.equal(view.closed(), 0); assert.equal(view.calls.length, 1);
  assert.equal(view.calls[0].id, 'passenger'); assert.equal(view.calls[0].payload.amountPaise, 100000);
  assert.equal(view.calls[0].payload.paymentReference, 'UTR-10001');
  resolve({ walletBalance: 500, walletSettlementSummary: { amountPaise: 100000, count: 1 }, record: { _id: 'entry' } });
  await pending;
  assert.equal(view.saved.length, 1); assert.equal(view.saved[0][1].walletBalance, 500);
  assert.equal(view.notices.length, 1);
  assert.equal(flatten(view.render()).find(node => node.props?.['aria-label'] === 'Amount paid').props.value, '');
});
test('uncertain network failures preserve the payment details and idempotency key for retry', async () => {
  let attempts = 0;
  const view = fixture(async () => { if (++attempts === 1) throw new Error('Connection interrupted. Retry with the same details.');
    return { walletBalance: 500, walletSettlementSummary: { amountPaise: 100000, count: 1 }, replayed: true }; });
  await view.mount(); view.change('Amount paid', '1000'); view.change('UTR or receipt reference', 'UTR-10001');
  await view.submit(); assert.equal(view.saved.length, 0);
  assert.ok(text(view.render()).includes('Connection interrupted'));
  await view.submit();
  assert.equal(view.calls[0].payload.idempotencyKey, view.calls[1].payload.idempotencyKey);
  assert.equal(view.notices[0], 'This payment is already recorded.'); assert.equal(view.saved.length, 1);
});
test('oversized amounts and invalid references never call the record API', async () => {
  const view = fixture(); await view.mount();
  view.change('Amount paid', '1500.01'); view.change('UTR or receipt reference', 'UTR-10001');
  await view.submit(); assert.equal(view.calls.length, 0);
  view.change('Amount paid', '1500'); view.change('UTR or receipt reference', 'bad reference');
  await view.submit(); assert.equal(view.calls.length, 0); assert.equal(view.saved.length, 0);
});
