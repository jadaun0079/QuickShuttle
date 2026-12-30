const crypto = require('crypto');
const {
  CreateSdkOrderRequest,
  Env,
  RefundRequest,
  StandardCheckoutClient,
  StandardCheckoutPayRequest,
} = require('@phonepe-pg/pg-sdk-node');
const { isPaymentsFeatureEnabled } = require('../constants/featureFlags');
const {
  getPaymentHoldMinutes,
  PHONEPE_CHECKOUT_MODE,
} = require('../constants/paymentConstants');

const trimTrailingSlash = (value) => String(value || '').trim().replace(/\/+$/, '');
const getProfileValue = (mode, key) =>
  String(process.env[`PHONEPE_${mode.toUpperCase()}_${key}`] || '').trim();

const getPhonePeMode = () => {
  const mode = String(process.env.PHONEPE_MODE || 'test').trim().toLowerCase();
  if (!['test', 'live'].includes(mode)) {
    throw new Error('PHONEPE_MODE must be either test or live.');
  }
  return mode;
};

const getPhonePeConfig = () => {
  const mode = getPhonePeMode();
  const profilePrefix = `PHONEPE_${mode.toUpperCase()}`;
  const merchantId = getProfileValue(mode, 'MERCHANT_ID');
  const clientId = getProfileValue(mode, 'CLIENT_ID');
  const clientSecret = getProfileValue(mode, 'CLIENT_SECRET');
  const clientVersion = Number(getProfileValue(mode, 'CLIENT_VERSION') || 1);
  const callbackUsername = getProfileValue(mode, 'CALLBACK_USERNAME');
  const callbackPassword = getProfileValue(mode, 'CALLBACK_PASSWORD');
  const publicBaseUrl = trimTrailingSlash(getProfileValue(mode, 'PUBLIC_BASE_URL'));
  const appReturnUrl = getProfileValue(mode, 'APP_RETURN_URL');

  if (
    !merchantId ||
    !clientId ||
    !clientSecret ||
    !Number.isInteger(clientVersion) ||
    clientVersion < 1
  ) {
    throw new Error(
      `${profilePrefix}_MERCHANT_ID, ${profilePrefix}_CLIENT_ID, `
      + `${profilePrefix}_CLIENT_SECRET, and `
      + `${profilePrefix}_CLIENT_VERSION are not configured.`,
    );
  }
  if (!callbackUsername || !callbackPassword) {
    throw new Error(
      `${profilePrefix}_CALLBACK_USERNAME and ${profilePrefix}_CALLBACK_PASSWORD `
      + 'are not configured.',
    );
  }
  if (!publicBaseUrl) {
    throw new Error(`${profilePrefix}_PUBLIC_BASE_URL is not configured.`);
  }
  if (!appReturnUrl) {
    throw new Error(`${profilePrefix}_APP_RETURN_URL is not configured.`);
  }
  if (process.env.NODE_ENV === 'production' && !/^https:\/\//i.test(publicBaseUrl)) {
    throw new Error(`${profilePrefix}_PUBLIC_BASE_URL must use HTTPS in production.`);
  }

  return {
    mode,
    merchantId,
    clientId,
    clientSecret,
    clientVersion,
    callbackUsername,
    callbackPassword,
    publicBaseUrl,
    appReturnUrl,
  };
};

const getPhonePeClient = () => {
  const config = getPhonePeConfig();
  const environment = config.mode === 'live' ? Env.PRODUCTION : Env.SANDBOX;
  return StandardCheckoutClient.getInstance(
    config.clientId,
    config.clientSecret,
    config.clientVersion,
    environment,
    false,
  );
};

const createPhonePeTransactionId = (prefix = 'QSP') => {
  const safePrefix = String(prefix).replace(/[^a-zA-Z0-9]/g, '').slice(0, 6) || 'QSP';
  return `${safePrefix}${Date.now()}${crypto.randomBytes(5).toString('hex')}`.slice(0, 38);
};

const getPhonePeRedirectUrl = (merchantTransactionId) => {
  const base = `${getPhonePeConfig().publicBaseUrl}/api/payments/redirect`;
  return `${base}?merchantTransactionId=${encodeURIComponent(merchantTransactionId)}`;
};

const getLatestPaymentDetail = (paymentDetails) => {
  const details = Array.isArray(paymentDetails) ? paymentDetails : [];
  return [...details].sort(
    (left, right) => Number(right?.timestamp || 0) - Number(left?.timestamp || 0),
  )[0] || null;
};

const normalizeOrderStatus = (response = {}, merchantTransactionId = '') => {
  const paymentDetail = getLatestPaymentDetail(response.paymentDetails);
  const state = String(response.state || paymentDetail?.state || '').trim().toUpperCase();
  return {
    success: state === 'COMPLETED',
    code: String(response.errorCode || paymentDetail?.errorCode || state).trim(),
    message: String(response.detailedErrorCode || paymentDetail?.detailedErrorCode || '').trim(),
    state,
    merchantTransactionId: String(
      response.merchantOrderId || merchantTransactionId,
    ).trim(),
    providerTransactionId: String(paymentDetail?.transactionId || response.orderId || '').trim(),
    amount: Number(response.amount),
    raw: response,
  };
};

const initiatePhonePePayment = async ({ merchantTransactionId, amountPaise }) => {
  const request = StandardCheckoutPayRequest.builder()
    .merchantOrderId(merchantTransactionId)
    .amount(Math.round(Number(amountPaise)))
    .redirectUrl(getPhonePeRedirectUrl(merchantTransactionId))
    .expireAfter(getPaymentHoldMinutes() * 60)
    .message('QuickShuttle booking payment')
    .build();
  const response = await getPhonePeClient().pay(request);
  const paymentUrl = String(response?.redirectUrl || '').trim();
  if (!paymentUrl) throw new Error('PhonePe did not return a payment URL.');
  return {
    success: true,
    checkoutMode: PHONEPE_CHECKOUT_MODE.HOSTED,
    code: String(response?.state || '').trim(),
    state: String(response?.state || '').trim().toUpperCase(),
    merchantTransactionId,
    providerTransactionId: String(response?.orderId || '').trim(),
    amount: Math.round(Number(amountPaise)),
    paymentUrl,
    raw: response,
  };
};

const initiatePhonePeSdkPayment = async ({ merchantTransactionId, amountPaise }) => {
  const config = getPhonePeConfig();
  const request = CreateSdkOrderRequest.StandardCheckoutBuilder()
    .merchantOrderId(merchantTransactionId)
    .amount(Math.round(Number(amountPaise)))
    .redirectUrl(getPhonePeRedirectUrl(merchantTransactionId))
    .expireAfter(getPaymentHoldMinutes() * 60)
    .message('QuickShuttle booking payment')
    .build();
  const response = await getPhonePeClient().createSdkOrder(request);
  const sdkOrderId = String(response?.orderId || '').trim();
  const sdkToken = String(response?.token || '').trim();
  if (!sdkOrderId || !sdkToken) {
    throw new Error('PhonePe did not return a native checkout token.');
  }
  return {
    success: true,
    checkoutMode: PHONEPE_CHECKOUT_MODE.SDK,
    code: String(response?.state || '').trim(),
    state: String(response?.state || '').trim().toUpperCase(),
    merchantTransactionId,
    merchantId: config.merchantId,
    providerTransactionId: sdkOrderId,
    sdkOrderId,
    sdkToken,
    sdkEnvironment: config.mode === 'live' ? 'PRODUCTION' : 'SANDBOX',
    amount: Math.round(Number(amountPaise)),
    expireAt: Number(response?.expireAt) || null,
    raw: response,
  };
};

const getPhonePeTransactionStatus = async (merchantTransactionId) =>
  normalizeOrderStatus(
    await getPhonePeClient().getOrderStatus(merchantTransactionId, false),
    merchantTransactionId,
  );

const normalizeRefundStatus = (response = {}, refundTransactionId = '') => {
  const paymentDetail = getLatestPaymentDetail(response.paymentDetails);
  const state = String(response.state || paymentDetail?.state || '').trim().toUpperCase();
  return {
    success: !['FAILED', 'REFUND_FAILED'].includes(state),
    code: String(response.errorCode || paymentDetail?.errorCode || state).trim(),
    message: String(response.detailedErrorCode || paymentDetail?.detailedErrorCode || '').trim(),
    state,
    merchantTransactionId: String(
      response.merchantRefundId || refundTransactionId,
    ).trim(),
    providerTransactionId: String(response.refundId || '').trim(),
    amount: Number(response.amount),
    raw: response,
  };
};

const initiatePhonePeRefund = async ({
  refundTransactionId,
  originalTransactionId,
  amountPaise,
}) => {
  const request = RefundRequest.builder()
    .merchantRefundId(refundTransactionId)
    .originalMerchantOrderId(originalTransactionId)
    .amount(Math.round(Number(amountPaise)))
    .build();
  const response = await getPhonePeClient().refund(request);
  return normalizeRefundStatus(response, refundTransactionId);
};

const getPhonePeRefundStatus = async (refundTransactionId) =>
  normalizeRefundStatus(
    await getPhonePeClient().getRefundStatus(refundTransactionId),
    refundTransactionId,
  );

const verifyPhonePeCallback = ({ body, authorization }) => {
  if (!body || !authorization) return { valid: false, payload: null, type: null };
  const config = getPhonePeConfig();
  const responseBody = Buffer.isBuffer(body)
    ? body.toString('utf8')
    : typeof body === 'string'
      ? body
      : JSON.stringify(body);
  try {
    const callback = getPhonePeClient().validateCallback(
      config.callbackUsername,
      config.callbackPassword,
      String(authorization).trim(),
      responseBody,
    );
    return { valid: true, payload: callback.payload, type: callback.type };
  } catch {
    return { valid: false, payload: null, type: null };
  }
};

const validatePhonePeConfiguration = () => {
  if (!isPaymentsFeatureEnabled()) {
    return {
      enabled: false,
      configured: false,
      mode: null,
      warning: 'Payments are explicitly disabled by PAYMENTS_ENABLED=false.',
    };
  }
  try {
    const { mode } = getPhonePeConfig();
    return { enabled: true, configured: true, mode };
  } catch (error) {
    if (process.env.NODE_ENV === 'production') throw error;
    return {
      enabled: true,
      configured: false,
      mode: getPhonePeMode(),
      warning: error.message,
    };
  }
};

module.exports = {
  createPhonePeTransactionId,
  getPhonePeConfig,
  getPhonePeRefundStatus,
  getPhonePeTransactionStatus,
  initiatePhonePePayment,
  initiatePhonePeSdkPayment,
  initiatePhonePeRefund,
  validatePhonePeConfiguration,
  verifyPhonePeCallback,
};
