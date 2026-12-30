const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Env, StandardCheckoutClient } = require('@phonepe-pg/pg-sdk-node');
const Booking = require('../models/Booking');
const Transaction = require('../models/Transaction');
const WalletTransaction = require('../models/WalletTransaction');
const Refund = require('../models/Refund');
const {
  getPaymentHoldMinutes,
} = require('../constants/paymentConstants');
const {
  isPaymentsFeatureEnabled,
  isWalletFeatureEnabled,
} = require('../constants/featureFlags');
const {
  requirePaymentsFeature,
  requireWalletFeature,
} = require('../middlewares/featureFlagMiddleware');
const {
  getPhonePeConfig,
  getPhonePeRefundStatus,
  getPhonePeTransactionStatus,
  initiatePhonePeSdkPayment,
  initiatePhonePeRefund,
  validatePhonePeConfiguration,
  verifyPhonePeCallback,
} = require('../utils/phonePeClient');
const { isExpectedStringPartialUniqueIndex } = require('../utils/paymentOperations');

const withEnv = (values, run) => {
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  const restore = () => {
    Object.entries(previous).forEach(([key, value]) => {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    });
  };
  Object.entries(values).forEach(([key, value]) => {
    if (value == null) delete process.env[key];
    else process.env[key] = value;
  });
  try {
    const result = run();
    if (result && typeof result.finally === 'function') return result.finally(restore);
    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
};

const PHONEPE_TEST_ENV = {
  NODE_ENV: 'development',
  PHONEPE_MODE: 'test',
  PHONEPE_TEST_MERCHANT_ID: 'test-merchant',
  PHONEPE_TEST_CLIENT_ID: 'test-client',
  PHONEPE_TEST_CLIENT_SECRET: 'test-secret',
  PHONEPE_TEST_CLIENT_VERSION: '1',
  PHONEPE_TEST_CALLBACK_USERNAME: 'callback-user',
  PHONEPE_TEST_CALLBACK_PASSWORD: 'callback-password',
  PHONEPE_TEST_PUBLIC_BASE_URL: 'https://test-api.example.com',
  PHONEPE_TEST_APP_RETURN_URL: 'passengerapp://payment-return',
};

const PHONEPE_LIVE_ENV = {
  NODE_ENV: 'development',
  PHONEPE_MODE: 'live',
  PHONEPE_LIVE_MERCHANT_ID: 'live-merchant',
  PHONEPE_LIVE_CLIENT_ID: 'live-client',
  PHONEPE_LIVE_CLIENT_SECRET: 'live-secret',
  PHONEPE_LIVE_CLIENT_VERSION: '2',
  PHONEPE_LIVE_CALLBACK_USERNAME: 'live-callback-user',
  PHONEPE_LIVE_CALLBACK_PASSWORD: 'live-callback-password',
  PHONEPE_LIVE_PUBLIC_BASE_URL: 'https://api.example.com',
  PHONEPE_LIVE_APP_RETURN_URL: 'passengerapp://payment-return',
};

test('payment hold is clamped to a production-safe range', () => {
  withEnv({ PAYMENT_HOLD_MINUTES: '1' }, () => assert.equal(getPaymentHoldMinutes(), 5));
  withEnv({ PAYMENT_HOLD_MINUTES: '15' }, () => assert.equal(getPaymentHoldMinutes(), 15));
  withEnv({ PAYMENT_HOLD_MINUTES: '90' }, () => assert.equal(getPaymentHoldMinutes(), 30));
});

test('PhonePe test mode works when NODE_ENV is production', () => {
  withEnv({ ...PHONEPE_TEST_ENV, NODE_ENV: 'production' }, () => {
    const config = getPhonePeConfig();
    assert.equal(config.mode, 'test');
    assert.equal(config.clientId, 'test-client');
    assert.equal(config.clientSecret, 'test-secret');
    assert.equal(config.publicBaseUrl, 'https://test-api.example.com');
    assert.deepEqual(validatePhonePeConfiguration(), {
      enabled: true,
      configured: true,
      mode: 'test',
    });
  });
});

test('PhonePe mode selects only its matching credential profile', () => {
  withEnv({ ...PHONEPE_TEST_ENV, ...PHONEPE_LIVE_ENV, PHONEPE_MODE: 'test' }, () => {
    const config = getPhonePeConfig();
    assert.equal(config.mode, 'test');
    assert.equal(config.merchantId, 'test-merchant');
    assert.equal(config.clientId, 'test-client');
    assert.equal(config.clientSecret, 'test-secret');
    assert.equal(config.publicBaseUrl, 'https://test-api.example.com');
  });

  withEnv({ ...PHONEPE_TEST_ENV, ...PHONEPE_LIVE_ENV, PHONEPE_MODE: 'live' }, () => {
    const config = getPhonePeConfig();
    assert.equal(config.mode, 'live');
    assert.equal(config.merchantId, 'live-merchant');
    assert.equal(config.clientId, 'live-client');
    assert.equal(config.clientSecret, 'live-secret');
    assert.equal(config.publicBaseUrl, 'https://api.example.com');
  });
});

test('PhonePe startup validation never exposes selected profile secrets', () => {
  withEnv(PHONEPE_TEST_ENV, () => {
    assert.deepEqual(validatePhonePeConfiguration(), {
      enabled: true,
      configured: true,
      mode: 'test',
    });
  });
});

test('legacy generic credentials cannot leak into a selected PhonePe profile', () => {
  withEnv({
    NODE_ENV: 'development',
    PHONEPE_MODE: 'test',
    PHONEPE_CLIENT_ID: 'legacy-client',
    PHONEPE_CLIENT_SECRET: 'legacy-secret',
    PHONEPE_TEST_CLIENT_ID: null,
    PHONEPE_TEST_CLIENT_SECRET: null,
    PHONEPE_TEST_CLIENT_VERSION: '1',
  }, () => {
    assert.throws(() => getPhonePeConfig(), /PHONEPE_TEST_CLIENT_ID/);
  });
});

test('PhonePe client version must be a positive integer', () => {
  withEnv({
    ...PHONEPE_TEST_ENV,
    PHONEPE_TEST_CLIENT_VERSION: 'invalid',
  }, () => {
    assert.throws(() => getPhonePeConfig(), /PHONEPE_TEST_CLIENT_VERSION/);
  });
});

test('PhonePe test and live modes map to the matching SDK environments', async (t) => {
  const environments = [];
  t.mock.method(StandardCheckoutClient, 'getInstance', (...args) => {
    environments.push(args[3]);
    return {
      getOrderStatus: async (merchantOrderId) => ({ merchantOrderId, state: 'PENDING' }),
    };
  });

  await withEnv(
    { ...PHONEPE_TEST_ENV, NODE_ENV: 'production' },
    () => getPhonePeTransactionStatus('QSTEST123'),
  );
  await withEnv(PHONEPE_LIVE_ENV, () => getPhonePeTransactionStatus('QSLIVE123'));

  assert.deepEqual(environments, [Env.SANDBOX, Env.PRODUCTION]);
});

test('PhonePe callback accepts only the configured authorization digest', () => {
  withEnv(PHONEPE_TEST_ENV, () => {
    const body = {
      type: 'PG_ORDER_COMPLETED',
      payload: { merchantOrderId: 'QSB123', state: 'COMPLETED' },
    };
    const digest = crypto
      .createHash('sha256')
      .update('callback-user:callback-password')
      .digest('hex');
    const valid = verifyPhonePeCallback({
      body,
      authorization: digest,
    });

    assert.equal(valid.valid, true);
    assert.equal(valid.payload.merchantOrderId, 'QSB123');
    assert.equal(verifyPhonePeCallback({
      body,
      authorization: 'invalid',
    }).valid, false);
  });
});

test('PhonePe order status preserves paid amount and latest provider transaction id', async (t) => {
  t.mock.method(StandardCheckoutClient, 'getInstance', () => ({
    getOrderStatus: async (merchantOrderId) => ({
      merchantOrderId,
      state: 'COMPLETED',
      amount: 14000,
      paymentDetails: [
        { transactionId: 'provider-old', timestamp: 100, state: 'PENDING' },
        { transactionId: 'provider-paid', timestamp: 200, state: 'COMPLETED' },
      ],
    }),
  }));

  await withEnv(PHONEPE_TEST_ENV, async () => {
    const status = await getPhonePeTransactionStatus('QSB123');
    assert.equal(status.success, true);
    assert.equal(status.merchantTransactionId, 'QSB123');
    assert.equal(status.providerTransactionId, 'provider-paid');
    assert.equal(status.amount, 14000);
  });
});

test('PhonePe native SDK order returns only the mobile checkout fields', async (t) => {
  let sdkRequest;
  t.mock.method(StandardCheckoutClient, 'getInstance', () => ({
    createSdkOrder: async (request) => {
      sdkRequest = request;
      return {
        orderId: 'provider-order-id',
        state: 'PENDING',
        expireAt: 123456789,
        token: 'sdk-order-token',
      };
    },
  }));

  await withEnv(PHONEPE_TEST_ENV, async () => {
    const payment = await initiatePhonePeSdkPayment({
      merchantTransactionId: 'QSBSDK123',
      amountPaise: 14000,
    });
    assert.equal(sdkRequest.merchantOrderId, 'QSBSDK123');
    assert.equal(sdkRequest.amount, 14000);
    assert.equal(payment.checkoutMode, 'SDK');
    assert.equal(payment.merchantId, 'test-merchant');
    assert.equal(payment.sdkEnvironment, 'SANDBOX');
    assert.equal(payment.sdkOrderId, 'provider-order-id');
    assert.equal(payment.sdkToken, 'sdk-order-token');
    assert.equal(payment.paymentUrl, undefined);
  });
});

test('PhonePe refund uses stable merchant ids and the dedicated refund status API', async (t) => {
  let refundRequest;
  let requestedRefundStatusId;
  t.mock.method(StandardCheckoutClient, 'getInstance', () => ({
    refund: async (request) => {
      refundRequest = request;
      return {
        merchantRefundId: request.merchantRefundId,
        state: 'PENDING',
        amount: request.amount,
        refundId: 'provider-refund-id',
      };
    },
    getRefundStatus: async (refundId) => {
      requestedRefundStatusId = refundId;
      return {
        merchantRefundId: refundId,
        state: 'COMPLETED',
        amount: 14000,
        refundId: 'provider-refund-id',
      };
    },
  }));

  await withEnv(PHONEPE_TEST_ENV, async () => {
    const initiated = await initiatePhonePeRefund({
      refundTransactionId: 'QSR123',
      originalTransactionId: 'QSB123',
      amountPaise: 14000,
    });
    assert.equal(refundRequest.merchantRefundId, 'QSR123');
    assert.equal(refundRequest.originalMerchantOrderId, 'QSB123');
    assert.equal(refundRequest.amount, 14000);
    assert.equal(initiated.providerTransactionId, 'provider-refund-id');

    const status = await getPhonePeRefundStatus('QSR123');
    assert.equal(requestedRefundStatusId, 'QSR123');
    assert.equal(status.success, true);
    assert.equal(status.state, 'COMPLETED');
  });
});

test('development can boot without credentials but payment operations remain unavailable', () => {
  withEnv({
    NODE_ENV: 'development',
    PHONEPE_MODE: 'live',
    PHONEPE_LIVE_CLIENT_ID: null,
    PHONEPE_LIVE_CLIENT_SECRET: null,
    PHONEPE_LIVE_CLIENT_VERSION: '1',
  }, () => {
    const result = validatePhonePeConfiguration();
    assert.equal(result.configured, false);
    assert.equal(result.mode, 'live');
    assert.match(result.warning, /PHONEPE_LIVE_CLIENT_ID/);
  });
});

test('production refuses to boot when the selected PhonePe profile lacks credentials', () => {
  withEnv({
    NODE_ENV: 'production',
    PAYMENTS_ENABLED: 'true',
    PHONEPE_MODE: 'live',
    PHONEPE_LIVE_CLIENT_ID: null,
    PHONEPE_LIVE_CLIENT_SECRET: null,
    PHONEPE_LIVE_CLIENT_VERSION: '1',
  }, () => {
    assert.throws(
      () => validatePhonePeConfiguration(),
      /PHONEPE_LIVE_CLIENT_ID/,
    );
  });
});

test('production can boot without PhonePe credentials only when payments are explicitly disabled', () => {
  withEnv({
    NODE_ENV: 'production',
    PAYMENTS_ENABLED: 'false',
    PHONEPE_MODE: 'live',
    PHONEPE_LIVE_CLIENT_ID: null,
    PHONEPE_LIVE_CLIENT_SECRET: null,
    PHONEPE_LIVE_CLIENT_VERSION: null,
  }, () => {
    const result = validatePhonePeConfiguration();
    assert.equal(result.enabled, false);
    assert.equal(result.configured, false);
    assert.match(result.warning, /PAYMENTS_ENABLED=false/);
  });
});

test('booking payment holds are not configured as TTL indexes', () => {
  const indexOption = Booking.schema.path('lockedUntil').options.index;
  assert.equal(indexOption, undefined);
});

test('wallet operation id uses a unique partial index', () => {
  const operationIndex = WalletTransaction.schema.indexes().find(
    ([fields]) => fields.operationId === 1,
  );
  assert.equal(operationIndex?.[1]?.unique, true);
  assert.deepEqual(operationIndex?.[1]?.partialFilterExpression, {
    operationId: { $type: 'string' },
  });
});

test('PhonePe merchant transaction id uses a unique partial index', () => {
  const merchantTransactionIndex = Transaction.schema.indexes().find(
    ([fields]) => fields.phonePeMerchantTransactionId === 1,
  );
  assert.equal(merchantTransactionIndex?.[1]?.unique, true);
  assert.deepEqual(merchantTransactionIndex?.[1]?.partialFilterExpression, {
    phonePeMerchantTransactionId: { $type: 'string' },
  });
});

test('legacy sparse wallet indexes are identified for startup migration', () => {
  assert.equal(
    isExpectedStringPartialUniqueIndex(
      { unique: true, sparse: true, partialFilterExpression: undefined },
      'operationId',
    ),
    false,
  );
  assert.equal(
    isExpectedStringPartialUniqueIndex(
      {
        unique: true,
        partialFilterExpression: { operationId: { $type: 'string' } },
      },
      'operationId',
    ),
    true,
  );
});

test('refund ledger exposes only durable lifecycle states', () => {
  const states = [...Refund.schema.path('status').enumValues];
  assert.deepEqual(states.sort(), ['FAILED', 'PENDING', 'PROCESSED', 'REQUESTED']);
});

test('wallet feature is default-off and requires an explicit true value', () => {
  withEnv({ WALLET_FEATURE_ENABLED: null }, () => {
    assert.equal(isWalletFeatureEnabled(), false);
  });
  withEnv({ WALLET_FEATURE_ENABLED: 'false' }, () => {
    assert.equal(isWalletFeatureEnabled(), false);
  });
  withEnv({ WALLET_FEATURE_ENABLED: 'true' }, () => {
    assert.equal(isWalletFeatureEnabled(), true);
  });
});

test('payments feature defaults on and requires explicit false to disable', () => {
  withEnv({ PAYMENTS_ENABLED: null }, () => {
    assert.equal(isPaymentsFeatureEnabled(), true);
  });
  withEnv({ PAYMENTS_ENABLED: 'false' }, () => {
    assert.equal(isPaymentsFeatureEnabled(), false);
  });
});

test('disabled payment middleware returns a controlled service-unavailable response', () => {
  withEnv({ PAYMENTS_ENABLED: 'false' }, () => {
    let statusCode;
    let responseBody;
    let retryAfter;
    let nextCalled = false;
    requirePaymentsFeature(
      {},
      {
        set(name, value) {
          if (name === 'Retry-After') retryAfter = value;
        },
        status(code) {
          statusCode = code;
          return this;
        },
        json(body) {
          responseBody = body;
          return body;
        },
      },
      () => { nextCalled = true; },
    );
    assert.equal(statusCode, 503);
    assert.equal(responseBody.code, 'PAYMENTS_DISABLED');
    assert.equal(retryAfter, '3600');
    assert.equal(nextCalled, false);
  });
});

test('wallet middleware hides endpoints unless the feature is explicitly enabled', () => {
  withEnv({ WALLET_FEATURE_ENABLED: null }, () => {
    let statusCode;
    let responseBody;
    let nextCalled = false;
    requireWalletFeature(
      {},
      {
        status(code) {
          statusCode = code;
          return this;
        },
        json(body) {
          responseBody = body;
          return body;
        },
      },
      () => { nextCalled = true; },
    );
    assert.equal(statusCode, 404);
    assert.equal(responseBody.success, false);
    assert.equal(nextCalled, false);
  });

  withEnv({ WALLET_FEATURE_ENABLED: 'true' }, () => {
    let nextCalled = false;
    requireWalletFeature({}, {}, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
  });
});
