const test = require('node:test');
const assert = require('node:assert/strict');
const { checkUsage } = require('../services/plans');

test('checkUsage rejects plan cancellation if any ride credit has been used or forfeited', async () => {
  const partiallyUsed = {
    creditCap: 40,
    kind: 'FLEXIBLE_PACK',
    balances: { available: 39, held: 0, reserved: 0, used: 1, forfeited: 0, expired: 0 }
  };
  await assert.rejects(
    () => checkUsage(partiallyUsed),
    (err) => err.code === 'PLAN_ALREADY_USED'
  );

  const boardedUsed = {
    creditCap: 40,
    kind: 'FLEXIBLE_PACK',
    balances: { available: 40, held: 0, reserved: 0, boarded: 1, forfeited: 0, expired: 0 }
  };
  await assert.rejects(
    () => checkUsage(boardedUsed),
    (err) => err.code === 'PLAN_ALREADY_USED'
  );
});

test('checkUsage permits plan cancellation when 0 rides have been used and no active reservations', async () => {
  const unused = {
    _id: 'unused-entitlement-id',
    creditCap: 40,
    kind: 'FLEXIBLE_PACK',
    balances: { available: 40, held: 0, reserved: 0, used: 0, forfeited: 0, expired: 0 }
  };
  // Mock Reservation.find to return empty array
  const M = require('../models');
  const originalFind = M.Reservation.find;
  M.Reservation.find = () => Object.assign(Promise.resolve([]), { session: () => Promise.resolve([]) });
  try {
    await checkUsage(unused);
    assert.ok(true, 'Passed without throwing');
  } finally {
    M.Reservation.find = originalFind;
  }
});
