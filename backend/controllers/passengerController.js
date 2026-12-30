const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const Passenger = require('../models/Passenger');
const Booking = require('../models/Booking');
const WalletTransaction = require('../models/WalletTransaction');
const { attachWalletTransactionContexts } = require('../wallet/transactionContext');
const { isWalletFeatureEnabled } = require('../constants/featureFlags');
const Review = require('../models/Review');
const Driver = require('../models/Driver');
const Route = require('../models/Route');
const JourneyInstance = require('../models/JourneyInstance');
const TripShareToken = require('../models/TripShareToken');
const { findPassengerTrackingBooking } = require('../utils/passengerTrackingAccess');
const Message = require('../models/Message');
const ChatBlock = require('../models/ChatBlock');
const ChatReport = require('../models/ChatReport');
const Schedule = require('../models/Schedule');
const PassengerNotification = require('../models/PassengerNotification');
const SupportRequest = require('../models/SupportRequest');
const { presentPassengerNotification } = require('../utils/passengerNotificationPresenter');
const {
    createPhonePeTransactionId,
    initiatePhonePePayment,
    initiatePhonePeSdkPayment,
} = require('../utils/phonePeClient');
const { PHONEPE_CHECKOUT_MODE } = require('../constants/paymentConstants');
const {
    TOPUP_MIN_RUPEES,
    TOPUP_MAX_RUPEES,
    completeWalletTopup,
} = require('../utils/walletTopupHelpers');
const {
    sendOTP: sendSMS,
    verifyOTP: verifySMSOTP,
    normalizeIndianMobile,
} = require('../utils/smsService');
const {
    sendEmailVerificationOTP,
    sendEmergencyAlert,
} = require('../utils/emailService');
const { runMongoTransaction, withSession, withSessionOptions } = require('../utils/mongoTransaction');

// ─── Helper: public asset URL ───
const toPublicAssetUrl = (req, storedPath) => {
    const raw = String(storedPath || '').trim();
    if (!raw) return null;
    if (/^https?:\/\//i.test(raw)) return raw;

    const normalized = raw.replace(/\\/g, '/').replace(/^\/+/, '');
    const withLeadingSlash = normalized.startsWith('uploads/')
        ? `/${normalized}`
        : `/${normalized}`;
    return withLeadingSlash;
};

const PASSENGER_PROFILE_UPLOAD_RELATIVE_DIR = 'uploads/passenger-profiles';
const PASSENGER_PROFILE_UPLOAD_ROOT = path.resolve(
    __dirname,
    '..',
    PASSENGER_PROFILE_UPLOAD_RELATIVE_DIR,
);

const toStoredPassengerProfilePhotoPath = (filename) =>
    `/${PASSENGER_PROFILE_UPLOAD_RELATIVE_DIR}/${filename}`;

const resolvePassengerProfilePhotoFilePath = (storedPath) => {
    const raw = String(storedPath || '').trim();
    if (!raw) return null;

    let pathname = raw.replace(/\\/g, '/');
    if (/^https?:\/\//i.test(pathname)) {
        try {
            pathname = new URL(pathname).pathname;
        } catch {
            return null;
        }
    }

    const marker = `${PASSENGER_PROFILE_UPLOAD_RELATIVE_DIR}/`;
    const markerIndex = pathname.indexOf(marker);
    if (markerIndex < 0) return null;

    const relativePath = pathname
        .slice(markerIndex)
        .split('?')[0]
        .split('#')[0]
        .replace(/^\/+/, '');
    const absolutePath = path.resolve(__dirname, '..', relativePath);
    const isInsideUploadRoot =
        absolutePath !== PASSENGER_PROFILE_UPLOAD_ROOT &&
        absolutePath.startsWith(`${PASSENGER_PROFILE_UPLOAD_ROOT}${path.sep}`);

    return isInsideUploadRoot ? absolutePath : null;
};

const unlinkLocalFile = async (absolutePath) => {
    if (!absolutePath) return;
    try {
        await fs.promises.unlink(absolutePath);
    } catch (error) {
        if (error.code !== 'ENOENT') {
            console.warn('Failed to delete profile photo:', error.message);
        }
    }
};

const deletePassengerProfilePhotoFile = async (storedPath) => {
    const absolutePath = resolvePassengerProfilePhotoFilePath(storedPath);
    await unlinkLocalFile(absolutePath);
};

const cleanupUploadedPassengerProfilePhoto = async (filePath) => {
    if (!filePath) return;
    const absolutePath = path.resolve(filePath);
    const isInsideUploadRoot =
        absolutePath !== PASSENGER_PROFILE_UPLOAD_ROOT &&
        absolutePath.startsWith(`${PASSENGER_PROFILE_UPLOAD_ROOT}${path.sep}`);
    if (!isInsideUploadRoot) return;
    await unlinkLocalFile(absolutePath);
};

const CONTACT_OTP_TTL_MS = 5 * 60 * 1000;
const CONTACT_PROFILE_SELECT =
    'name phone email profilePhoto walletBalance savedRoutes emergencyContact referralCode gender city dateOfBirth offerPushEnabled';

const generateEmailOTPCode = () => Math.floor(100000 + Math.random() * 900000).toString();

const normalizeContactType = (type) => {
    const value = String(type || '').trim().toLowerCase();
    return value === 'email' || value === 'phone' ? value : null;
};

const normalizeEmailAddress = (email) => {
    const value = String(email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return null;
    return value;
};

const publicPassengerProfile = (req, passenger) => {
    const data = passenger.toObject();
    data.profilePhoto = toPublicAssetUrl(req, data.profilePhoto);
    if (!isWalletFeatureEnabled()) delete data.walletBalance;
    return data;
};

const clearPassengerContactOtp = (passenger) => {
    passenger.contactUpdateType = null;
    passenger.contactUpdateValue = '';
    passenger.contactUpdateOTP = undefined;
    passenger.contactUpdateOTPExpires = undefined;
};

const getNormalizedContactValue = (type, value) => {
    if (type === 'phone') return normalizeIndianMobile(value);
    if (type === 'email') return normalizeEmailAddress(value);
    return null;
};

const sendContactOtpMessage = async ({ type, value, otp }) => {
    if (type === 'phone') {
        return sendSMS(value);
    }

    await sendEmailVerificationOTP(value, otp);
    return { success: true };
};

const getContactDeliveryCode = (type) =>
    type === 'email' ? 'EMAIL_DELIVERY_UNAVAILABLE' : 'SMS_DELIVERY_UNAVAILABLE';

// ═══════════════════════════════════════════════
//  MODULE 2: Passenger Profile CRUD
// ═══════════════════════════════════════════════

// GET /api/app/profile
const getPassengerProfile = async (req, res) => {
    try {
        const passenger = await Passenger.findById(req.user._id)
            .select(CONTACT_PROFILE_SELECT);

        if (!passenger) {
            return res.status(404).json({ success: false, message: 'Passenger not found.' });
        }

        res.status(200).json({ success: true, data: publicPassengerProfile(req, passenger) });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to fetch profile.', error: error.message });
    }
};

// PUT /api/app/profile
const updatePassengerProfile = async (req, res) => {
    try {
        const { name, gender, city, dateOfBirth } = req.body;
        const updatePayload = {};

        if (name !== undefined) updatePayload.name = String(name).trim();
        if (gender !== undefined) updatePayload.gender = String(gender).trim();
        if (city !== undefined) updatePayload.city = String(city).trim();
        if (dateOfBirth !== undefined) updatePayload.dateOfBirth = String(dateOfBirth).trim();

        const passenger = await Passenger.findByIdAndUpdate(
            req.user._id,
            updatePayload,
            { returnDocument: "after", runValidators: true }
        ).select(CONTACT_PROFILE_SELECT);

        if (!passenger) {
            return res.status(404).json({ success: false, message: 'Passenger not found.' });
        }

        res.status(200).json({ success: true, message: 'Profile updated.', data: publicPassengerProfile(req, passenger) });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to update profile.', error: error.message });
    }
};

// PUT /api/app/profile/notification-preferences
const updatePassengerNotificationPreferences = async (req, res) => {
    try {
        const { offerPushEnabled } = req.body || {};
        if (typeof offerPushEnabled !== 'boolean') {
            return res.status(400).json({
                success: false,
                message: 'offerPushEnabled must be true or false.',
            });
        }

        const passenger = await Passenger.findByIdAndUpdate(
            req.user._id,
            { offerPushEnabled },
            { returnDocument: 'after', runValidators: true },
        ).select('offerPushEnabled');

        if (!passenger) {
            return res.status(404).json({ success: false, message: 'Passenger not found.' });
        }

        return res.status(200).json({
            success: true,
            message: 'Notification preferences updated.',
            data: { offerPushEnabled: passenger.offerPushEnabled === true },
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: 'Failed to update notification preferences.',
            error: error.message,
        });
    }
};

// POST /api/app/profile/contact/send-otp
const sendPassengerContactOtp = async (req, res) => {
    try {
        const type = normalizeContactType(req.body.type);
        const value = getNormalizedContactValue(type, req.body.value);

        if (!type) {
            return res.status(400).json({ success: false, message: 'Contact type must be email or phone.' });
        }

        if (!value) {
            return res.status(400).json({
                success: false,
                message: type === 'phone'
                    ? 'Enter a valid 10-digit Indian mobile number.'
                    : 'Enter a valid email address.',
            });
        }

        const passenger = await Passenger.findById(req.user._id).select(
            `${CONTACT_PROFILE_SELECT} +contactUpdateType +contactUpdateValue +contactUpdateOTP +contactUpdateOTPExpires`,
        );
        if (!passenger) {
            return res.status(404).json({ success: false, message: 'Passenger not found.' });
        }

        if (String(passenger[type] || '').trim().toLowerCase() === value) {
            return res.status(400).json({ success: false, message: `${type === 'phone' ? 'Mobile number' : 'Email'} is already verified.` });
        }

        const duplicateQuery = type === 'phone' ? { phone: value } : { email: value };
        const existing = await Passenger.findOne({ ...duplicateQuery, _id: { $ne: passenger._id } }).select('_id');
        if (existing) {
            return res.status(409).json({
                success: false,
                message: type === 'phone'
                    ? 'This mobile number is already used by another passenger.'
                    : 'This email is already used by another passenger.',
            });
        }

        const otp = type === 'email' ? generateEmailOTPCode() : null;
        passenger.contactUpdateType = type;
        passenger.contactUpdateValue = value;
        passenger.contactUpdateOTP = otp || undefined;
        passenger.contactUpdateOTPExpires = otp
            ? new Date(Date.now() + CONTACT_OTP_TTL_MS)
            : undefined;
        await passenger.save();

        let sendResult = { success: true };
        try {
            sendResult = await sendContactOtpMessage({ type, value, otp });
        } catch (sendError) {
            sendResult = { success: false, error: sendError };
        }

        if (!sendResult.success) {
            clearPassengerContactOtp(passenger);
            await passenger.save();
            return res.status(500).json({
                success: false,
                message: 'OTP could not be sent. Please try again.',
                deliveryCode: getContactDeliveryCode(type),
            });
        }

        return res.status(200).json({
            success: true,
            message: `OTP sent to your ${type === 'phone' ? 'mobile number' : 'email'}.`,
            data: {},
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: 'Failed to send verification OTP. Please try again.' });
    }
};

// POST /api/app/profile/contact/verify-otp
const verifyPassengerContactOtp = async (req, res) => {
    try {
        const type = normalizeContactType(req.body.type);
        const value = getNormalizedContactValue(type, req.body.value);
        const otp = String(req.body.otp || '').trim();

        if (!type || !value || !otp) {
            return res.status(400).json({ success: false, message: 'Contact type, value, and OTP are required.' });
        }

        const passenger = await Passenger.findById(req.user._id).select(
            `${CONTACT_PROFILE_SELECT} +contactUpdateType +contactUpdateValue +contactUpdateOTP +contactUpdateOTPExpires`,
        );
        if (!passenger) {
            return res.status(404).json({ success: false, message: 'Passenger not found.' });
        }

        if (
            passenger.contactUpdateType !== type ||
            passenger.contactUpdateValue !== value
        ) {
            return res.status(400).json({ success: false, message: 'No matching OTP request found. Please request a new OTP.' });
        }

        if (type === 'phone') {
            const isApproved = await verifySMSOTP(value, otp);
            if (!isApproved) {
                return res.status(400).json({ success: false, message: 'Invalid or expired OTP.' });
            }
        } else {
            if (!passenger.contactUpdateOTP || !passenger.contactUpdateOTPExpires) {
                return res.status(400).json({ success: false, message: 'No matching OTP request found. Please request a new OTP.' });
            }
            if (passenger.contactUpdateOTPExpires.getTime() < Date.now()) {
                clearPassengerContactOtp(passenger);
                await passenger.save();
                return res.status(400).json({ success: false, message: 'OTP has expired. Please request a new one.' });
            }
            if (String(passenger.contactUpdateOTP) !== otp) {
                return res.status(400).json({ success: false, message: 'Invalid OTP.' });
            }
        }

        const duplicateQuery = type === 'phone' ? { phone: value } : { email: value };
        const existing = await Passenger.findOne({ ...duplicateQuery, _id: { $ne: passenger._id } }).select('_id');
        if (existing) {
            return res.status(409).json({
                success: false,
                message: type === 'phone'
                    ? 'This mobile number is already used by another passenger.'
                    : 'This email is already used by another passenger.',
            });
        }

        passenger[type] = value;
        clearPassengerContactOtp(passenger);
        await passenger.save();

        return res.status(200).json({
            success: true,
            message: `${type === 'phone' ? 'Mobile number' : 'Email'} verified and updated.`,
            data: publicPassengerProfile(req, passenger),
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: 'Failed to verify OTP. Please try again.' });
    }
};

// PUT /api/app/profile-photo
const uploadPassengerProfilePhoto = async (req, res) => {
    let profileSaved = false;
    try {
        if (!req.file) {
            return res.status(400).json({ success: false, message: 'Profile photo file is required.' });
        }

        const passenger = await Passenger.findById(req.user._id);
        if (!passenger) {
            await cleanupUploadedPassengerProfilePhoto(req.file.path);
            return res.status(404).json({ success: false, message: 'Passenger not found.' });
        }

        const oldProfilePhoto = passenger.profilePhoto;

        passenger.profilePhoto = toStoredPassengerProfilePhotoPath(req.file.filename);
        await passenger.save();
        profileSaved = true;

        await deletePassengerProfilePhotoFile(oldProfilePhoto);

        const data = passenger.toObject();
        data.profilePhoto = toPublicAssetUrl(req, data.profilePhoto);

        res.status(200).json({ success: true, message: 'Profile photo updated.', data });
    } catch (error) {
        if (!profileSaved) {
            await cleanupUploadedPassengerProfilePhoto(req.file?.path);
        }
        res.status(500).json({ success: false, message: 'Failed to upload profile photo.', error: error.message });
    }
};

// PUT /api/app/change-password
const changePassengerPassword = async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;

        if (!currentPassword || !newPassword) {
            return res.status(400).json({ success: false, message: 'Current password and new password are required.' });
        }

        if (String(newPassword).length < 6) {
            return res.status(400).json({ success: false, message: 'New password must be at least 6 characters.' });
        }

        const passenger = await Passenger.findById(req.user._id).select('+password +sessionVersion');
        if (!passenger) {
            return res.status(404).json({ success: false, message: 'Passenger not found.' });
        }

        if (passenger.password) {
            const isMatch = await bcrypt.compare(currentPassword, passenger.password);
            if (!isMatch) {
                return res.status(401).json({ success: false, message: 'Current password is incorrect.' });
            }
        }

        passenger.password = await bcrypt.hash(newPassword, 10);
        passenger.sessionVersion = (Number(passenger.sessionVersion) || 0) + 1;
        await passenger.save();

        res.status(200).json({ success: true, message: 'Password changed successfully.' });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to change password.', error: error.message });
    }
};

// ═══════════════════════════════════════════════
//  MODULE 4: FCM Push Notifications
// ═══════════════════════════════════════════════

// DELETE /api/app/profile
const deletePassengerProfile = async (req, res) => {
    try {
        const passengerId = req.user._id;
        const passenger = await Passenger.findById(passengerId).select('profilePhoto +sessionVersion +fcmToken +expoPushToken');

        if (!passenger) {
            return res.status(404).json({ success: false, message: 'Passenger not found.' });
        }

        await Promise.all([
            Booking.updateMany(
                { customerId: passengerId, seatNumbers: { $exists: true, $type: 'array' } },
                {
                    $set: {
                        'seatNumbers.$[].passengerName': 'Deleted Passenger',
                        'seatNumbers.$[].passengerAge': 0,
                        'seatNumbers.$[].passengerGender': 'Other',
                    },
                },
            ),
            Review.updateMany({ passengerId }, { $set: { comment: '' } }),
            SupportRequest.updateMany(
                { passengerId },
                {
                    $set: {
                        passengerSnapshot: {
                            passengerId: String(passengerId),
                            name: 'Deleted Passenger',
                            phone: '',
                            email: '',
                            gender: '',
                            city: '',
                        },
                    },
                },
            ),
            PassengerNotification.deleteMany({ passengerId }),
            TripShareToken.deleteMany({ passengerId }),
            Message.deleteMany({ senderId: passengerId, senderType: 'passenger' }),
            ChatBlock.deleteMany({
                $or: [
                    { blockerId: passengerId, blockerType: 'passenger' },
                    { blockedId: passengerId, blockedType: 'passenger' },
                ],
            }),
            ChatReport.deleteMany({
                $or: [
                    { reporterId: passengerId, reporterType: 'passenger' },
                    { reportedId: passengerId, reportedType: 'passenger' },
                ],
            }),
        ]);

        await deletePassengerProfilePhotoFile(passenger.profilePhoto);
        await Passenger.deleteOne({ _id: passengerId });

        return res.status(200).json({
            success: true,
            message: 'Passenger account and personal data deleted successfully.',
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: 'Failed to delete account.', error: error.message });
    }
};

// POST /api/app/fcm-token
const registerFcmToken = async (req, res) => {
    try {
        let fcmToken = String(req.body?.fcmToken || '').trim();
        let expoPushToken = String(req.body?.expoPushToken || '').trim();
        if (req.body?.platform === 'ios') fcmToken = '';

        if (fcmToken.startsWith('ExponentPushToken[') || fcmToken.startsWith('ExpoPushToken[')) {
            if (!expoPushToken) expoPushToken = fcmToken;
            fcmToken = '';
        }

        if (!fcmToken && !expoPushToken) {
            return res.status(400).json({ success: false, message: 'fcmToken or expoPushToken is required.' });
        }

        const updateOps = {
            updatedAt: new Date(),
        };
        if (fcmToken) {
            updateOps.fcmToken = fcmToken;
        } else if (expoPushToken) {
            // When device registers only expoPushToken, clear any stale fcmToken to prevent shadowing
            updateOps.fcmToken = '';
        }
        if (expoPushToken) {
            updateOps.expoPushToken = expoPushToken;
        } else if (req.body?.platform === 'android' && fcmToken) {
            updateOps.expoPushToken = '';
        }

        const passenger = await Passenger.findByIdAndUpdate(req.user._id, updateOps, {
            returnDocument: 'after',
            select: '+fcmToken +expoPushToken',
        });

        return res.status(200).json({
            success: true,
            message: 'FCM token registered.',
            data: {
                hasFcmToken: Boolean(passenger?.fcmToken),
                hasExpoPushToken: Boolean(passenger?.expoPushToken),
            },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to register FCM token.', error: error.message });
    }
};

// ═══════════════════════════════════════════════
//  MODULE 5: Wallet System
// ═══════════════════════════════════════════════

// GET /api/app/wallet
const getWallet = async (req, res) => {
    try {
        const passenger = await Passenger.findById(req.user._id).select('walletBalance');
        if (!passenger) {
            return res.status(404).json({ success: false, message: 'Passenger not found.' });
        }

        const transactions = await WalletTransaction.find({ userId: req.user._id })
            .sort({ createdAt: -1 })
            .limit(20).lean();
        const transactionHistory = await attachWalletTransactionContexts(req.user._id, transactions);

        res.status(200).json({
            success: true,
            data: {
                balance: passenger.walletBalance,
                transactions: transactionHistory,
            },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to fetch wallet.', error: error.message });
    }
};

// POST /api/app/wallet/topup
const createWalletTopupOrder = async (req, res) => {
    try {
        const { amount } = req.body;
        const topupAmount = Number(amount);
        const phonePeCheckoutMode = String(
            req.body.phonePeCheckoutMode || PHONEPE_CHECKOUT_MODE.HOSTED,
        ).trim().toUpperCase();

        if (!Object.values(PHONEPE_CHECKOUT_MODE).includes(phonePeCheckoutMode)) {
            return res.status(400).json({
                success: false,
                message: 'Unsupported PhonePe checkout mode.',
            });
        }

        if (!Number.isFinite(topupAmount) || topupAmount < TOPUP_MIN_RUPEES) {
            return res.status(400).json({
                success: false,
                message: `Minimum top-up amount is ₹${TOPUP_MIN_RUPEES}.`,
            });
        }
        if (topupAmount > TOPUP_MAX_RUPEES) {
            return res.status(400).json({
                success: false,
                message: `Maximum top-up amount is ₹${TOPUP_MAX_RUPEES.toLocaleString('en-IN')}.`,
            });
        }

        const passenger = await Passenger.findById(req.user._id).select('walletBalance phone');
        if (!passenger) {
            return res.status(404).json({ success: false, message: 'Passenger not found.' });
        }

        const merchantTransactionId = createPhonePeTransactionId('QSWT');
        const operationId = `topup:${merchantTransactionId}`;
        const currentBalance = Number(passenger.walletBalance || 0);
        await WalletTransaction.create({
            userId: req.user._id,
            amount: topupAmount,
            type: 'CREDIT',
            reason: 'TOPUP',
            operationId,
            balanceBefore: currentBalance,
            balanceAfter: currentBalance,
            status: 'PENDING',
            phonePeMerchantTransactionId: merchantTransactionId,
        });

        let payment;
        try {
            const initiatePayment = phonePeCheckoutMode === PHONEPE_CHECKOUT_MODE.SDK
                ? initiatePhonePeSdkPayment
                : initiatePhonePePayment;
            payment = await initiatePayment({
                merchantTransactionId,
                merchantUserId: req.user._id,
                amountPaise: Math.round(topupAmount * 100),
                mobileNumber: passenger.phone,
            });
        } catch (error) {
            await WalletTransaction.findOneAndUpdate(
                { operationId },
                { status: 'FAILED', referenceId: error.message },
            );
            throw error;
        }

        res.status(201).json({
            success: true,
            message: 'Top-up order created.',
            data: {
                checkoutMode: payment.checkoutMode,
                merchantTransactionId,
                amount: Math.round(topupAmount * 100),
                amountRupees: topupAmount,
                currency: 'INR',
                ...(payment.paymentUrl ? { paymentUrl: payment.paymentUrl } : {}),
                ...(payment.checkoutMode === PHONEPE_CHECKOUT_MODE.SDK
                    ? {
                        merchantId: payment.merchantId,
                        sdkOrderId: payment.sdkOrderId,
                        sdkToken: payment.sdkToken,
                        sdkEnvironment: payment.sdkEnvironment,
                    }
                    : {}),
            },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to create top-up order.', error: error.message });
    }
};

// POST /api/app/wallet/topup/verify
const verifyWalletTopup = async (req, res) => {
    try {
        const { merchantTransactionId } = req.body;

        if (!merchantTransactionId) {
            return res.status(400).json({
                success: false,
                message: 'merchantTransactionId is required.',
            });
        }

        const result = await completeWalletTopup({
            merchantTransactionId,
            userId: req.user._id,
        });
        if (!result.ok) {
            return res.status(result.statusCode || 400).json({
                success: false,
                message: result.reason,
                pending: Boolean(result.pending),
            });
        }

        res.status(200).json({
            success: true,
            message: result.alreadyCompleted
                ? 'Wallet already topped up for this payment.'
                : 'Wallet topped up successfully.',
            data: {
                balance: result.balance,
                creditedAmount: result.creditedAmount,
            },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Wallet top-up verification failed.', error: error.message });
    }
};

// ═══════════════════════════════════════════════
//  MODULE 6: Driver & Trip Rating
// ═══════════════════════════════════════════════

// POST /api/app/booking/:id/review
const submitReview = async (req, res) => {
    try {
        const { id } = req.params;
        const { rating, comment } = req.body;

        if (!rating || rating < 1 || rating > 5) {
            return res.status(400).json({ success: false, message: 'Rating must be between 1 and 5.' });
        }

        const booking = await Booking.findById(id).populate({
            path: 'scheduleId',
            select: 'driverId busId arrivalDate departureDate',
        });

        if (!booking) {
            return res.status(404).json({ success: false, message: 'Booking not found.' });
        }

        if (String(booking.customerId) !== String(req.user._id)) {
            return res.status(403).json({ success: false, message: 'You can only review your own bookings.' });
        }

        if (!['Confirmed', 'Boarded'].includes(booking.bookingStatus)) {
            return res.status(400).json({ success: false, message: 'Booking must be Confirmed or Boarded to submit a review.' });
        }

        const schedule = booking.scheduleId;
        const tripEnd = schedule?.arrivalDate ? new Date(schedule.arrivalDate) : null;
        if (!tripEnd || Number.isNaN(tripEnd.getTime())) {
            return res.status(400).json({ success: false, message: 'Trip schedule is incomplete.' });
        }
        if (new Date() < tripEnd) {
            return res.status(400).json({
                success: false,
                message: 'You can submit a review only after the trip has ended.',
            });
        }

        const existingReview = await Review.findOne({ bookingId: id });
        if (existingReview) {
            return res.status(409).json({ success: false, message: 'You have already reviewed this booking.' });
        }

        const driverId = schedule?.driverId;
        if (!driverId) {
            return res.status(400).json({ success: false, message: 'No driver found for this booking.' });
        }

        const busId = schedule?.busId || null;

        const review = await Review.create({
            bookingId: id,
            passengerId: req.user._id,
            driverId,
            scheduleId: schedule._id,
            busId,
            rating: Number(rating),
            comment: comment || '',
        });

        // Recalculate driver average rating
        const driver = await Driver.findById(driverId);
        if (driver) {
            const newTotal = (driver.totalRatings || 0) + 1;
            const newAvg = (((driver.averageRating || 5) * (driver.totalRatings || 0)) + Number(rating)) / newTotal;
            driver.averageRating = Number(Math.min(5, Math.max(1, newAvg)).toFixed(2));
            driver.totalRatings = newTotal;
            await driver.save();
        }

        res.status(201).json({ success: true, message: 'Review submitted.', data: review });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ success: false, message: 'Duplicate review for this booking.' });
        }
        res.status(500).json({ success: false, message: 'Failed to submit review.', error: error.message });
    }
};

// GET /api/app/bus/:busId/reviews (public — list reviews for a bus)
const getBusReviews = async (req, res) => {
    try {
        const { busId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(busId)) {
            return res.status(400).json({ success: false, message: 'Invalid bus id.' });
        }
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
        const skip = (page - 1) * limit;

        const match = { busId: new mongoose.Types.ObjectId(busId) };

        const [agg, reviews, totalCount] = await Promise.all([
            Review.aggregate([
                { $match: match },
                {
                    $group: {
                        _id: null,
                        averageRating: { $avg: '$rating' },
                        count: { $sum: 1 },
                    },
                },
            ]),
            Review.find(match)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .populate('passengerId', 'name')
                .select('rating comment createdAt passengerId')
                .lean(),
            Review.countDocuments(match),
        ]);

        const summary = agg[0] || { averageRating: 0, count: 0 };

        return res.status(200).json({
            success: true,
            data: {
                averageRating: summary.averageRating
                    ? Number(Math.min(5, Math.max(1, summary.averageRating)).toFixed(2))
                    : 0,
                totalCount: summary.count || 0,
                reviews,
                page,
                limit,
                totalPages: Math.ceil(totalCount / limit) || 1,
            },
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to fetch bus reviews.',
            error: error.message,
        });
    }
};

// GET /api/app/bus/:busId/review-eligibility (auth — can this passenger submit a review for this bus?)
const getBusReviewEligibility = async (req, res) => {
    try {
        const { busId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(busId)) {
            return res.status(400).json({ success: false, message: 'Invalid bus id.' });
        }

        const now = new Date();
        const bookings = await Booking.find({
            customerId: req.user._id,
            bookingStatus: { $in: ['Confirmed', 'Boarded'] },
        }).populate({ path: 'scheduleId', select: 'busId arrivalDate' });

        const busBookings = bookings.filter((b) => {
            const sch = b.scheduleId;
            return sch?.busId && String(sch.busId) === String(busId);
        });

        if (busBookings.length === 0) {
            return res.status(200).json({
                success: true,
                data: { canSubmit: false, bookingId: null, reason: 'not_booked' },
            });
        }

        const endedBookings = [];
        let hasUpcomingTrip = false;

        for (const b of busBookings) {
            const sch = b.scheduleId;
            const end = sch?.arrivalDate ? new Date(sch.arrivalDate) : null;
            if (!end || Number.isNaN(end.getTime()) || now < end) {
                hasUpcomingTrip = true;
                continue;
            }
            endedBookings.push(b);
        }

        if (endedBookings.length === 0) {
            return res.status(200).json({
                success: true,
                data: { canSubmit: false, bookingId: null, reason: 'trip_not_ended' },
            });
        }

        const endedIds = endedBookings.map((b) => b._id);
        const existingReviews = await Review.find({ bookingId: { $in: endedIds } })
            .select('bookingId')
            .lean();
        const reviewedIds = new Set(existingReviews.map((r) => String(r.bookingId)));

        const candidate = endedBookings.find((b) => !reviewedIds.has(String(b._id))) || null;

        if (candidate) {
            return res.status(200).json({
                success: true,
                data: {
                    canSubmit: true,
                    bookingId: String(candidate._id),
                    reason: 'eligible',
                },
            });
        }

        return res.status(200).json({
            success: true,
            data: {
                canSubmit: false,
                bookingId: null,
                reason: hasUpcomingTrip ? 'trip_not_ended' : 'already_reviewed',
            },
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to check review eligibility.',
            error: error.message,
        });
    }
};

// GET /api/app/driver/:driverId/rating
const getDriverRating = async (req, res) => {
    try {
        const { driverId } = req.params;
        const driver = await Driver.findById(driverId).select('averageRating totalRatings name');

        if (!driver) {
            return res.status(404).json({ success: false, message: 'Driver not found.' });
        }

        const recentReviews = await Review.find({ driverId })
            .sort({ createdAt: -1 })
            .limit(10)
            .populate('passengerId', 'name')
            .select('rating comment createdAt');

        res.status(200).json({
            success: true,
            data: {
                driverName: driver.name,
                averageRating: driver.averageRating,
                totalRatings: driver.totalRatings,
                recentReviews,
            },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to fetch driver rating.', error: error.message });
    }
};

// ═══════════════════════════════════════════════
//  MODULE 7: Route Subscriptions
// ═══════════════════════════════════════════════

// POST /api/app/subscribe/:routeId
const subscribeRoute = async (req, res) => {
    try {
        const { routeId } = req.params;
        const route = await Route.findById(routeId);
        if (!route) {
            return res.status(404).json({ success: false, message: 'Route not found.' });
        }

        await Passenger.findByIdAndUpdate(req.user._id, {
            $addToSet: { savedRoutes: routeId },
        });

        res.status(200).json({ success: true, message: 'Route subscribed.' });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to subscribe route.', error: error.message });
    }
};

// DELETE /api/app/subscribe/:routeId
const unsubscribeRoute = async (req, res) => {
    try {
        const { routeId } = req.params;
        await Passenger.findByIdAndUpdate(req.user._id, {
            $pull: { savedRoutes: routeId },
        });

        res.status(200).json({ success: true, message: 'Route unsubscribed.' });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to unsubscribe route.', error: error.message });
    }
};

// GET /api/app/subscribed-routes
const getSubscribedRoutes = async (req, res) => {
    try {
        const passenger = await Passenger.findById(req.user._id).select('savedRoutes');
        if (!passenger || !passenger.savedRoutes.length) {
            return res.status(200).json({ success: true, data: [] });
        }

        const routes = await Route.find({ _id: { $in: passenger.savedRoutes }, isActive: true })
            .select('routeName source destination stops baseFare');

        // Find the next upcoming JourneyInstance per route
        const enriched = await Promise.all(
            routes.map(async (route) => {
                const nextJourney = await JourneyInstance.findOne({
                    routeId: route._id,
                    status: { $nin: ['COMPLETED', 'CANCELLED'] },
                    plannedDepartureTime: { $gte: new Date() },
                })
                    .sort({ plannedDepartureTime: 1 })
                    .select('plannedDepartureTime status');

                return {
                    ...route.toObject(),
                    nextJourney: nextJourney || null,
                };
            })
        );

        res.status(200).json({ success: true, data: enriched });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to fetch subscribed routes.', error: error.message });
    }
};

// ═══════════════════════════════════════════════
//  MODULE 11: Trip History Analytics
// ═══════════════════════════════════════════════

// GET /api/app/stats
const getPassengerStats = async (req, res) => {
    try {
        const passengerId = req.user._id;

        const [totals] = await Booking.aggregate([
            { $match: { customerId: passengerId, bookingStatus: { $in: ['Confirmed', 'Boarded'] } } },
            {
                $group: {
                    _id: null,
                    totalTrips: { $sum: 1 },
                    totalSpend: { $sum: '$totalAmount' },
                    avgFare: { $avg: '$totalAmount' },
                },
            },
        ]);

        const [topRoute] = await Booking.aggregate([
            { $match: { customerId: passengerId, bookingStatus: { $in: ['Confirmed', 'Boarded'] } } },
            { $group: { _id: '$scheduleId', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 1 },
            { $lookup: { from: 'schedules', localField: '_id', foreignField: '_id', as: 'schedule' } },
            { $unwind: '$schedule' },
            { $lookup: { from: 'routes', localField: 'schedule.routeId', foreignField: '_id', as: 'route' } },
            { $unwind: '$route' },
            { $project: { routeName: '$route.routeName', count: 1 } },
        ]);

        return res.status(200).json({
            success: true,
            data: {
                totalTrips: totals?.totalTrips || 0,
                totalSpend: totals?.totalSpend || 0,
                avgFare: Number((totals?.avgFare || 0).toFixed(2)),
                mostUsedRoute: topRoute?.routeName || null,
            },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to fetch stats.', error: error.message });
    }
};

// ═══════════════════════════════════════════════
//  MODULE 12: SOS / Emergency Contact + Trip Share
// ═══════════════════════════════════════════════

// PUT /api/app/emergency-contact
const updateEmergencyContact = async (req, res) => {
    try {
        const { name, phone } = req.body;

        const passenger = await Passenger.findByIdAndUpdate(
            req.user._id,
            {
                emergencyContact: {
                    name: String(name || '').trim(),
                    phone: String(phone || '').trim(),
                },
            },
            { returnDocument: "after" }
        ).select('emergencyContact');

        if (!passenger) {
            return res.status(404).json({ success: false, message: 'Passenger not found.' });
        }

        res.status(200).json({ success: true, message: 'Emergency contact updated.', data: passenger.emergencyContact });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to update emergency contact.', error: error.message });
    }
};

// POST /api/app/trip-share
const createTripShareLink = async (req, res) => {
    try {
        const { journeyId, bookingId } = req.body;
        if (!journeyId) {
            return res.status(400).json({ success: false, message: 'journeyId is required.' });
        }

        const instance = mongoose.Types.ObjectId.isValid(journeyId)
            ? await JourneyInstance.findById(journeyId).select('scheduleId plannedDepartureTime').lean()
            : null;
        const scheduleId = instance?.scheduleId || journeyId;
        const schedule = mongoose.Types.ObjectId.isValid(scheduleId)
            ? await Schedule.findById(scheduleId).select('departureDate').lean()
            : null;
        if (!schedule) {
            return res.status(404).json({ success: false, message: 'Journey not found.' });
        }

        const trackingBooking = await findPassengerTrackingBooking({
            passengerId: req.user._id,
            bookingId,
            scheduleId,
            journeyInstanceId: instance?._id || null,
            departure: instance?.plannedDepartureTime || schedule.departureDate,
        });
        if (!trackingBooking) {
            return res.status(403).json({
                success: false,
                message: 'You can share tracking only for your active booked trip.',
            });
        }

        const token = crypto.randomBytes(16).toString('hex');
        const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);

        await TripShareToken.create({
            token,
            journeyId,
            passengerId: req.user._id,
            expiresAt,
        });

        const shareUrl = `${req.protocol}://${req.get('host')}/api/app/share/${token}`;

        res.status(201).json({
            success: true,
            message: 'Trip share link created.',
            data: { shareUrl, token, expiresAt },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to create trip share link.', error: error.message });
    }
};

// GET /api/app/share/:token  (public — no auth)
const sendPassengerSos = async (req, res) => {
    try {
        const { bookingId, journeyId } = req.body || {};
        const passenger = await Passenger.findById(req.user._id).select('name email');

        if (!passenger) {
            return res.status(404).json({ success: false, message: 'Passenger not found.' });
        }

        const passengerEmail = String(passenger.email || '').trim();
        if (!passengerEmail) {
            return res.status(400).json({
                success: false,
                message: 'Please add an email address before using SOS.',
            });
        }

        const bookingQuery = {
            customerId: req.user._id,
            bookingStatus: { $in: ['Confirmed', 'Boarded'] },
        };
        if (bookingId) bookingQuery._id = bookingId;
        if (!bookingId && journeyId) bookingQuery.scheduleId = journeyId;

        const booking = await Booking.findOne(bookingQuery)
            .sort({ createdAt: -1 })
            .populate({
                path: 'scheduleId',
                populate: [
                    { path: 'routeId', select: 'routeName source destination' },
                    { path: 'driverId', select: 'name email' },
                ],
            });

        if (!booking) {
            return res.status(404).json({
                success: false,
                message: 'No active booking found for SOS.',
            });
        }

        const token = crypto.randomBytes(16).toString('hex');
        const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);
        const scheduleId = String(booking.scheduleId?._id || booking.scheduleId || '');

        await TripShareToken.create({
            token,
            journeyId: scheduleId,
            passengerId: req.user._id,
            expiresAt,
        });

        const shareUrl = `${req.protocol}://${req.get('host')}/api/app/share/${token}`;
        const routeName = booking.scheduleId?.routeId?.routeName || 'QuickShuttle trip';
        const payload = {
            passengerName: passenger.name,
            routeName,
            shareUrl,
        };

        const emergencyResult = await sendEmergencyAlert(passengerEmail, payload);
        const driverEmail = booking.scheduleId?.driverId?.email;
        const driverResult = driverEmail
            ? await sendEmergencyAlert(driverEmail, payload)
            : null;

        return res.status(200).json({
            success: true,
            message: 'SOS alert sent.',
            data: {
                shareUrl,
                emergencyContactNotified: Boolean(emergencyResult?.success),
                driverNotified: Boolean(driverResult?.success),
                expiresAt,
            },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to send SOS alert.', error: error.message });
    }
};

const getSharedTripView = async (req, res) => {
    try {
        const { token } = req.params;

        const shareToken = await TripShareToken.findOne({
            token,
            expiresAt: { $gt: new Date() },
        });

        if (!shareToken) {
            return res.status(404).json({ success: false, message: 'Link expired or invalid.' });
        }

        const instance = await JourneyInstance.findById(shareToken.journeyId)
            .populate('routeId', 'routeName source destination stops polylineData')
            .populate('busId', 'busName busNumber')
            .populate('driverId', 'name');
        const journey = instance
            ? await Schedule.findById(instance.scheduleId)
                .populate('routeId', 'routeName source destination stops polylineData')
                .populate('busId', 'busName busNumber')
                .populate('driverId', 'name')
            : await Schedule.findById(shareToken.journeyId)
                .populate('routeId', 'routeName source destination stops polylineData')
                .populate('busId', 'busName busNumber')
                .populate('driverId', 'name');

        if (!journey) {
            return res.status(404).json({ success: false, message: 'Journey not found.' });
        }

        const route = instance?.routeId || journey.routeId;
        const driver = instance?.driverId || journey.driverId;
        const bus = instance?.busId || journey.busId;
        const currentLocation = !instance || !journey.isRecurring || instance.status === 'ONGOING'
            ? journey.current_location
            : null;

        res.status(200).json({
            success: true,
            data: {
                journeyId: String(instance?._id || journey._id),
                scheduleId: String(journey._id),
                route,
                bus,
                driver: { name: driver?.name },
                current_location: currentLocation,
                status: instance?.status || journey.status || journey.dutyStatus,
                current_stop_index: Number(journey.current_stop_index) || 0,
                stops: route?.stops,
            },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to fetch shared trip.', error: error.message });
    }
};

// ═══════════════════════════════════════════════
//  MODULE 13: Referral System
// ═══════════════════════════════════════════════

// GET /api/app/referral
const getReferralInfo = async (req, res) => {
    try {
        const passenger = await Passenger.findById(req.user._id).select('referralCode referralCount');

        const totalCredited = await WalletTransaction.aggregate([
            { $match: { userId: req.user._id, reason: 'REFERRAL_REWARD' } },
            { $group: { _id: null, total: { $sum: '$amount' } } },
        ]);

        return res.status(200).json({
            success: true,
            data: {
                referralCode: passenger.referralCode,
                referralCount: passenger.referralCount,
                totalCredited: totalCredited[0]?.total || 0,
            },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to fetch referral info.', error: error.message });
    }
};

// ═══════════════════════════════════════════════
//  MODULE 14: In-App Chat with Driver
// ═══════════════════════════════════════════════

// GET /api/app/booking/:id/messages
const getChatMessages = async (req, res) => {
    try {
        const booking = await Booking.findOne({ _id: req.params.id, customerId: req.user._id });
        if (!booking) {
            return res.status(404).json({ success: false, message: 'Booking not found.' });
        }

        const messages = await Message.find({ bookingId: booking._id })
            .sort({ createdAt: 1 })
            .limit(100);

        return res.status(200).json({ success: true, data: messages });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Failed to fetch messages.', error: error.message });
    }
};

const presentPassengerNotificationsWithCurrentBooking = async (notifications, passengerId) => {
    const list = Array.isArray(notifications) ? notifications : [notifications];
    const plainNotifications = list.filter(Boolean).map((notification) =>
        typeof notification.toObject === 'function' ? notification.toObject() : notification,
    );
    const bookingIds = [
        ...new Set(
            plainNotifications
                .map((notification) => String(notification?.data?.bookingId || '').trim())
                .filter((id) => mongoose.isValidObjectId(id)),
        ),
    ];
    const pnrs = [
        ...new Set(
            plainNotifications
                .map((notification) => String(
                    notification?.data?.pnrNumber || notification?.data?.pnr || '',
                ).trim().toUpperCase())
                .filter(Boolean),
        ),
    ];
    const bookingFilters = [];
    if (bookingIds.length) bookingFilters.push({ _id: { $in: bookingIds } });
    if (pnrs.length) bookingFilters.push({ pnrNumber: { $in: pnrs } });

    const bookings = bookingFilters.length
        ? await Booking.find({
            customerId: passengerId,
            $or: bookingFilters,
        })
            .select('_id pnrNumber bookingStatus paymentStatus qrCodeHash seatNumbers')
            .lean()
        : [];
    const bookingsById = new Map(
        bookings.map((booking) => [String(booking._id), booking]),
    );
    const bookingsByPnr = new Map(
        bookings.map((booking) => [String(booking.pnrNumber || '').trim().toUpperCase(), booking]),
    );

    return plainNotifications.map((notification) => {
        const bookingId = String(notification?.data?.bookingId || '').trim();
        const pnr = String(
            notification?.data?.pnrNumber || notification?.data?.pnr || '',
        ).trim().toUpperCase();
        const booking = bookingsById.get(bookingId) || bookingsByPnr.get(pnr) || null;
        return presentPassengerNotification(notification, booking);
    });
};

// GET /api/app/notifications
const getPassengerNotifications = async (req, res) => {
    try {
        const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
        const status = String(req.query.status || 'all').toLowerCase();
        const type = String(req.query.type || '').trim();
        const query = { passengerId: req.user._id, deletedAt: null };

        if (status === 'read') query.isRead = true;
        if (status === 'unread') query.isRead = false;
        if (type) query.type = type;

        const baseCountQuery = { passengerId: req.user._id, deletedAt: null };
        const [notifications, unreadCount, totalCount, readCount] = await Promise.all([
            PassengerNotification.find(query)
                .sort({ createdAt: -1 })
                .limit(limit)
                .select('type title message data deeplink isRead readAt createdAt updatedAt'),
            PassengerNotification.countDocuments({
                passengerId: req.user._id,
                isRead: false,
                deletedAt: null,
            }),
            PassengerNotification.countDocuments(baseCountQuery),
            PassengerNotification.countDocuments({
                ...baseCountQuery,
                isRead: true,
            }),
        ]);

        const safeNotifications = await presentPassengerNotificationsWithCurrentBooking(
            notifications,
            req.user._id,
        );

        return res.status(200).json({
            success: true,
            data: safeNotifications,
            unreadCount,
            counts: { all: totalCount, unread: unreadCount, read: readCount },
            meta: { limit, status, type: type || null, counts: { all: totalCount, unread: unreadCount, read: readCount } },
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: 'Failed to fetch notifications.',
            error: error.message,
        });
    }
};

// GET /api/app/notifications/unread-count
const getPassengerUnreadNotificationCount = async (req, res) => {
    try {
        const unreadCount = await PassengerNotification.countDocuments({
            passengerId: req.user._id,
            isRead: false,
            deletedAt: null,
        });

        return res.status(200).json({
            success: true,
            data: { unreadCount },
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: 'Failed to fetch unread notifications.',
            error: error.message,
        });
    }
};

// GET /api/app/notifications/:id
const getPassengerNotificationById = async (req, res) => {
    try {
        const notification = await PassengerNotification.findOne({
            _id: req.params.id,
            passengerId: req.user._id,
            deletedAt: null,
        }).select('type title message data deeplink isRead readAt createdAt updatedAt');

        if (!notification) {
            return res.status(404).json({
                success: false,
                message: 'Notification not found.',
            });
        }

        const [safeNotification] = await presentPassengerNotificationsWithCurrentBooking(
            notification,
            req.user._id,
        );

        return res.status(200).json({
            success: true,
            data: safeNotification,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: 'Failed to fetch notification.',
            error: error.message,
        });
    }
};

// PATCH /api/app/notifications/:id/read
const markPassengerNotificationRead = async (req, res) => {
    try {
        const isRead = req.body?.isRead !== false;
        const notification = await PassengerNotification.findOneAndUpdate(
            {
                _id: req.params.id,
                passengerId: req.user._id,
                deletedAt: null,
            },
            { isRead, readAt: isRead ? new Date() : null },
            { returnDocument: 'after' },
        ).select('type title message data deeplink isRead readAt createdAt updatedAt');

        if (!notification) {
            return res.status(404).json({
                success: false,
                message: 'Notification not found.',
            });
        }

        const unreadCount = await PassengerNotification.countDocuments({
            passengerId: req.user._id,
            isRead: false,
            deletedAt: null,
        });

        const [safeNotification] = await presentPassengerNotificationsWithCurrentBooking(
            notification,
            req.user._id,
        );

        return res.status(200).json({
            success: true,
            data: { notification: safeNotification, unreadCount },
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: 'Failed to update notification.',
            error: error.message,
        });
    }
};

// PATCH /api/app/notifications/read-all
const markAllPassengerNotificationsRead = async (req, res) => {
    try {
        await PassengerNotification.updateMany(
            {
                passengerId: req.user._id,
                isRead: false,
                deletedAt: null,
            },
            { isRead: true, readAt: new Date() },
        );

        return res.status(200).json({
            success: true,
            data: { unreadCount: 0 },
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: 'Failed to mark notifications as read.',
            error: error.message,
        });
    }
};

// PATCH /api/app/notifications/unread-all
const markAllPassengerNotificationsUnread = async (req, res) => {
    try {
        await PassengerNotification.updateMany(
            {
                passengerId: req.user._id,
                isRead: true,
                deletedAt: null,
            },
            { isRead: false, readAt: null },
        );

        const unreadCount = await PassengerNotification.countDocuments({
            passengerId: req.user._id,
            isRead: false,
            deletedAt: null,
        });

        return res.status(200).json({
            success: true,
            data: { unreadCount },
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: 'Failed to mark notifications as unread.',
            error: error.message,
        });
    }
};

// DELETE /api/app/notifications/:id
const deletePassengerNotification = async (req, res) => {
    try {
        const notification = await PassengerNotification.findOneAndUpdate(
            {
                _id: req.params.id,
                passengerId: req.user._id,
                deletedAt: null,
            },
            { deletedAt: new Date(), isRead: true, readAt: new Date() },
            { returnDocument: 'after' },
        ).select('_id');

        if (!notification) {
            return res.status(404).json({
                success: false,
                message: 'Notification not found.',
            });
        }

        const unreadCount = await PassengerNotification.countDocuments({
            passengerId: req.user._id,
            isRead: false,
            deletedAt: null,
        });

        return res.status(200).json({
            success: true,
            message: 'Notification removed.',
            data: { notificationId: notification._id, unreadCount },
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: 'Failed to remove notification.',
            error: error.message,
        });
    }
};

module.exports = {
    // Module 2
    getPassengerProfile,
    updatePassengerProfile,
    updatePassengerNotificationPreferences,
    sendPassengerContactOtp,
    verifyPassengerContactOtp,
    uploadPassengerProfilePhoto,
    changePassengerPassword,
    deletePassengerProfile,
    // Module 4
    registerFcmToken,
    // Module 5
    getWallet,
    createWalletTopupOrder,
    verifyWalletTopup,
    // Module 6
    submitReview,
    getDriverRating,
    getBusReviews,
    getBusReviewEligibility,
    // Module 7
    subscribeRoute,
    unsubscribeRoute,
    getSubscribedRoutes,
    // Module 11
    getPassengerStats,
    // Module 12
    updateEmergencyContact,
    createTripShareLink,
    sendPassengerSos,
    getSharedTripView,
    // Module 13
    getReferralInfo,
    // Module 14
    getChatMessages,
    getPassengerNotifications,
    getPassengerUnreadNotificationCount,
    getPassengerNotificationById,
    markPassengerNotificationRead,
    markAllPassengerNotificationsRead,
    markAllPassengerNotificationsUnread,
    deletePassengerNotification,
};
