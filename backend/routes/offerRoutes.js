const express = require("express");
const router = express.Router();

const { verifyAdmin } = require("../middlewares/authMiddleware");
const { asyncHandler } = require("../middlewares/asyncHandler");
const {
  createOffer,
  getAllOffersForAdmin,
  updateOffer,
  deleteOffer,
  toggleOfferStatus,
  validateOffer,
  getCustomerUsers,
} = require("../controllers/offerController");

router.post("/", verifyAdmin, asyncHandler(createOffer));
router.get("/admin", verifyAdmin, asyncHandler(getAllOffersForAdmin));
router.get("/users", verifyAdmin, asyncHandler(getCustomerUsers));
router.post("/validate", asyncHandler(validateOffer));
router.put("/:id", verifyAdmin, asyncHandler(updateOffer));
router.delete("/:id", verifyAdmin, asyncHandler(deleteOffer));
router.patch("/:id/toggle", verifyAdmin, asyncHandler(toggleOfferStatus));

module.exports = router;
