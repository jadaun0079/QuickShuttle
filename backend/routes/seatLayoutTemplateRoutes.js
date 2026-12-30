const express = require("express");
const router = express.Router();
const { verifyAdmin } = require("../middlewares/authMiddleware");
const { asyncHandler } = require("../middlewares/asyncHandler");
const {
  createTemplate,
  getTemplates,
  getTemplateById,
  updateTemplate,
  deleteTemplate,
} = require("../controllers/seatLayoutTemplateController");

router.use(verifyAdmin);

router.post("/seat-layout-templates", asyncHandler(createTemplate));
router.get("/seat-layout-templates", asyncHandler(getTemplates));
router.get("/seat-layout-templates/:id", asyncHandler(getTemplateById));
router.put("/seat-layout-templates/:id", asyncHandler(updateTemplate));
router.delete("/seat-layout-templates/:id", asyncHandler(deleteTemplate));

module.exports = router;
