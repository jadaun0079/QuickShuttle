const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const Passenger = require('../models/Passenger');
const {
    sendOTP: sendSMS,
    verifyOTP: verifySMSOTP,
    normalizeIndianMobile,
} = require('../utils/smsService');
const {
    clearPasswordResetGrant,
    hasValidPasswordResetGrant,
    issuePasswordResetGrant,
} = require('../utils/passwordResetGrant');
const { isWalletFeatureEnabled } = require('../constants/featureFlags');
const { OTP_PURPOSE } = require('../constants/otpConstants');
const signupEmailVerification = require('../auth/signupEmailVerification');
const { signupEmail } = signupEmailVerification;
const {
    comparePassword,
    isAuthCapacityError,
} = require('../utils/passwordComparePool');
const {
    executeRateLimitedOtpSend,
    isOtpSendThrottleError,
    respondWithOtpThrottleError,
} = require('../utils/otpSendThrottle');

const generateToken = (id, sessionVersion = 0) => {
    return jwt.sign({ id, type: 'passenger', sv: Number(sessionVersion) || 0 }, process.env.JWT_SECRET, {
        expiresIn: process.env.JWT_EXPIRE || '7d',
    });
};

const isStrongPassengerPassword = (password) => {
    const value = String(password || '');
    return (
        value.length >= 8 &&
        /[A-Z]/.test(value) &&
        /\d/.test(value) &&
        /[^A-Za-z0-9]/.test(value)
    );
};

// POST /api/auth/send-otp
const sendOtp = async (req, res) => {
    try {
        const { phone, name, email } = req.body;

        if (!phone) {
            return res.status(400).json({ success: false, message: 'Phone number is required.' });
        }

        const normalizedPhone = normalizeIndianMobile(phone);
        if (!normalizedPhone) {
            return res.status(400).json({
                success: false,
                message: 'Invalid phone number. Use a valid 10-digit Indian mobile number.',
            });
        }

        const displayName = String(name || '').trim();
        if (displayName.length < 2) {
            return res.status(400).json({ success: false, message: 'Passenger name is required.' });
        }

        const emailAddress = signupEmail(email);
        if (!emailAddress) {
            return res.status(400).json({ success: false, message: 'A valid email address is required.' });
        }

        const existingPassenger = await Passenger.exists({ phone: normalizedPhone });
        if (existingPassenger) {
            return res.status(409).json({ success: false, message: 'Account already exists. Please sign in.' });
        }

        if (await Passenger.exists({ email: emailAddress })) {
            return res.status(409).json({ success: false, message: 'This email is already used by another passenger.' });
        }

        await signupEmailVerification.requireProof({ email: emailAddress, phone: normalizedPhone, emailVerificationToken: req.body.emailVerificationToken });
        const otpLimit = await executeRateLimitedOtpSend({
            phone: normalizedPhone,
            send: () => sendSMS(normalizedPhone, OTP_PURPOSE.MOBILE_VERIFICATION),
        });

        return res.status(200).json({
            success: true,
            message: 'OTP sent successfully',
            data: otpLimit,
        });
    } catch (error) {
        if (isOtpSendThrottleError(error)) {
            return respondWithOtpThrottleError(res, error);
        }
        if (error.code === signupEmailVerification.REQUIRED) return res.status(403).json({ success: false, code: error.code, message: error.message });
        return res.status(500).json({ success: false, message: 'Failed to send OTP. Please try again.' });
    }
};

// POST /api/auth/verify-otp
const verifyOtp = async (req, res) => {
    try {
        const { phone, otp, name, email, password, referralCode } = req.body;

        if (!phone || !otp) {
            return res.status(400).json({ success: false, message: 'Phone and OTP are required.' });
        }

        const normalizedPhone = normalizeIndianMobile(phone);
        if (!normalizedPhone) {
            return res.status(400).json({ success: false, message: 'Invalid phone number.' });
        }

        const otpStr = String(otp).trim();
        const displayName = String(name || '').trim();
        const passwordStr = String(password || '');
        const referralCodeStr = String(referralCode || '').toUpperCase().trim();

        if (!displayName || displayName.length < 2) {
            return res.status(400).json({ success: false, message: 'Passenger name is required.' });
        }

        const emailAddress = signupEmail(email);
        if (!emailAddress) {
            return res.status(400).json({ success: false, message: 'A valid email address is required.' });
        }

        if (!isStrongPassengerPassword(passwordStr)) {
            return res.status(400).json({
                success: false,
                message: 'Password must be at least 8 characters and include one capital letter, one number, and one special character.',
            });
        }

        if (await Passenger.exists({ phone: normalizedPhone })) {
            return res.status(409).json({ success: false, message: 'Account already exists. Please sign in.' });
        }

        if (await Passenger.exists({ email: emailAddress })) {
            return res.status(409).json({ success: false, message: 'This email is already used by another passenger.' });
        }

        const emailProof = { email: emailAddress, phone: normalizedPhone, emailVerificationToken: req.body.emailVerificationToken };
        await signupEmailVerification.requireProof(emailProof);
        const isApproved = await verifySMSOTP(normalizedPhone, otpStr);
        if (!isApproved) {
            return res.status(400).json({ success: false, message: 'Invalid or expired OTP.' });
        }

        const finishPassengerSignup = async (verifiedName) => {
            let passenger = await Passenger.findOne({ phone: normalizedPhone }).select('+sessionVersion');

            if (passenger) {
                return res.status(409).json({ success: false, message: 'Account already exists. Please sign in.' });
            }

            if (!passenger) {
                const passwordHash = await bcrypt.hash(passwordStr, 10);
                const verifiedEmail = await signupEmailVerification.requireProof(emailProof, true);
                const createPayload = {
                    name: verifiedName || 'Passenger',
                    phone: normalizedPhone,
                    email: emailAddress,
                    password: passwordHash,
                    emailVerifiedAt: verifiedEmail.verifiedAt,
                };

                passenger = await Passenger.create(createPayload);

                if (referralCodeStr) {
                    const referrer = await Passenger.findOne({
                        referralCode: referralCodeStr,
                    });
                    if (referrer && String(referrer._id) !== String(passenger._id)) {
                        passenger.referredBy = referrer._id;
                        await passenger.save();
                    }
                }
            }

            if (!passenger.isActive) {
                return res.status(403).json({ success: false, message: 'Account has been deactivated.' });
            }

            const token = generateToken(passenger._id, passenger.sessionVersion);

            return res.status(200).json({
                success: true,
                message: 'OTP verified. Login successful.',
                data: {
                    user: {
                        _id: passenger._id,
                        name: passenger.name,
                        phone: passenger.phone,
                        email: passenger.email,
                        emailVerifiedAt: passenger.emailVerifiedAt,
                        ...(isWalletFeatureEnabled()
                            ? { walletBalance: passenger.walletBalance }
                            : {}),
                    },
                    token,
                },
            });
        };

        return await finishPassengerSignup(displayName);
    } catch (error) {
        if (error.code === signupEmailVerification.REQUIRED) return res.status(403).json({ success: false, code: error.code, message: error.message });
        if (error.code === 11000) return res.status(409).json({ success: false, message: 'Account already exists. Please sign in.' });
        return res.status(500).json({ success: false, message: 'OTP verification failed. Please try again.' });
    }
};

// POST /api/auth/passenger-login
const passengerLogin = async (req, res) => {
    try {
        const { phone, password } = req.body;

        if (!phone || !password) {
            return res.status(400).json({ success: false, message: 'Phone and password are required.' });
        }

        const normalizedPhone = normalizeIndianMobile(phone);
        if (!normalizedPhone) {
            return res.status(400).json({ success: false, message: 'Invalid phone number.' });
        }

        const passenger = await Passenger.findOne({ phone: normalizedPhone })
            .select('_id name phone email profilePhoto walletBalance isActive +password +sessionVersion')
            .lean();
        if (!passenger) {
            return res.status(401).json({ success: false, message: 'User not found.' });
        }

        if (!passenger.isActive) {
            return res.status(403).json({ success: false, message: 'Account has been deactivated.' });
        }

        if (!passenger.password) {
            return res.status(400).json({ success: false, message: 'Password not set. Please use "Forgot Password" to set a new password.' });
        }

        const isMatch = await comparePassword(password, passenger.password);
        if (!isMatch) {
            return res.status(401).json({ success: false, message: 'User not found.' });
        }

        const token = generateToken(passenger._id, passenger.sessionVersion);

        return res.status(200).json({
            success: true,
            message: 'Login successful.',
            data: {
                user: {
                    _id: passenger._id,
                    name: passenger.name,
                    phone: passenger.phone,
                    email: passenger.email,
                    ...(isWalletFeatureEnabled()
                        ? { walletBalance: passenger.walletBalance }
                        : {}),
                    profilePhoto: passenger.profilePhoto,
                },
                token,
            },
        });
    } catch (error) {
        if (isAuthCapacityError(error)) {
            const retryAfterSeconds = Number(error.retryAfterSeconds) || 2;
            res.set('Retry-After', String(retryAfterSeconds));
            return res.status(503).json({
                success: false,
                code: 'AUTH_BUSY',
                message: 'Login traffic is high. Retrying shortly.',
                retryAfterSeconds,
            });
        }
        return res.status(500).json({ success: false, message: 'Login failed.' });
    }
};

// POST /api/auth/passenger-logout
const passengerLogout = async (req, res) => {
    try {
        const passengerId = req.user?._id;
        if (passengerId) {
            const passenger = await Passenger.findById(passengerId).select(
                '+sessionVersion +fcmToken +expoPushToken',
            );
            if (passenger) {
                passenger.sessionVersion = (Number(passenger.sessionVersion) || 0) + 1;
                passenger.fcmToken = null;
                passenger.expoPushToken = null;
                await passenger.save();
            }
        }

        return res.status(200).json({
            success: true,
            message: 'Logged out successfully. Session expired.',
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: 'Logout failed.', error: error.message });
    }
};

// POST /api/auth/passenger/forgot-password/send-otp
const passengerForgotPasswordSendOtp = async (req, res) => {
    try {
        const { phone } = req.body;
        if (!phone) {
            return res.status(400).json({ success: false, message: 'Phone number is required.' });
        }

        const normalizedPhone = normalizeIndianMobile(phone);
        if (!normalizedPhone) {
            return res.status(400).json({ success: false, message: 'Invalid phone number.' });
        }

        const passenger = await Passenger.findOne({ phone: normalizedPhone }).select(
            '+passwordResetGrantDigest +passwordResetGrantExpires',
        );
        if (!passenger) {
            return res.status(404).json({ success: false, message: 'Passenger account not found.' });
        }

        if (!passenger.isActive) {
            return res.status(403).json({ success: false, message: 'Account has been deactivated.' });
        }

        clearPasswordResetGrant(passenger);
        await passenger.save();

        const otpLimit = await executeRateLimitedOtpSend({
            phone: normalizedPhone,
            send: () => sendSMS(normalizedPhone, OTP_PURPOSE.PASSWORD_RESET),
        });

        return res.status(200).json({
            success: true,
            message: 'OTP sent successfully.',
            data: otpLimit,
        });
    } catch (error) {
        if (isOtpSendThrottleError(error)) {
            return respondWithOtpThrottleError(res, error);
        }
        return res.status(500).json({ success: false, message: 'Failed to send forgot-password OTP. Please try again.' });
    }
};

// POST /api/auth/passenger/forgot-password/verify-otp
const passengerForgotPasswordVerifyOtp = async (req, res) => {
    try {
        const { phone, otp } = req.body;
        if (!phone || !otp) {
            return res.status(400).json({ success: false, message: 'Phone and OTP are required.' });
        }

        const normalizedPhone = normalizeIndianMobile(phone);
        if (!normalizedPhone) {
            return res.status(400).json({ success: false, message: 'Invalid phone number.' });
        }

        const passenger = await Passenger.findOne({ phone: normalizedPhone }).select(
            '+passwordResetGrantDigest +passwordResetGrantExpires',
        );

        if (!passenger) {
            return res.status(400).json({ success: false, message: 'Invalid or expired OTP.' });
        }

        if (!passenger.isActive) {
            return res.status(403).json({ success: false, message: 'Account has been deactivated.' });
        }

        const isApproved = await verifySMSOTP(normalizedPhone, otp);
        if (!isApproved) {
            return res.status(400).json({ success: false, message: 'Invalid or expired OTP.' });
        }

        issuePasswordResetGrant(passenger, { phone: normalizedPhone, code: otp });
        await passenger.save();

        return res.status(200).json({ success: true, message: 'OTP verified successfully.' });
    } catch (error) {
        return res.status(500).json({ success: false, message: 'OTP verification failed. Please try again.' });
    }
};

// POST /api/auth/passenger/forgot-password/reset
const passengerForgotPasswordReset = async (req, res) => {
    try {
        const { phone, otp, newPassword } = req.body;
        if (!phone || !otp || !newPassword) {
            return res.status(400).json({ success: false, message: 'Phone, OTP, and newPassword are required.' });
        }

        if (!isStrongPassengerPassword(newPassword)) {
            return res.status(400).json({
                success: false,
                message: 'New password must be at least 8 characters and include one capital letter, one number, and one special character.',
            });
        }

        const normalizedPhone = normalizeIndianMobile(phone);
        if (!normalizedPhone) {
            return res.status(400).json({ success: false, message: 'Invalid phone number.' });
        }

        const passenger = await Passenger.findOne({ phone: normalizedPhone }).select(
            '+password +sessionVersion +passwordResetGrantDigest +passwordResetGrantExpires',
        );

        if (!passenger) {
            return res.status(400).json({ success: false, message: 'Invalid or expired OTP.' });
        }

        if (!passenger.isActive) {
            return res.status(403).json({ success: false, message: 'Account has been deactivated.' });
        }

        const hasResetApproval = hasValidPasswordResetGrant(passenger, {
            phone: normalizedPhone,
            code: otp,
        }) || await verifySMSOTP(normalizedPhone, otp);
        if (!hasResetApproval) {
            return res.status(400).json({ success: false, message: 'Invalid or expired OTP.' });
        }

        passenger.password = await bcrypt.hash(newPassword, 10);
        clearPasswordResetGrant(passenger);
        passenger.sessionVersion = (Number(passenger.sessionVersion) || 0) + 1;
        await passenger.save();

        return res.status(200).json({
            success: true,
            message: 'Password reset successful. Please login with your new password.',
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: 'Password reset failed. Please try again.' });
    }
};

module.exports = {
    sendOtp,
    verifyOtp,
    passengerLogin,
    passengerLogout,
    passengerForgotPasswordSendOtp,
    passengerForgotPasswordVerifyOtp,
    passengerForgotPasswordReset,
};
