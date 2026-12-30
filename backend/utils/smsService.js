const {
    extractRequestId,
    getRequiredMsg91Config,
    isProviderFailure,
    requestMsg91,
    toMsg91Mobile,
} = require('./msg91Client');
const { OTP_PURPOSE } = require('../constants/otpConstants');

const E164_PATTERN = /^\+[1-9]\d{7,14}$/;

const normalizeIndianMobile = (raw) => {
    if (raw == null || raw === '') return null;
    let d = String(raw).replace(/\D/g, '');
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    if (d.length !== 10) return null;
    if (!/^[6-9]/.test(d)) return null;
    return d;
};

const formatPhoneNumber = (phone) => {
    const raw = String(phone || '').trim();
    if (E164_PATTERN.test(raw)) return raw;

    const n = normalizeIndianMobile(phone);
    if (n) return `+91${n}`;
    return raw;
};

const assertValidDestination = (phone) => {
    const to = formatPhoneNumber(phone);
    if (!E164_PATTERN.test(to)) {
        const error = new Error('Phone number must be in E.164 format.');
        error.code = 'INVALID_PHONE_NUMBER';
        throw error;
    }
    return to;
};

const getOtpTemplateEnvKey = (purpose) =>
    purpose === OTP_PURPOSE.PASSWORD_RESET
        ? 'MSG91_PASSWORD_RESET_OTP_TEMPLATE_ID'
        : 'MSG91_REGISTRATION_OTP_TEMPLATE_ID';

const assertMsg91OtpConfig = (purpose = OTP_PURPOSE.MOBILE_VERIFICATION) => {
    const templateEnvKey = getOtpTemplateEnvKey(purpose);
    const config = getRequiredMsg91Config([
        'MSG91_AUTH_KEY',
        'MSG91_SENDER_ID',
        templateEnvKey,
    ]);
    return {
        ...config,
        templateId: config[templateEnvKey],
    };
};

const assertMsg91OtpRetryConfig = () =>
    getRequiredMsg91Config(['MSG91_AUTH_KEY', 'MSG91_SENDER_ID']);

const logMsg91Error = (operation, error) => {
    console.error(
        `[MSG91] ${operation} failed code=${error?.code || 'unknown'} status=${error?.status || 'unknown'} message=${error?.message || 'Unknown error'}`,
    );
};

const createOtpProviderError = (message, code) => {
    const error = new Error(message);
    error.code = code;
    return error;
};

const isInvalidOrExpiredVerification = (errorOrPayload) => {
    const status = Number(errorOrPayload?.status || 0);
    const message = String(
        errorOrPayload?.message ||
        errorOrPayload?.error ||
        errorOrPayload?.providerPayload?.message ||
        '',
    ).toLowerCase();
    return (
        status === 400 ||
        message.includes('invalid otp') ||
        message.includes('otp invalid') ||
        message.includes('otp not') ||
        message.includes('otp expired') ||
        message.includes('expired otp')
    );
};

const otpSuccessResponse = (payload) => ({
    success: true,
    verificationSid: extractRequestId(payload),
    status: 'pending',
});

const sendOTP = async (phone, purpose = OTP_PURPOSE.MOBILE_VERIFICATION) => {
    try {
        const { templateId } = assertMsg91OtpConfig(purpose);
        const mobile = toMsg91Mobile(assertValidDestination(phone));
        const response = await requestMsg91({
            method: 'post',
            url: '/otp',
            authInQuery: true,
            params: {
                template_id: templateId,
                mobile,
                otp_length: 6,
            },
        });

        return otpSuccessResponse(response);
    } catch (error) {
        logMsg91Error('OTP send', error);
        if (error?.code === 'INVALID_PHONE_NUMBER') throw error;
        throw createOtpProviderError('Unable to send verification code.', 'OTP_DELIVERY_FAILED');
    }
};

const resendOTP = async (phone, retryType = 'text') => {
    try {
        assertMsg91OtpRetryConfig();
        const mobile = toMsg91Mobile(assertValidDestination(phone));
        const normalizedRetryType = String(retryType || 'text').toLowerCase() === 'voice'
            ? 'voice'
            : 'text';
        const response = await requestMsg91({
            method: 'get',
            url: '/otp/retry',
            authInQuery: true,
            params: { mobile, retrytype: normalizedRetryType },
        });

        return otpSuccessResponse(response);
    } catch (error) {
        logMsg91Error('OTP retry', error);
        if (error?.code === 'INVALID_PHONE_NUMBER') throw error;
        throw createOtpProviderError('Unable to resend verification code.', 'OTP_DELIVERY_FAILED');
    }
};

const verifyOTP = async (phone, code) => {
    const normalizedCode = String(code || '').trim();
    if (!/^\d{4,10}$/.test(normalizedCode)) return false;

    try {
        assertMsg91OtpConfig();
        const mobile = toMsg91Mobile(assertValidDestination(phone));
        const response = await requestMsg91({
            method: 'get',
            url: '/otp/verify',
            params: { otp: normalizedCode, mobile },
            allowProviderError: true,
        });

        if (isProviderFailure(response)) return false;
        return String(response?.type || response?.status || '').toLowerCase() === 'success';
    } catch (error) {
        if (isInvalidOrExpiredVerification(error)) return false;
        logMsg91Error('OTP verify', error);
        if (error?.code === 'INVALID_PHONE_NUMBER') return false;
        throw createOtpProviderError('Unable to verify code.', 'OTP_VERIFICATION_UNAVAILABLE');
    }
};

module.exports = {
    sendOTP,
    resendOTP,
    verifyOTP,
    formatPhoneNumber,
    normalizeIndianMobile,
};
