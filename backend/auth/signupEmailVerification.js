const crypto = require('node:crypto');
const Verification = require('../models/SignupEmailVerification');
const Passenger = require('../models/Passenger');
const { normalizeIndianMobile } = require('../utils/smsService');
const { sendEmailVerificationOTP } = require('../utils/emailService');
const { executeRateLimitedOtpSend, isOtpSendThrottleError, respondWithOtpThrottleError } = require('../utils/otpSendThrottle');

const CODE_TTL_MS = 5 * 60 * 1000;
const PROOF_TTL_MS = 20 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const REQUIRED = 'SIGNUP_EMAIL_VERIFICATION_REQUIRED';
const signupEmail = (email) => {
    const value = typeof email === 'string' ? email.trim().toLowerCase() : '';
    return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
};
const fail = (message, statusCode = 400, code) => { throw Object.assign(new Error(message), { statusCode, code }); };
const digest = (id, value) => {
    const secret = String(process.env.JWT_SECRET || '');
    if (!secret) throw new Error('JWT_SECRET must be configured.');
    return crypto.createHmac('sha256', secret).update(`signup-email\0${id}\0${value}`).digest('hex');
};
const respond = (res, error, fallback) => {
    if (isOtpSendThrottleError(error)) return respondWithOtpThrottleError(res, error);
    return res.status(error.statusCode || 503).json({ success: false, ...(error.code && { code: error.code }), message: error.statusCode ? error.message : fallback });
};
async function contacts(body) {
    const email = signupEmail(body.email), phone = normalizeIndianMobile(body.phone);
    if (!email || !phone) fail('Enter a valid email address and mobile number.');
    if (await Passenger.exists({ phone })) fail('Account already exists. Please sign in.', 409);
    if (await Passenger.exists({ email })) fail('This email is already used by another passenger.', 409);
    return { email, phone };
}
async function send(req, res) {
    try {
        const contact = await contacts(req.body);
        let challenge;
        const metadata = await executeRateLimitedOtpSend({ phone: `signup-email-phone:${contact.phone}`, send: async () => {
            await executeRateLimitedOtpSend({ phone: `signup-email:${contact.email}`, send: async () => {
                const otp = String(crypto.randomInt(100000, 1000000));
                const nonce = crypto.randomBytes(16).toString('hex');
                const otpDigest = `${nonce}.${digest(nonce, otp)}`;
                challenge = await Verification.findOneAndUpdate(contact, {
                    $set: { otpDigest, attempts: 0, expiresAt: new Date(Date.now() + CODE_TTL_MS) },
                    $unset: { proofDigest: 1, verifiedAt: 1 },
                }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true });
                try { await sendEmailVerificationOTP(contact.email, otp); }
                catch (error) { await Verification.deleteOne({ _id: challenge._id, otpDigest }); throw error; }
            } });
        } });
        return res.json({ success: true, message: 'Verification code sent to your email.', data: {
            ...metadata, challengeId: String(challenge._id), expiresAt: challenge.expiresAt,
        } });
    } catch (error) { return respond(res, error, 'Email code could not be sent. Please try again.'); }
}
async function verify(req, res) {
    try {
        const contact = await contacts(req.body), { challengeId, otp } = req.body;
        if (!/^[a-f\d]{24}$/i.test(String(challengeId || '')) || !/^\d{6}$/.test(String(otp || ''))) fail('Enter the 6-digit email code.');
        const filter = { _id: challengeId, ...contact, verifiedAt: null, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_ATTEMPTS } };
        const challenge = await Verification.findOneAndUpdate(filter, { $inc: { attempts: 1 } }, { returnDocument: 'after' }).select('+otpDigest').lean();
        if (!challenge?.otpDigest) fail('Email code expired or attempt limit reached. Request a new code.');
        const [nonce, stored] = challenge.otpDigest.split('.');
        const expected = digest(nonce, String(otp));
        if (stored.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(stored), Buffer.from(expected))) fail('Incorrect email code. Please try again.');
        const proof = crypto.randomBytes(32).toString('hex'), verifiedAt = new Date(), expiresAt = new Date(Date.now() + PROOF_TTL_MS);
        const updated = await Verification.updateOne({ _id: challenge._id, otpDigest: challenge.otpDigest, verifiedAt: null, expiresAt: { $gt: new Date() } }, {
            $set: { proofDigest: digest(challenge._id, proof), verifiedAt, expiresAt }, $unset: { otpDigest: 1 },
        });
        if (updated.modifiedCount !== 1) fail('Email code changed or was already used. Request a new code.');
        return res.json({ success: true, message: 'Email verified.', data: { emailVerificationToken: `${challenge._id}.${proof}`, expiresAt } });
    } catch (error) { return respond(res, error, 'Email verification is unavailable. Please try again.'); }
}
async function requireProof({ email, phone, emailVerificationToken }, consume = false) {
    if (typeof emailVerificationToken !== 'string' || !/^[a-f\d]{24}\.[a-f\d]{64}$/i.test(emailVerificationToken)) fail('Verify your email address before continuing.', 403, REQUIRED);
    const [id, proof] = emailVerificationToken.split('.');
    const filter = { _id: id, email, phone, proofDigest: digest(id, proof), verifiedAt: { $ne: null }, expiresAt: { $gt: new Date() } };
    const record = await (consume ? Verification.findOneAndDelete(filter) : Verification.findOne(filter)).lean();
    if (!record) fail('Email verification expired or details changed. Verify your email again.', 403, REQUIRED);
    return record;
}
module.exports = { send, verify, requireProof, signupEmail, REQUIRED };
