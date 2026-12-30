import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_FILTERS, filterUsers, summarizeUsers } from '../src/pages/admin/users/userFilterUtils.js'

const plan = (name = '40 rides', kind = 'FLEXIBLE_PACK', status = 'ACTIVE') => ({ name, kind, status })
const users = [
  { _id: 'a', name: 'Asha', phone: '9873000000', email: 'asha@example.com', city: 'Noida', bookingCount: 10, isActive: true, createdAt: '2026-11-01', walletBalance: 100.25,
    ridePlanSummary: { plans: [plan()], remainingValuePaise: 150000 }, planPurchaseSummary: { count: 2, highestAmountPaise: 200000, latestPurchasedAt: '2026-11-20' },
    walletSettlementSummary: { amountPaise: 5000 }, periodSettlements: { wallet: { amountPaise: 5000, count: 1 }, plan: { amountPaise: 100000, count: 1 } } },
  { _id: 'b', name: 'Bala', city: 'Gurugram', bookingCount: 30, createdAt: '2026-11-02', walletBalance: 500,
    ridePlanSummary: { plans: [plan('Flexi', 'SCHEDULED_FLEXI')], remainingValuePaise: 80000 }, planPurchaseSummary: { count: 1, highestAmountPaise: 550000, latestPurchasedAt: '2026-10-20' },
    planSettlementSummary: { amountPaise: 200000 }, periodSettlements: { plan: { amountPaise: 200000, count: 1 } } },
  { _id: 'c', name: 'Charu', city: 'Noida', bookingCount: 0, isActive: false, createdAt: '2026-11-03', walletBalance: 0,
    ridePlanSummary: { plans: [], remainingValuePaise: 0 }, planPurchaseSummary: { count: 1, highestAmountPaise: 150000, latestPurchasedAt: '2026-09-01' } },
  { _id: 'd', name: 'Deep', bookingCount: 1, createdAt: '2026-11-04', walletBalance: 30,
    ridePlanSummary: { plans: [plan('Legacy')], remainingValuePaise: 0, reviewRequired: true }, periodSettlements: { plan: { amountPaise: 0, count: 1 } } },
  { _id: 'e', name: 'Esha', bookingCount: 0, createdAt: '2026-11-05', walletBalance: null,
    ridePlanSummary: { plans: [plan('Old pack', 'FLEXIBLE_PACK', 'EXPIRED')], remainingValuePaise: 0 } },
]
const ids = filters => filterUsers(users, filters).map(user => user._id)

test('default sorts most bookings first, handles ties deterministically and never mutates API rows', () => {
  const before = JSON.stringify(users)
  assert.deepEqual(ids(DEFAULT_FILTERS), ['b', 'a', 'd', 'e', 'c'])
  assert.deepEqual(ids({ sort: 'bookings_asc' }), ['e', 'c', 'd', 'a', 'b'])
  assert.equal(JSON.stringify(users), before)
  assert.deepEqual(filterUsers([{ _id: 'z' }, { _id: 'a' }], {}).map(user => user._id), ['a', 'z'])
})
test('wallet, paid plan price, purchase date and unused value sorts handle missing data last', () => {
  assert.deepEqual(ids({ sort: 'wallet_desc' }), ['b', 'a', 'd', 'c', 'e'])
  assert.deepEqual(ids({ sort: 'wallet_asc' }), ['c', 'd', 'a', 'b', 'e'])
  assert.deepEqual(ids({ sort: 'plan_price_desc' }).slice(0, 3), ['b', 'a', 'c'])
  assert.deepEqual(ids({ sort: 'purchase_desc' }).slice(0, 3), ['a', 'b', 'c'])
  assert.deepEqual(ids({ sort: 'purchase_asc' }).slice(0, 3), ['c', 'b', 'a'])
  assert.equal(ids({ sort: 'plan_value_desc' }).at(-1), 'd')
  assert.equal(ids({ sort: 'paid_desc' })[0], 'b')
})
test('search, status, city, booking and wallet filters combine with numeric ranges', () => {
  assert.deepEqual(ids({ search: ' ASHA@ ', city: 'city:noida', status: 'active', bookings: 'with', wallet: 'positive', minBookings: '10', minWallet: '100.25', maxWallet: '100.25' }), ['a'])
  assert.deepEqual(ids({ search: '9873' }), ['a'])
  assert.deepEqual(ids({ bookings: 'none', wallet: 'zero' }), ['c'])
  assert.deepEqual(ids({ minWallet: '600', maxWallet: '100' }), [])
  assert.deepEqual(ids({ minPlan: '1000', maxPlan: '2000' }), ['a'])
})
test('current plans, exact plan name and historical purchases stay distinct after closure or expiry', () => {
  assert.deepEqual(ids({ plan: 'pack' }), ['a', 'd'])
  assert.deepEqual(ids({ plan: 'flexi' }), ['b'])
  assert.deepEqual(ids({ plan: 'none' }), ['e', 'c'])
  assert.deepEqual(ids({ plan: 'purchased' }), ['b', 'a', 'c'])
  assert.deepEqual(ids({ planName: 'plan:40 rides' }), ['a'])
  assert.deepEqual(ids({ planName: 'plan:Old pack' }), [])
  assert.deepEqual(ids({ review: 'required' }), ['d'])
})
test('manual payment filters use the selected period and include zero-value closures without invented refunds', () => {
  assert.deepEqual(ids({ payment: 'wallet' }), ['a'])
  assert.deepEqual(ids({ payment: 'plan' }), ['b', 'a', 'd'])
  assert.deepEqual(ids({ payment: 'both' }), ['a'])
  assert.deepEqual(ids({ payment: 'none' }), ['e', 'c'])
  const summary = summarizeUsers(filterUsers(users, { payment: 'any' }))
  assert.equal(summary.walletPaid, 5000); assert.equal(summary.planPaid, 300000)
  assert.equal(summary.paidUsers, 2); assert.equal(summary.planRecords, 3)
  assert.equal(summary.wallet, 63025); assert.equal(summary.planValue, 230000); assert.equal(summary.review, 1)
})
test('summary cards aggregate all matching users before pagination and exclude unreconciled plan values', () => {
  const summary = summarizeUsers(filterUsers(users, { city: 'city:noida' }))
  assert.equal(summary.total, 2); assert.equal(summary.active, 1); assert.equal(summary.wallet, 10025)
  assert.equal(summary.planValue, 150000); assert.equal(summary.walletPaid + summary.planPaid, 105000)
  assert.equal(summarizeUsers([]).walletPaid, 0)
})
