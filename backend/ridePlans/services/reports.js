const M = require('../models');
const { capabilities } = require('../config');
const { conservation } = require('../rules');
const { page } = require('./read');
const { supportsTransactions } = require('../transaction');
const readiness = async () => {
  const flags = capabilities(), missing = [];
  if (!flags.gatewayReady) missing.push('PhonePe orders/refunds have not been enabled for V2.');
  if (!flags.driverReady || !flags.driverScan) missing.push('Compatible driver boarding must be enabled before sales.');
  if (!flags.jobsReady) missing.push('Durable job runner is not configured.');
  if (!supportsTransactions()) missing.push('MongoDB replica-set transactions are unavailable.');
  if (!await M.ProductVersion.exists({ status: 'PUBLISHED' })) missing.push('No validated published product exists.');
  return { ready: missing.length === 0, missing, capabilities: flags, driverAttributionPolicy: 'UNALLOCATED',
    automatedNewProductPayouts: false, requiredLaunchConfiguration: ['Actual prices and coverage', 'Verified fare-tax invoices', 'Published legal/contact policies', 'Configured service shifts', 'Provider integration tests', 'Android/iOS compatible release'] };
};
const summary = async () => {
  const [purchases, refunds, fees, entitlements, reservations] = await Promise.all([
    M.Purchase.find({ paidAt: { $ne: null } }).select('amountPaise capturedPaise kind refundPaise attribution').lean(),
    M.RefundOperation.find({}).select('amountPaise state').lean(), M.Fee.find({}).select('grossPaise basePaise taxPaise paidPaise state').lean(),
    M.Entitlement.find({}).select('balances granted netAdjustments kind').lean(), M.Reservation.countDocuments({ state: 'CANCELLED_OPERATOR' }),
  ]);
  return { currency: 'INR', moneyUnit: 'PAISE', grossPackSalesPaise: purchases.filter((p) => p.kind === 'PRODUCT_PURCHASE').reduce((s, p) => s + p.amountPaise, 0),
    unallocatedReceiptsPaise: purchases.filter((p) => p.attribution === 'UNALLOCATED').reduce((s, p) => s + Number(p.capturedPaise ?? p.amountPaise ?? 0) - Number(p.refundPaise || 0), 0),
    refundsCompletedPaise: refunds.filter((r) => r.state === 'COMPLETED').reduce((s, r) => s + r.amountPaise, 0),
    refundsPendingPaise: refunds.filter((r) => r.state !== 'COMPLETED').reduce((s, r) => s + r.amountPaise, 0),
    cancellationFeeBasePaise: fees.reduce((s, f) => s + (f.state === 'PAID' ? f.basePaise : 0), 0),
    cancellationFeeTaxPaise: fees.reduce((s, f) => s + (f.state === 'PAID' ? f.taxPaise : 0), 0),
    outstandingFeesPaise: fees.filter((f) => ['ASSESSED', 'PARTIALLY_PAID'].includes(f.state)).reduce((s, f) => s + f.grossPaise - f.paidPaise, 0),
    usage: entitlements.reduce((totals, e) => { Object.entries(e.balances).forEach(([key, n]) => { totals[key] = (totals[key] || 0) + n; }); return totals; }, {}),
    operatorCancellations: reservations, ledgerExceptions: entitlements.filter((e) => !conservation(e)).map((e) => e._id),
    payableDriverEarningsPaise: 0, attributionExplanation: 'New ride-plan receipts are unallocated. Existing legacy earnings are reported by their existing endpoints.' };
};
const report = async (query) => {
  if (query.type === 'audit') return page(M.Audit, {}, query, 'actorId role action targetId reason correlationId createdAt');
  if (query.type === 'refunds') return page(M.RefundOperation, {}, query);
  if (query.type === 'utilisation') return page(M.Entitlement, {}, query, 'kind status balances granted expiresAt');
  if (query.type === 'exceptions') return { purchases: await M.Purchase.find({ state: { $in: ['FULFILMENT_FAILED', 'CHARGEBACK_REVIEW', 'REFUND_PENDING'] } }).select('-payment').limit(100).lean(),
    refunds: await M.RefundOperation.find({ state: { $in: ['FAILED', 'MANUAL_REVIEW'] } }).limit(100).lean(),
    notifications: await M.Outbox.find({ state: 'DEAD_LETTER' }).select('type state attempts lastError createdAt').limit(100).lean() };
  return summary();
};
module.exports = { readiness, summary, report };
