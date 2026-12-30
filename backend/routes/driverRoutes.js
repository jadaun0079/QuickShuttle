const express = require("express");
const router = express.Router();
const { verifyDriver } = require("../middlewares/authMiddleware");
const { asyncHandler } = require("../middlewares/asyncHandler");
const { otpSendLimiter, otpVerifyLimiter } = require("../middlewares/rateLimiters");
const scanLimiter = require('express-rate-limit').rateLimit({ windowMs: 60000, limit: 120,
  standardHeaders: 'draft-7', legacyHeaders: false });
const {
  uploadDriverProfilePhotoMiddleware,
} = require("../middlewares/uploadMiddleware");
const {
  getDriverProfile,
  updateDriverProfile,
  sendDriverContactOtp,
  verifyDriverContactOtp,
  changeDriverPassword,
  uploadDriverProfilePhoto,
  deleteDriverProfile,
  registerDriverFcmToken,
  getManifest,
  scanQRCode,
  getDriverStatus,
  toggleStatus,
  acceptDuty,
  startJourney,
  endJourney,
  crossStop,
  getTodayJourneys,
  getJourneyHistory,
  getAssignedJourneys,
  getJourneyDetails,
  getJourneyNavigationRoute,
  updateJourneyLocation,
  markStopArrived,
  resumeJourney,
  toggleEmergency,
  getDriverEarnings,
  getEarningsHistory,
} = require("../controllers/driverController");
const {
  listNotifications,
  getUnreadCount,
  getNotificationById,
  markOneRead,
  markAllRead,
} = require("../controllers/driverNotificationController");
const { getDriverJourneySettings } = require("../controllers/settingController");

router.get("/profile", verifyDriver, asyncHandler(getDriverProfile));
router.put("/profile", verifyDriver, asyncHandler(updateDriverProfile));
router.delete("/profile", verifyDriver, asyncHandler(deleteDriverProfile));
router.post("/fcm-token", verifyDriver, asyncHandler(registerDriverFcmToken));
router.post("/profile/contact/send-otp", verifyDriver, otpSendLimiter, asyncHandler(sendDriverContactOtp));
router.post("/profile/contact/verify-otp", verifyDriver, otpVerifyLimiter, asyncHandler(verifyDriverContactOtp));
router.put(
  "/change-password",
  verifyDriver,
  asyncHandler(changeDriverPassword),
);
router.put(
  "/profile-photo",
  verifyDriver,
  uploadDriverProfilePhotoMiddleware,
  asyncHandler(uploadDriverProfilePhoto),
);
router.get("/notifications", verifyDriver, asyncHandler(listNotifications));
router.get("/notifications/unread-count", verifyDriver, asyncHandler(getUnreadCount));
router.get("/notifications/:id", verifyDriver, asyncHandler(getNotificationById));
router.patch("/notifications/read-all", verifyDriver, asyncHandler(markAllRead));
router.patch("/notifications/:id/read", verifyDriver, asyncHandler(markOneRead));

router.get("/journey-settings", verifyDriver, asyncHandler(getDriverJourneySettings));
router.get("/journeys", verifyDriver, asyncHandler(getAssignedJourneys));
router.get("/today-journey", verifyDriver, asyncHandler(getTodayJourneys));
router.get("/history", verifyDriver, asyncHandler(getJourneyHistory));
router.get(
  "/journey/:journey_id/details",
  verifyDriver,
  asyncHandler(getJourneyDetails),
);
router.post(
  "/journey/:journey_id/navigation-route",
  verifyDriver,
  asyncHandler(getJourneyNavigationRoute),
);
router.get("/manifest/:scheduleId", verifyDriver, asyncHandler(getManifest));
router.get("/status", verifyDriver, asyncHandler(getDriverStatus));
router.post("/scan-qr", verifyDriver, scanLimiter, asyncHandler(scanQRCode));
router.put("/toggle-status", verifyDriver, asyncHandler(toggleStatus));
router.put("/journey/:id/accept-duty", verifyDriver, asyncHandler(acceptDuty));
router.put("/journey/:journey_id/start", verifyDriver, asyncHandler(startJourney));
router.put("/journey/:id/start", verifyDriver, asyncHandler(startJourney));
router.put("/journey/:id/cross-stop", verifyDriver, asyncHandler(crossStop));
router.put(
  "/journey/:journey_id/stop/arrived",
  verifyDriver,
  asyncHandler(markStopArrived),
);
router.put(
  "/journey/:journey_id/location",
  verifyDriver,
  asyncHandler(updateJourneyLocation),
);
router.put("/journey/:journey_id/end", verifyDriver, asyncHandler(endJourney));
router.put("/journey/:journey_id/resume", verifyDriver, asyncHandler(resumeJourney));
router.put("/journey/:journey_id/emergency", verifyDriver, asyncHandler(toggleEmergency));
router.get("/earnings", verifyDriver, asyncHandler(getDriverEarnings));
router.get("/earnings/history", verifyDriver, asyncHandler(getEarningsHistory));

module.exports = router;
