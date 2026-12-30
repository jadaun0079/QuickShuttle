import test from 'node:test'
import assert from 'node:assert/strict'
import { loadModule } from './helpers/moduleRuntime.js'

function fixture() {
  let value, dependencies, cleanup
  const requests = []
  const react = {
    useState(initial) { value ??= initial; return [value, next => { value = next }] },
    useEffect(work, next) {
      if (!dependencies || next.some((item, index) => dependencies[index] !== item)) {
        cleanup?.(); dependencies = next; cleanup = work()
      }
    },
  }
  const mod = loadModule('../users/useSettlementReport.js', { react, '@/lib/api': { adminApi: {
    getPassengerSettlementReport(month) { return new Promise((resolve, reject) => requests.push({ month, resolve, reject })) },
  } } })
  return { requests, render: (month, revision = 0) => mod.useSettlementReport(month, revision), unmount: () => cleanup?.() }
}
const settle = async () => { await Promise.resolve(); await Promise.resolve() }
const response = (month, userId) => ({ success: true, data: { month, passengers: [{ userId, wallet: { amountPaise: 5000, count: 1 } }] } })

test('changing the month immediately hides old totals and ignores an older response that arrives later', async () => {
  const f = fixture()
  f.render('2026-11'); f.render('2026-10')
  assert.equal(f.render('2026-10').data, null)
  f.requests[1].resolve(response('2026-10', 'october-user')); await settle()
  assert.equal(f.render('2026-10').data.passengers[0].userId, 'october-user')
  f.requests[0].resolve(response('2026-11', 'wrong-user')); await settle()
  assert.equal(f.render('2026-10').data.passengers[0].userId, 'october-user')
  assert.equal(f.render('all').data, null)
  f.unmount()
})

test('failed totals remain unavailable, hide technical details, and retry with the same selected month', async () => {
  const f = fixture()
  f.render('2026-11')
  f.requests[0].reject(new Error('/api/internal stack trace')); await settle()
  const failed = f.render('2026-11')
  assert.equal(failed.data, null); assert.equal(failed.error, 'Payment totals could not be loaded. Please retry.')
  f.render('2026-11', 1); assert.equal(f.render('2026-11', 1).error, '')
  f.requests[1].resolve(response('2026-11', 'paid-user')); await settle()
  assert.equal(f.render('2026-11', 1).data.passengers[0].userId, 'paid-user')
  assert.equal(f.requests.length, 2)
  f.unmount()
})
