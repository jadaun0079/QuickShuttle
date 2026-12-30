const REFUND_STATUS = Object.freeze({
  NONE: "NONE",
  REQUESTED: "REQUESTED",
  PENDING: "PENDING",
  PROCESSED: "PROCESSED",
  FAILED: "FAILED",
});

const REFUND_SOURCE = Object.freeze({
  PASSENGER: "PASSENGER",
  ADMIN: "ADMIN",
  TRIP_CANCELLATION: "TRIP_CANCELLATION",
  SEAT_CONFLICT: "SEAT_CONFLICT",
});

const PAYMENT_METHOD = Object.freeze({
  PHONEPE: "PHONEPE",
  WALLET: "WALLET",
});

const PHONEPE_CHECKOUT_MODE = Object.freeze({
  HOSTED: "HOSTED",
  SDK: "SDK",
});

const getPaymentHoldMinutes = () => {
  const configured = Number(process.env.PAYMENT_HOLD_MINUTES || 15);
  if (!Number.isFinite(configured)) return 15;
  return Math.min(30, Math.max(5, Math.round(configured)));
};

module.exports = {
  REFUND_STATUS,
  REFUND_SOURCE,
  PAYMENT_METHOD,
  PHONEPE_CHECKOUT_MODE,
  getPaymentHoldMinutes,
};
