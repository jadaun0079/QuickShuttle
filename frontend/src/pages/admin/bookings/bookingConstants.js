export const BOOKING_STATUS = Object.freeze({
  ALL: "all",
  CONFIRMED: "confirmed",
  BOARDED: "boarded",
  PENDING: "pending",
  CANCELLED: "cancelled",
})

export const PAYMENT_STATUS = Object.freeze({
  ALL: "all",
  COMPLETED: "completed",
  PENDING: "pending",
  FAILED: "failed",
  REFUNDED: "refunded",
})

export const BOOKING_STATUS_OPTIONS = [
  { value: BOOKING_STATUS.ALL, label: "All Status" },
  { value: BOOKING_STATUS.CONFIRMED, label: "Confirmed" },
  { value: BOOKING_STATUS.BOARDED, label: "Boarded" },
  { value: BOOKING_STATUS.PENDING, label: "Pending" },
  { value: BOOKING_STATUS.CANCELLED, label: "Cancelled" },
]

export const PAYMENT_STATUS_OPTIONS = [
  { value: PAYMENT_STATUS.ALL, label: "All Payments" },
  { value: PAYMENT_STATUS.COMPLETED, label: "Completed" },
  { value: PAYMENT_STATUS.PENDING, label: "Pending" },
  { value: PAYMENT_STATUS.FAILED, label: "Failed" },
  { value: PAYMENT_STATUS.REFUNDED, label: "Refunded" },
]

export const STATUS_STYLES = {
  [BOOKING_STATUS.CONFIRMED]: "border-emerald-200 bg-emerald-50 text-emerald-700",
  [BOOKING_STATUS.BOARDED]: "border-blue-200 bg-blue-50 text-blue-700",
  [BOOKING_STATUS.PENDING]: "border-amber-200 bg-amber-50 text-amber-700",
  [BOOKING_STATUS.CANCELLED]: "border-rose-200 bg-rose-50 text-rose-700",
}

export const PAYMENT_STYLES = {
  [PAYMENT_STATUS.COMPLETED]: "border-emerald-200 bg-emerald-50 text-emerald-700",
  [PAYMENT_STATUS.PENDING]: "border-amber-200 bg-amber-50 text-amber-700",
  [PAYMENT_STATUS.FAILED]: "border-rose-200 bg-rose-50 text-rose-700",
  [PAYMENT_STATUS.REFUNDED]: "border-blue-200 bg-blue-50 text-blue-700",
}
