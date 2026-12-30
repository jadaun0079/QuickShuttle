const express = require("express");
const router = express.Router();
const { verifyDriver, tryVerifyPassengerForLogout } = require("../middlewares/authMiddleware");
const { asyncHandler } = require("../middlewares/asyncHandler");
const signupEmailVerification = require("../auth/signupEmailVerification");
const {
  loginLimiter,
  otpSendLimiter,
  otpVerifyLimiter,
  passwordResetLimiter,
} = require("../middlewares/rateLimiters");

const {
  registerAdmin,
  adminLogin,
  forgotPassword,
  verifyResetOTP,
  resetPassword,
  adminForgotPasswordSendOtp,
  adminForgotPasswordVerifyOtp,
  adminForgotPasswordReset,
} = require("../controllers/adminAuthController");
const {
  driverLogin,
  driverForgotPasswordSendOtp,
  driverForgotPasswordVerifyOtp,
  driverForgotPasswordReset,
  driverLogout,
} = require("../controllers/driverAuthController");
const {
  sendOtp,
  verifyOtp,
  passengerLogin,
  passengerLogout,
  passengerForgotPasswordSendOtp,
  passengerForgotPasswordVerifyOtp,
  passengerForgotPasswordReset,
} = require("../controllers/passengerAuthController");

router.post("/register-admin", loginLimiter, asyncHandler(registerAdmin));
router.post("/admin-login", loginLimiter, asyncHandler(adminLogin));

router.post("/forgot-password", otpSendLimiter, asyncHandler(forgotPassword));
router.post("/verify-reset-otp", otpVerifyLimiter, asyncHandler(verifyResetOTP));
router.post("/reset-password", passwordResetLimiter, asyncHandler(resetPassword));

router.post(
  "/admin/forgot-password/send-otp",
  otpSendLimiter,
  asyncHandler(adminForgotPasswordSendOtp),
);
router.post(
  "/admin/forgot-password/verify-otp",
  otpVerifyLimiter,
  asyncHandler(adminForgotPasswordVerifyOtp),
);
router.post(
  "/admin/forgot-password/reset",
  passwordResetLimiter,
  asyncHandler(adminForgotPasswordReset),
);

router.post("/send-otp", otpSendLimiter, asyncHandler(sendOtp));
router.post("/verify-otp", otpVerifyLimiter, asyncHandler(verifyOtp));
router.post("/passenger/signup/email/send-otp", otpSendLimiter, asyncHandler(signupEmailVerification.send));
router.post("/passenger/signup/email/verify-otp", otpVerifyLimiter, asyncHandler(signupEmailVerification.verify));

// Passenger auth
router.post("/passenger-login", loginLimiter, asyncHandler(passengerLogin));
router.post("/passenger-logout", tryVerifyPassengerForLogout, asyncHandler(passengerLogout));
router.post(
  "/passenger/forgot-password/send-otp",
  otpSendLimiter,
  asyncHandler(passengerForgotPasswordSendOtp),
);
router.post(
  "/passenger/forgot-password/verify-otp",
  otpVerifyLimiter,
  asyncHandler(passengerForgotPasswordVerifyOtp),
);
router.post(
  "/passenger/forgot-password/reset",
  passwordResetLimiter,
  asyncHandler(passengerForgotPasswordReset),
);

router.post("/driver-login", loginLimiter, asyncHandler(driverLogin));
router.post(
  "/driver/forgot-password/send-otp",
  otpSendLimiter,
  asyncHandler(driverForgotPasswordSendOtp),
);
router.post(
  "/driver/forgot-password/verify-otp",
  otpVerifyLimiter,
  asyncHandler(driverForgotPasswordVerifyOtp),
);
router.post(
  "/driver/forgot-password/reset",
  passwordResetLimiter,
  asyncHandler(driverForgotPasswordReset),
);
router.post("/driver-logout", verifyDriver, asyncHandler(driverLogout));

module.exports = router;
