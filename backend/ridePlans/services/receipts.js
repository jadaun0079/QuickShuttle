const { RefundOperation } = require('../models');
const { taxBreakdown } = require('../money');
const receipt = async (purchase) => {
  const refunds = await RefundOperation.find({ purchaseId: purchase._id }).select('amountPaise state reason providerRefundId allocations createdAt completedAt').lean();
  const totalPaise = Number(purchase.paidAt ? purchase.capturedPaise ?? purchase.amountPaise : purchase.amountPaise), snapshot = purchase.snapshot || {};
  let basePaise = null, taxPaise = null, taxAvailable = false, taxCode = null;
  try {
    if (purchase.kind === 'CANCELLATION_FEE') {
      basePaise = snapshot.basePaise; taxPaise = snapshot.taxPaise; taxAvailable = Number.isSafeInteger(basePaise) && Number.isSafeInteger(taxPaise);
      taxCode = 'CANCELLATION_FEE';
    } else if (snapshot.price?.tax || snapshot.fareTax) {
      const breakdown = taxBreakdown(totalPaise, snapshot.price?.tax || snapshot.fareTax);
      basePaise = breakdown.basePaise; taxPaise = breakdown.taxPaise; taxCode = breakdown.code; taxAvailable = true;
    } else if (snapshot.legs?.length && snapshot.legs.every((leg) => leg.fareTax?.configured)) {
      const amounts = snapshot.allocations || snapshot.legs.map((leg) => snapshot.funding?.type === 'ENTITLEMENT' ? 0 : leg.farePaise);
      const parts = snapshot.legs.map((leg, index) => taxBreakdown(amounts[index] + (leg.supplementPaise || 0), leg.fareTax));
      if (parts.reduce((sum, p) => sum + p.grossPaise, 0) === totalPaise) {
        basePaise = parts.reduce((sum, p) => sum + p.basePaise, 0); taxPaise = totalPaise - basePaise; taxAvailable = true;
        taxCode = [...new Set(parts.map((p) => p.code))].join(', ');
      }
    }
  } catch (_) { taxAvailable = false; }
  const sources = (purchase.allocations || []).map((source) => {
    const relevant = refunds.flatMap((r) => (r.allocations || []).filter((a) => a.source === source.source && a.providerOrderId === source.providerOrderId)
      .map((allocation) => ({ ...allocation, refundState: r.state })));
    return { source: source.source, paidPaise: purchase.paidAt ? source.amountPaise - Number(source.releasedPaise || 0) : 0,
      reservedPaise: purchase.paidAt ? 0 : source.amountPaise - Number(source.releasedPaise || 0),
      refundedPaise: relevant.filter((a) => a.state === 'COMPLETED' || a.refundState === 'COMPLETED').reduce((sum, a) => sum + a.refundPaise, 0),
      refundPendingPaise: relevant.filter((a) => a.state !== 'COMPLETED' && a.refundState !== 'COMPLETED').reduce((sum, a) => sum + a.refundPaise, 0) };
  });
  return { receiptNumber: `RP-${String(purchase._id).toUpperCase()}`, kind: purchase.kind, totalPaise, basePaise, taxPaise,
    taxAvailable, taxCode, currency: purchase.currency, state: purchase.state, paidAt: purchase.paidAt,
    providerReference: purchase.providerTransactionId || null, sources, refundedPaise: Number(purchase.refundPaise || 0),
    fee: purchase.kind === 'CANCELLATION_FEE' ? { grossPaise: snapshot.grossPaise, basePaise: snapshot.basePaise, taxPaise: snapshot.taxPaise } : null,
    refunds: refunds.map((r) => ({ _id: r._id, amountPaise: r.amountPaise, state: r.state, reason: r.reason,
      providerReference: r.providerRefundId, requestedAt: r.createdAt, completedAt: r.completedAt })) };
};
module.exports = { receipt };
