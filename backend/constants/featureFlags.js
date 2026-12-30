const parseBooleanFlag = (value, fallback = false) => {
  if (value == null || String(value).trim() === '') return fallback;
  return String(value).trim().toLowerCase() === 'true';
};

const isWalletFeatureEnabled = () =>
  parseBooleanFlag(process.env.WALLET_FEATURE_ENABLED, false);

const isPaymentsFeatureEnabled = () =>
  parseBooleanFlag(process.env.PAYMENTS_ENABLED, true);

module.exports = {
  parseBooleanFlag,
  isPaymentsFeatureEnabled,
  isWalletFeatureEnabled,
};
