const { getPhonePeTransactionStatus } = require('./phonePeClient');

const SUCCESS_STATES = new Set(['COMPLETED', 'PAYMENT_SUCCESS']);
const PENDING_STATES = new Set(['PENDING', 'PAYMENT_PENDING']);

const getGatewayState = (status) =>
  String(status?.state || status?.code || '').trim().toUpperCase();

async function verifyPhonePePaymentMatchesAmount({
  merchantTransactionId,
  expectedAmountRupees,
}) {
  try {
    const status = await getPhonePeTransactionStatus(merchantTransactionId);
    const gatewayState = getGatewayState(status);
    if (PENDING_STATES.has(gatewayState)) {
      return {
        ok: false,
        pending: true,
        reason: 'Payment is still pending at PhonePe.',
        status,
      };
    }
    if (!SUCCESS_STATES.has(gatewayState)) {
      return {
        ok: false,
        pending: false,
        reason: status.message || `Payment failed at PhonePe (${gatewayState || 'unknown status'}).`,
        status,
      };
    }
    if (
      status.merchantTransactionId &&
      String(status.merchantTransactionId) !== String(merchantTransactionId)
    ) {
      return { ok: false, pending: false, reason: 'PhonePe transaction id mismatch.', status };
    }
    const expectedPaise = Math.round(Number(expectedAmountRupees) * 100);
    if (!Number.isFinite(status.amount) || status.amount !== expectedPaise) {
      return { ok: false, pending: false, reason: 'Paid amount does not match the expected total.', status };
    }
    return {
      ok: true,
      pending: false,
      status,
      providerTransactionId: status.providerTransactionId,
      responseCode: status.code,
    };
  } catch (error) {
    return {
      ok: false,
      pending: true,
      reason: error.message || 'Could not verify payment with PhonePe.',
    };
  }
}

const verifyPhonePePaymentMatchesBooking = ({
  merchantTransactionId,
  bookingTotalRupees,
}) => verifyPhonePePaymentMatchesAmount({
  merchantTransactionId,
  expectedAmountRupees: bookingTotalRupees,
});

module.exports = {
  verifyPhonePePaymentMatchesAmount,
  verifyPhonePePaymentMatchesBooking,
};
