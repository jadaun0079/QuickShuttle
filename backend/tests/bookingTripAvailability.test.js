const test = require('node:test');
const assert = require('node:assert/strict');
const { isTripUnavailableForPayment } = require('../utils/bookingTripAvailability');

test('active one-off and recurring instances remain payable', () => {
  assert.equal(
    isTripUnavailableForPayment({ schedule: { status: 'ACTIVE' }, instance: null }),
    false,
  );
  assert.equal(
    isTripUnavailableForPayment({
      schedule: { status: 'ACTIVE' },
      instance: { status: 'SCHEDULED' },
      requiresInstance: true,
    }),
    false,
  );
});

test('cancelled, completed, inactive, and missing trips reject payment', () => {
  assert.equal(isTripUnavailableForPayment({ schedule: null }), true);
  for (const status of ['CANCELLED', 'COMPLETED', 'INACTIVE']) {
    assert.equal(isTripUnavailableForPayment({ schedule: { status } }), true);
  }
  for (const status of ['CANCELLED', 'COMPLETED']) {
    assert.equal(
      isTripUnavailableForPayment({
        schedule: { status: 'ACTIVE' },
        instance: { status },
        requiresInstance: true,
      }),
      true,
    );
  }
  assert.equal(
    isTripUnavailableForPayment({
      schedule: { status: 'ACTIVE' },
      instance: null,
      requiresInstance: true,
    }),
    true,
  );
});
