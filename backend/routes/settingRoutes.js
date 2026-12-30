const express = require("express");
const router = express.Router();
const { verifyAdmin } = require("../middlewares/authMiddleware");
const { isSuperAdmin } = require("../middlewares/roleMiddleware");
const { asyncHandler } = require("../middlewares/asyncHandler");
const {
  getSettings,
  getPublicSettings,
  updateSettings,
} = require("../controllers/settingController");

router.get("/public", asyncHandler(getPublicSettings));

router.use(verifyAdmin, isSuperAdmin);

router.get("/", asyncHandler(getSettings));
router.put("/", asyncHandler(updateSettings));

module.exports = router;
