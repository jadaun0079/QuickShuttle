const PASSENGER_REFUND_CUTOFF_MINUTES = 30;
const PASSENGER_REFUND_CUTOFF_HOURS = 0.5;
const PASSENGER_REFUND_CUTOFF_MS =
  PASSENGER_REFUND_CUTOFF_MINUTES * 60 * 1000;
const PASSENGER_CANCELLATION_FEE = 35;

const PASSENGER_REFUND_POLICY_MESSAGE =
  "Cancellations are permitted up to 30 minutes before trip departure. For standard tickets, a ₹35 cancellation fee applies and the remaining amount is refunded instantly to your QuickShuttle Wallet. Cancellations are not permitted within 30 minutes of departure or after the trip has started.";

const isPassengerRefundEligible = (departureDate, now = Date.now()) => {
  const departureMs = new Date(departureDate).getTime();
  const nowMs = now instanceof Date ? now.getTime() : Number(now);

  return (
    Number.isFinite(departureMs) &&
    Number.isFinite(nowMs) &&
    departureMs - nowMs >= PASSENGER_REFUND_CUTOFF_MS
  );
};

module.exports = {
  PASSENGER_REFUND_CUTOFF_MINUTES,
  PASSENGER_REFUND_CUTOFF_HOURS,
  PASSENGER_REFUND_CUTOFF_MS,
  PASSENGER_CANCELLATION_FEE,
  PASSENGER_REFUND_POLICY_MESSAGE,
  isPassengerRefundEligible,
};
