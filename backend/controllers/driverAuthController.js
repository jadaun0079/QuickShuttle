const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const Driver = require('../models/Driver');
const { getIO, emitToDriver } = require('../utils/socket');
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
const { OTP_PURPOSE } = require('../constants/otpConstants');
const {
    executeRateLimitedOtpSend,
    isOtpSendThrottleError,
    respondWithOtpThrottleError,
} = require('../utils/otpSendThrottle');

const DEFAULT_DRIVER_PHONE = '1234567890';
const DEFAULT_DRIVER_PASSWORD = '123456';
const isDevDefaultDriverLoginEnabled = () =>
    process.env.NODE_ENV !== 'production' &&
    process.env.ALLOW_DEV_DEFAULT_DRIVER_LOGIN === 'true';

// ─── Helper: Generate JWT with type tag ───
const generateToken = (id, sessionVersion = 0) => {
    return jwt.sign({ id, type: 'driver', sv: Number(sessionVersion) || 0 }, process.env.JWT_SECRET, {
        expiresIn: process.env.JWT_EXPIRE || '7d',
    });
};

const emitDriverStatusUpdated = ({ driverId, isOnline, source }) => {
    const payload = {
        driverId: String(driverId),
        isOnline: isOnline === true,
        source: source || 'backend',
        updatedAt: new Date().toISOString(),
    };

    emitToDriver(String(driverId), 'driver:status_updated', payload);

    try {
        const io = getIO();
        io.emit('driver:status_updated', payload);
    } catch (statusEmitErr) {
        console.warn('[SOCKET] driver:status_updated fallback emit failed:', statusEmitErr.message);
    }
};

// ═══════════════════════════════════════════════
//  POST /api/auth/driver-login  (Phone + Password)
// ═══════════════════════════════════════════════
const driverLogin = async (req, res) => {
    try {
        const { phone, password } = req.body;

        if (!phone || !password) {
            return res.status(400).json({ success: false, message: 'Phone and password are required.' });
        }

        const normalizedPhone = normalizeIndianMobile(phone);
        if (!normalizedPhone) {
            return res.status(400).json({ success: false, message: 'Invalid phone number.' });
        }

        let driver = await Driver.findOne({
            phone: { $in: [normalizedPhone, `+91${normalizedPhone}`, `+91 ${normalizedPhone}`, `91${normalizedPhone}`] },
        }).select('+password +sessionVersion');

        // If found with non-normalized phone, fix it in DB for future lookups
        if (driver && driver.phone !== normalizedPhone) {
            driver.phone = normalizedPhone;
            await driver.save();
        }

        // Local testing helper disabled by default; never enabled in production.
        if (
            !driver &&
            isDevDefaultDriverLoginEnabled() &&
            normalizedPhone === DEFAULT_DRIVER_PHONE &&
            password === DEFAULT_DRIVER_PASSWORD
        ) {
            const hashedPassword = await bcrypt.hash(DEFAULT_DRIVER_PASSWORD, 10);
            driver = await Driver.create({
                name: 'Default Driver',
                phone: DEFAULT_DRIVER_PHONE,
                password: hashedPassword,
                driverDetails: { isAvailable: true },
            });
        }

        if (!driver) {
            return res.status(401).json({ success: false, message: 'User not found.' });
        }

        if (!driver.isActive) {
            return res.status(403).json({ success: false, message: 'Account has been deactivated. Contact admin.' });
        }

        const isMatch = await bcrypt.compare(password, driver.password);
        if (!isMatch) {
            return res.status(401).json({ success: false, message: 'User not found.' });
        }

        driver.isOnline = true;
        if (!driver.driverDetails) driver.driverDetails = {};
        driver.driverDetails.isAvailable = true;
        await driver.save();

        emitDriverStatusUpdated({
            driverId: driver._id,
            isOnline: true,
            source: 'api/auth/driver-login',
        });

        const token = generateToken(driver._id, driver.sessionVersion);

        res.status(200).json({
            success: true,
            message: 'Driver login successful.',
            data: {
                user: {
                    _id: driver._id,
                    name: driver.name,
                    phone: driver.phone,
                    email: driver.email,
                    profilePhoto: driver.profilePhoto || null,
                    isOnline: driver.isOnline === true,
                    isActive: driver.isActive ?? true,
                    driverDetails: driver.driverDetails,
                },
                token,
            },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Driver login failed.', error: error.message });
    }
};

// ═══════════════════════════════════════════════
//  POST /api/auth/driver/forgot-password/send-otp
// ═══════════════════════════════════════════════
const driverForgotPasswordSendOtp = async (req, res) => {
    try {
        const { phone } = req.body;
        if (!phone) {
            return res.status(400).json({ success: false, message: 'Phone number is required.' });
        }

        const normalizedPhone = normalizeIndianMobile(phone);
        if (!normalizedPhone) {
            return res.status(400).json({ success: false, message: 'Invalid phone number.' });
        }

        const driver = await Driver.findOne({ phone: normalizedPhone }).select(
            '+passwordResetGrantDigest +passwordResetGrantExpires',
        );
        if (!driver) {
            return res.status(404).json({ success: false, message: 'Driver account not found.' });
        }

        if (!driver.isActive) {
            return res.status(403).json({ success: false, message: 'Account has been deactivated.' });
        }

        clearPasswordResetGrant(driver);
        await driver.save();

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

// ═══════════════════════════════════════════════
//  POST /api/auth/driver/forgot-password/verify-otp
// ═══════════════════════════════════════════════
const driverForgotPasswordVerifyOtp = async (req, res) => {
    try {
        const { phone, otp } = req.body;
        if (!phone || !otp) {
            return res.status(400).json({ success: false, message: 'Phone and OTP are required.' });
        }

        const normalizedPhone = normalizeIndianMobile(phone);
        if (!normalizedPhone) {
            return res.status(400).json({ success: false, message: 'Invalid phone number.' });
        }

        const driver = await Driver.findOne({ phone: normalizedPhone }).select(
            '+passwordResetGrantDigest +passwordResetGrantExpires',
        );

        if (!driver) {
            return res.status(400).json({ success: false, message: 'Invalid or expired OTP.' });
        }

        if (!driver.isActive) {
            return res.status(403).json({ success: false, message: 'Account has been deactivated.' });
        }

        const isApproved = await verifySMSOTP(normalizedPhone, otp);
        if (!isApproved) {
            return res.status(400).json({ success: false, message: 'Invalid or expired OTP.' });
        }

        issuePasswordResetGrant(driver, { phone: normalizedPhone, code: otp });
        await driver.save();

        return res.status(200).json({ success: true, message: 'OTP verified successfully.' });
    } catch (error) {
        return res.status(500).json({ success: false, message: 'OTP verification failed. Please try again.' });
    }
};

// ═══════════════════════════════════════════════
//  POST /api/auth/driver/forgot-password/reset
// ═══════════════════════════════════════════════
const driverForgotPasswordReset = async (req, res) => {
    try {
        const { phone, otp, newPassword } = req.body;
        if (!phone || !otp || !newPassword) {
            return res.status(400).json({ success: false, message: 'Phone, OTP, and newPassword are required.' });
        }

        if (String(newPassword).length < 6) {
            return res.status(400).json({ success: false, message: 'New password must be at least 6 characters.' });
        }

        const normalizedPhone = normalizeIndianMobile(phone);
        if (!normalizedPhone) {
            return res.status(400).json({ success: false, message: 'Invalid phone number.' });
        }

        const driver = await Driver.findOne({ phone: normalizedPhone }).select(
            '+password +sessionVersion +passwordResetGrantDigest +passwordResetGrantExpires',
        );

        if (!driver) {
            return res.status(400).json({ success: false, message: 'Invalid or expired OTP.' });
        }

        if (!driver.isActive) {
            return res.status(403).json({ success: false, message: 'Account has been deactivated.' });
        }

        const hasResetApproval = hasValidPasswordResetGrant(driver, {
            phone: normalizedPhone,
            code: otp,
        }) || await verifySMSOTP(normalizedPhone, otp);
        if (!hasResetApproval) {
            return res.status(400).json({ success: false, message: 'Invalid or expired OTP.' });
        }

        driver.password = await bcrypt.hash(newPassword, 10);
        clearPasswordResetGrant(driver);
        driver.sessionVersion = (Number(driver.sessionVersion) || 0) + 1;
        await driver.save();

        return res.status(200).json({
            success: true,
            message: 'Password reset successful. Please login with your new password.',
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: 'Password reset failed. Please try again.' });
    }
};

// ═══════════════════════════════════════════════
//  POST /api/auth/driver-logout
// ═══════════════════════════════════════════════
const driverLogout = async (req, res) => {
    try {
        const driver = await Driver.findById(req.user._id).select('+sessionVersion');
        if (!driver) {
            return res.status(404).json({ success: false, message: 'Driver not found.' });
        }

        driver.isOnline = false;
        driver.fcmToken = '';
        driver.expoPushToken = '';
        if (!driver.driverDetails) driver.driverDetails = {};
        driver.driverDetails.isAvailable = false;
        driver.sessionVersion = (Number(driver.sessionVersion) || 0) + 1;
        await driver.save();

        emitDriverStatusUpdated({
            driverId: driver._id,
            isOnline: false,
            source: 'api/auth/driver-logout',
        });

        return res.status(200).json({
            success: true,
            message: 'Driver logged out successfully. Session expired.',
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: 'Driver logout failed.', error: error.message });
    }
};

module.exports = {
    driverLogin,
    driverForgotPasswordSendOtp,
    driverForgotPasswordVerifyOtp,
    driverForgotPasswordReset,
    driverLogout,
};
