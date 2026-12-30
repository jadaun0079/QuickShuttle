const express = require("express");
const router = express.Router();
const { verifyAny, verifyPassenger, verifyAdmin } = require("../middlewares/authMiddleware");
const { asyncHandler } = require("../middlewares/asyncHandler");
const {
  createSupportRequest,
  getSupportRequests,
  getSupportRequestById,
  updateSupportRequestStatus,
} = require("../controllers/supportController");

router.post("/", verifyPassenger, asyncHandler(createSupportRequest));
router.get("/", verifyAny, asyncHandler(getSupportRequests));
router.patch("/:id", verifyAdmin, asyncHandler(updateSupportRequestStatus));
router.get("/:id", verifyAny, asyncHandler(getSupportRequestById));

module.exports = router;
