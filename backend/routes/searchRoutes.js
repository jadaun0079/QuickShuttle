const express = require("express");
const { asyncHandler } = require("../middlewares/asyncHandler");
const { searchTrips } = require("../controllers/searchController");

const router = express.Router();

router.get("/trips", asyncHandler(searchTrips));

module.exports = router;
