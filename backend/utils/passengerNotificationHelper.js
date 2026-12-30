const Passenger = require('../models/Passenger');
const PassengerNotification = require('../models/PassengerNotification');
const { formatPassengerPushCopy } = require("./pushCopyFormatter");
const { sendPushToPassenger } = require('./fcmService');
const { emitToPassenger } = require('./socketService');

const NOTIFICATION_TYPES = Object.freeze({
    GENERAL: 'general',
    OFFER: 'offer',
    BOOKING_CONFIRMED: 'BOOKING_CONFIRMED',
    BOOKING_FAILED: 'BOOKING_FAILED',
    BOOKING_CANCELLED: 'BOOKING_CANCELLED',
    PAYMENT_FAILED: 'PAYMENT_FAILED',
    REFUND_PROCESSED: 'REFUND_PROCESSED',
    REFUND_FAILED: 'REFUND_FAILED',
    ETA_ALERT: 'ETA_ALERT',
    TRIP_STARTED: 'TRIP_STARTED',
    FEEDBACK_REPLY: 'FEEDBACK_REPLY',
});

const buildNotificationDetailDeeplink = (notificationId) =>
    `/notifications/${encodeURIComponent(String(notificationId))}`;

const compactData = (data = {}) =>
    Object.entries(data || {}).reduce((acc, [key, value]) => {
        if (value !== undefined && value !== null) acc[key] = String(value);
        return acc;
    }, {});

const attachPushDelivery = (notification, delivery) => {
    if (notification) {
        notification.$locals = notification.$locals || {};
        notification.$locals.pushDelivery = delivery;
    }
    return notification;
};

const createPassengerNotification = async ({
    passengerId,
    type = NOTIFICATION_TYPES.GENERAL,
    title,
    message,
    data = {},
    deeplink = '',
    push = true,
    dedupeKey,
}) => {
    if (!passengerId || !title || !message) return null;

    let notification;
    try {
        notification = await PassengerNotification.create({
            passengerId,
            type,
            title,
            message,
            data,
            deeplink,
            ...(dedupeKey ? { dedupeKey } : {}),
        });
    } catch (error) {
        if (dedupeKey && error.code === 11000) return null;
        throw error;
    }

    const notificationId = String(notification._id);
    const resolvedDeeplink = deeplink || buildNotificationDetailDeeplink(notificationId);
    if (!deeplink) {
        notification.deeplink = resolvedDeeplink;
        await notification.save();
    }

    const unreadCount = await PassengerNotification.countDocuments({
        passengerId,
        isRead: false,
        deletedAt: null,
    });

    const socketPayload = {
        notificationId,
        id: notificationId,
        type,
        title,
        message,
        data,
        deeplink: resolvedDeeplink,
        unreadCount,
        createdAt: notification.createdAt,
    };

    emitToPassenger(String(passengerId), 'notification', socketPayload);
    emitToPassenger(String(passengerId), 'passenger:notification', socketPayload);

    let pushDelivery = {
        attempted: false,
        hasToken: false,
        sent: false,
        reason: push ? 'missing-token' : 'disabled',
    };

    if (push) {
        const passenger = await Passenger.findById(passengerId).select('+fcmToken +expoPushToken').lean();
        const hasToken = Boolean(passenger?.fcmToken || passenger?.expoPushToken);
        pushDelivery = {
            attempted: hasToken,
            hasToken,
            sent: false,
            reason: hasToken ? 'pending' : 'missing-token',
        };

        if (hasToken) {
            const pushCopy = formatPassengerPushCopy({ type, title, message, data });
            const pushResult = await sendPushToPassenger(passenger?.fcmToken, {
                title: pushCopy.title,
                body: pushCopy.body,
                subtitle: pushCopy.subtitle,
                data: {
                    scope: 'passenger',
                    channelId: 'passenger-notifications',
                    ...compactData(data),
                    notificationId,
                    deeplink: resolvedDeeplink,
                    type: String(type),
                    action: data?.offerId ? 'OPEN_NOTIFICATION' : data?.action || '',
                },
                expoPushToken: passenger?.expoPushToken || '',
            });

            pushDelivery = {
                attempted: true,
                hasToken: true,
                sent: Boolean(pushResult?.sent),
                reason: pushResult?.sent ? '' : pushResult?.reason || 'push-failed',
            };

            if (pushResult?.shouldDeleteToken) {
                await Passenger.updateOne({ _id: passengerId }, { $unset: { fcmToken: '' } });
            }
            if (pushResult?.shouldDeleteExpoToken) {
                await Passenger.updateOne({ _id: passengerId }, { $unset: { expoPushToken: '' } });
            }
        }
    }

    return attachPushDelivery(notification, pushDelivery);
};

module.exports = {
    NOTIFICATION_TYPES,
    buildNotificationDetailDeeplink,
    createPassengerNotification,
};
