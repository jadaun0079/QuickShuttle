const { REFUND_STATUS } = require('../constants/paymentConstants');

const roundMoney = (amount) => Math.round(Number(amount) * 100) / 100;

function buildTransactionRefundSummary(transaction, refunds) {
  const paid = Number(transaction.amount || 0);
  const completed = Math.max(transaction.status === 'refunded' ? paid : Number(transaction.refundAmount || 0), refunds
    .filter((refund) => refund.status === REFUND_STATUS.PROCESSED)
    .reduce((sum, refund) => sum + Number(refund.amount), 0));
  const active = refunds.filter((refund) =>
    [REFUND_STATUS.REQUESTED, REFUND_STATUS.PENDING].includes(refund.status));
  const reserved = active.reduce((sum, refund) => sum + Number(refund.amount), 0);
  const remaining = roundMoney(Math.max(0, paid - completed - reserved));
  const failed = refunds.find((refund) => refund.status === REFUND_STATUS.FAILED);
  const latest = active[0] || (remaining > 0 ? failed : null)
    || refunds.find((refund) => refund.status === REFUND_STATUS.PROCESSED) || refunds[0] || null;
  const status = active.length ? active[0].status
    : completed >= paid && paid > 0 ? REFUND_STATUS.PROCESSED
      : failed && remaining > 0 ? REFUND_STATUS.FAILED
        : completed > 0 ? REFUND_STATUS.PROCESSED : REFUND_STATUS.NONE;
  return {
    refundStatus: status,
    refundedAmount: roundMoney(completed),
    refundableAmount: remaining,
    refundActionAmount: failed && !active.length ? Math.min(remaining, Number(failed.amount)) : remaining,
    refundDeferred: !refunds.length && Boolean(transaction.bookingId?.tripCancelRefundPending),
    refundDueAt: transaction.bookingId?.tripCancelRefundDueAt || null,
    refund: latest ? {
      _id: latest._id,
      status: latest.status,
      amount: latest.amount,
      reference: latest.phonePeRefundProviderTransactionId || latest.phonePeRefundTransactionId || null,
      lastError: latest.lastError || null,
      attempts: latest.attempts,
      processedAt: latest.processedAt,
      updatedAt: latest.updatedAt,
    } : null,
  };
}

module.exports = { buildTransactionRefundSummary };
