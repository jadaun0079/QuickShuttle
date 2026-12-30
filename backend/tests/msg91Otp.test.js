const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');

const Passenger = require('../models/Passenger');
const Driver = require('../models/Driver');
const {
    formatPhoneNumber,
    resendOTP,
    sendOTP,
    verifyOTP,
} = require('../utils/smsService');
const {
    makeAdminVoiceCall,
    makeAdminWhatsAppAlert,
} = require('../utils/msg91Helper');
const { toMsg91Mobile } = require('../utils/msg91Client');
const { OTP_PURPOSE } = require('../constants/otpConstants');
const {
    clearPasswordResetGrant,
    hasValidPasswordResetGrant,
    issuePasswordResetGrant,
} = require('../utils/passwordResetGrant');

test('formatPhoneNumber converts Indian mobile numbers and preserves E.164 input', () => {
    assert.equal(formatPhoneNumber('9876543210'), '+919876543210');
    assert.equal(formatPhoneNumber('09876543210'), '+919876543210');
    assert.equal(formatPhoneNumber('+14155552671'), '+14155552671');
});

test('toMsg91Mobile sends country-code digits without a plus sign', () => {
    assert.equal(toMsg91Mobile('9876543210'), '919876543210');
    assert.equal(toMsg91Mobile('+919876543210'), '919876543210');
    assert.equal(toMsg91Mobile('+14155552671'), '14155552671');
});

test('verifyOTP rejects malformed codes without contacting MSG91', async () => {
    assert.equal(await verifyOTP('9876543210', 'abc123'), false);
    assert.equal(await verifyOTP('9876543210', '123'), false);
});

test('MSG91 OTP, Voice, and WhatsApp calls preserve provider contracts', async () => {
    const originalAdapter = axios.defaults.adapter;
    const keys = [
        'MSG91_AUTH_KEY',
        'MSG91_SENDER_ID',
        'MSG91_REGISTRATION_OTP_TEMPLATE_ID',
        'MSG91_PASSWORD_RESET_OTP_TEMPLATE_ID',
        'MSG91_VOICE_FLOW_ID',
        'MSG91_VOICE_CALLER_ID',
        'MSG91_WHATSAPP_INTEGRATED_NUMBER',
        'MSG91_WHATSAPP_TEMPLATE_NAME',
        'MSG91_WHATSAPP_TEMPLATE_NAMESPACE',
        'MSG91_WHATSAPP_TEMPLATE_LANGUAGE',
    ];
    const originalEnv = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    const requests = [];

    Object.assign(process.env, {
        MSG91_AUTH_KEY: 'test-auth-key',
        MSG91_SENDER_ID: 'QSHUTL',
        MSG91_REGISTRATION_OTP_TEMPLATE_ID: 'registration-template',
        MSG91_PASSWORD_RESET_OTP_TEMPLATE_ID: 'password-reset-template',
        MSG91_VOICE_FLOW_ID: 'QuickShuttle Duty Escalation',
        MSG91_VOICE_CALLER_ID: '917316914325',
        MSG91_WHATSAPP_INTEGRATED_NUMBER: '919876543211',
        MSG91_WHATSAPP_TEMPLATE_NAME: 'quickshuttle_duty_escalation',
        MSG91_WHATSAPP_TEMPLATE_NAMESPACE: 'quickshuttle_namespace',
        MSG91_WHATSAPP_TEMPLATE_LANGUAGE: 'en',
    });

    axios.defaults.adapter = async (config) => {
        requests.push(config);
        let data = { type: 'success', request_id: 'request-1' };
        if (config.url === '/otp/verify') data = { type: 'success', message: 'OTP verified success' };
        if (config.url === '/voice/call/') data = { type: 'success', uuid: 'voice-call-1' };
        if (config.url === '/whatsapp/whatsapp-outbound-message/bulk/') {
            data = { type: 'success', request_id: 'whatsapp-request-1' };
        }
        if (config.url === '/voice/call-logs/voice-call-1') {
            data = { data: [{ uuid: 'voice-call-1', status: 'completed' }] };
        }
        return { data, status: 200, statusText: 'OK', headers: {}, config };
    };

    try {
        assert.equal((await sendOTP('9876543210')).verificationSid, 'request-1');
        assert.equal(
            (await sendOTP('9876543210', OTP_PURPOSE.PASSWORD_RESET)).verificationSid,
            'request-1',
        );
        assert.equal(await verifyOTP('9876543210', '123456'), true);
        assert.equal((await resendOTP('9876543210')).success, true);
        const call = await makeAdminVoiceCall(
            '+919876543210',
            'Driver',
            'BUS-1',
            'missed duty alerts',
            'Route',
        );
        assert.equal(call.success, true);
        assert.equal(
            requests.filter((request) => request.url === '/voice/call/').length,
            1,
        );
        const voiceBody = JSON.parse(
            requests.find((request) => request.url === '/voice/call/').data,
        );
        assert.equal(voiceBody.template, 'QuickShuttle Duty Escalation');
        assert.equal(voiceBody.client_number, '919876543210');
        assert.equal(voiceBody.variables.DRIVER_NAME.value, 'Driver');
        assert.equal(voiceBody.variables.BUS_NUMBER.value, 'BUS-1');
        const whatsapp = await makeAdminWhatsAppAlert('+919876543210', {
            driverName: 'Driver One',
            driverPhone: '+919111111111',
            busName: 'QuickShuttle Express',
            busNumber: 'BUS-1',
            busTiming: '14 Aug 2026, 10:30 am',
            routeName: 'Delhi to Noida',
            reason: 'Driver was offline at the first duty alert',
        });
        assert.equal(whatsapp.success, true);
        assert.equal(whatsapp.sid, 'whatsapp-request-1');
        const whatsappBody = JSON.parse(
            requests.find(
                (request) =>
                    request.url === '/whatsapp/whatsapp-outbound-message/bulk/',
            ).data,
        );
        assert.equal(whatsappBody.integrated_number, '919876543211');
        assert.equal(
            whatsappBody.payload.template.name,
            'quickshuttle_duty_escalation',
        );
        assert.equal(
            whatsappBody.payload.template.namespace,
            'quickshuttle_namespace',
        );
        const whatsappTarget =
            whatsappBody.payload.template.to_and_components[0];
        assert.deepEqual(whatsappTarget.to, ['919876543210']);
        assert.equal(whatsappTarget.components.body_1.value, 'Driver One');
        assert.equal(whatsappTarget.components.body_2.value, '+919111111111');
        assert.equal(whatsappTarget.components.body_3.value, 'QuickShuttle Express');
        assert.equal(whatsappTarget.components.body_4.value, 'BUS-1');
        assert.equal(whatsappTarget.components.body_5.value, '14 Aug 2026, 10:30 am');
        assert.equal(whatsappTarget.components.body_6.value, 'Delhi to Noida');
        assert.equal(
            whatsappTarget.components.body_7.value,
            'Driver was offline at the first duty alert',
        );
        const otpSendRequests = requests.filter((request) => request.url === '/otp');
        const otpRetryRequest = requests.find((request) => request.url === '/otp/retry');
        assert.equal(otpSendRequests[0].params.authkey, 'test-auth-key');
        assert.equal(otpSendRequests[0].params.template_id, 'registration-template');
        assert.equal(otpSendRequests[0].params.otp_length, 6);
        assert.equal(otpSendRequests[1].params.template_id, 'password-reset-template');
        assert.equal(otpSendRequests[1].params.otp_length, 6);
        assert.equal(otpRetryRequest.params.authkey, 'test-auth-key');
    } finally {
        axios.defaults.adapter = originalAdapter;
        for (const key of keys) {
            if (typeof originalEnv[key] === 'undefined') delete process.env[key];
            else process.env[key] = originalEnv[key];
        }
    }
});

test('password reset grant is bound to account, phone, and submitted code', () => {
    const originalSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'test-reset-grant-secret';

    try {
        const account = { _id: 'account-1' };
        issuePasswordResetGrant(account, { phone: '9876543210', code: '123456' });

        assert.match(account.passwordResetGrantDigest, /^[a-f0-9]{64}$/);
        assert.equal(account.passwordResetGrantDigest.includes('123456'), false);
        assert.equal(
            hasValidPasswordResetGrant(account, { phone: '9876543210', code: '123456' }),
            true,
        );
        assert.equal(
            hasValidPasswordResetGrant(account, { phone: '9876543210', code: '654321' }),
            false,
        );
        assert.equal(
            hasValidPasswordResetGrant(account, { phone: '9999999999', code: '123456' }),
            false,
        );

        clearPasswordResetGrant(account);
        assert.equal(
            hasValidPasswordResetGrant(account, { phone: '9876543210', code: '123456' }),
            false,
        );
    } finally {
        if (typeof originalSecret === 'undefined') delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = originalSecret;
    }
});

test('passenger and driver schemas no longer define local password-reset OTP fields', () => {
    for (const model of [Passenger, Driver]) {
        assert.equal(model.schema.path('resetOTP'), undefined);
        assert.equal(model.schema.path('resetOTPExpires'), undefined);
        assert.ok(model.schema.path('passwordResetGrantDigest'));
        assert.ok(model.schema.path('passwordResetGrantExpires'));
    }
});
