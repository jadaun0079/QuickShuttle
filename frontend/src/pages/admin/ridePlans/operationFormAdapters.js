import { fromLocalDateTime, fieldError } from "./ridePlanFormAdapters.js";

export const operationPayload = (action, form, idempotencyKey) => {
  const reason = String(form.reason || "").trim();
  if (reason.length < 4 || reason.length > 1000) throw fieldError("reason", "Enter a clear reason of 4–1000 characters.");
  const payload = { reason, idempotencyKey };
  if (action === "waive") return payload;
  if (form.units !== "") {
    const units = Number(form.units);
    if (!Number.isSafeInteger(units) || !units || (action === "compensation" && (units < 1 || units > 300))) {
      throw fieldError("units", action === "compensation" ? "Enter 1–300 replacement rides." : "Enter a non-zero whole number of rides.");
    }
    payload.units = units;
  }
  if (action === "compensation") {
    if (!payload.units) throw fieldError("units", "Enter 1–300 replacement rides.");
    const days = Number(form.validityDays);
    if (!Number.isSafeInteger(days) || days < 1 || days > 180) throw fieldError("validityDays", "Choose a validity of 1–180 days.");
    payload.validityDays = days;
  } else if (form.expiresAt) {
    try { payload.expiresAt = fromLocalDateTime(form.expiresAt); }
    catch { throw fieldError("expiresAt", "Choose a valid new expiry date and time (IST)."); }
  }
  if (!payload.units && !payload.expiresAt) throw fieldError("units", "Enter a ride adjustment or a new expiry.");
  return payload;
};

export const recordName = (row) => row.productName || row.productSnapshot?.name || row.snapshot?.product?.name || row.productLabel || row.pnrNumber || "Ride plan record";
export const recordAmount = (row) => row.amountPaise ?? row.totalPaise ?? row.feePaise ?? row.grossPaise;
export const recordStatuses = {
  "product-purchases": ["CREATED", "PAYMENT_PENDING", "PAID", "FULFILLING", "FULFILLED", "FAILED", "EXPIRED", "FULFILMENT_FAILED", "REFUND_PENDING", "REFUNDED", "PARTIALLY_REFUNDED", "CHARGEBACK_REVIEW"],
  entitlements: ["PENDING_ACTIVATION", "QUEUED", "ACTIVE", "EXHAUSTED", "EXPIRED", "SUSPENDED", "CLOSED"],
  "ride-reservations": ["HELD", "CONFIRMED", "BOARDED", "COMPLETED", "HOLD_EXPIRED", "CANCELLED_PASSENGER", "CANCELLED_OPERATOR", "NO_SHOW"],
  "fee-obligations": ["ASSESSED", "PARTIALLY_PAID", "PAID", "WAIVED", "REVERSED"],
};
