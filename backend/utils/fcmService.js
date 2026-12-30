/**
 * FCM Push Notification utility using firebase-admin.
 *
 * Requires either:
 * - FIREBASE_SERVICE_ACCOUNT_JSON: JSON-stringified Firebase service account
 * - FIREBASE_SERVICE_ACCOUNT_BASE64: base64 encoded Firebase service account JSON
 */

let messaging = null;
let pushDisabledReason = "";

const parseServiceAccount = () => {
    const rawBase64 = String(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 || '').trim();
    const rawJson = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();

    if (rawBase64 && rawJson) {
        console.warn(
            "[FCM] Both FIREBASE_SERVICE_ACCOUNT_BASE64 and FIREBASE_SERVICE_ACCOUNT_JSON are set. " +
                "Using BASE64. Remove the JSON line from .env to avoid confusion.",
        );
    }

    // Prefer BASE64 — avoids private_key newline / quote corruption in .env files.
    if (rawBase64) {
        return { source: "BASE64", account: JSON.parse(Buffer.from(rawBase64, 'base64').toString('utf8')) };
    }
    if (rawJson) return { source: "JSON", account: JSON.parse(rawJson) };
    return null;
};

try {
    const { cert, getApps, initializeApp } = require("firebase-admin/app");
    const { getMessaging } = require("firebase-admin/messaging");
    const parsed = parseServiceAccount();
    const serviceAccount = parsed?.account;

    if (serviceAccount) {
        console.log(
            `[FCM] Credential source=${parsed.source} project=${serviceAccount.project_id} key_id=${serviceAccount.private_key_id}`,
        );
        const credential = cert(serviceAccount);
        if (!getApps().length) {
            initializeApp({ credential });
        }
        messaging = getMessaging();
        credential
            .getAccessToken()
            .then(() => console.log("[FCM] OAuth startup check: PASS"))
            .catch((err) =>
                console.error(
                    "[FCM] OAuth startup check: FAIL",
                    err.message,
                    "— run: node scripts/diagnose-fcm.js",
                ),
            );
    } else {
        pushDisabledReason = "FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_SERVICE_ACCOUNT_BASE64 is not set";
        console.warn(`[FCM] ${pushDisabledReason} - push notifications disabled.`);
    }
} catch (err) {
    pushDisabledReason = err.message;
    console.warn("[FCM] firebase-admin initialization failed - push notifications disabled.", err.message);
}

const invalidTokenErrorCodes = new Set([
    "messaging/invalid-registration-token",
    "messaging/registration-token-not-registered",
    "messaging/invalid-argument",
]);

const stringifyData = (data = {}) =>
    Object.fromEntries(
        Object.entries(data || {}).map(([key, value]) => [
            key,
            value == null ? "" : String(value),
        ]),
    );

const DRIVER_PUSH_CHANNEL_ID = "driver-alerts";

const buildAndroidNotification = (channelId, data) => {
    const isDriverChannel =
        channelId === DRIVER_PUSH_CHANNEL_ID || channelId === "driver-notifications";
    const isPassengerChannel = channelId === "passenger-notifications";
    return {
        channelId,
        sound: "default",
        defaultSound: true,
        priority: "max",
        visibility: "public",
        defaultVibrateTimings: true,
        color: "#003152",
        ...(isDriverChannel
            ? {
                  tag: data?.notificationId || data?.scheduleId || "driver-dispatch",
              }
            : {}),
        ...(isPassengerChannel
            ? {
                  tag: data?.notificationId || data?.offerId || data?.bookingId || "passenger-alert",
              }
            : {}),
    };
};

const buildApnsPayload = (channelId, data = {}, alert = {}) => ({
    headers: {
        "apns-priority": "10",
    },
    payload: {
        aps: {
            sound: "default",
            ...(alert.title || alert.body
                ? {
                      alert: {
                          ...(alert.title ? { title: alert.title } : {}),
                          ...(alert.subtitle ? { subtitle: alert.subtitle } : {}),
                          ...(alert.body ? { body: alert.body } : {}),
                      },
                  }
                : {}),
            ...(channelId === DRIVER_PUSH_CHANNEL_ID || channelId === "driver-notifications"
                ? {
                      category: "DRIVER_DISPATCH",
                      threadId: "driver-dispatch",
                  }
                : {}),
            ...(channelId === "passenger-notifications"
                ? {
                      category: "PASSENGER_ALERT",
                      threadId: String(data?.type || "").toLowerCase() === "offer" || data?.offerId
                          ? "passenger-offers"
                          : "passenger-alerts",
                  }
                : {}),
        },
    },
});

const sendPushToDevice = async (
    fcmToken,
    { title, body, subtitle = "", data = {}, channelId = "passenger-notifications", expoPushToken = "" },
) => {
    if (!fcmToken && !expoPushToken) return { sent: false, reason: "missing-token" };
    let shouldDeleteToken = false;

    if (fcmToken && messaging) {
        try {
            await messaging.send({
                token: fcmToken,
                notification: { title, body },
                data: stringifyData(data),
                android: {
                    priority: "high",
                    notification: {
                        ...buildAndroidNotification(channelId, data),
                        title,
                        body,
                        priority: "max",
                    },
                },
                apns: buildApnsPayload(channelId, data, { title, body, subtitle }),
            });
            return { sent: true };
        } catch (err) {
            shouldDeleteToken = invalidTokenErrorCodes.has(err.code);
            console.warn("[FCM] Push failed:", err.code || "unknown", err.message);
            if (!expoPushToken) {
                return { sent: false, reason: err.code || err.message, shouldDeleteToken };
            }
        }
    }

    if (!expoPushToken) {
        return { sent: false, reason: pushDisabledReason || "fcm-not-configured" };
    }

    try {
        const response = await fetch("https://exp.host/--/api/v2/push/send", {
            method: "POST",
            headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                to: expoPushToken,
                title,
                body,
                ...(subtitle ? { subtitle } : {}),
                data: stringifyData(data),
                sound: "default",
                priority: "high",
                channelId,
            }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result?.data?.status === "error") {
            const errorCode = result?.data?.details?.error || `HTTP_${response.status}`;
            return {
                sent: false,
                reason: errorCode,
                shouldDeleteExpoToken: errorCode === "DeviceNotRegistered",
            };
        }
        return { sent: true, shouldDeleteToken };
    } catch (err) {
        return { sent: false, reason: err.message || "expo-push-failed" };
    }
};

const sendPushToPassenger = (fcmToken, payload) =>
    sendPushToDevice(fcmToken, {
        ...payload,
        channelId: "passenger-notifications",
    });

const sendPushToDriver = (fcmToken, payload) =>
    sendPushToDevice(fcmToken, {
        ...payload,
        channelId: DRIVER_PUSH_CHANNEL_ID,
    });

module.exports = { sendPushToPassenger, sendPushToDriver };
