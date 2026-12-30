const crypto = require('crypto');

const PASSWORD_RESET_GRANT_TTL_MS = 10 * 60 * 1000;

const getGrantSecret = () => {
    const secret = String(
        process.env.OTP_RESET_GRANT_SECRET || process.env.JWT_SECRET || '',
    ).trim();
    if (!secret) {
        throw new Error('OTP_RESET_GRANT_SECRET or JWT_SECRET must be configured.');
    }
    return secret;
};

const createGrantDigest = ({ accountId, phone, code }) =>
    crypto
        .createHmac('sha256', getGrantSecret())
        .update(`${String(accountId)}\u0000${String(phone)}\u0000${String(code).trim()}`)
        .digest('hex');

const safeDigestEqual = (left, right) => {
    const leftBuffer = Buffer.from(String(left || ''), 'utf8');
    const rightBuffer = Buffer.from(String(right || ''), 'utf8');
    return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
};

const issuePasswordResetGrant = (account, { phone, code }) => {
    account.passwordResetGrantDigest = createGrantDigest({
        accountId: account._id,
        phone,
        code,
    });
    account.passwordResetGrantExpires = new Date(Date.now() + PASSWORD_RESET_GRANT_TTL_MS);
};

const clearPasswordResetGrant = (account) => {
    account.passwordResetGrantDigest = undefined;
    account.passwordResetGrantExpires = undefined;
};

const hasValidPasswordResetGrant = (account, { phone, code }) => {
    if (!account?.passwordResetGrantDigest || !account?.passwordResetGrantExpires) return false;
    if (account.passwordResetGrantExpires.getTime() <= Date.now()) return false;

    const submittedDigest = createGrantDigest({
        accountId: account._id,
        phone,
        code,
    });
    return safeDigestEqual(account.passwordResetGrantDigest, submittedDigest);
};

module.exports = {
    clearPasswordResetGrant,
    hasValidPasswordResetGrant,
    issuePasswordResetGrant,
};
