const express = require("express");
const router = express.Router();
const { verifyAdmin } = require("../middlewares/authMiddleware");
const { isSuperAdmin } = require("../middlewares/roleMiddleware");
const { asyncHandler } = require("../middlewares/asyncHandler");
const { requirePaymentsFeature } = require("../middlewares/featureFlagMiddleware");
const { updateScheduleVisibility } = require("../controllers/scheduleVisibilityController");
const {
  addBus,
  getAllBuses,
  updateBus,
  deleteBus,
  createRoute,
  copyRoute,
  createReverseRoute,
  getAllRoutes,
  getRouteById,
  updateRoute,
  deleteRoute,
  getDirections,
  placesAutocomplete,
  placeDetails,
  createSchedule,
  copySchedule,
  getAllSchedules,
  getScheduleInstances,
  updateScheduleInstanceStatus,
  updateScheduleInstance,
  overrideScheduleInstance,
  updateSchedule,
  updateDutyStatus,
  deleteSchedule,
  rescheduleJourney,
  addDriver,
  getAllDrivers,
  updateDriver,
  deleteDriver,
  getAllPassengers,
  getAllBookings,
  getDashboardStats,
  getProfile,
  updateProfile,
  changePassword,
  createStaff,
  getAllStaff,
  getStaffById,
  updateStaff,
  deleteStaff,
  getAllTransactions,
  processRefund,
  deleteTransaction,
  getNotificationReadStatus,
  markAllNotificationsRead,
  markNotificationsRead,
} = require("../controllers/adminController");

router.use(verifyAdmin);
const ridePlanOperations = require('../controllers/ridePlanOperationsController');
const rideEligibility = require('../ridePlans/services/eligibility');
const { handle: ridePlanHandler } = require('../ridePlans/errors');
const { requirePermission: ridePlanPermission } = require('../ridePlans/rbac');
const walletSettlements = require('../wallet/settlementController');
const planSettlements = require('../users/planSettlementController');
const { PERMISSION: walletSettlementPermission } = require('../wallet/settlementConstants');
router.post('/schedules/:id/instances/:instanceId/impact', ridePlanPermission('ride_operations'), ridePlanHandler(ridePlanOperations.journeyImpact));
router.put('/schedules/:id/ride-plan-service', ridePlanPermission('ride_catalogue_edit'), ridePlanHandler(ridePlanOperations.configureService));
router.put('/routes/:id/ride-pack-eligibility', ridePlanPermission('ride_catalogue_edit'), ridePlanHandler(rideEligibility.setRouteEligibility));
router.put('/schedules/:id/ride-pack-eligibility', ridePlanPermission('ride_catalogue_edit'), ridePlanHandler(rideEligibility.setServiceEligibility));
router.put('/routes/:id/ride-plan-config', ridePlanPermission('ride_catalogue_edit'), ridePlanHandler(ridePlanOperations.configureRoute));

router.get("/profile", asyncHandler(getProfile));
router.put("/profile", asyncHandler(updateProfile));
router.put("/change-password", asyncHandler(changePassword));

router.get("/notifications/read-status", asyncHandler(getNotificationReadStatus));
router.post("/notifications/mark-all-read", asyncHandler(markAllNotificationsRead));
router.post("/notifications/mark-read", asyncHandler(markNotificationsRead));

router.post("/staff", isSuperAdmin, asyncHandler(createStaff));
router.get("/staff", isSuperAdmin, asyncHandler(getAllStaff));
router.get("/staff/:id", isSuperAdmin, asyncHandler(getStaffById));
router.put("/staff/:id", isSuperAdmin, asyncHandler(updateStaff));
router.delete("/staff/:id", isSuperAdmin, asyncHandler(deleteStaff));

router.post("/buses", asyncHandler(addBus));
router.get("/buses", asyncHandler(getAllBuses));
router.put("/buses/:id", asyncHandler(updateBus));
router.delete("/buses/:id", asyncHandler(deleteBus));

router.post("/routes", asyncHandler(createRoute));
router.post("/routes/:id/copy", asyncHandler(copyRoute));
router.post("/routes/:id/reverse", asyncHandler(createReverseRoute));
router.get("/routes", asyncHandler(getAllRoutes));
router.get("/routes/:id", asyncHandler(getRouteById));
router.put("/routes/:id", asyncHandler(updateRoute));
router.delete("/routes/:id", asyncHandler(deleteRoute));
router.post("/maps/directions", asyncHandler(getDirections));
router.get("/places/autocomplete", asyncHandler(placesAutocomplete));
router.get("/places/details", asyncHandler(placeDetails));

router.post("/schedules", asyncHandler(createSchedule));
router.post("/schedules/:id/copy", asyncHandler(copySchedule));
router.get("/schedules", asyncHandler(getAllSchedules));
router.get("/schedules/:id/instances", asyncHandler(getScheduleInstances));
router.patch("/schedules/:id/instances/:instanceId/status", asyncHandler(updateScheduleInstanceStatus));
router.put("/schedules/:id/instances/:instanceId", asyncHandler(updateScheduleInstance));
router.put("/schedules/:scheduleId/override/:instanceId", asyncHandler(overrideScheduleInstance));
router.put("/schedules/:id", asyncHandler(updateSchedule));
router.patch("/schedules/:id/visibility", asyncHandler(updateScheduleVisibility));
router.patch("/schedules/:id/duty-status", asyncHandler(updateDutyStatus));
router.put("/schedules/:id/reschedule", asyncHandler(rescheduleJourney));
router.delete("/schedules/:id", asyncHandler(deleteSchedule));

router.post("/drivers", asyncHandler(addDriver));
router.get("/drivers", asyncHandler(getAllDrivers));
router.put("/drivers/:id", asyncHandler(updateDriver));
router.delete("/drivers/:id", asyncHandler(deleteDriver));

router.get("/passengers", asyncHandler(getAllPassengers));
router.get('/passengers/settlement-report', require('../users/reporting').settlementReport);
router.get('/passengers/:id/wallet-settlements', ridePlanPermission(walletSettlementPermission), walletSettlements.history);
router.post('/passengers/:id/wallet-settlements', ridePlanPermission(walletSettlementPermission), walletSettlements.record);
router.get('/passengers/:id/plan-settlements', ridePlanPermission(walletSettlementPermission), planSettlements.history);
router.post('/passengers/:id/plan-settlements/preview', ridePlanPermission(walletSettlementPermission), planSettlements.preview);
router.post('/passengers/:id/plan-settlements', ridePlanPermission(walletSettlementPermission), planSettlements.record);

router.get("/bookings", asyncHandler(getAllBookings));

router.get("/dashboard", asyncHandler(getDashboardStats));

router.get("/transactions", asyncHandler(getAllTransactions));
router.put("/refund/:id", requirePaymentsFeature, asyncHandler(processRefund));
router.delete("/transaction/:id", asyncHandler(deleteTransaction));

module.exports = router;
