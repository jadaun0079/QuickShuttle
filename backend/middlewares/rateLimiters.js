const rateLimit = require("express-rate-limit");

const buildLimiter = ({
  windowMs,
  max,
  message,
  code = "RATE_LIMIT_EXCEEDED",
}) =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      code,
      message,
    },
  });

const loginLimiter = buildLimiter({
  windowMs: 15 * 60 * 1000,
  max:10,
  message: "Too many login attempts. Please try again after 15 minutes.",
});

const otpSendLimiter = buildLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  code: "OTP_NETWORK_RATE_LIMITED",
  message: "Too many OTP requests from this network. Please try again later.",
});

const otpVerifyLimiter = buildLimiter({
  windowMs: 10 * 60 * 1000,
  max: 12,
  message: "Too many OTP verification attempts. Please try again later.",
});

const passwordResetLimiter = buildLimiter({
  windowMs: 15 * 60 * 1000,
  max: 8,
  message: "Too many password reset attempts. Please try again later.",
});

module.exports = {
  loginLimiter,
  otpSendLimiter,
  otpVerifyLimiter,
  passwordResetLimiter,
};
