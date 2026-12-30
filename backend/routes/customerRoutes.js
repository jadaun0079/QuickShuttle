const express = require("express");
const router = express.Router();
const { verifyPassenger } = require("../middlewares/authMiddleware");
const { asyncHandler } = require("../middlewares/asyncHandler");
const {
  requirePaymentsFeature,
  requireWalletFeature,
} = require("../middlewares/featureFlagMiddleware");
const { otpSendLimiter, otpVerifyLimiter } = require("../middlewares/rateLimiters");
const { uploadPassengerProfilePhotoMiddleware } = require("../middlewares/uploadMiddleware");
const { cacheJsonResponse } = require("../middlewares/jsonResponseCache");
const {
  searchBuses,
  getBusLayoutAndAvailability,
  createBooking,
  verifyPayment,
  createPaymentShareLink,
  getMyBookings,
  cancelTicket,
  changeBookingSeat,
  getAvailableRoutes,
  getScheduledTrips,
  getTicketByPNR,
  trackJourney,
  getTripRouteData,
  getRecentBookings,
} = require("../controllers/customerController");
const {
  getPassengerProfile,
  updatePassengerProfile,
  updatePassengerNotificationPreferences,
  sendPassengerContactOtp,
  verifyPassengerContactOtp,
  uploadPassengerProfilePhoto,
  changePassengerPassword,
  deletePassengerProfile,
  registerFcmToken,
  getWallet,
  createWalletTopupOrder,
  verifyWalletTopup,
  submitReview,
  getDriverRating,
  getBusReviews,
  getBusReviewEligibility,
  subscribeRoute,
  unsubscribeRoute,
  getSubscribedRoutes,
  getPassengerStats,
  updateEmergencyContact,
  createTripShareLink,
  sendPassengerSos,
  getSharedTripView,
  getReferralInfo,
  getChatMessages,
  getPassengerNotifications,
  getPassengerUnreadNotificationCount,
  getPassengerNotificationById,
  markPassengerNotificationRead,
  markAllPassengerNotificationsRead,
  markAllPassengerNotificationsUnread,
  deletePassengerNotification,
} = require("../controllers/passengerController");
const { getPublicOffers, getPassengerOffers, getPassengerOfferById } = require("../controllers/offerController");
const ridePlanOperations = require('../controllers/ridePlanOperationsController');
const { handle: ridePlanHandler } = require('../ridePlans/errors');
router.get('/journeys/:id/paired-options', ridePlanHandler(ridePlanOperations.pairedOptions));
router.get('/entitlements/:id/calendar', verifyPassenger, ridePlanHandler(ridePlanOperations.entitlementCalendar));

// ═══════════════════════════════════════════════
//  PUBLIC ROUTES (no auth)
// ═══════════════════════════════════════════════
router.get("/search", asyncHandler(searchBuses));
router.get(
  "/scheduled-trips",
  cacheJsonResponse({ ttlMs: 5_000, maxEntries: 100, sharedCache: false }),
  asyncHandler(getScheduledTrips),
);
router.get("/layout/:id", asyncHandler(getBusLayoutAndAvailability));
const cacheAvailableRoutes = cacheJsonResponse({ ttlMs: 60_000, maxEntries: 20 });
router.get(
  "/routes",
  (req, res, next) => {
    if (String(req.query?.activeTripsOnly) === 'true') {
      res.set("Cache-Control", "no-store");
      return next();
    }
    return cacheAvailableRoutes(req, res, next);
  },
  asyncHandler(getAvailableRoutes),
);
router.get("/ticket/:pnr", verifyPassenger, asyncHandler(getTicketByPNR));
router.get("/tickets/:pnr", verifyPassenger, asyncHandler(getTicketByPNR));
router.get("/track/:journey_id", verifyPassenger, asyncHandler(trackJourney));
router.get("/trips/:tripId/route-data", verifyPassenger, asyncHandler(getTripRouteData));

// Module 3: Public offers
router.get(
  "/offers",
  cacheJsonResponse({ ttlMs: 15_000, maxEntries: 50 }),
  asyncHandler(getPublicOffers),
);
router.get("/offers/me", verifyPassenger, asyncHandler(getPassengerOffers));
router.get("/offers/:id", verifyPassenger, asyncHandler(getPassengerOfferById));

// Module 6: Public driver rating
router.get("/driver/:driverId/rating", asyncHandler(getDriverRating));

// Module 6b: Bus reviews (public list + auth eligibility)
router.get("/bus/:busId/reviews", asyncHandler(getBusReviews));
router.get("/bus/:busId/review-eligibility", verifyPassenger, asyncHandler(getBusReviewEligibility));

// Module 12: Public shared trip view
router.get("/share/:token", asyncHandler(getSharedTripView));

// ═══════════════════════════════════════════════
//  PROTECTED ROUTES (verifyPassenger)
// ═══════════════════════════════════════════════

// Module 2: Profile CRUD
router.get("/profile", verifyPassenger, asyncHandler(getPassengerProfile));
router.put("/profile", verifyPassenger, asyncHandler(updatePassengerProfile));
router.put("/profile/notification-preferences", verifyPassenger, asyncHandler(updatePassengerNotificationPreferences));
router.delete("/profile", verifyPassenger, asyncHandler(deletePassengerProfile));
router.post("/profile/contact/send-otp", verifyPassenger, otpSendLimiter, asyncHandler(sendPassengerContactOtp));
router.post("/profile/contact/verify-otp", verifyPassenger, otpVerifyLimiter, asyncHandler(verifyPassengerContactOtp));
router.put("/profile-photo", verifyPassenger, uploadPassengerProfilePhotoMiddleware, asyncHandler(uploadPassengerProfilePhoto));
router.put("/change-password", verifyPassenger, asyncHandler(changePassengerPassword));

// Module 4: FCM token
router.post("/fcm-token", verifyPassenger, asyncHandler(registerFcmToken));

// Module 5: Wallet
router.get("/wallet", verifyPassenger, requireWalletFeature, asyncHandler(getWallet));
router.post("/wallet/topup", verifyPassenger, requireWalletFeature, requirePaymentsFeature, asyncHandler(createWalletTopupOrder));
router.post("/wallet/topup/verify", verifyPassenger, requireWalletFeature, requirePaymentsFeature, asyncHandler(verifyWalletTopup));

// Module 7: Route subscriptions
router.post("/subscribe/:routeId", verifyPassenger, asyncHandler(subscribeRoute));
router.delete("/subscribe/:routeId", verifyPassenger, asyncHandler(unsubscribeRoute));
router.get("/subscribed-routes", verifyPassenger, asyncHandler(getSubscribedRoutes));

// Module 8: Recent bookings (MUST be before /my-bookings so Express doesn't match "recent" as an ID)
router.get("/my-bookings/recent", verifyPassenger, asyncHandler(getRecentBookings));

// Existing booking routes
router.post("/book-ticket", verifyPassenger, requirePaymentsFeature, asyncHandler(createBooking));
router.post("/verify-payment", verifyPassenger, requirePaymentsFeature, asyncHandler(verifyPayment));
router.post("/payment/share-link", verifyPassenger, requirePaymentsFeature, asyncHandler(createPaymentShareLink));
router.get("/my-bookings", verifyPassenger, asyncHandler(getMyBookings));
router.post("/cancel-ticket", verifyPassenger, requirePaymentsFeature, asyncHandler(cancelTicket));
router.post("/change-seat", verifyPassenger, asyncHandler(changeBookingSeat));

// Module 6: Reviews
router.post("/booking/:id/review", verifyPassenger, asyncHandler(submitReview));

// Module 11: Stats
router.get("/stats", verifyPassenger, asyncHandler(getPassengerStats));

// Module 12: Emergency contact + trip share
router.put("/emergency-contact", verifyPassenger, asyncHandler(updateEmergencyContact));
router.post("/trip-share", verifyPassenger, asyncHandler(createTripShareLink));
router.post("/sos", verifyPassenger, asyncHandler(sendPassengerSos));

// Module 13: Referral
router.get("/referral", verifyPassenger, asyncHandler(getReferralInfo));

// Module 14: Chat messages
router.get("/booking/:id/messages", verifyPassenger, asyncHandler(getChatMessages));
router.get("/notifications", verifyPassenger, asyncHandler(getPassengerNotifications));
router.get("/notifications/unread-count", verifyPassenger, asyncHandler(getPassengerUnreadNotificationCount));
router.patch("/notifications/read-all", verifyPassenger, asyncHandler(markAllPassengerNotificationsRead));
router.patch("/notifications/unread-all", verifyPassenger, asyncHandler(markAllPassengerNotificationsUnread));
router.get("/notifications/:id", verifyPassenger, asyncHandler(getPassengerNotificationById));
router.patch("/notifications/:id/read", verifyPassenger, asyncHandler(markPassengerNotificationRead));
router.delete("/notifications/:id", verifyPassenger, asyncHandler(deletePassengerNotification));

module.exports = router;
