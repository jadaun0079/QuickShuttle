export const REFUND_STATUS = Object.freeze({
  NONE: "NONE", REQUESTED: "REQUESTED", PENDING: "PENDING", FAILED: "FAILED", PROCESSED: "PROCESSED",
})

export const PAYMENT_STATUS = Object.freeze({
  SUCCESS: "success", PENDING: "pending", FAILED: "failed", REFUNDED: "refunded", PARTIAL_REFUND: "partial_refund",
})
export const isRidePlanTransaction = (transaction) => Boolean(transaction?.productPurchaseId || transaction?.rideReservationId || transaction?.feeObligationId ||
  (transaction?.targetType && !["BOOKING", "LEGACY_BOOKING"].includes(transaction.targetType)));

export const isRefundProcessing = (status) =>
  [REFUND_STATUS.REQUESTED, REFUND_STATUS.PENDING].includes(status)

export const canRefundTransaction = (transaction) =>
  !isRidePlanTransaction(transaction) && [PAYMENT_STATUS.SUCCESS, PAYMENT_STATUS.PARTIAL_REFUND].includes(transaction.status)
  && !isRefundProcessing(transaction.refundStatus)
  && Number(transaction.refundableAmount ?? transaction.amount) > 0

export function getRefundFeedback(response) {
  const status = response?.data?.refundStatus
  if (!response?.success || status === REFUND_STATUS.FAILED) {
    return { type: "error", message: response?.message || response?.data?.refundError || "Refund failed" }
  }
  if (status === REFUND_STATUS.PROCESSED) {
    return { type: "success", message: response.message || "Refund completed to the original payment method." }
  }
  return { type: "processing", message: response.message || "Refund is processing. Awaiting PhonePe confirmation." }
}

export function getRefundDisplay(transaction) {
  const status = transaction.refundStatus
  if (isRefundProcessing(status)) return { label: "Processing", className: "border-amber-500/20 bg-amber-500/10 text-amber-800" }
  if (status === REFUND_STATUS.FAILED) return { label: "Failed", className: "border-destructive/20 bg-destructive/10 text-destructive" }
  if (status === REFUND_STATUS.PROCESSED) return {
    label: Number(transaction.refundableAmount) > 0 ? "Partially refunded" : "Completed",
    className: "border-emerald-500/20 bg-emerald-500/10 text-emerald-700",
  }
  return { label: transaction.refundDeferred ? "Scheduled" : "No refund", className: "border-border bg-muted text-muted-foreground" }
}
