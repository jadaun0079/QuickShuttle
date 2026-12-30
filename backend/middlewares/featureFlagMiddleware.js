const {
  isPaymentsFeatureEnabled,
  isWalletFeatureEnabled,
} = require('../constants/featureFlags');

const requirePaymentsFeature = (_req, res, next) => {
  if (isPaymentsFeatureEnabled()) return next();
  res.set('Retry-After', '3600');
  return res.status(503).json({
    success: false,
    code: 'PAYMENTS_DISABLED',
    message: 'Online booking, payment, cancellation, and refund services are temporarily unavailable.',
  });
};

const requireWalletFeature = (req, res, next) => {
  if (isWalletFeatureEnabled()) return next();
  return res.status(404).json({
    success: false,
    message: 'Wallet is not available.',
  });
};

module.exports = { requirePaymentsFeature, requireWalletFeature };
