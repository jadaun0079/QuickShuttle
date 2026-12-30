const { fail } = require('./errors');
const paise = (value, allowZero = true) => {
  if (!Number.isSafeInteger(value) || value < (allowZero ? 0 : 1)) fail('INVALID_AMOUNT', 'Amounts must be nonnegative integer paise.', 400);
  return value;
};
const allocate = (total, weights) => {
  paise(total); if (!weights.length || weights.some((n) => !Number.isSafeInteger(n) || n <= 0)) fail('INVALID_ALLOCATION', 'Positive integer allocation weights are required.', 400);
  const sum = weights.reduce((a, b) => a + BigInt(b), 0n), amount = BigInt(total);
  const rows = weights.map((weight, index) => ({ index, value: Number(amount * BigInt(weight) / sum), remainder: amount * BigInt(weight) % sum }));
  let rest = total - rows.reduce((n, row) => n + row.value, 0);
  [...rows].sort((a, b) => a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1)
    .forEach((row) => { if (rest > 0) { row.value += 1; rest -= 1; } });
  return rows.map((row) => row.value);
};
const taxInclusive = (gross, rateBps) => {
  paise(gross); paise(rateBps);
  const base = Number((BigInt(gross) * 10000n + BigInt(10000 + rateBps) / 2n) / BigInt(10000 + rateBps));
  return { grossPaise: gross, basePaise: base, taxPaise: gross - base, rateBps };
};
const taxBreakdown = (amount, tax) => {
  if (!tax?.configured || tax.inclusive !== true || !Number.isSafeInteger(tax.rateBps) || tax.rateBps < 0 || !tax.code) fail('TAX_NOT_CONFIGURED', 'Fare tax and invoicing must be configured before sale.');
  return { ...taxInclusive(amount, tax.rateBps), code: tax.code, inclusive: true };
};
module.exports = { paise, allocate, taxInclusive, taxBreakdown };
