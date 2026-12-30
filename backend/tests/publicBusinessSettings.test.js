const test = require('node:test');
const assert = require('node:assert/strict');

const {
  PUBLIC_BUSINESS_SETTING_DEFAULTS,
  toPublicBusinessSettings,
} = require('../constants/publicBusinessSettings');

test('public business settings always expose complete compliance defaults', () => {
  assert.deepEqual(toPublicBusinessSettings(), PUBLIC_BUSINESS_SETTING_DEFAULTS);
  assert.equal(
    PUBLIC_BUSINESS_SETTING_DEFAULTS.registeredBusinessName,
    'UNIVERSAL NCR TRANSPORT',
  );
});

test('public business settings normalize administrator-provided contact details', () => {
  const settings = toPublicBusinessSettings({
    appName: ' QuickShuttle Passenger ',
    supportEmail: ' HELP@QUICKSHUTTLE.IN ',
    supportPhone: ' +91-9000000000 ',
    supportWhatsApp: ' +91-9111111111 ',
    registeredBusinessName: ' QuickShuttle Mobility ',
    businessConstitution: 'Private Limited',
    registeredBusinessAddress: ' Registered office address ',
    supportHours: ' 9 AM to 6 PM ',
    grievanceOfficerName: ' Support Officer ',
    secret: 'must-not-be-public',
  });

  assert.equal(settings.supportEmail, 'help@quickshuttle.in');
  assert.equal(settings.supportPhone, '+91-9000000000');
  assert.equal(settings.supportWhatsApp, '+91-9111111111');
  assert.equal(settings.registeredBusinessAddress, 'Registered office address');
  assert.equal(settings.businessConstitution, 'Proprietorship');
  assert.equal(Object.hasOwn(settings, 'secret'), false);
});

test('WhatsApp support falls back to the configured support phone', () => {
  const settings = toPublicBusinessSettings({
    supportPhone: '+91-9222222222',
    supportWhatsApp: '',
  });

  assert.equal(settings.supportWhatsApp, '+91-9222222222');
});

test('public settings keep passenger and driver update configuration separate', () => {
  const settings = toPublicBusinessSettings({
    passengerSoftUpdateEnabled: false,
    latestPassengerAppVersion: '1.2.3',
    passengerUpdateTitle: 'Passenger update',
    driverSoftUpdateEnabled: true,
    latestDriverAppVersion: '2.3.4',
    driverUpdateTitle: 'Driver update',
  });

  assert.equal(settings.passengerSoftUpdateEnabled, false);
  assert.equal(settings.latestPassengerAppVersion, '1.2.3');
  assert.equal(settings.passengerUpdateTitle, 'Passenger update');
  assert.equal(settings.driverSoftUpdateEnabled, true);
  assert.equal(settings.latestDriverAppVersion, '2.3.4');
  assert.equal(settings.driverUpdateTitle, 'Driver update');
});

test('string soft-update flags are normalized safely', () => {
  const settings = toPublicBusinessSettings({
    passengerSoftUpdateEnabled: 'false',
    driverSoftUpdateEnabled: 'true',
  });

  assert.equal(settings.passengerSoftUpdateEnabled, false);
  assert.equal(settings.driverSoftUpdateEnabled, true);
});
