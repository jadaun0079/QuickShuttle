const bcrypt = require("bcryptjs");
const { randomUUID } = require("node:crypto");
const Admin = require("../models/Admin");
const Driver = require("../models/Driver");
const Passenger = require("../models/Passenger");
const Bus = require("../models/Bus");
const SeatLayoutTemplate = require("../models/SeatLayoutTemplate");
const Route = require("../models/Route");
const Schedule = require("../models/Schedule");
const JourneyInstance = require("../models/JourneyInstance");
const { getAdminDutyPatch, VALID_DUTY_STATUSES } = require("../utils/adminDutyStatus");
const {
  generateInstancesForSchedule,
  ensureOneOffJourneyInstanceForSchedule,
} = require("../utils/generateInstancesForSchedule");
const Booking = require("../models/Booking");
const {
  notifyTripAssigned,
  notifyTripRescheduled,
  notifyTripCancelled,
  notifyTripUnassigned,
  notifyTripReassigned,
  notifyTripUpdated,
  createDriverNotification,
  handleScheduleUpdateNotifications,
} = require("../utils/driverNotificationHelper");
const Transaction = require("../models/Transaction");
const Refund = require("../models/Refund");
const { buildTransactionRefundSummary } = require("../utils/adminRefundSummary");
const ContactInquiry = require("../models/ContactInquiry");
const Offer = require("../models/Offer");
const SupportRequest = require("../models/SupportRequest");
const { maskPhoneNumber } = require("../utils/privacyUtils");
const { normalizeIndianMobile } = require("../utils/smsService");
const { getServiceDateKey, startOfServiceDay } = require("../utils/serviceDate");
const { buildJourneyInstanceTimingPatch } = require("../utils/journeyInstanceTiming");
const { validateJourneyAssignment, validateScheduleAssignmentChange } = require("../utils/journeyAssignment");
const { persistJourneyOperation } = require('../utils/journeyOperationalEvents');
const { updateScheduleTiming } = require('../utils/updateScheduleTiming');
const { DUTY_ALERT_RESET_PATCH } = require('../constants/scheduleTiming');
const { sharedInventoryEnabled } = require('../utils/ridePlanBridge');
const { loadDriverEarningTotals, freezeLegacyEarningDrivers } = require("../utils/driverEarnings");
const { JOURNEY_BOOKING_FIELDS, selectJourneyBookings } = require("../utils/journeyPassengers");
const {
  computeShortestLegMetrics,
} = require("../utils/googleShortestRoute");
const {
  refundConfirmedBookingsForCancelledTrip,
  clearDeferredTripCancellationRefunds,
} = require("../utils/tripCancellationRefunds");
const {
  notifyRefundOutcome,
  notifyRefundStarted,
  requestBookingRefund,
  REFUND_SOURCE,
} = require("../utils/refundService");
const { sendTripStatusEmailsForBookings } = require("../utils/tripStatusEmailService");
const { validateRouteCommuteConfig, getCommuteFullRouteOneWayFare, normalizeRunningDays } = require("../constants/commutePlans");
const {
  TRIP_DIRECTIONS,
  TRIP_TYPES,
  buildReverseRoutePayload,
  buildReturnScheduleConfig,
  validateScheduleWindow,
} = require("../constants/scheduleTrip");
const { getFullRouteFare } = require("../utils/routeFare");
const { createRouteCopy, buildScheduleCopy } = require("../utils/adminCopy");
const { loadPassengerPlanBalances } = require('../users/planBalances');
const { loadWalletSettlementTotals } = require('../wallet/settlements');
const { loadPlanSettlementTotals } = require('../users/planSettlements');
const { loadPlanPurchaseSummaries } = require('../users/reporting');
const { permissions: adminPermissions } = require('../ridePlans/rbac');
const { PERMISSION: walletSettlementPermission } = require('../wallet/settlementConstants');

const toDriverIdString = (v) => {
  if (v == null) return "";
  return String(v._id ?? v);
};

const allowRideConfiguration = (req, res) => {
  const requested = ['ridePlanEligible', 'ridePlanCityId', 'ridePlanCategory', 'ridePlanFareTax', 'ridePlanService']
    .some((field) => req.body?.[field] !== undefined) || req.body?.returnSchedule?.ridePlanService !== undefined;
  if (!requested || require('../ridePlans/rbac').permissions(req.user).includes('ride_catalogue_edit')) return true;
  res.status(403).json({ success: false, code: 'PERMISSION_DENIED', message: 'Ride-plan configuration requires catalogue edit permission.' });
  return false;
};
const allowRideOperation = async (req, res, instance) => {
  if (require('../ridePlans/rbac').permissions(req.user).includes('ride_operations') ||
    require('mongoose').connection.readyState !== 1 ||
    !await Booking.exists({ entitlementVersion: 2, journeyInstanceId: instance._id })) return true;
  res.status(403).json({ success: false, code: 'PERMISSION_DENIED', message: 'Changing purchased ride operations requires ride operations permission.' });
  return false;
};

const getInstanceServiceDayScope = (instance) => {
  const value = instance?.plannedDepartureTime || instance?.date;
  const serviceDateKey = String(
    instance?.serviceDateKey ||
      instance?.recurrenceDateKey ||
      getServiceDateKey(value),
  ).trim();
  const start = startOfServiceDay(value);
  if (!serviceDateKey || Number.isNaN(start.getTime())) return null;
  return {
    serviceDateKey,
    start,
    end: new Date(start.getTime() + 24 * 60 * 60 * 1000),
  };
};

const buildInstanceServiceDayFilter = (instance) => {
  const scope = getInstanceServiceDayScope(instance);
  if (!scope) return null;
  return {
    $or: [
      { serviceDateKey: scope.serviceDateKey },
      { recurrenceDateKey: scope.serviceDateKey },
      {
        serviceDateKey: { $in: [null, ""] },
        recurrenceDateKey: { $in: [null, ""] },
        plannedDepartureTime: { $gte: scope.start, $lt: scope.end },
      },
    ],
  };
};

/**
 * Broadcast trip/schedule changes so Admin Schedules and driver apps refetch without manual refresh.
 */
const emitTripDataSynced = ({
  scheduleId,
  journeyInstanceId = null,
  driverIds = [],
  source = "admin",
}) => {
  try {
    const { getIO, emitToDriver } = require("../utils/socket");
    const io = getIO();
    if (!io) return;
    const payload = {
      scheduleId: String(scheduleId),
      ...(journeyInstanceId
        ? { journeyInstanceId: String(journeyInstanceId) }
        : {}),
      source,
      updatedAt: new Date().toISOString(),
    };
    io.to("admin_room").emit("schedule:data_updated", payload);
    io.emit("schedule:data_updated", payload);
    const uniq = [
      ...new Set((driverIds || []).map(toDriverIdString).filter(Boolean)),
    ];
    uniq.forEach((did) => {
      try {
        emitToDriver(did, "schedule:data_updated", payload);
      } catch (_e) {
        /* ignore */
      }
    });
  } catch (_e) {
    /* best-effort */
  }
};

/**
 * When admin moves departure time, restart the duty ladder from PENDING → ALERT_1.
 * If duty is already ACCEPTED / trip is ongoing, leave it alone.
 * If admin explicitly sets ALERT_1/ALERT_2 (no time change), cron continues next attempt.
 */
const canAutoResetDutyAlerts = (status, dutyStatus) => {
  const journey = String(status || "").toUpperCase();
  const duty = String(dutyStatus || "").toUpperCase();
  if (
    ["ONGOING", "IN_TRANSIT", "HALTED_AT_STOP", "COMPLETED", "CANCELLED"].includes(
      journey,
    )
  ) {
    return false;
  }
  if (["ACCEPTED", "COMPLETED"].includes(duty)) {
    return false;
  }
  return true;
};

const clearRuntimeDutyAlertState = (...ids) => {
  try {
    const { clearDutyState } = require("../utils/dutyAlertState");
    [...new Set(ids.map((id) => String(id || "").trim()).filter(Boolean))].forEach(
      (id) => clearDutyState(id),
    );
  } catch (_e) {
    /* optional runtime map */
  }
};

const emitScheduleDutyStatusSynced = ({
  scheduleId,
  journeyInstanceId = null,
  journeyStatus = null,
  driverId = null,
  dutyStatus,
  attemptCount = 0,
  lastAlertSentAt = null,
  source = "admin",
}) => {
  try {
    const { getIO, emitToDriver } = require("../utils/socket");
    const io = getIO();
    if (!io) return;
    const payload = {
      scheduleId: String(scheduleId),
      ...(journeyInstanceId
        ? { journeyInstanceId: String(journeyInstanceId) }
        : {}),
      ...(journeyStatus
        ? { journeyStatus: String(journeyStatus).toUpperCase() }
        : {}),
      driverId: driverId ? String(driverId) : null,
      dutyStatus: String(dutyStatus || "PENDING").toUpperCase(),
      attemptCount: Number(attemptCount) || 0,
      lastAlertSentAt: lastAlertSentAt
        ? new Date(lastAlertSentAt).toISOString()
        : null,
      source,
      updatedAt: new Date().toISOString(),
    };

    io.to("admin_room").emit("schedule:duty_status_updated", payload);
    io.emit("schedule:duty_status_updated", payload);
    if (driverId) {
      emitToDriver(String(driverId), "duty:status_changed", payload);
    }
  } catch (_e) {
    /* best-effort */
  }
};

const emitJourneyCancelledToClients = ({
  scheduleId,
  journeyInstanceId,
  driverId = null,
  reason = "Trip cancelled by admin.",
  source = "admin/cancel",
}) => {
  try {
    const { getIO, emitToDriver } = require("../utils/socket");
    const io = getIO();
    if (!io) return;
    const payload = {
      masterScheduleId: String(scheduleId),
      scheduleId: String(scheduleId),
      ...(journeyInstanceId
        ? { journeyInstanceId: String(journeyInstanceId) }
        : {}),
      journeyStatus: "CANCELLED",
      dutyStatus: "CANCELLED_BY_SYSTEM",
      driverId: driverId ? String(driverId) : null,
      reason,
      source,
      updatedAt: new Date().toISOString(),
    };
    io.to("admin_room").emit("journey:auto_cancelled", payload);
    io.emit("schedule:duty_status_updated", payload);
    if (driverId) {
      emitToDriver(String(driverId), "journey:auto_cancelled", payload);
      emitToDriver(String(driverId), "schedule:data_updated", payload);
    }
  } catch (_e) {
    /* best-effort */
  }
};

const cancelScheduleInstances = async ({
  scheduleId,
  reason = "Trip cancelled by admin.",
  source = "admin/cancel_schedule",
}) => {
  const instances = await JourneyInstance.find({
    scheduleId,
    status: { $nin: ["COMPLETED", "CANCELLED"] },
  }).select("_id scheduleId driverId status");

  if (!instances.length) return [];

  await JourneyInstance.updateMany(
    { _id: { $in: instances.map((instance) => instance._id) } },
    {
      $set: {
        status: "CANCELLED",
        dutyStatus: "CANCELLED_BY_SYSTEM",
        actualArrivalTime: null,
      },
    },
  );

  instances.forEach((instance) => {
    emitJourneyCancelledToClients({
      scheduleId,
      journeyInstanceId: instance._id,
      driverId: instance.driverId,
      reason,
      source,
    });
  });

  return instances;
};

const cancelSameDayScheduleInstances = async ({
  instance,
  reason = "Trip cancelled by admin.",
  source = "admin/cancel_instance_day",
}) => {
  if (!instance?.scheduleId) return [];
  const serviceDayFilter = buildInstanceServiceDayFilter(instance);
  if (!serviceDayFilter) return [];

  const siblings = await JourneyInstance.find({
    scheduleId: instance.scheduleId,
    status: { $ne: "COMPLETED" },
    ...serviceDayFilter,
  }).select("_id scheduleId driverId status");

  if (!siblings.length) return [];

  await JourneyInstance.updateMany(
    { _id: { $in: siblings.map((item) => item._id) } },
    {
      $set: {
        status: "CANCELLED",
        dutyStatus: "CANCELLED_BY_SYSTEM",
        actualArrivalTime: null,
      },
    },
  );

  siblings.forEach((item) => {
    emitJourneyCancelledToClients({
      scheduleId: item.scheduleId,
      journeyInstanceId: item._id,
      driverId: item.driverId,
      reason,
      source,
    });
  });

  return siblings;
};

const syncSameDayDutyStatusInstances = async ({
  instance,
  dutyStatus,
  attemptCount,
  lastAlertSentAt,
}) => {
  if (!instance?.scheduleId || !dutyStatus) return [];
  const serviceDayFilter = buildInstanceServiceDayFilter(instance);
  if (!serviceDayFilter) return [];

  const siblings = await JourneyInstance.find({
    scheduleId: instance.scheduleId,
    status: { $in: ["SCHEDULED", "ONGOING"] },
    ...serviceDayFilter,
  }).select("_id scheduleId driverId status attemptCount lastAlertSentAt");

  if (!siblings.length) return [];

  const patch = { dutyStatus };
  if (attemptCount !== undefined) patch.attemptCount = attemptCount;
  if (lastAlertSentAt !== undefined) patch.lastAlertSentAt = lastAlertSentAt;

  await JourneyInstance.updateMany(
    { _id: { $in: siblings.map((item) => item._id) } },
    { $set: patch },
  );

  return siblings;
};

const logSensitiveAdminAction = (req, action, details = {}) => {
  const actorId = req?.user?._id ? String(req.user._id) : "unknown";
  const payload = {
    actorId,
    action,
    timestamp: new Date().toISOString(),
    ...details,
  };
  console.info("[SECURITY_AUDIT]", JSON.stringify(payload));
};

const withMaskedPhone = (doc) => {
  if (!doc) return doc;
  const plain =
    typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
  if (plain.phone) {
    plain.phone = maskPhoneNumber(plain.phone);
  }
  return plain;
};

// ═══════════════════════════════════════════════
//  BUS MANAGEMENT
// ═══════════════════════════════════════════════

const normalizeBusStatusPayload = (payload = {}) => {
  const normalized = { ...payload };

  if (typeof normalized.status === "string") {
    normalized.status = normalized.status.toLowerCase();
    normalized.isActive = normalized.status === "active";
  } else if (typeof normalized.isActive === "boolean") {
    normalized.status = normalized.isActive ? "active" : "inactive";
  }

  return normalized;
};

// ─── POST /api/admin/buses ───
const addBus = async (req, res) => {
  try {
    let payload = { ...req.body };
    const templateId =
      payload.seatLayoutTemplateId || payload.seatLayoutTemplate;

    if (templateId) {
      const template = await SeatLayoutTemplate.findById(templateId);
      if (!template) {
        return res.status(400).json({
          success: false,
          message: "Seat layout template not found.",
        });
      }
      payload.seatLayout = template.seatLayout;
      payload.totalCapacity = template.totalCapacity;
      payload.layoutBlueprint = template.layoutBlueprint ?? null;
      payload.seatLayoutTemplate = template._id;
      payload.isShuttle = Boolean(template.isShuttle);
      delete payload.seatLayoutTemplateId;
    } else {
      payload.seatLayoutTemplate = null;
      payload.isShuttle = Boolean(payload.isShuttle);
      delete payload.seatLayoutTemplateId;
    }

    const bus = await Bus.create(normalizeBusStatusPayload(payload));
    res.status(201).json({
      success: true,
      message: "Bus added successfully.",
      data: bus,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to add bus.",
      error: error.message,
    });
  }
};

// ─── GET /api/admin/buses ───
const getAllBuses = async (req, res) => {
  try {
    const buses = await Bus.find()
      .populate("seatLayoutTemplate", "name totalCapacity hasUpperDeck")
      .sort({ createdAt: -1 });
    res.status(200).json({
      success: true,
      count: buses.length,
      data: buses,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch buses.",
      error: error.message,
    });
  }
};

// ─── PUT /api/admin/buses/:id ───
const updateBus = async (req, res) => {
  try {
    let payload = { ...req.body };
    const templateId =
      payload.seatLayoutTemplateId || payload.seatLayoutTemplate;

    if (templateId) {
      const template = await SeatLayoutTemplate.findById(templateId);
      if (!template) {
        return res.status(400).json({
          success: false,
          message: "Seat layout template not found.",
        });
      }
      payload.seatLayout = template.seatLayout;
      payload.totalCapacity = template.totalCapacity;
      payload.layoutBlueprint = template.layoutBlueprint ?? null;
      payload.seatLayoutTemplate = template._id;
      payload.isShuttle = Boolean(template.isShuttle);
      delete payload.seatLayoutTemplateId;
    } else {
      delete payload.seatLayoutTemplateId;
      if (
        Object.prototype.hasOwnProperty.call(req.body, "seatLayoutTemplateId") ||
        Object.prototype.hasOwnProperty.call(req.body, "seatLayout")
      ) {
        payload.seatLayoutTemplate = null;
      }
    }

    if (['seatLayout', 'isShuttle', 'totalCapacity'].some((field) => payload[field] !== undefined) &&
      (sharedInventoryEnabled() || require('mongoose').connection.readyState === 1)) {
      const before = await Bus.findById(req.params.id).lean();
      const layout = (rows) => (rows || []).map((seat) => ({ seatNumber: String(seat.seatNumber),
        type: seat.type || 'Seater', deck: seat.deck || 'Lower', priceMultiplier: Number(seat.priceMultiplier) || 1 }));
      const changesInventory = before && (payload.totalCapacity !== undefined && Number(payload.totalCapacity) !== before.totalCapacity ||
        payload.isShuttle !== undefined && Boolean(payload.isShuttle) !== Boolean(before.isShuttle) ||
        payload.seatLayout !== undefined && JSON.stringify(layout(payload.seatLayout)) !== JSON.stringify(layout(before.seatLayout)));
      if (changesInventory) {
        const ids = await JourneyInstance.find({ busId: req.params.id, status: { $in: ['SCHEDULED', 'ONGOING'] } }).distinct('_id');
        if (await Booking.exists({ entitlementVersion: 2, journeyInstanceId: { $in: ids }, bookingStatus: { $in: ['Pending', 'Confirmed', 'Boarded'] } })) {
          return res.status(409).json({ success: false, code: 'DATED_OPERATION_REQUIRED',
            message: 'Create a separate bus layout and use reviewed dated assignment changes for reserved journeys.' });
        }
      }
    }

    const bus = await Bus.findByIdAndUpdate(
      req.params.id,
      normalizeBusStatusPayload(payload),
      {
        returnDocument: "after",
        runValidators: true,
      },
    )
      .populate("seatLayoutTemplate", "name totalCapacity hasUpperDeck");
    if (!bus) {
      return res
        .status(404)
        .json({ success: false, message: "Bus not found." });
    }
    res.status(200).json({
      success: true,
      message: "Bus updated successfully.",
      data: bus,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update bus.",
      error: error.message,
    });
  }
};

// ─── DELETE /api/admin/buses/:id ───
const deleteBus = async (req, res) => {
  try {
    if (sharedInventoryEnabled() || require('mongoose').connection.readyState === 1) {
      const ids = await JourneyInstance.find({ busId: req.params.id }).distinct('_id');
      if (await Booking.exists({ entitlementVersion: 2, journeyInstanceId: { $in: ids } })) {
        return res.status(409).json({ success: false, code: 'BUS_HAS_RESERVATIONS',
          message: 'This bus is referenced by purchased dated rides. Preserve it and manage future assignments instead.' });
      }
    }
    const bus = await Bus.findByIdAndDelete(req.params.id);
    if (!bus) {
      return res
        .status(404)
        .json({ success: false, message: "Bus not found." });
    }
    res.status(200).json({
      success: true,
      message: "Bus deleted successfully.",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to delete bus.",
      error: error.message,
    });
  }
};

// ═══════════════════════════════════════════════
//  ROUTE MANAGEMENT
// ═══════════════════════════════════════════════

const requireDisplayStopName = (value, fieldLabel) => {
  const t = String(value ?? "").trim();
  if (!t) {
    throw new Error(`${fieldLabel}: display stop name is required.`);
  }
  return t;
};

const requireCity = (value, fieldLabel) => {
  const t = String(value ?? "").trim();
  if (!t) {
    throw new Error(`${fieldLabel}: city is required.`);
  }
  return t;
};

/** Full-chain payload: ordered stops[0]=start (₹0), …, last=end. Syncs source/destination/baseFare. */
/** Normalize per-leg travel metrics and both supported fare inputs. */
const normalizeStopMetrics = (rawStops) => {
    return rawStops.map((s, i) => {
        if (i === 0) {
            return {
                ...s,
                distance_from_prev: 0,
                time_from_prev_mins: 0,
                price_from_prev: 0,
                price_from_start: 0,
            };
        }
        const timeFromPrev = Math.max(0, Math.round(Number(s.time_from_prev_mins) || 0));
        const distanceFromPrev = Math.max(0, Number(s.distance_from_prev) || 0);
        const priceFromPrev = Math.max(0, Number(s.price_from_prev) || 0);
        const priceFromStart = Math.max(0, Number(s.price_from_start) || 0);
        return {
            ...s,
            distance_from_prev: distanceFromPrev,
            time_from_prev_mins: timeFromPrev,
            price_from_prev: priceFromPrev,
            price_from_start: priceFromStart,
        };
    });
};

const computeTotalRouteTime = (normalizedStops = []) => {
    if (!Array.isArray(normalizedStops) || normalizedStops.length < 2) return 0;
    const last = normalizedStops[normalizedStops.length - 1];
    return Math.round(
        normalizedStops.reduce(
            (acc, stop) => acc + Math.max(0, Math.round(Number(stop?.time_from_prev_mins) || 0)),
            0,
        ),
    );
};

const isEnabledFlag = (value) =>
  value === true || value === 1 || String(value || "").trim().toLowerCase() === "true";

const validateAndBuildFullChainRoute = (body) => {
  const {
    routeName,
    stops,
    polylineData,
    isActive,
    reverseRouteId,
    commutePlansEnabled,
    commuteFaresByPair,
    fareFromStart,
  } = body;

  if (!routeName || !String(routeName).trim()) {
    throw new Error("Route name is required.");
  }
  if (!Array.isArray(stops) || stops.length < 2) {
    throw new Error("At least two stops are required: start and end.");
  }
  if (
    Number(stops[0].price_from_prev || 0) !== 0 ||
    Number(stops[0].price_from_start || 0) !== 0 ||
    Number(stops[0].time_from_prev_mins || 0) !== 0 ||
    Number(stops[0].distance_from_prev || 0) !== 0
  ) {
    throw new Error("Start stop metrics and fares must be zero.");
  }

  const normalizedMetricsStops = normalizeStopMetrics(stops);

  const normalizedStops = normalizedMetricsStops.map((s, i) => {
    const lat = Number(s.lat);
    const lng = Number(s.lng);
    const label = `Stop ${i + 1}`;
    if (!s.stopName || !String(s.stopName).trim()) {
      throw new Error(`${label}: Google Maps location (stopName) is required.`);
    }
    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      throw new Error(`${label}: valid latitude and longitude are required.`);
    }
    return {
      stopKey: String(s.stopKey || "").trim() || randomUUID(),
      stopGroupId: String(s.stopGroupId || "").trim(),
      stopName: String(s.stopName).trim(),
      displayStopName: requireDisplayStopName(
        s.displayStopName,
        `${label} (display name)`,
      ),
      city: requireCity(s.city, label),
      lat,
      lng,
      distance_from_prev: Math.max(0, Number(s.distance_from_prev) || 0),
      time_from_prev_mins: Math.max(0, Math.round(Number(s.time_from_prev_mins) || 0)),
      price_from_prev: Math.max(0, Number(s.price_from_prev) || 0),
      price_from_start: Math.max(0, Number(s.price_from_start) || 0),
    };
  });

  const first = normalizedStops[0];
  const last = normalizedStops[normalizedStops.length - 1];
  const useStartFares = isEnabledFlag(fareFromStart);
  const useCommutePlans = isEnabledFlag(commutePlansEnabled);
  if (
    useStartFares &&
    !useCommutePlans &&
    normalizedStops.some((stop, index) => (
      index > 0 && stop.price_from_start < normalizedStops[index - 1].price_from_start
    ))
  ) {
    throw new Error("Fare from route start cannot decrease between consecutive stops.");
  }
  const commuteConfig = validateRouteCommuteConfig({
    commutePlansEnabled: useCommutePlans,
    commuteFaresByPair,
    stops: normalizedStops,
  });
  if (commuteConfig.error) throw new Error(commuteConfig.error);
  const commuteEnabled = commuteConfig.data.commutePlansEnabled === true;
  const commuteBaseFare = commuteEnabled
    ? getCommuteFullRouteOneWayFare({
        commutePlansEnabled: true,
        commuteFaresByPair: commuteConfig.data.commuteFaresByPair,
        stops: normalizedStops,
        source: normalizedStops[0],
        destination: normalizedStops[normalizedStops.length - 1],
      })
    : null;
  return {
    routeName: String(routeName).trim(),
    stops: normalizedStops,
    totalTime: computeTotalRouteTime(normalizedStops),
    source: {
      stopKey: first.stopKey,
      stopGroupId: first.stopGroupId,
      name: first.stopName,
      displayStopName: first.displayStopName,
      city: first.city,
      lat: first.lat,
      lng: first.lng,
    },
    destination: {
      stopKey: last.stopKey,
      stopGroupId: last.stopGroupId,
      name: last.stopName,
      displayStopName: last.displayStopName,
      city: last.city,
      lat: last.lat,
      lng: last.lng,
    },
    baseFare:
      commuteBaseFare != null
        ? commuteBaseFare
        : getFullRouteFare(normalizedStops, useStartFares),
    fareFromStart: useStartFares,
    polylineData: polylineData != null ? String(polylineData) : "",
    isActive: isActive !== false,
    ...commuteConfig.data,
    ...(reverseRouteId !== undefined
      ? { reverseRouteId: reverseRouteId || null }
      : {}),
  };
};

/** Legacy create body: flat source/destination + stops[] (not full-chain shape). */
const validateAndNormalizeLegacyRouteCreate = (body) => {
  const {
    routeName,
    source,
    destination,
    baseFare,
    stops,
    polylineData,
    isActive,
    reverseRouteId,
  } = body;

  if (!routeName || !String(routeName).trim()) {
    throw new Error("Route name is required.");
  }
  if (!source || !String(source.name || "").trim()) {
    throw new Error("Source Google Maps location (name) is required.");
  }
  if (!destination || !String(destination.name || "").trim()) {
    throw new Error("Destination Google Maps location (name) is required.");
  }
  const sLat = Number(source.lat);
  const sLng = Number(source.lng);
  const dLat = Number(destination.lat);
  const dLng = Number(destination.lng);
  if (
    Number.isNaN(sLat) ||
    Number.isNaN(sLng) ||
    Number.isNaN(dLat) ||
    Number.isNaN(dLng)
  ) {
    throw new Error(
      "Source and destination must have valid latitude and longitude.",
    );
  }

  const rawStops = Array.isArray(stops) ? stops : [];
  const timedRawStops = normalizeStopMetrics(rawStops);
  const normalizedStops = timedRawStops.map((s, i) => {
    const lat = Number(s.lat);
    const lng = Number(s.lng);
    const label = `Stop ${i + 1}`;
    if (!s.stopName || !String(s.stopName).trim()) {
      throw new Error(`${label}: Google Maps location (stopName) is required.`);
    }
    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      throw new Error(`${label}: valid latitude and longitude are required.`);
    }
    return {
      stopGroupId: String(s.stopGroupId || "").trim(),
      stopName: String(s.stopName).trim(),
      displayStopName: requireDisplayStopName(
        s.displayStopName,
        `${label} (display name)`,
      ),
      city: requireCity(s.city, label),
      lat,
      lng,
      distance_from_prev: Math.max(0, Number(s.distance_from_prev) || 0),
      time_from_prev_mins: Math.max(0, Math.round(Number(s.time_from_prev_mins) || 0)),
      price_from_prev: Math.max(0, Number(s.price_from_prev) || 0),
    };
  });

  return {
    routeName: String(routeName).trim(),
    source: {
      stopGroupId: String(source.stopGroupId || "").trim(),
      name: String(source.name).trim(),
      displayStopName: requireDisplayStopName(
        source.displayStopName,
        "Source (display name)",
      ),
      city: requireCity(source.city, "Source"),
      lat: sLat,
      lng: sLng,
    },
    destination: {
      stopGroupId: String(destination.stopGroupId || "").trim(),
      name: String(destination.name).trim(),
      displayStopName: requireDisplayStopName(
        destination.displayStopName,
        "Destination (display name)",
      ),
      city: requireCity(destination.city, "Destination"),
      lat: dLat,
      lng: dLng,
    },
    baseFare:
      baseFare != null
        ? Number(baseFare) || 0
        : normalizedStops.reduce((acc, stop) => acc + (Number(stop.price_from_prev) || 0), 0),
    stops: normalizedStops,
    totalTime: computeTotalRouteTime(normalizedStops),
    polylineData: polylineData != null ? String(polylineData) : "",
    isActive: isActive !== false,
    ...(reverseRouteId !== undefined
      ? { reverseRouteId: reverseRouteId || null }
      : {}),
  };
};

/**
 * Partial PUT: only validate displayStopName when nested objects / stops are sent.
 * Avoids blocking minor field updates on very old routes until admin saves full form.
 */
const validateLegacyRoutePartialUpdate = (body) => {
  if (body.source != null && typeof body.source === "object") {
    if (body.source.name != null && String(body.source.name).trim() !== "") {
      requireDisplayStopName(
        body.source.displayStopName,
        "Source (display name)",
      );
      requireCity(body.source.city, "Source");
    } else if (body.source.displayStopName !== undefined) {
      requireDisplayStopName(
        body.source.displayStopName,
        "Source (display name)",
      );
    } else if (body.source.city !== undefined) {
      requireCity(body.source.city, "Source");
    }
  }
  if (body.destination != null && typeof body.destination === "object") {
    if (
      body.destination.name != null &&
      String(body.destination.name).trim() !== ""
    ) {
      requireDisplayStopName(
        body.destination.displayStopName,
        "Destination (display name)",
      );
      requireCity(body.destination.city, "Destination");
    } else if (body.destination.displayStopName !== undefined) {
      requireDisplayStopName(
        body.destination.displayStopName,
        "Destination (display name)",
      );
    } else if (body.destination.city !== undefined) {
      requireCity(body.destination.city, "Destination");
    }
  }
  if (Array.isArray(body.stops)) {
    body.stops.forEach((s, i) => {
      const label = `Stop ${i + 1} (display name)`;
      if (s && (s.stopName != null || s.lat != null)) {
        requireDisplayStopName(s.displayStopName, label);
        requireCity(s.city, `Stop ${i + 1}`);
      } else if (s && s.displayStopName !== undefined) {
        requireDisplayStopName(s.displayStopName, label);
      } else if (s && s.city !== undefined) {
        requireCity(s.city, `Stop ${i + 1}`);
      }
    });
  }
};

const isFullChainStopsPayload = (body) =>
  Array.isArray(body.stops) &&
  body.stops.length >= 2 &&
  (Number(body.stops[0].price_from_prev || 0) === 0);

const getDirectionsApiKey = () =>
  process.env.GOOGLE_MAPS_DIRECTIONS_API_KEY?.trim() || "";

const normalizeOverviewPolyline = (route) => {
  const poly = route?.overview_polyline;
  if (typeof poly === "string") return poly;
  if (poly?.points) return String(poly.points);
  return "";
};

const applyShortestLegMetricsToStops = (stops, legMetrics) => {
  const nextStops = stops.map((s) => ({ ...s }));
  if (nextStops[0]) {
    nextStops[0].distance_from_prev = 0;
    nextStops[0].time_from_prev_mins = 0;
    nextStops[0].price_from_prev = Number(nextStops[0].price_from_prev) || 0;
    nextStops[0].price_from_start = Number(nextStops[0].price_from_start) || 0;
  }
  if (!Array.isArray(legMetrics)) return nextStops;
  for (let i = 1; i < nextStops.length && i < legMetrics.length; i += 1) {
    const m = legMetrics[i];
    nextStops[i].distance_from_prev = Math.max(0, Number(m?.distanceKm) || 0);
  }
  return nextStops;
};

const rebuildRouteWithDirections = async (doc) => {
  const stops = Array.isArray(doc?.stops) ? doc.stops : [];
  if (stops.length < 2) return doc;
  const points = stops.map((s) => ({ lat: Number(s.lat), lng: Number(s.lng) }));
  const { legMetrics, polylineData } = await computeShortestLegMetrics(points);
  return {
    ...doc,
    stops: applyShortestLegMetricsToStops(stops, legMetrics),
    polylineData: polylineData || "",
  };
};

const ensureSystemReverseRoute = async (outboundRouteId) => {
  const outboundRoute = await Route.findById(outboundRouteId);
  if (!outboundRoute) throw new Error("Outbound route not found.");
  if (outboundRoute.isSystemGeneratedReverse) {
    throw new Error("Select the outbound route; a generated return route cannot be scheduled directly.");
  }

  const reversePayload = buildReverseRoutePayload(outboundRoute);
  if (reversePayload.error) throw new Error(reversePayload.error);

  let reverseRoute = await Route.findOne({ generatedFromRouteId: outboundRoute._id });
  const data = {
    ...reversePayload.data,
    reverseRouteId: outboundRoute._id,
    generatedFromRouteId: outboundRoute._id,
    isSystemGeneratedReverse: true,
  };
  if (reverseRoute) {
    for (const field of ['baseFare', 'fareFromStart', 'commutePlansEnabled', 'commuteFaresByPair',
      'ridePlanEligible', 'ridePlanCityId', 'ridePlanCategory', 'ridePlanFareTax']) delete data[field];
    data.stops = data.stops.map((stop) => {
      const prior = reverseRoute.stops?.find((row) => row.stopKey === stop.stopKey);
      return prior ? { ...stop, price_from_prev: prior.price_from_prev, price_from_start: prior.price_from_start } : stop;
    });
    reverseRoute = await Route.findByIdAndUpdate(reverseRoute._id, data, {
      returnDocument: "after",
      runValidators: true,
    });
  } else {
    reverseRoute = await Route.create(data);
  }

  if (String(outboundRoute.reverseRouteId || "") !== String(reverseRoute._id)) {
    outboundRoute.reverseRouteId = reverseRoute._id;
    await outboundRoute.save();
  }
  return reverseRoute;
};

const buildDirectionsRoutePayload = (legMetrics, polylineData) => ({
  overview_polyline: polylineData
    ? { points: polylineData }
    : { points: "" },
  legs: (legMetrics || []).slice(1).map((m) => ({
    distance: { value: Math.round((Number(m.distanceKm) || 0) * 1000) },
    duration: { value: Math.max(0, Math.round(Number(m.durationMin) || 0) * 60) },
  })),
});

// ─── POST /api/admin/routes ───
const createRoute = async (req, res) => {
  try {
    if (!allowRideConfiguration(req, res)) return;
    let doc = req.body;

    if (isFullChainStopsPayload(req.body)) {
      try {
        const validated = validateAndBuildFullChainRoute(req.body);
        doc = await rebuildRouteWithDirections(validated);
      } catch (e) {
        const status = String(e?.message || "").includes(
          "GOOGLE_MAPS_DIRECTIONS_API_KEY",
        )
          ? 503
          : 400;
        return res.status(status).json({ success: false, message: e.message });
      }
    } else {
      try {
        doc = validateAndNormalizeLegacyRouteCreate(req.body);
      } catch (e) {
        return res.status(400).json({ success: false, message: e.message });
      }
    }

    for (const field of ['ridePlanEligible', 'ridePlanCityId', 'ridePlanCategory', 'ridePlanFareTax']) {
      if (req.body[field] !== undefined) doc[field] = req.body[field];
    }
    const route = await Route.create(doc);

    res.status(201).json({
      success: true,
      message: "Route created successfully.",
      data: route,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to create route.",
      error: error.message,
    });
  }
};

const copyRoute = async (req, res) => {
  try {
    const source = await Route.findById(req.params.id).lean();
    if (!source) return res.status(404).json({ success: false, message: "Route not found." });
    if (source.isSystemGeneratedReverse) {
      return res.status(400).json({ success: false, message: "Select a visible route to copy." });
    }
    const route = await createRouteCopy(source);
    return res.status(201).json({ success: true, message: "Route copied successfully.", data: route });
  } catch (error) {
    return res.status(error.statusCode || (error.name === "CastError" ? 400 : 500)).json({
      success: false, message: error.statusCode ? error.message : "Failed to copy route.",
    });
  }
};

// ─── POST /api/admin/routes/:id/reverse ───
// Creates a visible reverse copy (stops last→first). Keeps map location + display
// names; reverses per-leg time/distance/fare. Optional custom routeName.
const createReverseRoute = async (req, res) => {
  try {
    const sourceRoute = await Route.findById(req.params.id);
    if (!sourceRoute) {
      return res
        .status(404)
        .json({ success: false, message: "Route not found." });
    }
    if (sourceRoute.isSystemGeneratedReverse) {
      return res.status(400).json({
        success: false,
        message: "Cannot reverse a system-generated return route. Select the outbound route instead.",
      });
    }

    const reversePayload = buildReverseRoutePayload(sourceRoute);
    if (reversePayload.error) {
      return res
        .status(400)
        .json({ success: false, message: reversePayload.error });
    }

    const customName = String(req.body?.routeName || "").trim();
    const doc = {
      ...reversePayload.data,
      routeName: customName || reversePayload.data.routeName,
      isSystemGeneratedReverse: false,
      generatedFromRouteId: null,
      reverseRouteId: null,
    };

    const route = await Route.create(doc);

    res.status(201).json({
      success: true,
      message: "Reverse route created successfully.",
      data: route,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to create reverse route.",
      error: error.message,
    });
  }
};

// ─── GET /api/admin/routes ───
const getAllRoutes = async (req, res) => {
  try {
    const routes = await Route.find({ isSystemGeneratedReverse: { $ne: true } })
      .populate("reverseRouteId")
      .sort({ createdAt: -1 });
    res.status(200).json({
      success: true,
      count: routes.length,
      data: routes,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch routes.",
      error: error.message,
    });
  }
};

// ─── GET /api/admin/routes/:id ───
const getRouteById = async (req, res) => {
  try {
    const route = await Route.findById(req.params.id).populate(
      "reverseRouteId",
    );
    if (!route) {
      return res
        .status(404)
        .json({ success: false, message: "Route not found." });
    }
    res.status(200).json({
      success: true,
      data: route,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch route.",
      error: error.message,
    });
  }
};

// ─── PUT /api/admin/routes/:id ───
const updateRoute = async (req, res) => {
  try {
    if (!allowRideConfiguration(req, res)) return;
    let payload = req.body;
    if (['stops', 'source', 'destination'].some((field) => req.body[field] !== undefined) &&
      (sharedInventoryEnabled() || require('mongoose').connection.readyState === 1)) {
      const reverseIds = await Route.find({ generatedFromRouteId: req.params.id }).distinct('_id');
      const instances = await JourneyInstance.find({ routeId: { $in: [req.params.id, ...reverseIds] }, status: { $in: ['SCHEDULED', 'ONGOING'] } }).distinct('_id');
      if (await Booking.exists({ entitlementVersion: 2, journeyInstanceId: { $in: instances },
        bookingStatus: { $in: ['Pending', 'Confirmed', 'Boarded'] } })) {
        return res.status(409).json({ success: false, code: 'DATED_OPERATION_REQUIRED',
          message: 'This route has active dated ride reservations. Copy the route and apply reviewed changes to individual journeys.' });
      }
    }

    if (isFullChainStopsPayload(req.body)) {
      try {
        const validated = validateAndBuildFullChainRoute(req.body);
        payload = await rebuildRouteWithDirections(validated);
      } catch (e) {
        const status = String(e?.message || "").includes(
          "GOOGLE_MAPS_DIRECTIONS_API_KEY",
        )
          ? 503
          : 400;
        return res.status(status).json({ success: false, message: e.message });
      }
    } else {
      try {
        validateLegacyRoutePartialUpdate(req.body);
      } catch (e) {
        return res.status(400).json({ success: false, message: e.message });
      }
    }

    // Defensive fallback: whenever stops are present in update payload,
    // ensure totalTime is always recomputed from latest cumulative timings.
    if (Array.isArray(payload?.stops) && payload.stops.length >= 2) {
      const normalizedForTotal = normalizeStopMetrics(payload.stops).map((s) => ({
        ...s,
        time_from_prev_mins: Number(s.time_from_prev_mins) || 0,
      }));
      payload.totalTime = computeTotalRouteTime(normalizedForTotal);
    }

    for (const field of ['ridePlanEligible', 'ridePlanCityId', 'ridePlanCategory', 'ridePlanFareTax']) {
      if (req.body[field] !== undefined) payload[field] = req.body[field];
    }
    const route = await Route.findByIdAndUpdate(req.params.id, payload, {
      returnDocument: "after",
      runValidators: true,
    });
    if (!route) {
      return res
        .status(404)
        .json({ success: false, message: "Route not found." });
    }
    if (!route.isSystemGeneratedReverse) {
      const generatedReverse = await Route.exists({ generatedFromRouteId: route._id });
      if (generatedReverse) await ensureSystemReverseRoute(route._id);
    }
    res.status(200).json({
      success: true,
      message: "Route updated successfully.",
      data: route,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update route.",
      error: error.message,
    });
  }
};

// ═══════════════════════════════════════════════
//  SCHEDULE MANAGEMENT
// ═══════════════════════════════════════════════

const RECURRING_WEEK_DAYS = [
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
  "Sun",
  "All Days",
];

const normalizeRecurringDays = (days = []) => {
  if (!Array.isArray(days)) return [];
  const normalized = [
    ...new Set(days.map((day) => String(day || "").trim())),
  ].filter((day) => RECURRING_WEEK_DAYS.includes(day));
  if (normalized.includes("All Days")) return ["All Days"];
  return normalized;
};

const buildRecurringPayload = ({ isRecurring, recurringDays }) => {
  const normalizedDays = normalizeRecurringDays(recurringDays);
  const recurringEnabled = Boolean(isRecurring);

  if (recurringEnabled && normalizedDays.length === 0) {
    return {
      error:
        "Please select at least one recurring day when recurring trip is enabled.",
    };
  }

  return {
    data: {
      isRecurring: recurringEnabled && normalizedDays.length > 0,
      recurringDays: recurringEnabled ? normalizedDays : [],
    },
  };
};

const normalizeMasterScheduleStatus = (value) => {
  const normalized = String(value || "")
    .trim()
    .toUpperCase();
  if (normalized === "CANCELLED") return "CANCELLED";
  if (
    normalized === "ACTIVE" ||
    normalized === "SCHEDULED" ||
    normalized === "IN_TRANSIT" ||
    normalized === "HALTED_AT_STOP" ||
    normalized === "COMPLETED"
  ) {
    return "ACTIVE";
  }
  return undefined;
};

const provisionScheduleInstances = async (schedule, windowDays = 14, previousSchedule = null) => {
  if (schedule.isRecurring) {
    return generateInstancesForSchedule(schedule, { windowDays, previousSchedule });
  }
  await ensureOneOffJourneyInstanceForSchedule(schedule, { previousSchedule }).catch(() => null);
  return null;
};

const notifyAssignedSchedule = async (scheduleId) => {
  try {
    const populated = await Schedule.findById(scheduleId)
      .populate({ path: "routeId", select: "routeName source destination" })
      .populate({ path: "driverId", select: "_id name" });
    if (populated) await notifyTripAssigned(populated, populated.routeId);
  } catch (_notifyErr) {
    /* non-fatal */
  }
};

// ─── POST /api/admin/schedules ───
const createSchedule = async (req, res) => {
  const createdScheduleIds = [];
  try {
    if (!allowRideConfiguration(req, res)) return;
    const {
      routeId,
      busId,
      driverId,
      departureDate,
      arrivalDate,
      isRecurring = false,
      recurringDays = [],
      isCancellationAllowed = true,
      returnTripEnabled = false,
      returnSchedule: returnScheduleInput = null,
    } = req.body;
    const returnEnabled = isEnabledFlag(returnTripEnabled);
    const outboundWindow = validateScheduleWindow(departureDate, arrivalDate);
    if (outboundWindow.error) {
      return res.status(400).json({ success: false, message: outboundWindow.error });
    }

    const recurringConfig = buildRecurringPayload({
      isRecurring,
      recurringDays,
    });
    if (recurringConfig.error) {
      return res.status(400).json({
        success: false,
        message: recurringConfig.error,
      });
    }

    let reverseRoute = null;
    if (returnEnabled) {
      try {
        reverseRoute = await ensureSystemReverseRoute(routeId);
      } catch (routeError) {
        return res.status(400).json({ success: false, message: routeError.message });
      }
    }

    const returnConfig = returnEnabled
      ? buildReturnScheduleConfig({
          outbound: {
            routeId,
            busId,
            driverId,
            departureDate,
            arrivalDate,
            isCancellationAllowed,
            reverseRouteId: reverseRoute?._id,
          },
          returnSchedule: returnScheduleInput,
          recurringConfig: recurringConfig.data,
        })
      : null;
    if (returnConfig?.error) {
      return res.status(400).json({ success: false, message: returnConfig.error });
    }

    const schedule = await Schedule.create({
      ridePlanService: req.body.ridePlanService,
      routeId,
      busId,
      driverId,
      departureDate,
      arrivalDate,
      status: "ACTIVE",
      validFrom: departureDate,
      current_stop_index: 0,
      isCancellationAllowed,
      tripType: returnEnabled ? TRIP_TYPES.ROUND_TRIP : TRIP_TYPES.ONE_WAY,
      tripDirection: TRIP_DIRECTIONS.OUTBOUND,
      ...recurringConfig.data,
    });
    createdScheduleIds.push(schedule._id);

    let pairedSchedule = null;
    if (returnConfig?.data) {
      pairedSchedule = await Schedule.create({
        ...returnConfig.data,
        pairedScheduleId: schedule._id,
      });
      createdScheduleIds.push(pairedSchedule._id);
      schedule.pairedScheduleId = pairedSchedule._id;
      await schedule.save();
    }

    const generatedInstances = await provisionScheduleInstances(schedule);
    const generatedReturnInstances = pairedSchedule
      ? await provisionScheduleInstances(pairedSchedule)
      : null;

    await Promise.all([
      notifyAssignedSchedule(schedule._id),
      pairedSchedule ? notifyAssignedSchedule(pairedSchedule._id) : null,
    ]);

    emitTripDataSynced({
      scheduleId: schedule._id,
      driverIds: [toDriverIdString(schedule.driverId)],
      source: "admin/create_schedule",
    });
    if (pairedSchedule) {
      emitTripDataSynced({
        scheduleId: pairedSchedule._id,
        driverIds: [toDriverIdString(pairedSchedule.driverId)],
        source: "admin/create_return_schedule",
      });
    }

    res.status(201).json({
      success: true,
      message: "Schedule created successfully.",
      data: {
        ...schedule.toObject(),
        returnSchedule: pairedSchedule,
      },
      meta: generatedInstances || generatedReturnInstances
        ? {
            generatedInstances: {
              createdCount: Number(generatedInstances?.createdCount || 0),
              skippedCount: Number(generatedInstances?.skippedCount || 0),
            },
            returnGeneratedInstances: {
              createdCount: Number(generatedReturnInstances?.createdCount || 0),
              skippedCount: Number(generatedReturnInstances?.skippedCount || 0),
            },
          }
        : undefined,
    });
  } catch (error) {
    if (createdScheduleIds.length) {
      await JourneyInstance.deleteMany({ scheduleId: { $in: createdScheduleIds } }).catch(() => null);
      await Schedule.deleteMany({ _id: { $in: createdScheduleIds } }).catch(() => null);
    }
    res.status(500).json({
      success: false,
      message: "Failed to create schedule.",
      error: error.message,
    });
  }
};

const copySchedule = async (req, res) => {
  const copies = [];
  try {
    const source = await Schedule.findById(req.params.id).lean();
    if (!source) return res.status(404).json({ success: false, message: "Schedule not found." });
    if (source.tripDirection === TRIP_DIRECTIONS.RETURN) {
      return res.status(400).json({ success: false, message: "Copy the outbound schedule to include both journeys." });
    }
    let returning = null;
    if (source.tripType === TRIP_TYPES.ROUND_TRIP) {
      returning = source.pairedScheduleId
        ? await Schedule.findById(source.pairedScheduleId).lean() : null;
      if (!returning || returning.tripDirection !== TRIP_DIRECTIONS.RETURN ||
          String(returning.pairedScheduleId) !== String(source._id)) {
        return res.status(409).json({ success: false, message: "Restore the linked return schedule before copying this trip." });
      }
    }
    for (const template of [source, returning].filter(Boolean)) {
      const window = validateScheduleWindow(template.departureDate, template.arrivalDate);
      if (window.error) return res.status(400).json({ success: false, message: window.error });
    }
    const outbound = new Schedule(buildScheduleCopy(source));
    const paired = returning ? new Schedule(buildScheduleCopy(returning)) : null;
    if (paired) {
      outbound.pairedScheduleId = paired._id;
      paired.pairedScheduleId = outbound._id;
    }
    for (const schedule of [outbound, paired].filter(Boolean)) {
      await schedule.save();
      copies.push(schedule);
    }
    for (const schedule of copies) {
      if (schedule.isRecurring) await generateInstancesForSchedule(schedule);
      else await ensureOneOffJourneyInstanceForSchedule(schedule);
    }
    await Promise.all(copies.map((schedule) => notifyAssignedSchedule(schedule._id)));
    copies.forEach((schedule) => emitTripDataSynced({
      scheduleId: schedule._id,
      driverIds: [schedule.driverId],
      source: "admin/copy_schedule",
    }));
    return res.status(201).json({
      success: true, message: "Schedule copied successfully.",
      data: { ...outbound.toObject(), returnSchedule: paired },
    });
  } catch (error) {
    if (copies.length) {
      const filter = { $in: copies.map((schedule) => schedule._id) };
      await JourneyInstance.deleteMany({ scheduleId: filter }).catch(() => null);
      await Schedule.deleteMany({ _id: filter }).catch(() => null);
    }
    return res.status(error.name === "CastError" ? 400 : 500).json({
      success: false, message: "Failed to copy schedule. Please try again.",
    });
  }
};

const BOOKED_SEAT_QUERY = {
  bookingStatus: { $in: ["Confirmed", "Boarded"] },
  paymentStatus: "Completed",
};

const getBookedSeatRows = (booking) =>
  (Array.isArray(booking?.seatNumbers) ? booking.seatNumbers : [])
    .filter((seat) => String(seat?.status || "").toUpperCase() !== "CANCELLED")
    .map((seat) => ({
      seatNumber: seat.seatNumber,
      passengerName: seat.passengerName || "Passenger",
      passengerAge: seat.passengerAge,
      passengerGender: seat.passengerGender,
      pnr: booking.pnrNumber,
      customerName: booking.customerId?.name || "Passenger",
      phone: booking.customerId?.phone || "",
      boardingStop: booking.boardingStop,
      dropStop: booking.dropStop,
      totalAmount: booking.totalAmount,
    }));

const buildBookingSeatSummary = (bookings = []) => {
  const bookedSeats = bookings.flatMap(getBookedSeatRows);
  return {
    bookedSeatCount: bookedSeats.length,
    bookedSeats,
    bookingCount: bookings.length,
  };
};

const groupBookingsByScheduleId = (bookings = []) => {
  const grouped = new Map();
  bookings.forEach((booking) => {
    const key = String(booking.scheduleId?._id || booking.scheduleId || "");
    if (!key) return;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(booking);
  });
  return grouped;
};

// ─── GET /api/admin/schedules ───
const getAllSchedules = async (req, res) => {
  try {
    const schedules = await Schedule.find({ tripDirection: { $ne: TRIP_DIRECTIONS.RETURN } })
      .populate("routeId")
      .populate("busId")
      .populate({ path: "driverId", model: "Driver", select: "name phone isOnline" })
      .populate({
        path: "pairedScheduleId",
        populate: [
          { path: "routeId" },
          { path: "busId" },
          { path: "driverId", model: "Driver", select: "name phone isOnline" },
        ],
      })
      .sort({ departureDate: -1 });

    const scheduleIds = schedules.map((schedule) => schedule._id);
    const [instances, bookings] = await Promise.all([
      JourneyInstance.find({
        scheduleId: { $in: scheduleIds },
      })
        .sort({ date: 1 })
        .select(
          "scheduleId date serviceDateKey plannedDepartureTime plannedArrivalTime busId driverId status dutyStatus attemptCount lastAlertSentAt createdAt updatedAt",
        ),
      Booking.find({ ...BOOKED_SEAT_QUERY, $or: [
        { scheduleId: { $in: scheduleIds } }, { returnScheduleId: { $in: scheduleIds } },
      ] })
        .populate("customerId", "name phone")
        .select(JOURNEY_BOOKING_FIELDS),
    ]);

    const instanceMap = new Map();
    instances.forEach((instance) => {
      const key = String(instance.scheduleId);
      if (!instanceMap.has(key)) instanceMap.set(key, []);
      instanceMap.get(key).push(instance);
    });
    const bookingsByScheduleId = groupBookingsByScheduleId(bookings);
    const currentServiceDateKey = getServiceDateKey(new Date());

    const withTrips = schedules.map((schedule) => {
      const plain =
        typeof schedule.toObject === "function"
          ? schedule.toObject()
          : schedule;
      const scheduleBookings = bookingsByScheduleId.get(String(schedule._id)) || [];
      const bookingSummary = buildBookingSeatSummary(scheduleBookings);
      const upcomingTrips = (instanceMap.get(String(schedule._id)) || []).map((instance) => {
        const instanceBookings = selectJourneyBookings(bookings, schedule, instance);
        const instanceSummary = buildBookingSeatSummary(instanceBookings);
        return {
          ...(typeof instance.toObject === 'function' ? instance.toObject() : instance),
          bookingSummary: instanceSummary,
          bookedSeats: instanceSummary.bookedSeats.map((seat) => seat.seatNumber),
        };
      });
      const currentInstance = schedule.isRecurring
        ? upcomingTrips.find((instance) => {
            const instanceDateKey =
              String(instance.serviceDateKey || "").trim() ||
              getServiceDateKey(instance.plannedDepartureTime || instance.date);
            return instanceDateKey === currentServiceDateKey;
          })
        : null;
      const visibleBookingSummary = schedule.isRecurring
        ? currentInstance?.bookingSummary || buildBookingSeatSummary([])
        : bookingSummary;
      return {
        ...plain,
        bookingSummary: visibleBookingSummary,
        bookedSeats: visibleBookingSummary.bookedSeats.map((seat) => seat.seatNumber),
        upcomingTrips,
        currentServiceDateKey,
        currentDayInstance: currentInstance || null,
      };
    });

    res.status(200).json({
      success: true,
      count: withTrips.length,
      data: withTrips,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch schedules.",
      error: error.message,
    });
  }
};

// ─── GET /api/admin/schedules/:id/instances ───
const getScheduleInstances = async (req, res) => {
  try {
    const schedule = await Schedule.findById(req.params.id).select(
      "_id routeId busId driverId status isRecurring recurringDays validFrom validUntil departureDate arrivalDate",
    );

    if (!schedule) {
      return res
        .status(404)
        .json({ success: false, message: "Schedule not found." });
    }

    const [instances, bookings] = await Promise.all([
      JourneyInstance.find({ scheduleId: schedule._id })
        .sort({ date: 1 })
        .populate("routeId", "routeName source destination")
        .populate("busId", "busName busNumber totalCapacity")
        .populate("driverId", "name phone"),
      Booking.find({ ...BOOKED_SEAT_QUERY, $or: [
        { scheduleId: schedule._id }, { returnScheduleId: schedule._id },
      ] })
        .populate("customerId", "name phone")
        .select(JOURNEY_BOOKING_FIELDS),
    ]);
    const bookingSummary = buildBookingSeatSummary(bookings);
    const enrichedInstances = instances.map((instance) => {
      const plain =
        typeof instance.toObject === "function" ? instance.toObject() : instance;
      const instanceBookings = selectJourneyBookings(bookings, schedule, instance).map((booking) => {
        if (String(booking.returnScheduleId || '') !== String(schedule._id)) return booking;
        return { ...(booking.toObject ? booking.toObject() : booking),
          boardingStop: booking.dropStop, dropStop: booking.boardingStop };
      });
      const instanceBookingSummary = buildBookingSeatSummary(instanceBookings);
      return {
        ...plain,
        bookingSummary: instanceBookingSummary,
        bookedSeats: instanceBookingSummary.bookedSeats.map((seat) => seat.seatNumber),
      };
    });

    res.status(200).json({
      success: true,
      count: enrichedInstances.length,
      data: enrichedInstances,
      schedule: {
        ...(typeof schedule.toObject === "function" ? schedule.toObject() : schedule),
        bookingSummary,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch schedule instances.",
      error: error.message,
    });
  }
};

// ─── PATCH /api/admin/schedules/:id/instances/:instanceId/status ───
const updateScheduleInstanceStatus = async (req, res) => {
  try {
    const { id, instanceId } = req.params;
    const nextStatus = String(req.body?.status || "")
      .trim()
      .toUpperCase();
    const allowedStatuses = ["SCHEDULED", "ONGOING", "COMPLETED", "CANCELLED"];

    if (!allowedStatuses.includes(nextStatus)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Must be one of: ${allowedStatuses.join(", ")}`,
      });
    }

    const instance = await JourneyInstance.findOne({
      _id: instanceId,
      scheduleId: id,
    });

    if (!instance) {
      return res.status(404).json({
        success: false,
        message: "Journey instance not found for this schedule.",
      });
    }
    if (!await allowRideOperation(req, res, instance)) return;

    if (
      nextStatus === "ONGOING" &&
      String(instance.dutyStatus || "").toUpperCase() !== "ACCEPTED"
    ) {
      return res.status(409).json({
        success: false,
        message: "Driver must accept this daily duty before the journey can start.",
      });
    }

    let cancellationRefunds = [];

    if (req.body.assignmentVersion != null && Number(req.body.assignmentVersion) !== (instance.assignmentVersion || 1)) {
      return res.status(409).json({ success: false, code: 'VERSION_CONFLICT', message: 'The journey changed. Refresh the impact preview.' });
    }
    const beforeOperation = { assignmentVersion: instance.assignmentVersion || 1 };
    instance.status = nextStatus;
    if (nextStatus === "ONGOING" && !instance.actualDepartureTime) {
      instance.actualDepartureTime = new Date();
    }
    if (nextStatus === "COMPLETED") {
      if (!instance.actualDepartureTime)
        instance.actualDepartureTime = new Date();
      if (!instance.actualArrivalTime) instance.actualArrivalTime = new Date();
      instance.dutyStatus = "COMPLETED";
    }
    if (nextStatus === "SCHEDULED") {
      instance.actualDepartureTime = null;
      instance.actualArrivalTime = null;
      instance.dutyStatus = "PENDING";
      instance.attemptCount = 0;
      instance.lastAlertSentAt = null;
      instance.escalationCallPlacedAt = null;
      instance.escalationCallAttemptCount = 0;
      instance.escalationCallSid = null;
      instance.escalationCallStatus = null;
      instance.escalationCallErrorCode = null;
      instance.escalationCallErrorMessage = null;
      instance.escalationCallNextRetryAt = null;
      instance.escalationCallInFlightAt = null;
    }
    if (nextStatus === "CANCELLED") {
      instance.actualArrivalTime = null;
      instance.dutyStatus = "CANCELLED_BY_SYSTEM";
    }

    await persistJourneyOperation(instance, beforeOperation, req.body?.cancelReason || 'Journey status changed by operator.');

    if (nextStatus === "CANCELLED") {
      const cancelReason =
        req.body?.cancelReason ||
        req.body?.cancellationReason ||
        "Trip cancelled by admin.";
      cancellationRefunds = await refundConfirmedBookingsForCancelledTrip(
        instance._id,
        cancelReason,
      );
      const siblings = await cancelSameDayScheduleInstances({
        instance,
        reason: cancelReason,
        source: "admin/instance_status",
      });
      for (const sibling of siblings) {
        if (String(sibling._id) === String(instance._id)) continue;
        const siblingRefunds = await refundConfirmedBookingsForCancelledTrip(
          sibling._id,
          cancelReason,
        );
        cancellationRefunds = [...(cancellationRefunds || []), ...(siblingRefunds || [])];
      }
    }

    if (nextStatus === "SCHEDULED") {
      await clearDeferredTripCancellationRefunds({
        journeyInstanceId: instance._id,
        notifyPassengers: true,
      });
    }

    // Notify driver of status change
    try {
      const instanceDriverId = toDriverIdString(instance.driverId);
      if (instanceDriverId) {
        const depStr = instance.plannedDepartureTime
          ? new Date(instance.plannedDepartureTime).toLocaleString("en-IN", {
              day: "2-digit",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
              hour12: true,
            })
          : "";
        const statusMessages = {
          ONGOING: `Your trip on ${depStr} has been marked as In Transit by admin.`,
          COMPLETED: `Your trip on ${depStr} has been marked as Completed by admin.`,
          CANCELLED: `Your trip on ${depStr} has been cancelled by admin.`,
          SCHEDULED: `Your trip on ${depStr} has been reset to Scheduled by admin.`,
        };
        const msg =
          statusMessages[nextStatus] ||
          `Your trip on ${depStr} status was updated to ${nextStatus} by admin.`;
        await createDriverNotification({
          driverId: instanceDriverId,
          type: nextStatus === "CANCELLED" ? "TRIP_CANCELLED" : "TRIP_UPDATED",
          title:
            nextStatus === "CANCELLED"
              ? "Trip cancelled"
              : "Trip status updated",
          message: msg,
          scheduleId: String(id),
          meta: {
            journeyInstanceId: String(instance._id),
            newStatus: nextStatus,
          },
        });
      }
    } catch (_notifyErr) {
      /* non-fatal */
    }

    try {
      const { getIO } = require("../utils/socket");
      const io = getIO();
      const payload = {
        scheduleId: String(id),
        journeyInstanceId: String(instance._id),
        journeyStatus: String(instance.status || "").toUpperCase(),
        driverId: String(instance.driverId || ""),
        dutyStatus: String(instance.dutyStatus || "PENDING"),
        attemptCount: Number(instance.attemptCount) || 0,
        lastAlertSentAt: instance.lastAlertSentAt
          ? new Date(instance.lastAlertSentAt).toISOString()
          : null,
        source: "admin/instance_status",
        updatedAt: new Date().toISOString(),
      };
      io.to("admin_room").emit("schedule:duty_status_updated", payload);
      io.emit("schedule:duty_status_updated", payload);
    } catch (_socketErr) {
      /* best-effort */
    }

    emitTripDataSynced({
      scheduleId: id,
      journeyInstanceId: instance._id,
      driverIds: [toDriverIdString(instance.driverId)],
      source: "admin/instance_status",
    });

    res.status(200).json({
      success: true,
      message: "Journey instance status updated successfully.",
      data: instance,
      meta: nextStatus === "CANCELLED" ? { cancellationRefunds } : undefined,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update journey instance status.",
      error: error.message,
    });
  }
};

// ─── PUT /api/admin/schedules/:id/instances/:instanceId ───
const updateScheduleInstance = async (req, res) => {
  try {
    const { id, instanceId } = req.params;
    const {
      routeId,
      busId,
      driverId,
      date,
      plannedDepartureTime,
      plannedArrivalTime,
      status,
      dutyStatus,
    } = req.body || {};

    const instance = await JourneyInstance.findOne({
      _id: instanceId,
      scheduleId: id,
    });

    if (!instance) {
      return res.status(404).json({
        success: false,
        message: "Journey instance not found for this schedule.",
      });
    }
    if (!await allowRideOperation(req, res, instance)) return;

    const masterSchedule = await Schedule.findById(id).select("isRecurring").lean();
    if (!masterSchedule) {
      return res.status(404).json({
        success: false,
        message: "Schedule not found.",
      });
    }

    const previousDriverId = toDriverIdString(instance.driverId);
    if (req.body.assignmentVersion != null && Number(req.body.assignmentVersion) !== (instance.assignmentVersion || 1)) {
      return res.status(409).json({ success: false, code: 'VERSION_CONFLICT', message: 'The journey changed. Refresh the impact preview.' });
    }
    const beforeSnapshot = {
      assignmentVersion: instance.assignmentVersion || 1,
      driverId: toDriverIdString(instance.driverId),
      routeId: toDriverIdString(instance.routeId),
      busId: toDriverIdString(instance.busId),
      status: String(instance.status || "").toUpperCase(),
      dutyStatus: String(instance.dutyStatus || "").toUpperCase(),
      date: instance.date ? new Date(instance.date) : null,
      plannedDepartureTime: instance.plannedDepartureTime
        ? new Date(instance.plannedDepartureTime)
        : null,
      plannedArrivalTime: instance.plannedArrivalTime
        ? new Date(instance.plannedArrivalTime)
        : null,
    };
    let cancellationRefunds = [];

    const changedAssignments = Object.entries({ routeId, busId, driverId })
      .filter(([field, value]) => value && String(value) !== beforeSnapshot[field])
      .map(([field]) => field);
    if (changedAssignments.length && beforeSnapshot.status === "ONGOING") {
      return res.status(409).json({ success: false, message: "Finish the ongoing journey before changing its assignment." });
    }
    if (routeId) instance.routeId = routeId;
    if (busId) instance.busId = busId;
    if (driverId) instance.driverId = driverId;
    if (changedAssignments.length) {
      instance.assignmentOverrides = [...new Set([...(instance.assignmentOverrides || []), ...changedAssignments])];
    }

    const timingPatch = buildJourneyInstanceTimingPatch(
      instance,
      { date, plannedDepartureTime, plannedArrivalTime },
      masterSchedule.isRecurring,
    );
    if (timingPatch.serviceDateKey &&
      timingPatch.serviceDateKey !== getServiceDateKey(instance.plannedDepartureTime)) {
      const nextDay = new Date(timingPatch.date.getTime() + 86400000);
      const conflictingInstance = await JourneyInstance.findOne({
        scheduleId: id,
        _id: { $ne: instance._id },
        $or: [
          { serviceDateKey: timingPatch.serviceDateKey },
          { recurrenceDateKey: timingPatch.serviceDateKey },
          { date: { $gte: timingPatch.date, $lt: nextDay } },
          { plannedDepartureTime: { $gte: timingPatch.date, $lt: nextDay } },
        ],
      }).select("_id");
      if (conflictingInstance) {
        return res.status(409).json({
          success: false,
          message: "This schedule already has a trip for the selected date. Choose a different date/day.",
          error: "DATE_ALREADY_ASSIGNED",
        });
      }
    }
    Object.assign(instance, timingPatch);
    if (changedAssignments.length || (timingPatch.serviceDateKey &&
      timingPatch.serviceDateKey !== getServiceDateKey(beforeSnapshot.plannedDepartureTime))) {
      const assignmentError = await validateJourneyAssignment(instance);
      if (assignmentError) return res.status(409).json({ success: false, message: assignmentError });
    }

    const departureTimeChanged = beforeSnapshot.plannedDepartureTime?.getTime() !==
      new Date(instance.plannedDepartureTime).getTime();
    let dutyResetForReschedule = false;

    // Time moved + still not accepted → restart duty ladder from attempt 1.
    // Explicit dutyStatus in the same request wins (admin can keep ALERT_1/2).
    if (
      (departureTimeChanged || changedAssignments.includes("driverId")) &&
      !dutyStatus &&
      String(instance.status).toUpperCase() === "SCHEDULED"
    ) {
      instance.dutyStatus = DUTY_ALERT_RESET_PATCH.dutyStatus;
      instance.attemptCount = DUTY_ALERT_RESET_PATCH.attemptCount;
      instance.lastAlertSentAt = DUTY_ALERT_RESET_PATCH.lastAlertSentAt;
      dutyResetForReschedule = true;
    }

    if (status && String(status).toUpperCase() !== beforeSnapshot.status) {
      const nextStatus = String(status || "")
        .trim()
        .toUpperCase();
      const allowedStatuses = [
        "SCHEDULED",
        "ONGOING",
        "COMPLETED",
        "CANCELLED",
      ];
      if (!allowedStatuses.includes(nextStatus)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status. Must be one of: ${allowedStatuses.join(", ")}`,
        });
      }

      instance.status = nextStatus;
      if (nextStatus === "ONGOING" && !instance.actualDepartureTime) {
        if (String(instance.dutyStatus || "").toUpperCase() !== "ACCEPTED") {
          return res.status(409).json({
            success: false,
            message: "Driver must accept this daily duty before the journey can start.",
          });
        }
        instance.actualDepartureTime = new Date();
      }
      if (nextStatus === "COMPLETED") {
        if (!instance.actualDepartureTime)
          instance.actualDepartureTime = new Date();
        if (!instance.actualArrivalTime)
          instance.actualArrivalTime = new Date();
        instance.dutyStatus = "COMPLETED";
      }
      if (nextStatus === "SCHEDULED") {
        instance.actualDepartureTime = null;
        instance.actualArrivalTime = null;
        instance.dutyStatus = "PENDING";
        instance.attemptCount = 0;
        instance.lastAlertSentAt = null;
        instance.escalationCallPlacedAt = null;
        instance.escalationCallAttemptCount = 0;
        instance.escalationCallSid = null;
        instance.escalationCallStatus = null;
        instance.escalationCallErrorCode = null;
        instance.escalationCallErrorMessage = null;
        instance.escalationCallNextRetryAt = null;
        instance.escalationCallInFlightAt = null;
      }
      if (nextStatus === "CANCELLED") {
        instance.actualArrivalTime = null;
        instance.dutyStatus = "CANCELLED_BY_SYSTEM";
      }
    }

    if (dutyStatus) {
      const nextDutyStatus = String(dutyStatus || "")
        .trim()
        .toUpperCase();
      const allowedDutyStatuses = VALID_DUTY_STATUSES;
      if (!allowedDutyStatuses.includes(nextDutyStatus)) {
        return res.status(400).json({
          success: false,
          message: `Invalid dutyStatus. Must be one of: ${allowedDutyStatuses.join(", ")}`,
        });
      }
      Object.assign(instance, getAdminDutyPatch(instance, nextDutyStatus));
    }

    if (changedAssignments.includes("driverId")) {
      await freezeLegacyEarningDrivers({ scheduleId: id, journeyInstanceId: instance._id, driverId: previousDriverId });
    }
    await persistJourneyOperation(instance, beforeSnapshot, req.body?.cancelReason || 'Dated journey changed by operator.');

    const restoredByDuty = Boolean(dutyStatus) &&
      beforeSnapshot.status === "CANCELLED" && instance.status === "SCHEDULED";
    if (dutyStatus) {
      clearRuntimeDutyAlertState(instance._id);
      if (!masterSchedule.isRecurring) {
        await Schedule.updateOne({ _id: id }, { $set: {
          ...getAdminDutyPatch(instance, instance.dutyStatus),
          ...(restoredByDuty ? { status: "SCHEDULED", actualStartTime: null } : {}),
        } });
      }
      logSensitiveAdminAction(req, "UPDATE_INSTANCE_DUTY_STATUS", {
        scheduleId: id,
        journeyInstanceId: instanceId,
        previousDutyStatus: beforeSnapshot.dutyStatus,
        dutyStatus: instance.dutyStatus,
        restoredByDuty,
      });
    }
    if (restoredByDuty) {
      await clearDeferredTripCancellationRefunds({
        journeyInstanceId: instance._id,
        notifyPassengers: true,
      });
    }

    if (dutyResetForReschedule) {
      clearRuntimeDutyAlertState(instance._id, id);
    }

    let dutySyncedInstances = [];
    if (dutyStatus || dutyResetForReschedule) {
      dutySyncedInstances = await syncSameDayDutyStatusInstances({
        instance,
        dutyStatus: instance.dutyStatus,
        attemptCount: instance.attemptCount,
        lastAlertSentAt: instance.lastAlertSentAt,
      });
    }

    if (status && String(status || "").trim().toUpperCase() === "CANCELLED") {
      const cancelReason =
        req.body?.cancelReason ||
        req.body?.cancellationReason ||
        "Trip cancelled by admin.";
      cancellationRefunds = await refundConfirmedBookingsForCancelledTrip(
        instance._id,
        cancelReason,
      );
      const siblings = await cancelSameDayScheduleInstances({
        instance,
        reason: cancelReason,
        source: "admin/update_schedule_instance",
      });
      for (const sibling of siblings) {
        if (String(sibling._id) === String(instance._id)) continue;
        const siblingRefunds = await refundConfirmedBookingsForCancelledTrip(
          sibling._id,
          cancelReason,
        );
        cancellationRefunds = [...(cancellationRefunds || []), ...(siblingRefunds || [])];
      }
    }

    if (status && String(status || "").trim().toUpperCase() === "SCHEDULED") {
      await clearDeferredTripCancellationRefunds({
        journeyInstanceId: instance._id,
        notifyPassengers: true,
      });
    }

    const formatAdminUpdateDateTime = (value) => {
      if (!value) return "";
      const dt = new Date(value);
      if (Number.isNaN(dt.getTime())) return "";
      return dt.toLocaleString("en-IN", {
        timeZone: process.env.SERVICE_TIME_ZONE || "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });
    };

    const normalizeJourneyStatusLabel = (raw) => {
      const map = {
        SCHEDULED: "Scheduled",
        ONGOING: "In Transit",
        COMPLETED: "Completed",
        CANCELLED: "Cancelled",
      };
      return map[String(raw || "").toUpperCase()] || String(raw || "");
    };

    const passengerEmailChanges = [];
    if (beforeSnapshot.plannedDepartureTime?.getTime() !== instance.plannedDepartureTime?.getTime()) {
      passengerEmailChanges.push(
        `Departure changed from ${formatAdminUpdateDateTime(beforeSnapshot.plannedDepartureTime)} to ${formatAdminUpdateDateTime(instance.plannedDepartureTime)}.`,
      );
    }
    if (beforeSnapshot.plannedArrivalTime?.getTime() !== instance.plannedArrivalTime?.getTime()) {
      passengerEmailChanges.push(
        `Arrival changed from ${formatAdminUpdateDateTime(beforeSnapshot.plannedArrivalTime)} to ${formatAdminUpdateDateTime(instance.plannedArrivalTime)}.`,
      );
    }
    if (beforeSnapshot.status !== String(instance.status || "").toUpperCase()) {
      passengerEmailChanges.push(
        `Status changed from ${normalizeJourneyStatusLabel(beforeSnapshot.status)} to ${normalizeJourneyStatusLabel(instance.status)}.`,
      );
    }
    if (
      passengerEmailChanges.length &&
      String(instance.status || "").toUpperCase() !== "CANCELLED"
    ) {
      await sendTripStatusEmailsForBookings({
        scheduleId: id,
        journeyInstanceId: instance._id,
        includeUnscopedBookings: masterSchedule.isRecurring !== true,
        status: normalizeJourneyStatusLabel(instance.status),
        extraInfo: passengerEmailChanges.join(" "),
      }).catch(() => null);
    }

    // Send in-app notification to affected drivers
    try {
      const currentDriverId = toDriverIdString(instance.driverId);
      const depStr = formatAdminUpdateDateTime(instance.plannedDepartureTime);
      if (
        driverId &&
        previousDriverId &&
        previousDriverId !== currentDriverId
      ) {
        // Driver was changed — notify old driver removed, new driver assigned
        await notifyTripUnassigned(
          previousDriverId,
          { _id: id, driverId: previousDriverId },
          null,
          "Trip reassigned to another driver.",
        );
        await createDriverNotification({
          driverId: currentDriverId,
          type: "TRIP_REASSIGNED",
          title: "Trip assigned to you",
          message: `You have been assigned to a trip on ${depStr}.`,
          scheduleId: id,
          meta: { journeyInstanceId: String(instance._id) },
        });
      } else if (currentDriverId) {
        // Time, status or other details changed
        const changedParts = [];
        if (beforeSnapshot.plannedDepartureTime?.getTime() !== instance.plannedDepartureTime?.getTime()) {
          changedParts.push(
            `Departure: ${formatAdminUpdateDateTime(beforeSnapshot.plannedDepartureTime)} -> ${formatAdminUpdateDateTime(instance.plannedDepartureTime)}`,
          );
        }
        if (beforeSnapshot.plannedArrivalTime?.getTime() !== instance.plannedArrivalTime?.getTime()) {
          changedParts.push(
            `Arrival: ${formatAdminUpdateDateTime(beforeSnapshot.plannedArrivalTime)} -> ${formatAdminUpdateDateTime(instance.plannedArrivalTime)}`,
          );
        }
        if (beforeSnapshot.status !== String(instance.status || "").toUpperCase()) {
          changedParts.push(
            `Status: ${normalizeJourneyStatusLabel(beforeSnapshot.status)} -> ${normalizeJourneyStatusLabel(instance.status)}`,
          );
        }
        if (beforeSnapshot.dutyStatus !== String(instance.dutyStatus || "").toUpperCase()) {
          changedParts.push(
            `Duty: ${beforeSnapshot.dutyStatus || "NA"} -> ${String(instance.dutyStatus || "").toUpperCase() || "NA"}`,
          );
        }
        if (beforeSnapshot.busId !== String(instance.busId || "")) {
          changedParts.push("Bus assignment updated.");
        }
        if (beforeSnapshot.routeId !== String(instance.routeId || "")) {
          changedParts.push("Route updated.");
        }
        if (
          (beforeSnapshot.date && instance.date && beforeSnapshot.date.getTime() !== instance.date.getTime()) ||
          (!beforeSnapshot.date && instance.date) ||
          (beforeSnapshot.date && !instance.date)
        ) {
          changedParts.push("Trip date updated.");
        }
        const hasSignificantChange = changedParts.length > 0;
        if (hasSignificantChange) {
          await createDriverNotification({
            driverId: currentDriverId,
            type: "TRIP_UPDATED",
            title: "Trip details updated",
            message: changedParts.length
              ? `Admin updated your trip. ${changedParts.join(" ")}`
              : `Your trip on ${depStr} has been updated by admin.`,
            scheduleId: id,
            meta: {
              journeyInstanceId: String(instance._id),
              changeSummary: changedParts,
              updatedDeparture: instance.plannedDepartureTime || null,
              updatedArrival: instance.plannedArrivalTime || null,
              updatedStatus: String(instance.status || "").toUpperCase(),
            },
          });
        }
      }
    } catch (_notifyErr) {
      /* non-fatal */
    }

    await instance.populate("routeId", "routeName source destination");
    await instance.populate("busId", "busName busNumber");
    await instance.populate("driverId", "name phone");

    if (dutyStatus || dutyResetForReschedule) {
      const emitTargets = dutySyncedInstances.length
        ? dutySyncedInstances
        : [instance];
      emitTargets.forEach((target) => {
        emitScheduleDutyStatusSynced({
          scheduleId: id,
          journeyInstanceId: target._id,
          journeyStatus: target.status || instance.status,
          driverId: toDriverIdString(target.driverId || instance.driverId),
          dutyStatus: instance.dutyStatus,
          attemptCount: instance.attemptCount,
          lastAlertSentAt: instance.lastAlertSentAt,
          source: dutyResetForReschedule
            ? "admin/reschedule_departure_reset_duty"
            : "admin/update_schedule_instance",
        });
      });
    }

    emitTripDataSynced({
      scheduleId: id,
      journeyInstanceId: instance._id,
      driverIds: [previousDriverId, toDriverIdString(instance.driverId)],
      source: dutyStatus && Object.keys(req.body).length === 1
        ? "admin/update_duty_status"
        : "admin/update_schedule_instance",
    });

    res.status(200).json({
      success: true,
      message: "Journey instance updated successfully.",
      data: instance,
      meta:
        status && String(status || "").trim().toUpperCase() === "CANCELLED"
          ? { cancellationRefunds }
          : undefined,
    });
  } catch (error) {
    if (error?.status === 400) {
      return res.status(400).json({ success: false, message: error.message });
    }
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message:
          "This schedule already has a trip for the selected date. Choose a different date/day.",
        error: error.message,
      });
    }
    res.status(500).json({
      success: false,
      message: "Failed to update journey instance.",
      error: error.message,
    });
  }
};

// ─── PUT /api/admin/schedules/:scheduleId/override/:instanceId ───
const overrideScheduleInstance = async (req, res) => {
  req.params.id = req.params.scheduleId;
  req.params.instanceId = req.params.instanceId || req.params.date;
  return updateScheduleInstance(req, res);
};

// ─── PUT /api/admin/schedules/:id ───
const updateSchedule = async (req, res) => {
  try {
    if (!allowRideConfiguration(req, res)) return;
    const payload = { ...req.body };
    delete payload.timingVersion;
    const hasReturnTripUpdate = Object.prototype.hasOwnProperty.call(
      payload,
      "returnTripEnabled",
    );
    const returnTripEnabled = isEnabledFlag(payload.returnTripEnabled);
    const returnScheduleInput = payload.returnSchedule || null;
    delete payload.returnTripEnabled;
    delete payload.returnSchedule;
    delete payload.tripType;
    delete payload.tripDirection;
    delete payload.pairedScheduleId;
    // Save the original journey-level status before master-status normalization.
    // We need this later to push the correct instance status to the JourneyInstance row.
    const originalStatusInput = Object.prototype.hasOwnProperty.call(
      req.body || {},
      "status",
    )
      ? String(req.body.status || "")
          .trim()
          .toUpperCase()
      : null;

    if (Object.prototype.hasOwnProperty.call(payload, "status")) {
      const normalizedStatus = normalizeMasterScheduleStatus(payload.status);
      if (!normalizedStatus) {
        return res.status(400).json({
          success: false,
          message:
            "Invalid status. Master schedules cannot be made inactive.",
        });
      }
      payload.status = normalizedStatus;
    }
    const cancelReason = payload.cancelReason || payload.cancellationReason;
    delete payload.cancelReason;
    delete payload.cancellationReason;

    const before = await Schedule.findById(req.params.id)
      .populate({ path: "routeId", select: "routeName source destination" })
      .lean();
    if (!before) {
      return res
        .status(404)
        .json({ success: false, message: "Schedule not found." });
    }
    if (before.tripDirection === TRIP_DIRECTIONS.RETURN) {
      return res.status(400).json({
        success: false,
        message: "Edit this return trip from its linked outbound schedule.",
      });
    }
    const previousPaired = before.pairedScheduleId
      ? await Schedule.findById(before.pairedScheduleId).lean() : null;
    const operationalFields = ['routeId', 'busId', 'driverId', 'departureDate', 'arrivalDate', 'isRecurring', 'recurringDays', 'status'];
    const differs = (field, value, previous) => ['departureDate', 'arrivalDate'].includes(field)
      ? new Date(value).getTime() !== new Date(previous).getTime()
      : String(value?._id || value) !== String(previous?._id || previous);
    const changesOperation = (prior, changes) => prior && operationalFields.some((field) =>
      changes?.[field] !== undefined && differs(field, changes[field], prior[field]));
    if ((changesOperation(before, payload) || changesOperation(previousPaired, returnScheduleInput)) &&
      (sharedInventoryEnabled() || require('mongoose').connection.readyState === 1) &&
      await Booking.exists({ entitlementVersion: 2, bookingStatus: { $in: ['Pending', 'Confirmed', 'Boarded'] },
        scheduleId: { $in: [before._id, previousPaired?._id].filter(Boolean) } })) {
      try {
        const timing = await updateScheduleTiming(req, before, payload, previousPaired, returnScheduleInput,
          hasReturnTripUpdate ? returnTripEnabled : undefined);
        if (timing) {
          const populate = (query) => query.populate('routeId', 'routeName source destination').populate('driverId', '_id name');
          const schedule = await populate(Schedule.findById(before._id));
          const pairedSchedule = previousPaired ? await populate(Schedule.findById(previousPaired._id)) : null;
          clearRuntimeDutyAlertState(before._id, previousPaired?._id, ...timing.journeyIds);
          for (const change of timing.schedules) {
            const after = String(change.after._id) === String(before._id) ? schedule : pairedSchedule;
            await handleScheduleUpdateNotifications(change.before, after.toObject()).catch(() => null);
            if (after.isRecurring) await generateInstancesForSchedule(after, { windowDays: 14 }).catch(() => null);
            emitTripDataSynced({ scheduleId: after._id, driverIds: [toDriverIdString(after.driverId)], source: 'admin/update_schedule_timing' });
          }
          return res.status(200).json({ success: true, message: 'Future trip timings updated successfully.',
            data: { ...schedule.toObject(), returnSchedule: pairedSchedule }, meta: { timingUpdate: {
              updatedJourneys: timing.updatedJourneys, preservedJourneys: timing.preservedJourneys,
              updatedReservations: timing.updatedReservations, notificationCount: timing.notificationCount,
            } } });
        }
      } catch (error) {
        if (!error.status) console.error('Schedule timing update failed:', error.message);
        return res.status(error.status || 500).json({ success: false, code: error.code || 'TIMING_UPDATE_FAILED',
          message: error.status ? error.message : 'Trip timing could not be updated. Please retry.' });
      }
      return res.status(409).json({ success: false, code: 'DATED_OPERATION_REQUIRED',
        message: 'Active V2 reservations require a dated journey impact preview. Apply operational changes in Daily Status.' });
    }

    // A recurring series must never be mass-cancelled from the master edit form —
    // that cancels every future day at once. Individual days are cancelled from the
    // Daily Status day dropdown (updateScheduleInstanceStatus), which is scoped to a
    // single day. To end the whole series, delete the trip instead.
    if (before.isRecurring === true && originalStatusInput === "CANCELLED") {
      return res.status(400).json({
        success: false,
        message:
          "Recurring trips can't be cancelled from here. Cancel a specific day from Daily Status, or delete the trip to end the whole series.",
        error: "RECURRING_MASTER_CANCEL_BLOCKED",
      });
    }

    if (
      Object.prototype.hasOwnProperty.call(payload, "departureDate") ||
      Object.prototype.hasOwnProperty.call(payload, "arrivalDate")
    ) {
      const outboundWindow = validateScheduleWindow(
        payload.departureDate || before.departureDate,
        payload.arrivalDate || before.arrivalDate,
      );
      if (outboundWindow.error) {
        return res.status(400).json({ success: false, message: outboundWindow.error });
      }
    }

    const hasRecurringFields =
      Object.prototype.hasOwnProperty.call(payload, "isRecurring") ||
      Object.prototype.hasOwnProperty.call(payload, "recurringDays");

    if (hasRecurringFields) {
      const requestedRecurring = Object.prototype.hasOwnProperty.call(
        payload,
        "isRecurring",
      )
        ? payload.isRecurring
        : Array.isArray(payload.recurringDays) &&
          payload.recurringDays.length > 0;

      const recurringConfig = buildRecurringPayload({
        isRecurring: requestedRecurring,
        recurringDays: payload.recurringDays,
      });

      if (recurringConfig.error) {
        return res.status(400).json({
          success: false,
          message: recurringConfig.error,
        });
      }

      payload.isRecurring = recurringConfig.data.isRecurring;
      payload.recurringDays = recurringConfig.data.recurringDays;
    }

    let returnConfig = null;
    const requestedRecurringConfig = {
      isRecurring: Object.prototype.hasOwnProperty.call(payload, "isRecurring")
        ? payload.isRecurring
        : before.isRecurring === true,
      recurringDays: Object.prototype.hasOwnProperty.call(payload, "recurringDays")
        ? payload.recurringDays
        : before.recurringDays || [],
    };
    if (hasReturnTripUpdate && returnTripEnabled) {
      let reverseRoute;
      try {
        reverseRoute = await ensureSystemReverseRoute(
          payload.routeId || before.routeId?._id || before.routeId,
        );
      } catch (routeError) {
        return res.status(400).json({ success: false, message: routeError.message });
      }
      returnConfig = buildReturnScheduleConfig({
        outbound: {
          routeId: payload.routeId || before.routeId?._id || before.routeId,
          busId: payload.busId || before.busId,
          driverId: payload.driverId || before.driverId,
          departureDate: payload.departureDate || before.departureDate,
          arrivalDate: payload.arrivalDate || before.arrivalDate,
          isEnabled: before.isEnabled !== false,
          validUntil: Object.prototype.hasOwnProperty.call(payload, "validUntil")
            ? payload.validUntil
            : before.validUntil,
          isCancellationAllowed: Object.prototype.hasOwnProperty.call(
            payload,
            "isCancellationAllowed",
          )
            ? payload.isCancellationAllowed
            : before.isCancellationAllowed,
          reverseRouteId: reverseRoute._id,
        },
        returnSchedule: returnScheduleInput,
        recurringConfig: requestedRecurringConfig,
      });
      if (returnConfig.error) {
        return res.status(400).json({ success: false, message: returnConfig.error });
      }
      payload.tripType = TRIP_TYPES.ROUND_TRIP;
      payload.tripDirection = TRIP_DIRECTIONS.OUTBOUND;
    }
    if (hasReturnTripUpdate && !returnTripEnabled) {
      if (before.pairedScheduleId) {
        const pairedBookingCount = await Booking.countDocuments({
          $or: [
            { scheduleId: before.pairedScheduleId },
            { returnScheduleId: before.pairedScheduleId },
          ],
        });
        if (pairedBookingCount > 0) {
          return res.status(409).json({
            success: false,
            message: "Return service has booking records and cannot be disabled.",
          });
        }
      }
      payload.tripType = TRIP_TYPES.ONE_WAY;
      payload.tripDirection = TRIP_DIRECTIONS.OUTBOUND;
      payload.pairedScheduleId = null;
    }

    delete payload.commutePlansEnabled;
    delete payload.commuteFares;

    const outboundAssignmentError = await validateScheduleAssignmentChange(before, { ...before, ...payload });
    const returnAssignmentError = returnConfig?.data && previousPaired
      ? await validateScheduleAssignmentChange(previousPaired, { ...previousPaired, ...returnConfig.data }) : null;
    if (outboundAssignmentError || returnAssignmentError) {
      return res.status(409).json({ success: false, message: outboundAssignmentError || returnAssignmentError });
    }

    if (hasRecurringFields && before.isRecurring) {
      const beforeDays = new Set(normalizeRunningDays(before.recurringDays));
      const nextDays = new Set(normalizeRunningDays(payload.recurringDays || before.recurringDays));
      const removesDay = payload.isRecurring === false || [...beforeDays].some((day) => !nextDays.has(day));
      if (removesDay && await Booking.exists({ planType: 'MONTHLY', paymentStatus: 'Completed',
        bookingStatus: { $in: ['Confirmed', 'Boarded'] }, validUntil: { $gte: new Date() },
        $or: [{ scheduleId: before._id }, { returnScheduleId: before._id }] })) {
        return res.status(409).json({ success: false,
          message: "Running days cannot be removed while active monthly passes cover this service." });
      }
    }

    if (payload.driverId && toDriverIdString(payload.driverId) !== toDriverIdString(before.driverId)) {
      await freezeLegacyEarningDrivers({ scheduleId: before._id, driverId: before.driverId });
    }
    if (returnConfig?.data && previousPaired &&
      toDriverIdString(returnConfig.data.driverId) !== toDriverIdString(previousPaired.driverId)) {
      await freezeLegacyEarningDrivers({ scheduleId: previousPaired._id, driverId: previousPaired.driverId });
    }

    const schedule = await Schedule.findByIdAndUpdate(req.params.id, payload, {
      returnDocument: "after",
      runValidators: true,
    })
      .populate({ path: "routeId", select: "routeName source destination" })
      .populate({ path: "driverId", select: "_id name" });
    if (!schedule) {
      return res
        .status(404)
        .json({ success: false, message: "Schedule not found." });
    }

    let pairedSchedule = null;
    if (hasReturnTripUpdate && returnTripEnabled) {
      const pairPayload = {
        ...returnConfig.data,
        pairedScheduleId: schedule._id,
      };
      pairedSchedule = before.pairedScheduleId
        ? await Schedule.findByIdAndUpdate(before.pairedScheduleId, pairPayload, {
            returnDocument: "after",
            runValidators: true,
          })
        : await Schedule.create(pairPayload);
      if (!pairedSchedule) {
        return res.status(404).json({
          success: false,
          message: "Linked return schedule could not be updated.",
        });
      }
      if (String(schedule.pairedScheduleId || "") !== String(pairedSchedule._id)) {
        schedule.pairedScheduleId = pairedSchedule._id;
        await schedule.save();
      }
      await provisionScheduleInstances(pairedSchedule, 14, previousPaired);
    } else if (hasReturnTripUpdate && !returnTripEnabled && before.pairedScheduleId) {
      await JourneyInstance.deleteMany({ scheduleId: before.pairedScheduleId });
      await Schedule.findByIdAndDelete(before.pairedScheduleId);
    } else if (before.pairedScheduleId) {
      pairedSchedule = await Schedule.findById(before.pairedScheduleId);
    }

    let generatedInstances = null;
    let cancellationRefunds = [];
    const shouldRefreshInstances =
      schedule.isRecurring &&
      (Object.prototype.hasOwnProperty.call(payload, "isRecurring") ||
        Object.prototype.hasOwnProperty.call(payload, "recurringDays") ||
        Object.prototype.hasOwnProperty.call(payload, "status") ||
        Object.prototype.hasOwnProperty.call(payload, "departureDate") ||
        Object.prototype.hasOwnProperty.call(payload, "arrivalDate") ||
        Object.prototype.hasOwnProperty.call(payload, "validFrom") ||
        Object.prototype.hasOwnProperty.call(payload, "validUntil") ||
        Object.prototype.hasOwnProperty.call(payload, "driverId") ||
        Object.prototype.hasOwnProperty.call(payload, "routeId") ||
        Object.prototype.hasOwnProperty.call(payload, "busId"));
    if (shouldRefreshInstances) {
      generatedInstances = await generateInstancesForSchedule(schedule, {
        windowDays: 14,
        previousSchedule: before,
      });
    }
    const isMasterCancellation = originalStatusInput === "CANCELLED";
    let cancelledInstances = [];
    if (isMasterCancellation) {
      cancelledInstances = await cancelScheduleInstances({
        scheduleId: schedule._id,
        reason: cancelReason || "Trip cancelled by admin.",
        source: "admin/update_schedule",
      });
    }

    if (!schedule.isRecurring && !isMasterCancellation) {
      await ensureOneOffJourneyInstanceForSchedule(schedule, { previousSchedule: before }).catch(() => null);

      // ensureOneOffJourneyInstanceForSchedule uses $setOnInsert for status, so it
      // will NOT update an already-existing instance (e.g. one stuck on CANCELLED).
      // Explicitly propagate the journey-level status the admin chose in the edit form.
      if (originalStatusInput) {
        const instanceStatusMap = {
          SCHEDULED: "SCHEDULED",
          IN_TRANSIT: "ONGOING",
          HALTED_AT_STOP: "ONGOING",
          COMPLETED: "COMPLETED",
          CANCELLED: "CANCELLED",
        };
        const targetInstanceStatus = instanceStatusMap[originalStatusInput];
        if (targetInstanceStatus) {
          const instancePatch = { status: targetInstanceStatus };
          if (targetInstanceStatus === "SCHEDULED") {
            instancePatch.dutyStatus = "PENDING";
            instancePatch.attemptCount = 0;
            instancePatch.lastAlertSentAt = null;
            instancePatch.actualDepartureTime = null;
            instancePatch.actualArrivalTime = null;
          } else if (targetInstanceStatus === "ONGOING") {
            instancePatch.dutyStatus = "ACCEPTED";
          } else if (targetInstanceStatus === "COMPLETED") {
            instancePatch.dutyStatus = "COMPLETED";
          } else if (targetInstanceStatus === "CANCELLED") {
            instancePatch.dutyStatus = "CANCELLED_BY_SYSTEM";
          }
          await JourneyInstance.findOneAndUpdate(
            { scheduleId: schedule._id },
            { $set: instancePatch },
          ).catch(() => null);
        }
      }
    }

    // Departure time moved on master schedule → restart duty ladder from PENDING.
    // Cron only resets when the instance is inside the lookahead window; if admin
    // pushes time outside that window, ALERT_2 would otherwise resume as ALERT_3.
    const departureChangedOnMaster =
      Object.prototype.hasOwnProperty.call(payload, "departureDate") &&
      before?.departureDate &&
      schedule?.departureDate &&
      new Date(before.departureDate).getTime() !==
        new Date(schedule.departureDate).getTime();

    if (departureChangedOnMaster && !isMasterCancellation) {
      const masterDuty = String(schedule.dutyStatus || "PENDING").toUpperCase();
      if (canAutoResetDutyAlerts("SCHEDULED", masterDuty)) {
        schedule.dutyStatus = DUTY_ALERT_RESET_PATCH.dutyStatus;
        schedule.attemptCount = DUTY_ALERT_RESET_PATCH.attemptCount;
        schedule.lastAlertSentAt = DUTY_ALERT_RESET_PATCH.lastAlertSentAt;
        await schedule.save().catch(() => null);
      }

      const resetFilter = {
        scheduleId: schedule._id,
        status: "SCHEDULED",
        dutyStatus: { $nin: ["ACCEPTED", "COMPLETED"] },
      };
      // One-off: single instance time already synced by ensureOneOff.
      // Recurring: only reset instances whose clock still matches the old master
      // departure minute (day edits use updateScheduleInstance instead).
      if (!schedule.isRecurring) {
        const resetInstances = await JourneyInstance.find(resetFilter)
          .select("_id driverId status dutyStatus")
          .catch(() => []);
        await JourneyInstance.updateMany(resetFilter, {
          $set: DUTY_ALERT_RESET_PATCH,
        }).catch(() => null);

        clearRuntimeDutyAlertState(
          schedule._id,
          ...(resetInstances || []).map((row) => row._id),
        );
        (resetInstances || []).forEach((row) => {
          emitScheduleDutyStatusSynced({
            scheduleId: schedule._id,
            journeyInstanceId: row._id,
            journeyStatus: row.status || "SCHEDULED",
            driverId: toDriverIdString(row.driverId || schedule.driverId),
            dutyStatus: DUTY_ALERT_RESET_PATCH.dutyStatus,
            attemptCount: DUTY_ALERT_RESET_PATCH.attemptCount,
            lastAlertSentAt: null,
            source: "admin/update_schedule_reschedule_duty",
          });
        });
        if (!(resetInstances || []).length) {
          emitScheduleDutyStatusSynced({
            scheduleId: schedule._id,
            driverId: toDriverIdString(schedule.driverId),
            dutyStatus: DUTY_ALERT_RESET_PATCH.dutyStatus,
            attemptCount: DUTY_ALERT_RESET_PATCH.attemptCount,
            lastAlertSentAt: null,
            source: "admin/update_schedule_reschedule_duty",
          });
        }
      } else {
        clearRuntimeDutyAlertState(schedule._id);
        emitScheduleDutyStatusSynced({
          scheduleId: schedule._id,
          driverId: toDriverIdString(schedule.driverId),
          dutyStatus: DUTY_ALERT_RESET_PATCH.dutyStatus,
          attemptCount: DUTY_ALERT_RESET_PATCH.attemptCount,
          lastAlertSentAt: null,
          source: "admin/update_schedule_reschedule_duty",
        });
      }
    }

    if (isMasterCancellation) {
      cancellationRefunds = await refundConfirmedBookingsForCancelledTrip(
        schedule._id,
        cancelReason || "Trip cancelled by admin.",
      );
    }

    const afterPlain =
      typeof schedule.toObject === "function" ? schedule.toObject() : schedule;
    try {
      await handleScheduleUpdateNotifications(
        before,
        {
          ...afterPlain,
          status: isMasterCancellation ? "CANCELLED" : afterPlain.status,
        },
        {
          cancelReason: cancelReason || null,
        },
      );
    } catch (_notifyErr) {
      /* non-fatal */
    }

    emitTripDataSynced({
      scheduleId: schedule._id,
      driverIds: [
        toDriverIdString(before.driverId),
        toDriverIdString(schedule.driverId),
      ],
      source: "admin/update_schedule",
    });
    if (pairedSchedule) {
      emitTripDataSynced({
        scheduleId: pairedSchedule._id,
        driverIds: [toDriverIdString(pairedSchedule.driverId)],
        source: "admin/update_return_schedule",
      });
    }

    res.status(200).json({
      success: true,
      message: "Schedule updated successfully.",
      data: {
        ...schedule.toObject(),
        returnSchedule: pairedSchedule,
      },
      meta:
        generatedInstances || originalStatusInput === "CANCELLED"
          ? {
              ...(generatedInstances
                ? {
                    generatedInstances: {
                      createdCount: generatedInstances.createdCount,
                      skippedCount: generatedInstances.skippedCount,
                    },
                  }
                : {}),
              ...(originalStatusInput === "CANCELLED" ? { cancellationRefunds } : {}),
              ...(cancelledInstances.length
                ? { cancelledInstances: cancelledInstances.length }
                : {}),
            }
          : undefined,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update schedule.",
      error: error.message,
    });
  }
};

// ─── PATCH /api/admin/schedules/:id/duty-status ───
const getDutyStatusPatch = (dutyStatus) => {
  const patch = { dutyStatus };
  if (dutyStatus === "PENDING") {
    patch.attemptCount = 0;
    patch.lastAlertSentAt = null;
    patch.escalationCallPlacedAt = null;
    patch.escalationCallAttemptCount = 0;
    patch.escalationCallSid = null;
    patch.escalationCallStatus = null;
    patch.escalationCallErrorCode = null;
    patch.escalationCallErrorMessage = null;
    patch.escalationCallNextRetryAt = null;
    patch.escalationCallInFlightAt = null;
  } else if (dutyStatus === "ACCEPTED") {
    patch.attemptCount = 1;
    patch.lastAlertSentAt = new Date();
  }
  return patch;
};

const updateDutyStatus = async (req, res) => {
  try {
    const { dutyStatus } = req.body;
    if (!dutyStatus || !VALID_DUTY_STATUSES.includes(dutyStatus)) {
      return res.status(400).json({
        success: false,
        message: `Invalid dutyStatus. Must be one of: ${VALID_DUTY_STATUSES.join(", ")}`,
      });
    }

    const update = getDutyStatusPatch(dutyStatus);
    const schedule = await Schedule.findById(req.params.id);

    if (!schedule) {
      return res
        .status(404)
        .json({ success: false, message: "Schedule not found." });
    }

    if (!schedule.isRecurring) {
      await ensureOneOffJourneyInstanceForSchedule(schedule).catch(() => null);
    }

    // Also update active/upcoming JourneyInstance rows so driver refresh reads
    // the same duty state that admin saved on the master schedule.
    const nowForInstance = new Date();
    const startOfToday = new Date(nowForInstance);
    startOfToday.setHours(0, 0, 0, 0);
    const instancePatch = getDutyStatusPatch(dutyStatus);
    const affectedInstances = await JourneyInstance.find({
      scheduleId: schedule._id,
      status: { $in: ["SCHEDULED", "ONGOING"] },
      $or: [
        { plannedDepartureTime: { $gte: startOfToday } },
        { status: "ONGOING" },
      ],
    }).sort({ plannedDepartureTime: 1 });

    if (affectedInstances.length) {
      await JourneyInstance.updateMany(
        { _id: { $in: affectedInstances.map((instance) => instance._id) } },
        { $set: instancePatch },
      );
    }
    const primaryInstance = affectedInstances[0] || null;

    logSensitiveAdminAction(req, "UPDATE_DUTY_STATUS", {
      scheduleId: schedule._id,
      dutyStatus,
    });

    const emitTargets = affectedInstances.length ? affectedInstances : [null];
    emitTargets.forEach((instance) => {
      emitScheduleDutyStatusSynced({
        scheduleId: schedule._id,
        journeyInstanceId: instance?._id || null,
        journeyStatus: instance?.status || null,
        driverId: instance?.driverId || schedule.driverId,
        dutyStatus,
        attemptCount:
          instancePatch.attemptCount !== undefined
            ? instancePatch.attemptCount
            : instance?.attemptCount ?? schedule.attemptCount,
        lastAlertSentAt:
          instancePatch.lastAlertSentAt !== undefined
            ? instancePatch.lastAlertSentAt
            : instance?.lastAlertSentAt ?? schedule.lastAlertSentAt,
        source: "admin/update_duty_status",
      });
    });

    emitTripDataSynced({
      scheduleId: schedule._id,
      journeyInstanceId: primaryInstance?._id || null,
      driverIds: [
        toDriverIdString(schedule.driverId),
        ...affectedInstances.map((instance) => toDriverIdString(instance.driverId)),
      ],
      source: "admin/update_duty_status",
    });

    res.status(200).json({
      success: true,
      message: `Duty status updated to ${dutyStatus}.`,
      data: schedule,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update duty status.",
      error: error.message,
    });
  }
};

// ─── DELETE /api/admin/schedules/:id ───
const deleteSchedule = async (req, res) => {
  try {
    const schedule = await Schedule.findById(req.params.id).populate({
      path: "routeId",
      select: "routeName source destination",
    });
    if (!schedule) {
      return res
        .status(404)
        .json({ success: false, message: "Schedule not found." });
    }

    const driverId = schedule.driverId?._id || schedule.driverId;
    const plain =
      typeof schedule.toObject === "function" ? schedule.toObject() : schedule;

    const relatedScheduleIds = [schedule._id, schedule.pairedScheduleId].filter(Boolean);
    const bookingCount = await Booking.countDocuments({
      $or: [
        { scheduleId: { $in: relatedScheduleIds } },
        { returnScheduleId: { $in: relatedScheduleIds } },
      ],
    });
    if (bookingCount > 0) {
      return res.status(409).json({
        success: false,
        message:
          "This trip has booking records and cannot be deleted. Set its status to Cancelled so tickets and refunds are processed safely.",
      });
    }

    await Schedule.deleteMany({ _id: { $in: relatedScheduleIds } });

    // Cascade: remove orphaned JourneyInstance rows so deleted trips no longer appear in passenger app
    await JourneyInstance.deleteMany({ scheduleId: { $in: relatedScheduleIds } });

    if (driverId) {
      try {
        await notifyTripCancelled(
          String(driverId),
          plain,
          plain.routeId,
          "This trip was removed by admin.",
        );
      } catch (_notifyErr) {
        /* non-fatal */
      }
    }

    emitTripDataSynced({
      scheduleId: req.params.id,
      driverIds: [toDriverIdString(driverId)],
      source: "admin/delete_schedule",
    });
    if (schedule.pairedScheduleId) {
      emitTripDataSynced({
        scheduleId: schedule.pairedScheduleId,
        source: "admin/delete_return_schedule",
      });
    }

    res.status(200).json({
      success: true,
      message: "Schedule deleted successfully.",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to delete schedule.",
      error: error.message,
    });
  }
};

// ─── PUT /api/admin/schedules/:id/reschedule ───
const rescheduleJourney = async (req, res) => {
  try {
    const { driverId, departureDate, arrivalDate } = req.body;

    if (!driverId || !departureDate) {
      return res.status(400).json({
        success: false,
        message: "driverId and departureDate are required for rescheduling.",
      });
    }

    const schedule = await Schedule.findById(req.params.id);
    if (!schedule) {
      return res
        .status(404)
        .json({ success: false, message: "Schedule not found." });
    }

    if (schedule.status !== "CANCELLED") {
      return res.status(400).json({
        success: false,
        message: `Only Cancelled journeys can be rescheduled. Current status: ${schedule.status}`,
      });
    }

    const newDep = new Date(departureDate);
    if (Number.isNaN(newDep.getTime()) || newDep <= new Date()) {
      return res.status(400).json({
        success: false,
        message: "departureDate must be a valid future date-time.",
      });
    }

    if ((sharedInventoryEnabled() || require('mongoose').connection.readyState === 1) &&
      await Booking.exists({ entitlementVersion: 2, scheduleId: schedule._id,
        bookingStatus: { $in: ['Pending', 'Confirmed', 'Boarded'] } })) {
      return res.status(409).json({ success: false, code: 'DATED_OPERATION_REQUIRED',
        message: 'Use the exact dated journey impact preview to reschedule existing ride reservations.' });
    }
    if (String(schedule.driverId) !== String(driverId)) {
      await freezeLegacyEarningDrivers({ scheduleId: schedule._id, driverId: schedule.driverId });
    }
    schedule.driverId = driverId;
    schedule.departureDate = newDep;
    if (arrivalDate) schedule.arrivalDate = new Date(arrivalDate);
    schedule.status = "SCHEDULED";
    schedule.dutyStatus = "PENDING";
    schedule.attemptCount = 0;
    schedule.lastAlertSentAt = null;
    schedule.current_stop_index = 0;
    schedule.crossedStops = [];
    schedule.actualStartTime = undefined;
    schedule.actualEndTime = undefined;

    await schedule.save();

    logSensitiveAdminAction(req, "RESCHEDULE_JOURNEY", {
      scheduleId: schedule._id,
      newDriverId: driverId,
      newDepartureDate: departureDate,
    });

    try {
      await clearDeferredTripCancellationRefunds({
        scheduleId: schedule._id,
        notifyPassengers: true,
      });
    } catch (_clearErr) {
      /* non-fatal */
    }

    try {
      const populated = await Schedule.findById(schedule._id)
        .populate({ path: "routeId", select: "routeName source destination" })
        .populate({ path: "driverId", select: "_id name" });
      if (populated) {
        await notifyTripRescheduled(populated, populated.routeId);
      }
    } catch (_notifyErr) {
      /* non-fatal */
    }

    try {
      const { getIO, emitToDriver } = require("../utils/socket");
      const io = getIO();
      const payload = {
        scheduleId: String(schedule._id),
        dutyStatus: "PENDING",
        attemptCount: 0,
        source: "admin_reschedule",
      };
      io.to("admin_room").emit("schedule:duty_status_updated", payload);
      emitToDriver(String(driverId), "duty:status_changed", payload);
    } catch (_) {
      /* best-effort */
    }

    emitTripDataSynced({
      scheduleId: schedule._id,
      driverIds: [toDriverIdString(driverId)],
      source: "admin/reschedule_journey",
    });

    res.status(200).json({
      success: true,
      message:
        "Journey rescheduled successfully. Duty alerts will begin at T-30.",
      data: schedule,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to reschedule journey.",
      error: error.message,
    });
  }
};

// ═══════════════════════════════════════════════
//  DRIVER MANAGEMENT (Admin creates drivers)
// ═══════════════════════════════════════════════

// ─── POST /api/admin/drivers ───
const addDriver = async (req, res) => {
  try {
    const { name, phone, email, password, licenseNumber, isAvailable } =
      req.body;

    if (!name || !phone || !password) {
      return res.status(400).json({
        success: false,
        message: "Name, phone, and password are required.",
      });
    }

    // Normalize phone to 10-digit format for consistent storage
    const normalizedPhone = normalizeIndianMobile(phone);
    if (!normalizedPhone) {
      return res.status(400).json({
        success: false,
        message: "Invalid phone number.",
      });
    }

    // Check if phone already exists
    const existingDriver = await Driver.findOne({ phone: normalizedPhone });
    if (existingDriver) {
      return res.status(400).json({
        success: false,
        message: "Driver with this phone number already exists.",
      });
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const driver = await Driver.create({
      name,
      phone: normalizedPhone,
      email: email || "",
      password: hashedPassword,
      driverDetails: {
        licenseNumber: licenseNumber || "",
        isAvailable: isAvailable !== undefined ? isAvailable : true,
        currentLocation: { lat: 0, lng: 0 },
      },
    });

    res.status(201).json({
      success: true,
      message: "Driver added successfully.",
      data: {
        _id: driver._id,
        name: driver.name,
        phone: driver.phone,
        email: driver.email,
        driverDetails: driver.driverDetails,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to add driver.",
      error: error.message,
    });
  }
};

// ─── GET /api/admin/drivers ───
const getAllDrivers = async (req, res) => {
  try {
    const drivers = await Driver.find()
      .select("-password")
      .sort({ createdAt: -1 });
    const totals = await loadDriverEarningTotals(drivers.map((driver) => driver._id));

    res.status(200).json({
      success: true,
      count: drivers.length,
      data: drivers.map((driver) => ({ ...driver.toObject(), totalEarnings: totals.get(String(driver._id)) || 0 })),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch drivers.",
      error: error.message,
    });
  }
};

// ─── GET /api/admin/passengers ───
const getAllPassengers = async (req, res) => {
  try {
    const [passengers, bookingCounts] = await Promise.all([
      Passenger.find()
        .select("name phone email profilePhoto city isActive createdAt walletBalance")
        .sort({ createdAt: -1 })
        .lean(),
      Booking.aggregate([
        { $match: { customerId: { $ne: null } } },
        { $group: { _id: "$customerId", bookingCount: { $sum: 1 } } },
      ]),
    ]);

    const bookingsByPassenger = new Map(
      bookingCounts.map((row) => [String(row._id), Number(row.bookingCount) || 0]),
    );
    const ownerIds = passengers.map(passenger => passenger._id);
    const [planBalances, walletSettlements, planSettlements, planPurchases] = await Promise.all([
      loadPassengerPlanBalances(ownerIds), loadWalletSettlementTotals(ownerIds), loadPlanSettlementTotals(ownerIds),
      loadPlanPurchaseSummaries(ownerIds),
    ]);
    const data = passengers.map((passenger) => ({
      ...passenger,
      walletBalance: Number(passenger.walletBalance) || 0,
      ridePlanSummary: planBalances.get(String(passenger._id)),
      walletSettlementSummary: walletSettlements.get(String(passenger._id)) || { amountPaise: 0, count: 0 },
      planSettlementSummary: planSettlements.get(String(passenger._id)) || { amountPaise: 0, count: 0 },
      planPurchaseSummary: planPurchases.get(String(passenger._id)) || { count: 0, highestAmountPaise: 0, latestPurchasedAt: null },
      bookingCount: bookingsByPassenger.get(String(passenger._id)) || 0,
    }));

    res.set("Cache-Control", "no-store");
    res.status(200).json({ success: true, count: data.length, data,
      permissions: { walletSettlement: adminPermissions(req.user).includes(walletSettlementPermission) } });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch passengers.",
      error: error.message,
    });
  }
};

// ─── PUT /api/admin/drivers/:id ───
const updateDriver = async (req, res) => {
  try {
    const {
      name,
      phone,
      email,
      password,
      licenseNumber,
      isActive,
      isAvailable,
    } = req.body;
    const driver = await Driver.findById(req.params.id).select(
      "+sessionVersion",
    );

    if (!driver) {
      return res
        .status(404)
        .json({ success: false, message: "Driver not found." });
    }

    if (name) driver.name = name;
    if (phone) {
      const normalizedPhone = normalizeIndianMobile(phone);
      if (!normalizedPhone) {
        return res.status(400).json({ success: false, message: "Invalid phone number." });
      }
      driver.phone = normalizedPhone;
    }
    if (email !== undefined) driver.email = email;
    if (isActive !== undefined) {
      const nextActive = Boolean(isActive);
      if (driver.isActive !== nextActive) {
        driver.isActive = nextActive;
        if (nextActive === false) {
          driver.sessionVersion = (Number(driver.sessionVersion) || 0) + 1;
        }
      }
    }

    if (password) {
      const salt = await bcrypt.genSalt(10);
      driver.password = await bcrypt.hash(password, salt);
      driver.sessionVersion = (Number(driver.sessionVersion) || 0) + 1;
    }

    if (licenseNumber !== undefined || isAvailable !== undefined) {
      if (!driver.driverDetails) driver.driverDetails = {};
      if (licenseNumber !== undefined)
        driver.driverDetails.licenseNumber = licenseNumber;
      if (isAvailable !== undefined)
        driver.driverDetails.isAvailable = isAvailable;
    }

    await driver.save();

    res.status(200).json({
      success: true,
      message: "Driver updated successfully.",
      data: {
        _id: driver._id,
        name: driver.name,
        phone: driver.phone,
        email: driver.email,
        driverDetails: driver.driverDetails,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update driver.",
      error: error.message,
    });
  }
};

// ─── DELETE /api/admin/drivers/:id ───
const deleteDriver = async (req, res) => {
  try {
    const driver = await Driver.findByIdAndDelete(req.params.id);
    if (!driver) {
      return res
        .status(404)
        .json({ success: false, message: "Driver not found." });
    }
    res.status(200).json({
      success: true,
      message: "Driver deleted successfully.",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to delete driver.",
      error: error.message,
    });
  }
};

// ═══════════════════════════════════════════════
//  BOOKING MANAGEMENT (Admin View)
// ═══════════════════════════════════════════════

// ─── GET /api/admin/bookings ───
const getAllBookings = async (req, res) => {
  try {
    const bookings = await Booking.find()
      .populate("customerId", "name phone email")
      .populate("journeyInstanceId", "plannedDepartureTime plannedArrivalTime date")
      .populate({
        path: "scheduleId",
        populate: [
          { path: "routeId", select: "source destination" },
          { path: "busId", select: "busName busNumber" },
        ],
      })
      .sort({ createdAt: -1 });

    const maskedBookings = bookings.map((booking) => {
      const plain = booking.toObject();
      const journey = plain.journeyInstanceId || {};
      plain.journeyDate =
        journey.plannedDepartureTime ||
        journey.date ||
        plain.validFrom ||
        plain.scheduleId?.departureDate ||
        plain.createdAt;
      if (plain?.customerId?.phone) {
        plain.customerId.phone = maskPhoneNumber(plain.customerId.phone);
      }
      return plain;
    });

    res.status(200).json({
      success: true,
      count: maskedBookings.length,
      data: maskedBookings,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch bookings.",
      error: error.message,
    });
  }
};

// ═══════════════════════════════════════════════
//  DASHBOARD STATS
// ═══════════════════════════════════════════════

const DASHBOARD_TREND_RANGES = new Set(["day", "week", "month", "year"]);
const DASHBOARD_STATUS_ALIASES = {
  all: ["success", "failed", "refunded", "partial_refund"],
  success: ["success"],
  cancelled: ["failed"],
  failed: ["failed"],
  refunded: ["refunded", "partial_refund"],
  refund: ["refunded", "partial_refund"],
};

const startOfDay = (date) => {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
};

const addDays = (date, days) => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

const addMonths = (date, months) => {
  const next = new Date(date);
  next.setMonth(next.getMonth() + months);
  return next;
};

const formatDateKey = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const formatMonthKey = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
};

const formatHourKey = (date) => {
  const h = String(date.getHours()).padStart(2, "0");
  return `${formatDateKey(date)}-${h}`;
};

const getDashboardTrendConfig = (range) => {
  const now = new Date();

  if (range === "day") {
    const start = startOfDay(now);
    const buckets = Array.from({ length: 24 }, (_, index) => {
      const date = new Date(start);
      date.setHours(index, 0, 0, 0);
      return {
        key: formatHourKey(date),
        label: `${String(index).padStart(2, "0")}:00`,
      };
    });
    return {
      start,
      buckets,
      groupId: {
        $dateToString: { format: "%Y-%m-%d-%H", date: "$createdAt" },
      },
      title: "Today Payment Trend",
    };
  }

  if (range === "month") {
    const start = startOfDay(addDays(now, -29));
    const buckets = Array.from({ length: 30 }, (_, index) => {
      const date = addDays(start, index);
      return {
        key: formatDateKey(date),
        label: date.toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
        }),
      };
    });
    return {
      start,
      buckets,
      groupId: {
        $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
      },
      title: "30-Day Payment Trend",
    };
  }

  if (range === "year") {
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const start = addMonths(monthStart, -11);
    const buckets = Array.from({ length: 12 }, (_, index) => {
      const date = addMonths(start, index);
      return {
        key: formatMonthKey(date),
        label: date.toLocaleDateString("en-IN", {
          month: "short",
          year: "2-digit",
        }),
      };
    });
    return {
      start,
      buckets,
      groupId: {
        $dateToString: { format: "%Y-%m", date: "$createdAt" },
      },
      title: "12-Month Payment Trend",
    };
  }

  const start = startOfDay(addDays(now, -6));
  const buckets = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(start, index);
    return {
      key: formatDateKey(date),
      label: date.toLocaleDateString("en-IN", { weekday: "short" }),
    };
  });
  return {
    start,
    buckets,
    groupId: {
      $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
    },
    title: "7-Day Payment Trend",
  };
};

const buildDashboardTrend = async ({ range, paymentStatus }) => {
  const config = getDashboardTrendConfig(range);
  const statuses = DASHBOARD_STATUS_ALIASES[paymentStatus] || DASHBOARD_STATUS_ALIASES.all;
  const rows = await Transaction.aggregate([
    {
      $match: {
        createdAt: { $gte: config.start },
        status: { $in: statuses },
      },
    },
    {
      $group: {
        _id: config.groupId,
        bookings: { $sum: 1 },
        successCount: {
          $sum: { $cond: [{ $eq: ["$status", "success"] }, 1, 0] },
        },
        cancelledCount: {
          $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] },
        },
        refundCount: {
          $sum: {
            $cond: [{ $in: ["$status", ["refunded", "partial_refund"]] }, 1, 0],
          },
        },
        revenue: {
          $sum: { $cond: [{ $eq: ["$status", "success"] }, "$amount", 0] },
        },
        refundAmount: {
          $sum: {
            $cond: [
              { $in: ["$status", ["refunded", "partial_refund"]] },
              "$amount",
              0,
            ],
          },
        },
      },
    },
  ]);

  const byKey = new Map(rows.map((row) => [row._id, row]));
  return {
    range,
    paymentStatus,
    title: config.title,
    data: config.buckets.map((bucket) => {
      const row = byKey.get(bucket.key) || {};
      return {
        label: bucket.label,
        bookings: row.bookings || 0,
        success: row.successCount || 0,
        cancelled: row.cancelledCount || 0,
        refunds: row.refundCount || 0,
        revenue: row.revenue || 0,
        refundAmount: row.refundAmount || 0,
      };
    }),
  };
};

// ─── GET /api/admin/dashboard ───
const getDashboardStats = async (req, res) => {
  try {
    const trendRange = DASHBOARD_TREND_RANGES.has(req.query.trendRange)
      ? req.query.trendRange
      : "week";
    const paymentStatus = DASHBOARD_STATUS_ALIASES[req.query.paymentStatus]
      ? req.query.paymentStatus
      : "all";

    const [
      totalBuses,
      activeBuses,
      totalRoutes,
      totalSchedules,
      activeSchedules,
      totalBookings,
      confirmedBookings,
      cancelledBookings,
      totalDrivers,
      availableDrivers,
      totalCustomers,
      contactLeads,
      appReports,
      supportRequests,
      totalOffers,
      activeOffers,
      paymentSummary,
      trend,
    ] = await Promise.all([
      Bus.countDocuments(),
      Bus.countDocuments({
        $or: [
          { status: "active" },
          { status: { $exists: false }, isActive: true },
        ],
      }),
      Route.countDocuments({ isActive: true }),
      Schedule.countDocuments(),
      Schedule.countDocuments({
        status: { $in: ["SCHEDULED", "IN_TRANSIT", "HALTED_AT_STOP"] },
      }),
      Booking.countDocuments(),
      Booking.countDocuments({ bookingStatus: "Confirmed" }),
      Booking.countDocuments({ bookingStatus: "Cancelled" }),
      Driver.countDocuments(),
      Driver.countDocuments({ "driverDetails.isAvailable": true }),
      Passenger.countDocuments(),
      ContactInquiry.countDocuments({ source: { $ne: "app" } }),
      ContactInquiry.countDocuments({ source: "app" }),
      SupportRequest.countDocuments(),
      Offer.countDocuments(),
      Offer.countDocuments({ isActive: true }),
      Transaction.aggregate([
        {
          $group: {
            _id: null,
            totalRevenue: {
              $sum: { $cond: [{ $eq: ["$status", "success"] }, "$amount", 0] },
            },
            refundedAmount: {
              $sum: {
                $cond: [
                  { $in: ["$status", ["refunded", "partial_refund"]] },
                  "$amount",
                  0,
                ],
              },
            },
            successPayments: {
              $sum: { $cond: [{ $eq: ["$status", "success"] }, 1, 0] },
            },
            cancelledPayments: {
              $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] },
            },
            refundedPayments: {
              $sum: {
                $cond: [
                  { $in: ["$status", ["refunded", "partial_refund"]] },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]),
      buildDashboardTrend({ range: trendRange, paymentStatus }),
    ]);

    const revenue = paymentSummary[0] || {};

    res.status(200).json({
      success: true,
      data: {
        buses: { total: totalBuses, active: activeBuses },
        routes: { total: totalRoutes },
        schedules: { total: totalSchedules, active: activeSchedules },
        bookings: {
          total: totalBookings,
          confirmed: confirmedBookings,
          cancelled: cancelledBookings,
        },
        drivers: { total: totalDrivers, available: availableDrivers },
        customers: { total: totalCustomers },
        engagement: {
          contactLeads,
          appReports,
          supportRequests,
          offers: totalOffers,
          activeOffers,
        },
        revenue: {
          total: revenue.totalRevenue || 0,
          refunded: revenue.refundedAmount || 0,
        },
        payments: {
          success: revenue.successPayments || 0,
          cancelled: revenue.cancelledPayments || 0,
          refunded: revenue.refundedPayments || 0,
        },
        trend,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch dashboard stats.",
      error: error.message,
    });
  }
};

// ═══════════════════════════════════════════════
//  ADMIN PROFILE & SETTINGS
// ═══════════════════════════════════════════════

// ─── GET /api/admin/profile ───
const getProfile = async (req, res) => {
  try {
    const admin = await Admin.findById(req.user._id).select("-password");
    res.status(200).json({ success: true, data: admin });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch profile.",
      error: error.message,
    });
  }
};

// ─── PUT /api/admin/profile ───
const updateProfile = async (req, res) => {
  try {
    const { name, phone, email, adminRole } = req.body;
    const updateData = {};
    if (name) updateData.name = name;
    if (phone) updateData.phone = phone;
    if (email) updateData.email = email.trim().toLowerCase();
    if (adminRole) updateData.adminRole = adminRole;

    const admin = await Admin.findByIdAndUpdate(req.user._id, updateData, {
      returnDocument: "after",
      runValidators: true,
    }).select("-password");

    res.status(200).json({
      success: true,
      message: "Profile updated successfully.",
      data: admin,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update profile.",
      error: error.message,
    });
  }
};

// ─── PUT /api/admin/change-password ───
const changePassword = async (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body;
    if (!oldPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Old and new passwords are required.",
      });
    }

    const admin = await Admin.findById(req.user._id).select(
      "+password +sessionVersion",
    );
    const isMatch = await bcrypt.compare(oldPassword, admin.password);
    if (!isMatch) {
      return res
        .status(400)
        .json({ success: false, message: "Incorrect old password." });
    }

    const salt = await bcrypt.genSalt(10);
    admin.password = await bcrypt.hash(newPassword, salt);
    admin.sessionVersion = (Number(admin.sessionVersion) || 0) + 1;
    await admin.save();

    res
      .status(200)
      .json({ success: true, message: "Password changed successfully." });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to change password.",
      error: error.message,
    });
  }
};

// ─── GET /api/admin/notifications/read-status ───
const getNotificationReadStatus = async (req, res) => {
  try {
    const admin = await Admin.findById(req.user._id).select(
      "notificationsLastReadAt readNotificationIds"
    );
    res.status(200).json({
      success: true,
      data: {
        lastReadAt: admin?.notificationsLastReadAt || null,
        readIds: admin?.readNotificationIds || [],
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch notification read status.",
      error: error.message,
    });
  }
};

// ─── POST /api/admin/notifications/mark-all-read ───
const markAllNotificationsRead = async (req, res) => {
  try {
    const parsedDate = req.body?.lastReadAt ? new Date(req.body.lastReadAt) : new Date();
    const lastReadAt = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.slice(-500) : [];

    const update = {
      $set: { notificationsLastReadAt: lastReadAt },
    };
    if (ids.length) {
      update.$addToSet = { readNotificationIds: { $each: ids } };
    }

    const admin = await Admin.findByIdAndUpdate(req.user._id, update, {
      returnDocument: "after",
    }).select("notificationsLastReadAt readNotificationIds");

    if (admin && admin.readNotificationIds && admin.readNotificationIds.length > 500) {
      admin.readNotificationIds = admin.readNotificationIds.slice(-500);
      await admin.save();
    }

    res.status(200).json({
      success: true,
      message: "All notifications marked as read.",
      data: {
        lastReadAt: admin?.notificationsLastReadAt || lastReadAt,
        readIds: admin?.readNotificationIds || [],
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to mark all notifications as read.",
      error: error.message,
    });
  }
};

// ─── POST /api/admin/notifications/mark-read ───
const markNotificationsRead = async (req, res) => {
  try {
    const id = req.body?.id;
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : id ? [id] : [];
    if (!ids.length) {
      return res.status(400).json({ success: false, message: "No notification ID provided." });
    }

    const admin = await Admin.findByIdAndUpdate(
      req.user._id,
      { $addToSet: { readNotificationIds: { $each: ids.slice(-500) } } },
      { returnDocument: "after" }
    ).select("notificationsLastReadAt readNotificationIds");

    if (admin && admin.readNotificationIds && admin.readNotificationIds.length > 500) {
      admin.readNotificationIds = admin.readNotificationIds.slice(-500);
      await admin.save();
    }

    res.status(200).json({
      success: true,
      message: "Notifications marked as read.",
      data: {
        lastReadAt: admin?.notificationsLastReadAt || null,
        readIds: admin?.readNotificationIds || [],
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to mark notifications as read.",
      error: error.message,
    });
  }
};

// ═══════════════════════════════════════════════
//  STAFF MANAGEMENT (SuperAdmin only)
// ═══════════════════════════════════════════════

// ─── POST /api/admin/staff ───
const createStaff = async (req, res) => {
  try {
    const { name, email, phone, password, adminRole } = req.body;
    const ridePlanPermissions = req.body.ridePlanPermissions || [];
    if (!Array.isArray(ridePlanPermissions) || ridePlanPermissions.some((value) => !require('../ridePlans/rbac').PERMISSIONS.includes(value))) {
      return res.status(400).json({ success: false, message: 'Select valid ride-plan permissions.' });
    }

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Name, email, and password are required.",
      });
    }

    const existingStaff = await Admin.findOne({
      email: email.trim().toLowerCase(),
    });
    if (existingStaff) {
      return res.status(400).json({
        success: false,
        message: "Admin with this email already exists.",
      });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const newStaff = await Admin.create({
      name,
      email: email.trim().toLowerCase(),
      phone: phone || "",
      password: hashedPassword,
      adminRole: adminRole || "staff",
      ridePlanPermissions,
      isActive: true,
    });

    if ((adminRole || "staff") === "superadmin") {
      logSensitiveAdminAction(req, "CREATE_SUPERADMIN", {
        targetAdminId: String(newStaff._id),
      });
    }

    const staffData = newStaff.toObject();
    delete staffData.password;

    res.status(201).json({
      success: true,
      message: "Staff created successfully.",
      data: staffData,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to create staff.",
      error: error.message,
    });
  }
};

// ─── GET /api/admin/staff ───
const getAllStaff = async (req, res) => {
  try {
    const staff = await Admin.find()
      .select("-password")
      .sort({ createdAt: -1 });
    const maskedStaff = staff.map(withMaskedPhone);
    res
      .status(200)
      .json({ success: true, count: maskedStaff.length, data: maskedStaff });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch staff.",
      error: error.message,
    });
  }
};

// ─── GET /api/admin/staff/:id ───
const getStaffById = async (req, res) => {
  try {
    const staff = await Admin.findById(req.params.id).select("-password");
    if (!staff)
      return res
        .status(404)
        .json({ success: false, message: "Staff not found." });
    res.status(200).json({ success: true, data: staff });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch staff details.",
      error: error.message,
    });
  }
};

// ─── PUT /api/admin/staff/:id ───
const updateStaff = async (req, res) => {
  try {
    const { name, email, phone, password, adminRole, isActive } = req.body;
    const staff = await Admin.findById(req.params.id).select("+sessionVersion");

    if (!staff)
      return res
        .status(404)
        .json({ success: false, message: "Staff not found." });

    if (name) staff.name = name;
    if (email) staff.email = email;
    if (phone !== undefined) staff.phone = phone;
    if (req.body.ridePlanPermissions !== undefined) {
      const allowed = require('../ridePlans/rbac').PERMISSIONS;
      if (!Array.isArray(req.body.ridePlanPermissions) || req.body.ridePlanPermissions.some((value) => !allowed.includes(value))) {
        return res.status(400).json({ success: false, message: 'Select valid ride-plan permissions.' });
      }
      staff.ridePlanPermissions = req.body.ridePlanPermissions;
    }
    if (adminRole) staff.adminRole = adminRole;
    if (isActive !== undefined) {
      const nextActive = Boolean(isActive);
      if (staff.isActive !== nextActive) {
        staff.isActive = nextActive;
        if (nextActive === false) {
          staff.sessionVersion = (Number(staff.sessionVersion) || 0) + 1;
        }
      }
    }

    if (password) {
      const salt = await bcrypt.genSalt(10);
      staff.password = await bcrypt.hash(password, salt);
      staff.sessionVersion = (Number(staff.sessionVersion) || 0) + 1;
    }

    await staff.save();

    if (adminRole === "superadmin") {
      logSensitiveAdminAction(req, "PROMOTE_TO_SUPERADMIN", {
        targetAdminId: String(staff._id),
      });
    }

    const updatedStaff = staff.toObject();
    delete updatedStaff.password;

    res.status(200).json({
      success: true,
      message: "Staff updated successfully.",
      data: updatedStaff,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update staff.",
      error: error.message,
    });
  }
};

// ─── DELETE /api/admin/staff/:id ───
const deleteStaff = async (req, res) => {
  try {
    const staff = await Admin.findByIdAndDelete(req.params.id);
    if (!staff)
      return res
        .status(404)
        .json({ success: false, message: "Staff not found." });

    res
      .status(200)
      .json({ success: true, message: "Staff deleted successfully." });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to delete staff.",
      error: error.message,
    });
  }
};

// ─── Payment Management ───

const getAllTransactions = async (req, res) => {
  try {
    const { search, status, page = 1, limit = 10 } = req.query;
    let query = {};

    if (status) {
      query.status = status;
    }

    if (search) {
      // Search by PhonePe merchant or provider transaction id.
      query.$or = [
        { phonePeMerchantTransactionId: { $regex: search, $options: "i" } },
        { phonePeTransactionId: { $regex: search, $options: "i" } },
      ];
    }

    const skip = (page - 1) * limit;

    const transactions = await Transaction.find(query)
      .populate("userId", "name email phone")
      .populate({
        path: "bookingId",
        select: "pnrNumber totalAmount tripCancelRefundPending tripCancelRefundDueAt",
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const refunds = transactions.length ? await Refund.find({ $or: [
      { transactionId: { $in: transactions.map((item) => item._id) } },
      { transactionId: null, phonePeOriginalTransactionId: { $in: transactions.map((item) => item.phonePeMerchantTransactionId).filter(Boolean) } },
    ] }).sort({ createdAt: -1 }).lean() : [];
    const transactionsWithRefunds = transactions.map((transaction) => ({
      ...transaction.toObject(),
      ...buildTransactionRefundSummary(transaction, refunds.filter((refund) =>
        refund.transactionId ? String(refund.transactionId) === String(transaction._id)
          : refund.phonePeOriginalTransactionId === transaction.phonePeMerchantTransactionId)),
    }));

    const total = await Transaction.countDocuments(query);

    // Calculate summary stats
    const allSuccess = await Transaction.find({ status: "success" });
    const totalRevenue = allSuccess.reduce((acc, curr) => acc + curr.amount, 0);

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todaySuccess = await Transaction.find({
      status: "success",
      createdAt: { $gte: today },
    });
    const todayRevenue = todaySuccess.reduce(
      (acc, curr) => acc + curr.amount,
      0,
    );

    const pendingRefunds = await Refund.countDocuments({ status: { $in: ["REQUESTED", "PENDING"] } });
    const failedRefunds = await Refund.countDocuments({ status: "FAILED" });

    res.status(200).json({
      success: true,
      data: {
        transactions: transactionsWithRefunds,
        pagination: {
          total,
          page: parseInt(page),
          pages: Math.ceil(total / limit),
        },
        summary: {
          totalRevenue,
          todayRevenue,
          pendingRefunds,
          failedRefunds,
        },
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch transactions.",
      error: error.message,
    });
  }
};

const processRefund = async (req, res) => {
  try {
    const { id } = req.params;
    const transaction = await Transaction.findById(id);

    if (!transaction) {
      return res
        .status(404)
        .json({ success: false, message: "Transaction not found." });
    }

    if (transaction.targetType && transaction.targetType !== 'LEGACY_BOOKING' || !transaction.bookingId && transaction.targetId) {
      return res.status(409).json({ success: false, code: 'VERSIONED_REFUND_REQUIRED',
        message: 'Use the ride-plan refund operation for this payment target.',
        data: { targetType: transaction.targetType, targetId: transaction.targetId, nextAction: 'OPEN_RIDE_PLAN_OPERATIONS' } });
    }

    if (!["success", "partial_refund", "refunded"].includes(transaction.status)) {
      return res.status(400).json({
        success: false,
        message: "Only successful transactions can be refunded.",
      });
    }
    const booking = await Booking.findById(transaction.bookingId);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found." });
    }

    const refundResult = await requestBookingRefund({
      bookingId: booking._id,
      transactionId: transaction._id,
      seatNumbers: booking.seatNumbers
        .filter((seat) => seat.status !== "Cancelled")
        .map((seat) => seat.seatNumber),
      source: REFUND_SOURCE.ADMIN,
      reason: "Admin initiated refund",
      requestedBy: req.user?._id || null,
      allowAlreadyCancelled: true,
    });
    await notifyRefundStarted(refundResult.refund).catch(() => null);
    await notifyRefundOutcome(refundResult.refund).catch(() => null);
    const refund = refundResult.refund;
    const failed = refund?.status === "FAILED";
    return res.status(200).json({
      success: !failed,
      message: refund?.status === "PROCESSED"
        ? "Refund completed to the original payment method."
        : failed
          ? `Refund failed: ${refund.lastError || "PhonePe could not complete the refund. Please retry."}`
          : "Refund is processing to the original payment method. Completion will be confirmed by PhonePe.",
      data: {
        transaction: await Transaction.findById(transaction._id),
        refundId: refund?._id,
        refundStatus: refund?.status,
        refundAmount: refundResult.refundAmount,
        refundError: refund?.lastError || null,
        refundReference: refund?.phonePeRefundProviderTransactionId || refund?.phonePeRefundTransactionId || null,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || "Refund failed." });
  }

};

const deleteTransaction = async (req, res) => {
  return res.status(405).json({
    success: false,
    message: "Payment ledger entries are immutable and cannot be deleted.",
  });
};

const deleteRoute = async (req, res) => {
  try {
    const route = await Route.findById(req.params.id);
    if (!route) {
      return res
        .status(404)
        .json({ success: false, message: "Route not found." });
    }
    const generatedReverseIds = await Route.find({ generatedFromRouteId: route._id })
      .distinct("_id");
    await Route.deleteMany({ _id: { $in: [route._id, ...generatedReverseIds] } });
    res.status(200).json({
      success: true,
      message: "Route deleted successfully.",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to delete route.",
      error: error.message,
    });
  }
};

// ─── POST /api/admin/maps/directions ───
/** Server-side Directions JSON (uses GOOGLE_MAPS_DIRECTIONS_API_KEY; browser cannot call this API with CORS). */
const getDirections = async (req, res) => {
  try {
    const { origin, destination, waypoints } = req.body;
    if (
      !origin ||
      destination == null ||
      origin.lat == null ||
      destination.lat == null
    ) {
      return res.status(400).json({
        success: false,
        message: "origin and destination with lat/lng are required.",
      });
    }
    const points = [
      { lat: Number(origin.lat), lng: Number(origin.lng) },
      ...(Array.isArray(waypoints) ? waypoints : []).map((w) => ({
        lat: Number(w.lat),
        lng: Number(w.lng),
      })),
      { lat: Number(destination.lat), lng: Number(destination.lng) },
    ];
    const { legMetrics, polylineData } = await computeShortestLegMetrics(points);
    res.status(200).json({
      success: true,
      route: buildDirectionsRoutePayload(legMetrics, polylineData),
      legMetrics,
      polylineData,
    });
  } catch (error) {
    if (
      String(error.message || "").includes("GOOGLE_MAPS_DIRECTIONS_API_KEY")
    ) {
      return res.status(503).json({ success: false, message: error.message });
    }
    res.status(400).json({ success: false, message: error.message });
  }
};

const getGooglePlacesServerKey = () =>
  process.env.GOOGLE_MAPS_PLACES_API_KEY?.trim() ||
  process.env.GOOGLE_MAPS_API_KEY?.trim() ||
  process.env.GOOGLE_MAPS_DIRECTIONS_API_KEY?.trim() ||
  "";

// ─── GET /api/admin/places/autocomplete?input=... ───
/** Legacy Places Autocomplete (server-side; no browser CORS). */
const placesAutocomplete = async (req, res) => {
  try {
    const key = getGooglePlacesServerKey();
    if (!key) {
      return res.status(503).json({
        success: false,
        message:
          "Set GOOGLE_MAPS_PLACES_API_KEY (or GOOGLE_MAPS_API_KEY) in backend .env",
      });
    }
    const input = String(req.query.input || "").trim();
    if (input.length < 2) {
      return res.status(200).json({ success: true, predictions: [] });
    }
    const params = new URLSearchParams({ input, key });
    const country = process.env.GOOGLE_PLACES_COMPONENT_COUNTRY?.trim();
    if (country) {
      params.append("components", `country:${country}`);
    }
    const url = `https://maps.googleapis.com/maps/api/place/autocomplete/json?${params.toString()}`;
    const r = await fetch(url);
    const data = await r.json();
    if (data.status !== "OK" && data.status !== "ZERO_RESULTS") {
      return res.status(400).json({
        success: false,
        message: data.error_message || data.status || "Autocomplete failed",
      });
    }
    res
      .status(200)
      .json({ success: true, predictions: data.predictions || [] });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ─── GET /api/admin/places/details?place_id=... ───
const placeDetails = async (req, res) => {
  try {
    const key = getGooglePlacesServerKey();
    if (!key) {
      return res.status(503).json({
        success: false,
        message: "Set GOOGLE_MAPS_PLACES_API_KEY in backend .env",
      });
    }
    const placeId = String(req.query.place_id || "").trim();
    if (!placeId) {
      return res
        .status(400)
        .json({ success: false, message: "place_id is required." });
    }
    const params = new URLSearchParams({
      place_id: placeId,
      fields: "formatted_address,geometry,name,address_components",
      key,
    });
    const url = `https://maps.googleapis.com/maps/api/place/details/json?${params.toString()}`;
    const r = await fetch(url);
    const data = await r.json();
    if (data.status !== "OK" || !data.result) {
      return res.status(400).json({
        success: false,
        message: data.error_message || data.status || "Place details failed",
      });
    }
    res.status(200).json({ success: true, result: data.result });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  // Bus
  addBus,
  getAllBuses,
  updateBus,
  deleteBus,
  // Route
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
  // Schedule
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
  // Driver
  addDriver,
  getAllDrivers,
  updateDriver,
  deleteDriver,
  // Passenger
  getAllPassengers,
  // Bookings
  getAllBookings,
  // Dashboard
  getDashboardStats,
  // Profile
  getProfile,
  updateProfile,
  changePassword,
  // Notifications
  getNotificationReadStatus,
  markAllNotificationsRead,
  markNotificationsRead,
  // Staff
  createStaff,
  getAllStaff,
  getStaffById,
  updateStaff,
  deleteStaff,
  // Transactions
  getAllTransactions,
  processRefund,
  deleteTransaction,
};
