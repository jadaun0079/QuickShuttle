const express = require("express");
const router = express.Router();
const { verifyAny, verifyDriver } = require("../middlewares/authMiddleware");
const { asyncHandler } = require("../middlewares/asyncHandler");
const {
  getChatMessages,
  getAnnouncements,
  getChatPassengers,
  getChatSafetyStatus,
  blockChatParticipant,
  unblockChatParticipant,
  reportChatMessage,
} = require("../controllers/chatController");

router.get("/:bookingId/messages", verifyAny, asyncHandler(getChatMessages));
router.get("/:bookingId/safety", verifyAny, asyncHandler(getChatSafetyStatus));
router.post("/:bookingId/block", verifyAny, asyncHandler(blockChatParticipant));
router.delete("/:bookingId/block", verifyAny, asyncHandler(unblockChatParticipant));
router.post("/:bookingId/messages/:messageId/report", verifyAny, asyncHandler(reportChatMessage));
router.get("/announcements/:tripId", verifyAny, asyncHandler(getAnnouncements));
router.get("/passengers/:scheduleId", verifyDriver, asyncHandler(getChatPassengers));


module.exports = router;
