const OtpSendThrottle = require("../models/OtpSendThrottle");
const {
  OTP_LIMIT_CODE,
  OTP_LIMIT_WINDOW_MS,
  OTP_MAX_SENDS_PER_24_HOURS,
  OTP_RESEND_COOLDOWN_SECONDS,
} = require("../constants/otpConstants");

const OTP_RESEND_COOLDOWN_MS = OTP_RESEND_COOLDOWN_SECONDS * 1000;
const MAX_RESERVATION_RETRIES = 5;

class OtpSendThrottleError extends Error {
  constructor(message, code, data) {
    super(message);
    this.name = "OtpSendThrottleError";
    this.code = code;
    this.statusCode = 429;
    this.data = data;
  }
}

const toDate = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const getActiveSendTimestamps = (timestamps, now) => {
  const cutoff = now.getTime() - OTP_LIMIT_WINDOW_MS;
  return (Array.isArray(timestamps) ? timestamps : [])
    .map(toDate)
    .filter((timestamp) => timestamp && timestamp.getTime() > cutoff)
    .sort((left, right) => left.getTime() - right.getTime());
};

const secondsUntil = (futureTime, now) =>
  Math.max(1, Math.ceil((futureTime.getTime() - now.getTime()) / 1000));

const createClientData = ({ activeTimestamps, now, retryAfterSeconds }) => {
  const remainingSends = Math.max(
    0,
    OTP_MAX_SENDS_PER_24_HOURS - activeTimestamps.length,
  );
  const oldestTimestamp = activeTimestamps[0] || now;

  return {
    cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    retryAfterSeconds: Math.max(0, Number(retryAfterSeconds) || 0),
    dailyLimit: OTP_MAX_SENDS_PER_24_HOURS,
    remainingSends,
    dailyLimitReached: remainingSends === 0,
    limitResetAt: new Date(
      oldestTimestamp.getTime() + OTP_LIMIT_WINDOW_MS,
    ).toISOString(),
  };
};

const evaluateOtpSendState = (timestamps, nowValue = new Date()) => {
  const now = toDate(nowValue) || new Date();
  const activeTimestamps = getActiveSendTimestamps(timestamps, now);

  if (activeTimestamps.length >= OTP_MAX_SENDS_PER_24_HOURS) {
    const nextAvailableAt = new Date(
      activeTimestamps[0].getTime() + OTP_LIMIT_WINDOW_MS,
    );
    const data = createClientData({
      activeTimestamps,
      now,
      retryAfterSeconds: secondsUntil(nextAvailableAt, now),
    });
    throw new OtpSendThrottleError(
      "OTP request limit exceeded. You can request only 10 OTPs in 24 hours.",
      OTP_LIMIT_CODE.DAILY_LIMIT_EXCEEDED,
      data,
    );
  }

  const lastSentAt = activeTimestamps[activeTimestamps.length - 1];
  if (lastSentAt) {
    const nextAvailableAt = new Date(
      lastSentAt.getTime() + OTP_RESEND_COOLDOWN_MS,
    );
    if (nextAvailableAt.getTime() > now.getTime()) {
      const data = createClientData({
        activeTimestamps,
        now,
        retryAfterSeconds: secondsUntil(nextAvailableAt, now),
      });
      throw new OtpSendThrottleError(
        `Please wait ${data.retryAfterSeconds} seconds before requesting another OTP.`,
        OTP_LIMIT_CODE.COOLDOWN_ACTIVE,
        data,
      );
    }
  }

  const reservedAt = new Date(now);
  const nextTimestamps = [...activeTimestamps, reservedAt];
  return {
    reservedAt,
    nextTimestamps,
    clientData: createClientData({
      activeTimestamps: nextTimestamps,
      now,
      retryAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    }),
  };
};

const reserveOtpSend = async (phone, nowValue = new Date()) => {
  const normalizedPhone = String(phone || "").trim();
  const now = toDate(nowValue) || new Date();
  await OtpSendThrottle.init();

  for (let attempt = 0; attempt < MAX_RESERVATION_RETRIES; attempt += 1) {
    const current = await OtpSendThrottle.findOne({ phone: normalizedPhone }).lean();
    const evaluated = evaluateOtpSendState(current?.sendTimestamps, now);
    const expiresAt = new Date(now.getTime() + OTP_LIMIT_WINDOW_MS);

    if (!current) {
      try {
        await OtpSendThrottle.create({
          phone: normalizedPhone,
          sendTimestamps: evaluated.nextTimestamps,
          revision: 1,
          expiresAt,
        });
        return evaluated;
      } catch (error) {
        if (error?.code === 11000) continue;
        throw error;
      }
    }

    const result = await OtpSendThrottle.updateOne(
      { _id: current._id, revision: Number(current.revision) || 0 },
      {
        $set: {
          sendTimestamps: evaluated.nextTimestamps,
          expiresAt,
        },
        $inc: { revision: 1 },
      },
    );

    if (result.modifiedCount === 1) return evaluated;
  }

  throw new Error("Unable to reserve OTP request safely. Please try again.");
};

const releaseOtpSendReservation = async (phone, reservedAt) => {
  if (!reservedAt) return;
  await OtpSendThrottle.updateOne(
    { phone: String(phone || "").trim() },
    {
      $pull: { sendTimestamps: reservedAt },
      $inc: { revision: 1 },
    },
  ).catch(() => null);
};

const executeRateLimitedOtpSend = async ({ phone, send }) => {
  const reservation = await reserveOtpSend(phone);
  try {
    await send();
    return reservation.clientData;
  } catch (error) {
    await releaseOtpSendReservation(phone, reservation.reservedAt);
    throw error;
  }
};

const isOtpSendThrottleError = (error) =>
  error instanceof OtpSendThrottleError ||
  Object.values(OTP_LIMIT_CODE).includes(String(error?.code || ""));

const respondWithOtpThrottleError = (res, error) => {
  const retryAfterSeconds = Math.max(
    1,
    Number(error?.data?.retryAfterSeconds) || OTP_RESEND_COOLDOWN_SECONDS,
  );
  res.set("Retry-After", String(retryAfterSeconds));
  return res.status(429).json({
    success: false,
    code: error.code,
    message: error.message,
    data: error.data,
  });
};

module.exports = {
  evaluateOtpSendState,
  executeRateLimitedOtpSend,
  isOtpSendThrottleError,
  releaseOtpSendReservation,
  reserveOtpSend,
  respondWithOtpThrottleError,
};
