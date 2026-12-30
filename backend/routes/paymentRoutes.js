const router = require("express").Router();
const { verifyPassenger, verifyAny } = require("../middlewares/authMiddleware");
const { asyncHandler } = require("../middlewares/asyncHandler");
const { requirePaymentsFeature } = require("../middlewares/featureFlagMiddleware");
const { isPaymentsFeatureEnabled } = require("../constants/featureFlags");
const {
  createOrder,
  verifyPayment,
  paymentWebhook,
  paymentRedirect,
  refundPayment,
  getPaymentHistory,
  getBookingRefundStatus,
  updateTransactionStatus,
  deleteTransaction,
} = require("../controllers/paymentController");

router.get("/config", (_req, res) => {
  res.status(200).json({
    success: true,
    data: { paymentsEnabled: isPaymentsFeatureEnabled() },
  });
});

router.post("/create-order", verifyPassenger, requirePaymentsFeature, asyncHandler(createOrder));
router.post("/verify", verifyPassenger, requirePaymentsFeature, asyncHandler(verifyPayment));

router.post("/webhook", requirePaymentsFeature, asyncHandler(paymentWebhook));
router.all("/redirect", requirePaymentsFeature, asyncHandler(paymentRedirect));

router.post("/refund/:bookingId", verifyAny, requirePaymentsFeature, asyncHandler(refundPayment));
router.get("/refunds/booking/:bookingId", verifyAny, asyncHandler(getBookingRefundStatus));
router.get("/history", verifyAny, asyncHandler(getPaymentHistory));

router.put(
  "/:transactionId/status",
  verifyAny,
  requirePaymentsFeature,
  asyncHandler(updateTransactionStatus),
);
router.delete("/:transactionId", verifyAny, asyncHandler(deleteTransaction));

module.exports = router;
