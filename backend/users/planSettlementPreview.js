const { Entitlement, Purchase, Reservation, RefundOperation } = require('../ridePlans/models');
const { fingerprint } = require('../ridePlans/transaction');
const { fail } = require('../ridePlans/errors');
const { planBalance } = require('./planBalances');

async function settlementPreview(ownerId, entitlementId, session) {
  const entitlement = await Entitlement.findOne({ _id: entitlementId, ownerId }).session(session);
  if (!entitlement) fail('PLAN_NOT_FOUND', 'This passenger plan was not found.', 404);
  if (!['FLEXIBLE_PACK', 'SCHEDULED_FLEXI'].includes(entitlement.kind)) fail('PLAN_REVIEW_REQUIRED', 'This plan requires a manual record review.');
  if (['CANCELLED', 'CLOSED'].includes(entitlement.status)) fail('PLAN_ALREADY_CLOSED', 'This plan is already cancelled or settled.');
  const purchase = await Purchase.findOne({ _id: entitlement.purchaseId, ownerId, kind: 'PRODUCT_PURCHASE' }).session(session);
  if (!purchase?.paidAt) fail('PLAN_REVIEW_REQUIRED', 'The verified plan purchase must be reviewed first.');
  const reservations = await Reservation.find({ entitlementId, ownerId }).sort({ _id: 1 }).session(session).lean();
  const purchaseIds = [purchase._id, ...reservations.flatMap(r => [r.purchaseId, ...(r.paymentSources || []).map(s => s.purchaseId)]).filter(Boolean)];
  if (await RefundOperation.exists({ purchaseId: { $in: purchaseIds }, state: { $ne: 'COMPLETED' } }).session(session))
    fail('REFUND_IN_PROGRESS', 'A refund is processing or needs review. Resolve it before recording a plan payment.');
  const remaining = reservations.filter(r => ['HELD', 'CONFIRMED'].includes(r.state));
  if (remaining.some(r => r.state === 'HELD')) fail('PAYMENT_IN_PROGRESS', 'A trip payment is still on hold. Complete or cancel that payment before settling the plan.');
  if (remaining.some(r => (r.supplementPaise || 0) > 0 || (r.paymentSources || []).some(s =>
    Number(s.amountPaise) > 0 && String(s.purchaseId) !== String(purchase._id))))
    fail('ADDITIONAL_PAYMENT_REVIEW', 'Cancel or settle separately paid trip supplements before recording this plan refund.');
  const stats = { total: reservations.length,
    used: reservations.filter(r => ['BOARDED', 'COMPLETED'].includes(r.state)).length,
    forfeited: reservations.filter(r => r.state === 'NO_SHOW').length,
    remaining: remaining.length, valuePaise: remaining.reduce((sum, r) => sum + (r.amountPaise || 0), 0) };
  const plan = planBalance(entitlement, purchase, stats);
  if (plan.reviewRequired || (entitlement.kind === 'FLEXIBLE_PACK' &&
    (entitlement.balances.reserved !== remaining.length || entitlement.balances.held !== 0)))
    fail('PLAN_REVIEW_REQUIRED', 'The plan payment or ride records need review before settlement.');
  if (plan.remainingValuePaise > Math.max(0, (purchase.capturedPaise ?? purchase.amountPaise) - (purchase.refundPaise || 0)))
    fail('PLAN_REVIEW_REQUIRED', 'The remaining value exceeds the unrefunded purchase.');
  const preview = { plan, amountPaise: plan.remainingValuePaise, cancelledTickets: remaining.length,
    previewVersion: fingerprint({ entitlement: entitlement.toObject(), purchase: purchase.toObject(), reservations }) };
  return { entitlement, purchase, reservations, remaining, preview };
}
module.exports = { settlementPreview };
