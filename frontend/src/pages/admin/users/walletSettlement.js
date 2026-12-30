export const PAYMENT_METHODS = Object.freeze({ UPI: 'UPI', BANK_TRANSFER: 'Bank transfer', CASH: 'Cash' })
export const paymentKey = () => globalThis.crypto?.randomUUID?.() || `settlement-${Date.now()}-${Math.random().toString(36).slice(2)}`
export function paymentPaise(value) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(String(value))) return null
  const [rupees, fraction = ''] = String(value).split('.')
  const result = Number(rupees) * 100 + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(result) && result > 0 ? result : null
}
