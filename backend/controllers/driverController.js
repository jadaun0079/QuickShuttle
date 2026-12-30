const { ENABLED_SCHEDULE_FILTER, isScheduleEnabled } = require('../utils/scheduleVisibility');
const mongoose = require("mongoose");
const { parseDriverLocation, persistJourneyLocation } = require("../utils/journeyLocation");
const Booking = require("../models/Booking");
const Schedule = require("../models/Schedule");
const JourneyInstance = require("../models/JourneyInstance");
const Driver = require("../models/Driver");
const DriverNotification = require("../models/DriverNotification");
const Message = require("../models/Message");
const ChatBlock = require("../models/ChatBlock");
const ChatReport = require("../models/ChatReport");
const bcrypt = require("bcryptjs");
const {
  sendOTP: sendSMS,
  verifyOTP: verifySMSOTP,
  normalizeIndianMobile,
} = require("../utils/smsService");
const { sendEmailVerificationOTP } = require("../utils/emailService");
const fs = require("fs");
const path = require("path");
const { calculateETAAndDistance, calculateDistance } = require("../utils/geoCalculator");
const { getIO } = require("../utils/socket");
const {
  sendPickupApproachAlerts,
  sendPickupArrivedAlerts,
} = require("../utils/passengerTripAlertService");
const { maybeNotifyLateForNextStop } = require("../utils/driverTripAlertService");
const {
  generateInstancesForSchedule,
  ensureOneOffJourneyInstanceForSchedule,
} = require("../utils/generateInstancesForSchedule");
const { getJourneyDutyWindow } = require("../utils/dutyAlertWindow");
const { acceptJourneyDuty } = require("../utils/acceptJourneyDuty");
const { canUseBookingJourney } = require("../utils/bookingJourneyEligibility");
const { claimReusableBoarding, completeReturnBoarding, getJourneyScanError } = require("../utils/ticketBoarding");
const { loadDriverEarningDays, loadDriverEarningTotals } = require("../utils/driverEarnings");
const { JOURNEY_BOOKING_FIELDS, selectJourneyBookings, loadJourneyBookings } = require("../utils/journeyPassengers");
const {
  COMMUTE_DIRECTIONS,
  COMMUTE_PLAN_TYPES,
  getIndiaDateKey,
  getIndiaDayLabel,
  normalizeRunningDays,
} = require("../constants/commutePlans");
const { buildJourneyEntitlementScope } = require("../utils/bookingEntitlementScope");
const { computeNavigationRoute } = require("../utils/googleShortestRoute");
const { TRIP_DIRECTIONS, TRIP_TYPES } = require("../constants/scheduleTrip");
const { JOURNEY_STATUSES } = require("../constants/journeyStatus");
const { startOfServiceDay, getServiceDateKey } = require("../utils/serviceDate");
const { resolvePairedJourney: resolvePairedDriverJourney } = require("../utils/pairedJourney");
const { notifyJourneyStarted, emitJourneyStatus } = require("../utils/notifyJourneyStarted");
const { completeOverdueJourneys } = require("../utils/completeOverdueJourneys");

const SPEED_FALLBACK_KMPH = 40;
const STOP_REACHED_DISTANCE_KM = 0.3;
const CONTACT_OTP_TTL_MS = 5 * 60 * 1000;
const DRIVER_CONTACT_SELECT = "-password -passwordResetGrantDigest -passwordResetGrantExpires";
const ACCEPTED_START_GRACE_MS = 8 * 60 * 60 * 1000;

const generateEmailOTPCode = () => Math.floor(100000 + Math.random() * 900000).toString();

const normalizeContactType = (type) => {
  const value = String(type || "").trim().toLowerCase();
  return value === "email" || value === "phone" ? value : null;
};

const normalizeEmailAddress = (email) => {
  const value = String(email || "").trim().toLowerCase();
  if (!value) return "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return null;
  return value;
};

const getNormalizedContactValue = (type, value) => {
  if (type === "phone") return normalizeIndianMobile(value);
  if (type === "email") return normalizeEmailAddress(value);
  return null;
};

const clearDriverContactOtp = (driver) => {
  driver.contactUpdateType = null;
  driver.contactUpdateValue = "";
  driver.contactUpdateOTP = undefined;
  driver.contactUpdateOTPExpires = undefined;
};

const sendContactOtpMessage = async ({ type, value, otp }) => {
  if (type === "phone") return sendSMS(value);
  await sendEmailVerificationOTP(value, otp);
  return { success: true };
};

const getContactDeliveryCode = (type) =>
  type === "email" ? "EMAIL_DELIVERY_UNAVAILABLE" : "SMS_DELIVERY_UNAVAILABLE";

const toObjectIdString = (value) =>
  value == null ? "" : String(value?._id ?? value);

const getInstanceScheduleId = (instance) =>
  toObjectIdString(instance?.scheduleId?._id || instance?.scheduleId);

const getInstanceDateKey = (instance) =>
  getServiceDateKey(instance?.plannedDepartureTime || instance?.departureDate || instance?.date);

const getInstanceOperationalPriority = (instance) =>
  instance?.status === "ONGOING" ? 2 : instance?.dutyStatus === "ACCEPTED" ? 1 : 0;

const getInstanceFreshnessMs = (instance) => {
  const candidates = [
    instance?.updatedAt,
    instance?.createdAt,
    instance?.plannedDepartureTime,
    instance?.date,
  ];
  for (const value of candidates) {
    if (!value) continue;
    const time = new Date(value).getTime();
    if (!Number.isNaN(time)) return time;
  }
  return 0;
};

const dedupeInstancesByScheduleDate = (instances = []) => {
  if (!Array.isArray(instances) || instances.length === 0) return [];

  const byKey = new Map();
  instances.forEach((instance) => {
    const scheduleId = getInstanceScheduleId(instance);
    const dateKey = getInstanceDateKey(instance);
    const key = scheduleId && dateKey ? `${scheduleId}::${dateKey}` : toObjectIdString(instance?._id);
    if (!key) return;

    const existing = byKey.get(key);
    const priorityDifference = getInstanceOperationalPriority(instance) - getInstanceOperationalPriority(existing);
    if (!existing || priorityDifference > 0 ||
      (priorityDifference === 0 && getInstanceFreshnessMs(instance) >= getInstanceFreshnessMs(existing))) {
      byKey.set(key, instance);
    }
  });

  return Array.from(byKey.values());
};

const normalizeStopName = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase();

const getStopDisplayName = (stop, index = 0) => {
  const safeIdx = Number.isFinite(Number(index)) ? Number(index) : 0;
  return (
    String(
      stop?.displayStopName ?? stop?.stopName ?? stop?.name ?? stop?.title ?? "",
    ).trim() || `Stop ${safeIdx + 1}`
  );
};

const parseStopIndex = (entry) => Number(entry?.stop_index);

const buildCrossedStopIndexSet = (crossedStops = []) =>
  new Set(
    (crossedStops || [])
      .map(parseStopIndex)
      .filter((idx) => Number.isInteger(idx) && idx >= 0),
  );

const isHexHash = (value) => /^[a-f0-9]{64}$/i.test(String(value || ""));

const isLikelyPNR = (value) => /^QS-[A-Z0-9]{6,}$/i.test(String(value || ""));

const parseQueryStringPayload = (raw) => {
  const out = {};
  const params = new URLSearchParams(String(raw));
  const pairs = [
    ["qrCodeHash", ["qrCodeHash", "hash", "qrHash"]],
    ["pnrNumber", ["pnr", "pnrNumber"]],
    ["scheduleId", ["scheduleId", "tripId", "journeyId", "journey_id", "schedule"]],
  ];

  pairs.forEach(([targetKey, aliases]) => {
    const hit = aliases.find((key) => params.get(key));
    if (hit) out[targetKey] = params.get(hit);
  });

  return out;
};

const parseUrlLikePayload = (raw) => {
  const out = {};
  const source = String(raw || "").trim();
  if (!source) return out;

  let urlObj = null;
  try {
    urlObj = new URL(source);
  } catch {
    try {
      // Supports QR strings like: "ticket?pnr=QS-ABC123" (no protocol).
      urlObj = new URL(source, "https://quickshuttle.local");
    } catch {
      return out;
    }
  }

  const fromSearch = parseQueryStringPayload(urlObj.search || "");
  Object.assign(out, fromSearch);

  // Also support path-based payloads, e.g. /ticket/QS-ABC123 or /ticket/<hash>
  const pathParts = String(urlObj.pathname || "")
    .split("/")
    .map((p) => p.trim())
    .filter(Boolean);

  pathParts.forEach((part) => {
    if (!out.pnrNumber && isLikelyPNR(part)) {
      out.pnrNumber = String(part).toUpperCase();
    }
    if (!out.qrCodeHash && isHexHash(part)) {
      out.qrCodeHash = part;
    }
  });

  return out;
};

const parseTicketPayload = (rawValue) => {
  const raw = String(rawValue ?? "").trim();
  if (!raw) return {};

  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return {
        qrCodeHash: parsed.qrCodeHash ?? parsed.hash ?? parsed.qrHash,
        pnrNumber: parsed.pnrNumber ?? parsed.pnr,
        scheduleId:
          parsed.scheduleId ??
          parsed.tripId ??
          parsed.journeyId ??
          parsed.journey_id,
      };
    }
  } catch {
    // Not JSON, continue with string parsing.
  }

  if (raw.includes("://") || raw.startsWith("/") || raw.startsWith("ticket")) {
    const fromUrl = parseUrlLikePayload(raw);
    if (fromUrl.qrCodeHash || fromUrl.pnrNumber || fromUrl.scheduleId) {
      return fromUrl;
    }
  }

  if (raw.includes("=") && raw.includes("&")) {
    return parseQueryStringPayload(raw);
  }

  if (isHexHash(raw)) return { qrCodeHash: raw };
  if (isLikelyPNR(raw)) return { pnrNumber: raw.toUpperCase() };

  // Fallback: most ticket payloads already carry the hash string.
  return { qrCodeHash: raw };
};

const decodeEncodedPolyline = (encoded) => {
  const polyline = String(encoded || "").trim();
  if (!polyline) return [];

  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < polyline.length) {
    let b;
    let shift = 0;
    let result = 0;

    do {
      b = polyline.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < polyline.length);

    const deltaLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += deltaLat;

    shift = 0;
    result = 0;

    do {
      b = polyline.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < polyline.length);

    const deltaLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += deltaLng;

    points.push({
      latitude: lat / 1e5,
      longitude: lng / 1e5,
    });
  }

  return points;
};

const parsePolylineData = (polylineData) => {
  const raw = String(polylineData ?? "").trim();
  if (!raw) return [];

  if (raw.startsWith("[") || raw.startsWith("{")) {
    try {
      const parsed = JSON.parse(raw);
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.path)
          ? parsed.path
          : [];

      const normalized = arr
        .map((point) => ({
          latitude: Number(point.latitude ?? point.lat),
          longitude: Number(point.longitude ?? point.lng),
        }))
        .filter(
          (point) =>
            Number.isFinite(point.latitude) && Number.isFinite(point.longitude),
        );

      if (normalized.length) return normalized;
    } catch {
      // If JSON parse fails, continue to encoded polyline decoding.
    }
  }

  return decodeEncodedPolyline(raw);
};

const getRouteCoordinates = (route) => {
  const fromPolyline = parsePolylineData(route?.polylineData);
  if (fromPolyline.length) return fromPolyline;

  const stops = Array.isArray(route?.stops) ? route.stops : [];
  return stops
    .map((stop) => ({
      latitude: Number(stop?.lat),
      longitude: Number(stop?.lng),
    }))
    .filter(
      (point) =>
        Number.isFinite(point.latitude) && Number.isFinite(point.longitude),
    );
};

const RECURRING_DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const UPCOMING_ACTIVE_STATUSES = ["IN_TRANSIT", "HALTED_AT_STOP", "EMERGENCY"];

const normalizeRecurringDays = (value = []) => {
  if (!Array.isArray(value)) return [];
  const uniqueDays = [...new Set(value.map((day) => String(day || "").trim()))];
  if (uniqueDays.includes("All Days")) return [...RECURRING_DAY_LABELS];
  return uniqueDays.filter((day) => RECURRING_DAY_LABELS.includes(day));
};

const resolveNextRecurringOccurrence = (schedule, referenceDate = new Date()) => {
  const recurringDays = normalizeRecurringDays(schedule?.recurringDays);
  if (!schedule?.isRecurring || recurringDays.length === 0) return null;

  const baseDeparture = new Date(schedule.departureDate);
  if (Number.isNaN(baseDeparture.getTime())) return null;

  const baseArrival = new Date(schedule.arrivalDate);
  const durationMs = Number.isFinite(baseArrival.getTime())
    ? Math.max(baseArrival.getTime() - baseDeparture.getTime(), 0)
    : 0;

  const cursor = new Date(referenceDate);
  cursor.setSeconds(0, 0);

  for (let dayOffset = 0; dayOffset <= 35; dayOffset += 1) {
    const candidateDeparture = new Date(cursor);
    candidateDeparture.setDate(cursor.getDate() + dayOffset);
    candidateDeparture.setHours(
      baseDeparture.getHours(),
      baseDeparture.getMinutes(),
      baseDeparture.getSeconds(),
      baseDeparture.getMilliseconds(),
    );

    const dayLabel = RECURRING_DAY_LABELS[candidateDeparture.getDay()];
    if (!recurringDays.includes(dayLabel)) continue;
    if (candidateDeparture < cursor) continue;

    return {
      departureDate: candidateDeparture,
      arrivalDate: new Date(candidateDeparture.getTime() + durationMs),
    };
  }

  return null;
};

const mapScheduleForUpcomingResponse = (schedule, referenceDate = new Date()) => {
  const base =
    typeof schedule?.toObject === "function" ? schedule.toObject() : { ...schedule };
  const recurringDays = normalizeRecurringDays(base?.recurringDays);

  if (!base?.isRecurring || recurringDays.length === 0) {
    return base;
  }

  if (UPCOMING_ACTIVE_STATUSES.includes(base?.status)) {
    return base;
  }

  if (base?.status === "CANCELLED") {
    return null;
  }

  const nextOccurrence = resolveNextRecurringOccurrence(base, referenceDate);
  if (!nextOccurrence) {
    return null;
  }

  return {
    ...base,
    status: "SCHEDULED",
    departureDate: nextOccurrence.departureDate,
    arrivalDate: nextOccurrence.arrivalDate,
    current_stop_index: 0,
    crossedStops: [],
    actualStartTime: null,
    actualEndTime: null,
    current_location: null,
    current_speed: 0,
    current_heading: 0,
    last_location_updated_at: null,
    recurringProjected: true,
  };
};

const alignRecurringJourneyToNextOccurrence = async (
  journeyDoc,
  referenceDate = new Date(),
) => {
  const recurringDays = normalizeRecurringDays(journeyDoc?.recurringDays);
  if (!journeyDoc?.isRecurring || recurringDays.length === 0) return false;

  const nextOccurrence = resolveNextRecurringOccurrence(journeyDoc, referenceDate);
  if (!nextOccurrence) return false;

  const currentDepartureMs = new Date(journeyDoc.departureDate).getTime();
  const nextDepartureMs = nextOccurrence.departureDate.getTime();

  const needsRollForward =
    !Number.isFinite(currentDepartureMs) ||
    Math.abs(currentDepartureMs - nextDepartureMs) > 1000 ||
    journeyDoc.status !== "SCHEDULED";

  if (!needsRollForward) return false;

  journeyDoc.status = "SCHEDULED";
  journeyDoc.departureDate = nextOccurrence.departureDate;
  journeyDoc.arrivalDate = nextOccurrence.arrivalDate;
  journeyDoc.current_stop_index = 0;
  journeyDoc.crossedStops = [];
  journeyDoc.actualStartTime = undefined;
  journeyDoc.actualEndTime = undefined;
  journeyDoc.current_location = undefined;
  journeyDoc.current_speed = 0;
  journeyDoc.current_heading = 0;
  journeyDoc.last_location_updated_at = undefined;

  if (!["ACCEPTED", "COMPLETED"].includes(String(journeyDoc.dutyStatus || ""))) {
    journeyDoc.dutyStatus = "COMPLETED";
    journeyDoc.attemptCount = Math.max(Number(journeyDoc.attemptCount) || 0, 1);
  }

  await journeyDoc.save();
  return true;
};

const getJourneyQuery = (driverId, scope) => {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  if (scope === "past") {
    return {
      driverId,
      isRecurring: { $ne: true },
      $or: [
        { status: "COMPLETED" },
        { departureDate: { $lt: startOfDay } },
      ],
    };
  }

  // upcoming (default)
  return {
    ...ENABLED_SCHEDULE_FILTER,
    driverId,
    $or: [
      { status: { $in: UPCOMING_ACTIVE_STATUSES } },
      {
        departureDate: { $gte: startOfDay },
        status: "SCHEDULED",
        isRecurring: { $ne: true },
      },
      {
        isRecurring: true,
        recurringDays: { $in: RECURRING_DAY_LABELS },
        status: { $in: ["SCHEDULED", "COMPLETED", "ACTIVE"] },
      },
    ],
  };
};

const enrichSchedulesWithBookingCount = async (schedules, includeOnlyConfirmed = true) => {
  return Promise.all(
    schedules.map(async (schedule) => {
      const scheduleObject =
        typeof schedule?.toObject === "function"
          ? schedule.toObject()
          : { ...schedule };

      const statusFilter = includeOnlyConfirmed
        ? { bookingStatus: { $in: ["Confirmed", "Boarded"] } }
        : {};
      const bookingReferenceScope = {
        $or: [
          { scheduleId: scheduleObject._id },
          { returnScheduleId: scheduleObject._id },
        ],
      };

      const [bookingCount, seatAgg] = await Promise.all([
        Booking.countDocuments({ ...bookingReferenceScope, ...statusFilter }),
        Booking.aggregate([
          { $match: { ...bookingReferenceScope, ...statusFilter } },
          { $unwind: "$seatNumbers" },
          { $match: { "seatNumbers.status": { $ne: "Cancelled" } } },
          { $count: "total" },
        ]),
      ]);

      return {
        ...scheduleObject,
        bookingCount,
        passengerCount: seatAgg[0]?.total ?? 0,
      };
    }),
  );
};

const loadDriverJourneys = async (driverId, scope = "upcoming") => {
  const query = getJourneyQuery(driverId, scope);

  const schedules = await Schedule.find(query)
    .populate("routeId")
    .populate("busId", "busName busNumber busType totalCapacity");

  const now = new Date();
  const schedulesForResponse =
    scope === "past"
      ? schedules
      : schedules
          .map((schedule) => mapScheduleForUpcomingResponse(schedule, now))
          .filter(Boolean);

  const sortedSchedules = [...schedulesForResponse].sort((a, b) => {
    const firstMs = new Date(a?.departureDate).getTime();
    const secondMs = new Date(b?.departureDate).getTime();
    const firstSafe = Number.isFinite(firstMs) ? firstMs : 0;
    const secondSafe = Number.isFinite(secondMs) ? secondMs : 0;

    return scope === "past" ? secondSafe - firstSafe : firstSafe - secondSafe;
  });

  return enrichSchedulesWithBookingCount(sortedSchedules, scope !== "past");
};

const createStopRows = (schedule) => {
  const routeStops = Array.isArray(schedule?.routeId?.stops)
    ? schedule.routeId.stops
    : [];
  const departureMs = schedule?.departureDate
    ? new Date(schedule.departureDate).getTime()
    : null;
  const arrivalMs = schedule?.arrivalDate
    ? new Date(schedule.arrivalDate).getTime()
    : null;

  let cumulativeMins = 0;
  return routeStops.map((stop, index) => {
    const minsFromPrev = Number(stop?.time_from_prev_mins) || 0;
    cumulativeMins += Math.max(0, minsFromPrev);
    const scheduledMs = index === routeStops.length - 1 && Number.isFinite(arrivalMs)
      ? arrivalMs
      : Number.isFinite(departureMs) ? departureMs + cumulativeMins * 60_000 : null;

    return {
      id: `stop_${index}`,
      index,
      name: getStopDisplayName(stop, index),
      displayStopName: String(stop?.displayStopName || "").trim() || null,
      stopName: stop?.stopName != null ? String(stop.stopName) : "",
      lat: Number(stop?.lat),
      lng: Number(stop?.lng),
      distance_from_prev: Number(stop?.distance_from_prev) || 0,
      time_from_prev_mins: Math.max(0, Number(stop?.time_from_prev_mins) || 0),
      price_from_prev: Number(stop?.price_from_prev) || 0,
      pickupCount: 0,
      dropCount: 0,
      boardingPassengers: [],
      dropPassengers: [],
      scheduledTime: scheduledMs ? new Date(scheduledMs).toISOString() : null,
      etaMinutes: null,
      distanceLeftKm: null,
    };
  });
};

const isSeatBoardedForJourney = (booking, seat, dateKey, direction, journeyInstanceId = null) => {
  const planType = String(booking?.planType || COMMUTE_PLAN_TYPES.ONE_WAY);
  if ([COMMUTE_PLAN_TYPES.MONTHLY, COMMUTE_PLAN_TYPES.RETURN].includes(planType)) {
    return hasBoardingLog({
      booking,
      dateKey,
      direction,
      journeyInstanceId,
      seatNumber: seat?.seatNumber,
    });
  }
  return String(seat?.status || '').toLowerCase() === 'boarded';
};

const extractPassengerRows = (booking, journeyContext = {}) => {
  const seats = Array.isArray(booking?.seatNumbers) ? booking.seatNumbers : [];

  return seats.filter((seat) => String(seat?.status || '').toLowerCase() !== 'cancelled').map((seat) => {  // eslint-disable-line no-warning-comments
    const boarded = isSeatBoardedForJourney(
      booking,
      seat,
      journeyContext.dateKey,
      journeyContext.direction,
      journeyContext.journeyInstanceId,
    );
    return {
      bookingId: toObjectIdString(booking?._id),
      entitlementVersion: booking.entitlementVersion || 1,
      reservationId: booking.rideReservationId || null,
      productLabel: booking.productLabel || (booking.planType === 'MONTHLY' ? 'Legacy Monthly' : ''),
      sourceType: booking.entitlementVersion === 2 ? 'RIDE_RESERVATION' : 'LEGACY_BOOKING',
      fundingType: booking.fundingType || null,
      scanDirection: journeyContext.direction,
      pnr: booking?.pnrNumber ?? "",
      seatNumber: seat?.seatNumber ?? "--",
      name: seat?.passengerName || `Passenger ${seat?.seatNumber ?? ""}`.trim(),
      age: seat?.passengerAge ?? null,
      gender: seat?.passengerGender ?? null,
      phone: booking?.customerId?.phone ?? "",
      bookingStatus: booking?.bookingStatus,
      boardingStatus: boarded ? "Boarded" : "Pending",
      totalAmount: booking?.totalAmount ?? null,
      transactionId: booking?.phonePeTransactionId || booking?.phonePeMerchantTransactionId || null,
      paymentMethod: booking?.paymentMethod || null,
      seatPnr: seat?.pnr ?? null,
      seatQrCodeHash: seat?.qrCodeHash ?? null,
      seatStatus: boarded ? "Boarded" : seat?.status ?? null,
      displaySeatStatus: boarded ? "Boarded" : "Booked",
    };
  });
};

const addPassengerBreakdownToStops = (stops, bookings, scheduleId = null, journeyContext = {}) => {
  const indexByStop = new Map(
    stops.map((stop, idx) => [normalizeStopName(stop.name), idx]),
  );

  bookings.forEach((booking) => {
    const direction = scheduleId
      ? getBookingDirectionForSchedule(booking, scheduleId)
      : COMMUTE_DIRECTIONS.OUTBOUND;
    const boardingStop = direction === COMMUTE_DIRECTIONS.RETURN
      ? booking?.dropStop
      : booking?.boardingStop;
    const dropStop = direction === COMMUTE_DIRECTIONS.RETURN
      ? booking?.boardingStop
      : booking?.dropStop;
    const boardingIdx = indexByStop.get(
      normalizeStopName(boardingStop?.name),
    );
    const dropIdx = indexByStop.get(normalizeStopName(dropStop?.name));

    const passengers = extractPassengerRows(booking, {
      ...journeyContext,
      direction,
    });
    if (!passengers.length) return;

    if (Number.isInteger(boardingIdx) && stops[boardingIdx]) {
      stops[boardingIdx].pickupCount += passengers.length;
      stops[boardingIdx].boardingPassengers.push(...passengers);
    }

    if (Number.isInteger(dropIdx) && stops[dropIdx]) {
      stops[dropIdx].dropCount += passengers.length;
      stops[dropIdx].dropPassengers.push(...passengers);
    }
  });
};

/** Road km remaining using admin leg distance (distance_from_prev), not raw GPS straight-line. */
const computeProportionalRoadDistanceKm = (liveStraightKm, stop, prevStop) => {
  const liveKm = Number(liveStraightKm);
  if (!Number.isFinite(liveKm) || liveKm < 0) return null;
  if (liveKm <= 0.02) return 0;

  const legRoadKm = Number(stop?.distance_from_prev) || 0;
  if (legRoadKm <= 0) return parseFloat(liveKm.toFixed(2));

  const prevLat = Number(prevStop?.lat);
  const prevLng = Number(prevStop?.lng);
  const stopLat = Number(stop?.lat);
  const stopLng = Number(stop?.lng);

  if (
    Number.isFinite(prevLat) &&
    Number.isFinite(prevLng) &&
    Number.isFinite(stopLat) &&
    Number.isFinite(stopLng)
  ) {
    const legStraightKm = calculateDistance(prevLat, prevLng, stopLat, stopLng);
    if (legStraightKm > 0.05) {
      const ratio = Math.min(1, liveKm / legStraightKm);
      return parseFloat(Math.min(legRoadKm, legRoadKm * ratio).toFixed(2));
    }
  }

  return parseFloat(Math.min(legRoadKm, liveKm).toFixed(2));
};

const computeProportionalStopEta = (liveStraightKm, stop, prevStop, speedKmph) => {
  const roadKm = computeProportionalRoadDistanceKm(liveStraightKm, stop, prevStop);
  if (roadKm == null) return 0;
  if (roadKm <= 0.02) return 0;

  const legKm = Number(stop?.distance_from_prev) || 0;
  const legMins = Number(stop?.time_from_prev_mins) || 0;

  if (legKm > 0 && legMins > 0) {
    return Math.max(0, Math.round((roadKm / legKm) * legMins));
  }

  return Math.max(0, Math.round((roadKm / speedKmph) * 60));
};

const applyStopEtas = (schedule, stops) => {
  const lat = Number(schedule?.current_location?.lat);
  const lng = Number(schedule?.current_location?.lng);

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

  const speedMps = Number(schedule?.current_speed);
  const speedKmphRaw =
    Number.isFinite(speedMps) && speedMps > 0 ? speedMps * 3.6 : SPEED_FALLBACK_KMPH;
  const speedKmph = Math.max(10, Math.min(speedKmphRaw, 90));
  const currentIndex = Number(schedule?.current_stop_index) || 0;

  stops.forEach((stop, idx) => {
    if (!Number.isFinite(stop?.lat) || !Number.isFinite(stop?.lng)) return;
    if (stop.index < currentIndex) {
      stop.etaMinutes = 0;
      stop.distanceLeftKm = 0;
      return;
    }

    const liveStraightKm = calculateDistance(lat, lng, stop.lat, stop.lng);
    const prevStop = idx > 0 ? stops[idx - 1] : null;
    const isCurrentTarget = stop.index === currentIndex;

    stop.distanceLeftKm = isCurrentTarget
      ? computeProportionalRoadDistanceKm(liveStraightKm, stop, prevStop)
      : parseFloat(liveStraightKm.toFixed(2));

    if (isCurrentTarget) {
      stop.etaMinutes = computeProportionalStopEta(
        liveStraightKm,
        stop,
        prevStop,
        speedKmph,
      );
      return;
    }

    const eta = calculateETAAndDistance(lat, lng, stop.lat, stop.lng, speedKmph);
    stop.etaMinutes = eta.etaMins;
  });
};

const ACTIVE_STATUSES = ["IN_TRANSIT", "HALTED_AT_STOP", "EMERGENCY"];
const isActiveStatus = (s) => ACTIVE_STATUSES.includes(s);

const applyStopCrossState = (schedule, stops) => {
  const crossedSet = buildCrossedStopIndexSet(schedule?.crossedStops);
  const currentStopIndex = Number(schedule?.current_stop_index);
  const isCompleted = schedule?.status === "COMPLETED";
  const isActive = isActiveStatus(schedule?.status);

  stops.forEach((stop) => {
    const crossedByProgress =
      isActive &&
      Number.isInteger(currentStopIndex) &&
      currentStopIndex >= 0 &&
      stop.index < currentStopIndex;

    stop.isCrossed = isCompleted || crossedSet.has(stop.index) || crossedByProgress;
    stop.isCurrent =
      isActive &&
      Number.isInteger(currentStopIndex) &&
      stop.index === currentStopIndex;
  });
};

const resolveCurrentStopIndex = (scheduleDoc, routeStops) => {
  const maxIndex = Math.max(routeStops.length - 1, 0);
  const rawIndex = Number(scheduleDoc?.current_stop_index);
  if (!Number.isInteger(rawIndex) || rawIndex < 0) return 0;
  if (rawIndex > maxIndex) return maxIndex;
  return rawIndex;
};

const emitStopArrived = ({ journeyId, scheduleId = null, stopIndex, stopName, source, currentStopIndex, crossedStops, status }) => {
  try {
    const io = getIO();
    const payload = {
      journeyId: String(journeyId),
      journey_id: String(journeyId),
      stop_index: stopIndex,
      stopIndex,
      stopName,
      source,
      status,
      current_stop_index: Number.isInteger(Number(currentStopIndex)) ? Number(currentStopIndex) : stopIndex,
      crossedStops: Array.isArray(crossedStops) ? crossedStops : [],
      arrivedAt: new Date().toISOString(),
    };
    const roomIds = [...new Set([journeyId, scheduleId].filter(Boolean).map(String))];
    roomIds.forEach((roomId) => {
      io.to(`journey_${roomId}`).emit("journey:stop_arrived", payload);
      io.to(`trip_${roomId}`).emit("journey:stop_arrived", payload);
    });
  } catch (error) {
    console.warn(
      `[SOCKET] stop arrived emit failed for journey ${journeyId}:`,
      error.message,
    );
  }
};

const recordStopArrival = async (schedule, routeStops, index) => {
  const crossed = buildCrossedStopIndexSet(schedule.crossedStops);
  if (crossed.has(index)) return false;
  const entry = { stop_index: index, crossed_at: new Date() };
  const nextIndex = Math.min(index + 1, routeStops.length - 1);
  const result = await Schedule.updateOne({
    _id: schedule._id,
    current_stop_index: schedule.current_stop_index,
    status: { $in: [...ACTIVE_STATUSES, "ACTIVE"] },
    "crossedStops.stop_index": { $ne: index },
  }, {
    $set: { current_stop_index: nextIndex },
    $push: { crossedStops: entry },
  });
  if (!result.modifiedCount) return false;
  schedule.current_stop_index = nextIndex;
  schedule.crossedStops = [...(schedule.crossedStops || []), entry];
  return true;
};

const maybeAdvanceStopProgressByLocation = async (schedule, lat, lng, routeStops) => {
  if (!routeStops.length) return null;
  const index = resolveCurrentStopIndex(schedule, routeStops);
  const stop = routeStops[index];
  if (stop?.lat == null || stop?.lng == null || stop.lat === "" || stop.lng === "") return null;
  const stopLat = Number(stop.lat);
  const stopLng = Number(stop.lng);
  if (!Number.isFinite(stopLat) || !Number.isFinite(stopLng) || Math.abs(stopLat) > 90 || Math.abs(stopLng) > 180) return null;
  const distance = calculateDistance(lat, lng, stopLat, stopLng);
  if (!Number.isFinite(distance) || distance > STOP_REACHED_DISTANCE_KM + Number.EPSILON) return null;
  if (!await recordStopArrival(schedule, routeStops, index)) return null;
  return { stopIndex: index, stopName: getStopDisplayName(stop, index) };
};

const buildStartGate = (
  departureDate,
  dutyStatus,
  dutyAcceptedAt,
  attemptCount,
  now = new Date(),
) => {
  const departureMs = departureDate
    ? new Date(departureDate).getTime()
    : Number.NaN;
  const remainingToStartSeconds = Number.isFinite(departureMs)
    ? Math.max(0, Math.floor((departureMs - now.getTime()) / 1000))
    : 0;
  const dutyAccepted =
    String(dutyStatus || "").toUpperCase() === "ACCEPTED";

  return {
    serverNow: now.toISOString(),
    startsAt: departureDate,
    remainingSeconds: remainingToStartSeconds,
    canStart: remainingToStartSeconds <= 0,
    dutyAcceptedAt: dutyAccepted ? dutyAcceptedAt : null,
    dutyAttempt: Number(attemptCount) || null,
  };
};

const buildJourneyPassScope = (scheduleDoc, instance = null) =>
  buildJourneyEntitlementScope({
    scheduleId: scheduleDoc._id,
    journeyInstanceId:
      scheduleDoc?.isRecurring === true && instance?._id ? instance._id : null,
    entitlementDate:
      instance?.plannedDepartureTime || scheduleDoc?.departureDate || null,
  });

const getBookingDirectionForSchedule = (booking, scheduleId) => {
  const sid = toObjectIdString(scheduleId);
  if (sid && sid === toObjectIdString(booking?.returnScheduleId)) {
    return COMMUTE_DIRECTIONS.RETURN;
  }
  if (sid && sid === toObjectIdString(booking?.scheduleId)) {
    return COMMUTE_DIRECTIONS.OUTBOUND;
  }
  return null;
};

function hasBoardingLog({ booking, dateKey, direction, seatNumber = null, journeyInstanceId = null }) {
  return (booking?.boardingLogs || []).some((log) => {
    if (log.direction !== direction) return false;
    if (booking.planType !== COMMUTE_PLAN_TYPES.RETURN && log.date !== dateKey &&
      !(journeyInstanceId && String(log.journeyInstanceId) === String(journeyInstanceId))) return false;
    const loggedSeat = String(log.seatNumber || "");
    return seatNumber ? !loggedSeat || loggedSeat === String(seatNumber) : true;
  });
}

const getMonthlyPassError = ({ booking, date = new Date(), direction }) => {
  const instant = date.getTime();
  const validFrom = booking?.validFrom ? new Date(booking.validFrom).getTime() : Number.NaN;
  const validUntil = booking?.validUntil ? new Date(booking.validUntil).getTime() : Number.NaN;
  if (!Number.isFinite(validFrom) || !Number.isFinite(validUntil) || instant < validFrom || instant > validUntil) {
    return "Monthly pass has expired or is not active yet.";
  }
  const runningDays = normalizeRunningDays(
    direction === COMMUTE_DIRECTIONS.RETURN &&
    Array.isArray(booking.returnRunningDaysSnapshot) &&
    booking.returnRunningDaysSnapshot.length
      ? booking.returnRunningDaysSnapshot
      : booking.runningDaysSnapshot,
  );
  if (!runningDays.includes(getIndiaDayLabel(date))) {
    return "Bus does not run today.";
  }
  const allowedDirection = String(booking.commuteDirection || COMMUTE_DIRECTIONS.OUTBOUND);
  if (allowedDirection !== COMMUTE_DIRECTIONS.BOTH && allowedDirection !== direction) {
    return "Monthly pass is not valid for this direction.";
  }
  return null;
};

const buildJourneyDetailPayload = async (scheduleDoc, instance = null) => {
  const now = new Date();
  const rawScheduleObject =
    typeof scheduleDoc?.toObject === "function"
      ? scheduleDoc.toObject()
      : { ...scheduleDoc };
  const projectedSchedule = instance?.status === "ONGOING"
    ? { ...rawScheduleObject, status: getEffectiveJourneyStatus(scheduleDoc, instance) }
    : mapScheduleForUpcomingResponse(scheduleDoc, now);
  const baseScheduleForDetail = {
    ...(projectedSchedule || rawScheduleObject),
    ...(instance ? {
      departureDate: instance.plannedDepartureTime,
      arrivalDate: instance.plannedArrivalTime,
    } : {}),
  };
  const instanceRoute = instance?.routeId;
  const scheduleForDetail =
    instanceRoute && typeof instanceRoute === "object" && Array.isArray(instanceRoute.stops)
      ? { ...baseScheduleForDetail, routeId: instanceRoute }
      : baseScheduleForDetail;

  const journeyDeparture = instance?.plannedDepartureTime || scheduleDoc?.departureDate || now;
  const journeyDirection = scheduleDoc?.tripDirection === TRIP_DIRECTIONS.RETURN
    ? COMMUTE_DIRECTIONS.RETURN
    : COMMUTE_DIRECTIONS.OUTBOUND;
  const journeyDateKey = getIndiaDateKey(new Date(journeyDeparture));
  const bookings = await Booking.find({
    ...buildJourneyPassScope(scheduleDoc, instance),
    bookingStatus: { $in: ["Confirmed", "Boarded"] },
    paymentStatus: "Completed",
  }).populate("customerId", "name phone");
  const eligibleBookings = selectJourneyBookings(bookings, scheduleDoc, instance);

  const stops = createStopRows(scheduleForDetail);
  addPassengerBreakdownToStops(stops, eligibleBookings, scheduleDoc._id, {
    dateKey: journeyDateKey,
    direction: journeyDirection,
    journeyInstanceId: instance?._id,
  });
  applyStopEtas(scheduleForDetail, stops);
  applyStopCrossState(scheduleForDetail, stops);

  const routeCoordinates = getRouteCoordinates(scheduleForDetail.routeId);

  const totalPassengerSeats = eligibleBookings.reduce((sum, booking) => {
    const seatCount = Array.isArray(booking?.seatNumbers)
      ? booking.seatNumbers.filter((s) => String(s?.status || '').toLowerCase() !== 'cancelled').length
      : 0;
    return sum + seatCount;
  }, 0);

  const boardedPassengerSeats = eligibleBookings.reduce((sum, booking) =>
    sum + (Array.isArray(booking?.seatNumbers) ? booking.seatNumbers : [])
      .filter((seat) => String(seat?.status || '').toLowerCase() !== 'cancelled')
      .filter((seat) => isSeatBoardedForJourney(
        booking,
        seat,
        journeyDateKey,
        journeyDirection,
        instance?._id,
      )).length,
  0);

  const manifest = eligibleBookings.map((booking) => {
    const isReturn = getBookingDirectionForSchedule(booking, scheduleDoc._id) === COMMUTE_DIRECTIONS.RETURN;
    const activeSeats = (booking.seatNumbers || []).filter(
      (seat) => String(seat?.status || '').toLowerCase() !== 'cancelled',
    );
    return {
      bookingId: booking._id,
      pnr: booking.pnrNumber,
      seats: activeSeats.map((seat) => seat.seatNumber),
      passengers: extractPassengerRows(booking, {
        dateKey: journeyDateKey,
        direction: journeyDirection,
        journeyInstanceId: instance?._id,
      }),
      boardingStop: isReturn ? booking.dropStop : booking.boardingStop,
      dropStop: isReturn ? booking.boardingStop : booking.dropStop,
      phone: booking.customerId?.phone,
      boardingStatus: activeSeats.length > 0 && activeSeats.every((seat) =>
        isSeatBoardedForJourney(
          booking,
          seat,
          journeyDateKey,
          journeyDirection,
          instance?._id,
        ))
        ? "Boarded"
        : "Pending",
      totalAmount: booking.totalAmount ?? null,
      phonePeTransactionId: booking.phonePeTransactionId || null,
      phonePeMerchantTransactionId: booking.phonePeMerchantTransactionId || null,
      paymentMethod: booking.paymentMethod || null,
    };
  });

  const dutyAcceptedAt =
    scheduleForDetail?.dutyStatus === "ACCEPTED" ? scheduleDoc?.updatedAt || now : null;

  const pairedJourney = scheduleForDetail.tripType === TRIP_TYPES.ROUND_TRIP
    ? await resolvePairedDriverJourney(scheduleDoc, instance)
    : null;

  return {
    journey: {
      _id: scheduleForDetail._id,
      status: scheduleForDetail.status,
      departureDate: scheduleForDetail.departureDate,
      arrivalDate: scheduleForDetail.arrivalDate,
      current_stop_index: scheduleForDetail.current_stop_index,
      crossedStops: scheduleForDetail.crossedStops,
      current_location: scheduleForDetail.current_location,
      current_speed: scheduleForDetail.current_speed,
      current_heading: scheduleForDetail.current_heading,
      last_location_updated_at: scheduleForDetail.last_location_updated_at,
      source: scheduleForDetail.routeId?.source,
      destination: scheduleForDetail.routeId?.destination,
      routeName: scheduleForDetail.routeId?.routeName,
      tripType: scheduleForDetail.tripType || TRIP_TYPES.ONE_WAY,
      tripDirection: scheduleForDetail.tripDirection || TRIP_DIRECTIONS.OUTBOUND,
      pairedJourney,
      routeCoordinates,
      stops,
      bookingCount: eligibleBookings.length,
      passengerCount: totalPassengerSeats,
      boardedPassengerCount: boardedPassengerSeats,
      isShuttle: Boolean(scheduleForDetail.busId?.isShuttle),
      bus: scheduleForDetail.busId,
      dutyStatus: scheduleForDetail?.dutyStatus || "PENDING",
      attemptCount: Number(scheduleForDetail?.attemptCount) || 0,
      lastAlertSentAt: scheduleForDetail?.lastAlertSentAt || null,
      dutyAlertWindow: getJourneyDutyWindow(scheduleForDetail),
      startGate: buildStartGate(
        scheduleForDetail.departureDate,
        scheduleForDetail?.dutyStatus,
        dutyAcceptedAt,
        scheduleForDetail?.attemptCount,
        now,
      ),
    },
    manifest,
  };
};

const findDriverJourneyById = async (journeyId, driverId) =>
  Schedule.findOne({ _id: journeyId, driverId })
    .populate("routeId")
    .populate("busId", "busName busNumber busType totalCapacity")
    .exec();

const mapInstanceStatusToJourneyStatus = (status) => {
  const normalized = String(status || "").toUpperCase();
  if (normalized === "ONGOING") return "IN_TRANSIT";
  if (normalized === "CANCELLED") return "CANCELLED";
  if (normalized === "COMPLETED") return "COMPLETED";
  return "SCHEDULED";
};

const mapJourneyStatusToInstanceStatus = (status) => {
  const normalized = String(status || "").toUpperCase();
  if (normalized === "IN_TRANSIT" || normalized === "HALTED_AT_STOP" || normalized === "EMERGENCY") return "ONGOING";
  if (normalized === "COMPLETED") return "COMPLETED";
  if (normalized === "CANCELLED") return "CANCELLED";
  return "SCHEDULED";
};

const getEffectiveJourneyStatus = (schedule, instance) => {
  if (!instance) return schedule?.status;
  const instanceStatus = mapInstanceStatusToJourneyStatus(instance.status);
  if (instanceStatus !== "IN_TRANSIT") return instanceStatus;
  const scheduleStatus = String(schedule?.status || "").toUpperCase();
  if (scheduleStatus === "HALTED_AT_STOP" || scheduleStatus === "EMERGENCY") {
    return scheduleStatus;
  }
  return instanceStatus;
};

const BUS_DETAIL_FIELDS = "busName busNumber busType totalCapacity seatLayout layoutBlueprint isShuttle";

const resolveDriverJourneyContext = async (journeyId, driverId, resolveDatedDuty = false) => {
  const instance = await JourneyInstance.findOne({ _id: journeyId, driverId })
    .populate("routeId")
    .populate("busId", BUS_DETAIL_FIELDS)
    .populate("scheduleId");

  if (instance) {
    // Instance validated the driver — look up master schedule without driverId filter
    // (admin may assign a different driver per-instance while the master schedule retains
    // the original driverId, which would cause a false 404 if we filtered by driverId here).
    const scheduleRef = instance.scheduleId?._id || instance.scheduleId;
    if (!scheduleRef) {
      console.warn(`[resolveCtx] Instance ${journeyId} found but scheduleId is null/missing`);
      return null;
    }
    const schedule = await Schedule.findById(scheduleRef)
      .populate("routeId")
      .populate("busId", BUS_DETAIL_FIELDS);
    if (!schedule) {
      console.warn(`[resolveCtx] Instance ${journeyId} found but master schedule ${scheduleRef} not found`);
      return null;
    }
    return { mode: "instance", instance, schedule };
  }

  if (await JourneyInstance.findById(journeyId).select("_id")) return null;

  // No instance — try direct schedule lookup (old one-off schedule mode)
  const schedule = await Schedule.findOne({ _id: journeyId, driverId })
    .populate("routeId")
    .populate("busId", BUS_DETAIL_FIELDS);
  if (!schedule) {
    // If client sent master schedule id, try resolving to today's instance for this driver.
    const lookback = new Date(Date.now() - 90 * 60_000);
    const lookahead = new Date(Date.now() + 48 * 60 * 60_000);
    const bridged = await JourneyInstance.findOne({
      scheduleId: journeyId,
      driverId,
      status: "SCHEDULED",
      plannedDepartureTime: { $gte: lookback, $lte: lookahead },
    })
      .populate("routeId")
      .populate("busId", BUS_DETAIL_FIELDS)
      .populate("scheduleId");
    if (bridged) {
      const scheduleRef = bridged.scheduleId?._id || bridged.scheduleId;
      const master = await Schedule.findById(scheduleRef)
        .populate("routeId")
        .populate("busId", BUS_DETAIL_FIELDS);
      if (master) return { mode: "instance", instance: bridged, schedule: master };
    }

    // Check if the ID exists at all (wrong driverId vs. truly missing)
    const anySchedule = await Schedule.findById(journeyId).select("_id driverId").lean();
    console.warn(
      `[resolveCtx] 404 for journeyId=${journeyId} driverId=${driverId}`,
      `| scheduleExists=${!!anySchedule} scheduleDriver=${anySchedule?.driverId}`,
    );
    return null;
  }
  if (resolveDatedDuty) {
    const dated = await JourneyInstance.findOne({
      scheduleId: schedule._id,
      driverId,
      status: { $in: ["SCHEDULED", "ONGOING", "IN_TRANSIT", "HALTED_AT_STOP"] },
      plannedDepartureTime: {
        $gte: new Date(Date.now() - ACCEPTED_START_GRACE_MS),
        $lte: new Date(Date.now() + 48 * 60 * 60_000),
      },
    }).sort({ plannedDepartureTime: 1 }).populate("routeId").populate("busId", BUS_DETAIL_FIELDS);
    if (dated) return { mode: "instance", instance: dated, schedule };
  }
  if (schedule.isRecurring === true) return null;
  return { mode: "schedule", instance: null, schedule };
};

const emitLiveLocation = (journeyIds, payload) => {
  try {
    const io = getIO();
    const ids = [...new Set((Array.isArray(journeyIds) ? journeyIds : [journeyIds])
      .filter(Boolean)
      .map(String))];
    ids.forEach((journeyId) => {
      io.to(`trip_${journeyId}`).emit("bus_location_moved", payload);
      io.to(`journey_${journeyId}`).emit("bus_location_moved", payload);
      io.to(`journey_${journeyId}`).emit("bus_location_updated", payload);
    });
  } catch (error) {
    console.warn(
      `[SOCKET] live location emit failed for journey ${String(journeyIds)}:`,
      error.message,
    );
  }
};

const emitScheduleDutyStatusUpdated = ({
  scheduleId,
  journeyInstanceId = null,
  journeyStatus = null,
  driverId,
  dutyStatus,
  attemptCount,
  lastAlertSentAt,
  source,
}) => {
  const payload = {
    scheduleId: String(scheduleId),
    ...(journeyInstanceId ? { journeyInstanceId: String(journeyInstanceId) } : {}),
    ...(journeyStatus != null && String(journeyStatus).trim()
      ? { journeyStatus: String(journeyStatus).trim().toUpperCase() }
      : {}),
    driverId: driverId ? String(driverId) : null,
    dutyStatus: String(dutyStatus || "PENDING"),
    attemptCount: Number(attemptCount) || 0,
    lastAlertSentAt: lastAlertSentAt
      ? new Date(lastAlertSentAt).toISOString()
      : null,
    source: source || "api",
    updatedAt: new Date().toISOString(),
  };

  try {
    const io = getIO();
    io.to("admin_room").emit("schedule:duty_status_updated", payload);
    io.emit("schedule:duty_status_updated", payload);
  } catch (statusEmitErr) {
    console.warn(
      "[SOCKET] schedule:duty_status_updated emit failed:",
      statusEmitErr.message,
    );
  }
};

const cancelExpiredAcceptedJourneysForDriver = async (driverId, now = new Date()) => {
  if (!driverId) return [];
  const cutoff = new Date(now.getTime() - ACCEPTED_START_GRACE_MS);
  const candidates = await JourneyInstance.find({
    driverId,
    status: "SCHEDULED",
    dutyStatus: "ACCEPTED",
    plannedDepartureTime: { $lt: cutoff },
  }).select("_id scheduleId driverId dutyStatus attemptCount lastAlertSentAt")
    .populate("scheduleId", "isEnabled");
  const expired = candidates.filter((instance) => isScheduleEnabled(instance.scheduleId)).map((instance) => ({
    ...(typeof instance.toObject === "function" ? instance.toObject() : instance),
    scheduleId: instance.scheduleId?._id || instance.scheduleId,
  }));

  if (!expired.length) return [];

  await JourneyInstance.updateMany(
    { _id: { $in: expired.map((item) => item._id) } },
    { $set: { status: "CANCELLED", dutyStatus: "CANCELLED_BY_SYSTEM" } },
  );

  expired.forEach((instance) => {
    emitScheduleDutyStatusUpdated({
      scheduleId: instance.scheduleId,
      journeyInstanceId: instance._id,
      journeyStatus: "CANCELLED",
      driverId,
      dutyStatus: "CANCELLED_BY_SYSTEM",
      attemptCount: instance.attemptCount,
      lastAlertSentAt: instance.lastAlertSentAt,
      source: "api/driver/expired-start-grace",
    });
    try {
      const io = getIO();
      io.to(`driver_${driverId}`).emit("journey:auto_cancelled", {
        scheduleId: String(instance._id),
        journeyInstanceId: String(instance._id),
        masterScheduleId: String(instance.scheduleId),
        journeyStatus: "CANCELLED",
        dutyStatus: "CANCELLED_BY_SYSTEM",
        reason: "Driver did not start within 8 hours after departure.",
        updatedAt: new Date().toISOString(),
      });
    } catch (_err) {
      /* best-effort */
    }
  });

  return expired;
};

const toPublicAssetUrl = (req, assetPath) => {
  const raw = String(assetPath || "").trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;

  const normalized = raw.replace(/\\/g, "/");
  const withLeadingSlash = normalized.startsWith("/")
    ? normalized
    : `/${normalized}`;

  return withLeadingSlash;
};

const deleteDriverProfilePhotoFile = async (storedPath) => {
  const raw = String(storedPath || "").trim();
  if (!raw || !raw.includes("/uploads/driver-profiles/")) return;
  const relativePath = raw.replace(/^[/\\]+/, "");
  const absolutePath = path.resolve(__dirname, "..", relativePath);
  const uploadRoot = path.resolve(__dirname, "..", "uploads", "driver-profiles");
  if (absolutePath === uploadRoot || !absolutePath.startsWith(`${uploadRoot}${path.sep}`)) return;
  try {
    await fs.promises.unlink(absolutePath);
  } catch {
    // best-effort cleanup only
  }
};

const buildDriverProfileData = async (driverDoc, req) => ({
  _id: driverDoc._id,
  name: driverDoc.name,
  phone: driverDoc.phone,
  email: driverDoc.email,
  role: driverDoc.role,
  isOnline: driverDoc.isOnline === true,
  isActive: driverDoc.isActive === true,
  totalEarnings: (await loadDriverEarningTotals([driverDoc._id])).get(String(driverDoc._id)) || 0,
  profilePhoto: toPublicAssetUrl(req, driverDoc.profilePhoto),
  driverDetails: {
    licenseNumber: driverDoc.driverDetails?.licenseNumber || "",
    licenseExpiryDate: driverDoc.driverDetails?.licenseExpiryDate || null,
    emergencyContactName: driverDoc.driverDetails?.emergencyContactName || "",
    emergencyContactPhone: driverDoc.driverDetails?.emergencyContactPhone || "",
    addressLine1: driverDoc.driverDetails?.addressLine1 || "",
    addressLine2: driverDoc.driverDetails?.addressLine2 || "",
    city: driverDoc.driverDetails?.city || "",
    state: driverDoc.driverDetails?.state || "",
    pincode: driverDoc.driverDetails?.pincode || "",
    bloodGroup: driverDoc.driverDetails?.bloodGroup || "",
    dateOfBirth: driverDoc.driverDetails?.dateOfBirth || null,
    yearsOfExperience: Number(driverDoc.driverDetails?.yearsOfExperience) || 0,
    isAvailable: driverDoc.driverDetails?.isAvailable === true,
    currentLocation: driverDoc.driverDetails?.currentLocation || null,
  },
  createdAt: driverDoc.createdAt,
  updatedAt: driverDoc.updatedAt,
});

/**
 * GET /api/driver/profile
 * Returns logged-in driver profile data.
 */
const getDriverProfile = async (req, res) => {
  try {
    const driver = await Driver.findById(req.user._id).select(DRIVER_CONTACT_SELECT);

    if (!driver) {
      return res.status(404).json({
        success: false,
        message: "Driver not found.",
      });
    }

    res.status(200).json({
      success: true,
      data: await buildDriverProfileData(driver, req),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch driver profile.",
      error: error.message,
    });
  }
};

/**
 * PUT /api/driver/profile
 * Updates editable driver profile fields.
 */
const updateDriverProfile = async (req, res) => {
  try {
    const driver = await Driver.findById(req.user._id);
    if (!driver) {
      return res.status(404).json({
        success: false,
        message: "Driver not found.",
      });
    }

    const nextName = req.body?.name;
    const nextPhone = req.body?.phone;
    const nextEmail = req.body?.email;

    if (typeof nextName !== "undefined") {
      const normalized = String(nextName).trim();
      if (!normalized) {
        return res.status(400).json({
          success: false,
          message: "Name cannot be empty.",
        });
      }
      driver.name = normalized;
    }

    if (typeof nextPhone !== "undefined") {
      const normalizedPhone = normalizeIndianMobile(nextPhone);
      if (!normalizedPhone) {
        return res.status(400).json({ success: false, message: "Phone number must be a valid 10-digit mobile number." });
      }
      if (normalizedPhone !== String(driver.phone || "")) {
        return res.status(400).json({ success: false, message: "Please verify the new phone number with OTP before saving." });
      }
    }

    if (typeof nextEmail !== "undefined") {
      const normalizedEmail = String(nextEmail).trim().toLowerCase();
      if (normalizedEmail !== String(driver.email || "").trim().toLowerCase()) {
        return res.status(400).json({ success: false, message: "Please verify the new email with OTP before saving." });
      }
    }

    const details = req.body?.driverDetails;
    const safeDetails = details && typeof details === "object" ? details : {};

    const parseOptionalDate = (value) => {
      if (value == null || String(value).trim() === "") return null;
      const parsed = new Date(value);
      return Number.isNaN(parsed.getTime()) ? "invalid" : parsed;
    };

    const existingDetails =
      driver.driverDetails && typeof driver.driverDetails.toObject === "function"
        ? driver.driverDetails.toObject()
        : driver.driverDetails && typeof driver.driverDetails === "object"
          ? { ...driver.driverDetails }
          : {};

    const nextDriverDetails = {
      ...existingDetails,
    };

    if (
      typeof nextDriverDetails.currentLocation !== "undefined" &&
      (!nextDriverDetails.currentLocation ||
        typeof nextDriverDetails.currentLocation !== "object" ||
        Array.isArray(nextDriverDetails.currentLocation))
    ) {
      delete nextDriverDetails.currentLocation;
    }

    const stringDetailFields = [
      "licenseNumber",
      "emergencyContactName",
      "emergencyContactPhone",
      "addressLine1",
      "addressLine2",
      "city",
      "state",
      "pincode",
      "bloodGroup",
    ];

    stringDetailFields.forEach((field) => {
      if (typeof safeDetails[field] !== "undefined") {
        nextDriverDetails[field] = String(safeDetails[field] || "").trim();
      }
    });

    if (typeof safeDetails.yearsOfExperience !== "undefined") {
      const years = Number(safeDetails.yearsOfExperience);
      nextDriverDetails.yearsOfExperience = Number.isFinite(years) && years >= 0 ? years : 0;
    }

    if (typeof safeDetails.licenseExpiryDate !== "undefined") {
      const parsed = parseOptionalDate(safeDetails.licenseExpiryDate);
      if (parsed === "invalid") {
        return res.status(400).json({
          success: false,
          message: "License expiry date is invalid.",
        });
      }
      nextDriverDetails.licenseExpiryDate = parsed;
    }

    if (typeof safeDetails.dateOfBirth !== "undefined") {
      const parsed = parseOptionalDate(safeDetails.dateOfBirth);
      if (parsed === "invalid") {
        return res.status(400).json({
          success: false,
          message: "Date of birth is invalid.",
        });
      }
      nextDriverDetails.dateOfBirth = parsed;
    }

    if (typeof safeDetails.currentLocation !== "undefined") {
      if (
        safeDetails.currentLocation &&
        typeof safeDetails.currentLocation === "object" &&
        !Array.isArray(safeDetails.currentLocation)
      ) {
        const lat = Number(safeDetails.currentLocation.lat);
        const lng = Number(safeDetails.currentLocation.lng);

        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          nextDriverDetails.currentLocation = { lat, lng };
        } else {
          delete nextDriverDetails.currentLocation;
        }
      } else {
        delete nextDriverDetails.currentLocation;
      }
    }

    driver.driverDetails = nextDriverDetails;

    if (
      nextDriverDetails.currentLocation &&
      Number.isFinite(Number(nextDriverDetails.currentLocation.lat)) &&
      Number.isFinite(Number(nextDriverDetails.currentLocation.lng))
    ) {
      driver.location = {
        lat: Number(nextDriverDetails.currentLocation.lat),
        lng: Number(nextDriverDetails.currentLocation.lng),
      };
    }

    await driver.save();

    res.status(200).json({
      success: true,
      message: "Driver profile updated successfully.",
      data: await buildDriverProfileData(driver, req),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update driver profile.",
      error: error.message,
    });
  }
};

const sendDriverContactOtp = async (req, res) => {
  try {
    const type = normalizeContactType(req.body?.type);
    const value = getNormalizedContactValue(type, req.body?.value);

    if (!type) {
      return res.status(400).json({ success: false, message: "Contact type must be email or phone." });
    }

    if (!value) {
      return res.status(400).json({
        success: false,
        message: type === "phone" ? "Enter a valid 10-digit Indian mobile number." : "Enter a valid email address.",
      });
    }

    const driver = await Driver.findById(req.user._id).select(
      `${DRIVER_CONTACT_SELECT} +contactUpdateType +contactUpdateValue +contactUpdateOTP +contactUpdateOTPExpires`,
    );
    if (!driver) {
      return res.status(404).json({ success: false, message: "Driver not found." });
    }

    if (String(driver[type] || "").trim().toLowerCase() === value) {
      return res.status(400).json({
        success: false,
        message: `${type === "phone" ? "Mobile number" : "Email"} is already verified.`,
      });
    }

    const duplicateQuery = type === "phone" ? { phone: value } : { email: value };
    const existing = await Driver.findOne({ ...duplicateQuery, _id: { $ne: driver._id } }).select("_id");
    if (existing) {
      return res.status(409).json({
        success: false,
        message: type === "phone"
          ? "This mobile number is already used by another driver."
          : "This email is already used by another driver.",
      });
    }

    const otp = type === "email" ? generateEmailOTPCode() : null;
    driver.contactUpdateType = type;
    driver.contactUpdateValue = value;
    driver.contactUpdateOTP = otp || undefined;
    driver.contactUpdateOTPExpires = otp
      ? new Date(Date.now() + CONTACT_OTP_TTL_MS)
      : undefined;
    await driver.save();

    let sendResult = { success: true };
    try {
      sendResult = await sendContactOtpMessage({ type, value, otp });
    } catch (sendError) {
      sendResult = { success: false, error: sendError };
    }

    if (!sendResult.success) {
      clearDriverContactOtp(driver);
      await driver.save();
      return res.status(500).json({
        success: false,
        message: "OTP could not be sent. Please try again.",
        deliveryCode: getContactDeliveryCode(type),
      });
    }

    return res.status(200).json({
      success: true,
      message: `OTP sent to your ${type === "phone" ? "mobile number" : "email"}.`,
      data: {},
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to send verification OTP. Please try again." });
  }
};

const verifyDriverContactOtp = async (req, res) => {
  try {
    const type = normalizeContactType(req.body?.type);
    const value = getNormalizedContactValue(type, req.body?.value);
    const otp = String(req.body?.otp || "").trim();

    if (!type || !value || !otp) {
      return res.status(400).json({ success: false, message: "Contact type, value, and OTP are required." });
    }

    const driver = await Driver.findById(req.user._id).select(
      `${DRIVER_CONTACT_SELECT} +contactUpdateType +contactUpdateValue +contactUpdateOTP +contactUpdateOTPExpires`,
    );
    if (!driver) {
      return res.status(404).json({ success: false, message: "Driver not found." });
    }

    if (
      driver.contactUpdateType !== type ||
      driver.contactUpdateValue !== value
    ) {
      return res.status(400).json({ success: false, message: "No matching OTP request found. Please request a new OTP." });
    }

    if (type === "phone") {
      const isApproved = await verifySMSOTP(value, otp);
      if (!isApproved) {
        return res.status(400).json({ success: false, message: "Invalid or expired OTP." });
      }
    } else {
      if (!driver.contactUpdateOTP || !driver.contactUpdateOTPExpires) {
        return res.status(400).json({ success: false, message: "No matching OTP request found. Please request a new OTP." });
      }
      if (driver.contactUpdateOTPExpires.getTime() < Date.now()) {
        clearDriverContactOtp(driver);
        await driver.save();
        return res.status(400).json({ success: false, message: "OTP has expired. Please request a new one." });
      }
      if (String(driver.contactUpdateOTP) !== otp) {
        return res.status(400).json({ success: false, message: "Invalid OTP." });
      }
    }

    const duplicateQuery = type === "phone" ? { phone: value } : { email: value };
    const existing = await Driver.findOne({ ...duplicateQuery, _id: { $ne: driver._id } }).select("_id");
    if (existing) {
      return res.status(409).json({
        success: false,
        message: type === "phone"
          ? "This mobile number is already used by another driver."
          : "This email is already used by another driver.",
      });
    }

    driver[type] = value;
    clearDriverContactOtp(driver);
    await driver.save();

    return res.status(200).json({
      success: true,
      message: `${type === "phone" ? "Mobile number" : "Email"} verified and updated.`,
      data: await buildDriverProfileData(driver, req),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to verify OTP. Please try again." });
  }
};

/**
 * PUT /api/driver/change-password
 * Allows logged-in driver to change account password.
 */
const changeDriverPassword = async (req, res) => {
  try {
    const { oldPassword, newPassword, confirmPassword } = req.body || {};

    if (!oldPassword || !newPassword || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Old password, new password and confirm password are required.",
      });
    }

    if (String(newPassword).length < 6) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 6 characters.",
      });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "New password and confirm password do not match.",
      });
    }

    const driver = await Driver.findById(req.user._id).select("+password +sessionVersion");
    if (!driver) {
      return res.status(404).json({
        success: false,
        message: "Driver not found.",
      });
    }

    if (!driver.password) {
      return res.status(400).json({
        success: false,
        message: "Password is not set for this account. Please use forgot password to set a new one.",
      });
    }

    const isCurrentPasswordValid = await bcrypt.compare(oldPassword, driver.password);
    if (!isCurrentPasswordValid) {
      return res.status(400).json({
        success: false,
        message: "Current password is incorrect.",
      });
    }

    const salt = await bcrypt.genSalt(10);
    driver.password = await bcrypt.hash(newPassword, salt);
    driver.sessionVersion = (Number(driver.sessionVersion) || 0) + 1;
    await driver.save();

    res.status(200).json({
      success: true,
      message: "Password changed successfully.",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to change password.",
      error: error.message,
    });
  }
};

/**
 * PUT /api/driver/profile-photo
 * Uploads/updates driver profile photo.
 */
const uploadDriverProfilePhoto = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Profile photo file is required.",
      });
    }

    const driver = await Driver.findById(req.user._id);
    if (!driver) {
      return res.status(404).json({
        success: false,
        message: "Driver not found.",
      });
    }

    if (driver.profilePhoto) {
      const oldStoredPath = String(driver.profilePhoto || "");
      if (oldStoredPath.includes("/uploads/driver-profiles/")) {
        const oldRelativePath = oldStoredPath.replace(/^[/\\]+/, "");
        const oldAbsolutePath = path.join(__dirname, "..", oldRelativePath);
        fs.unlink(oldAbsolutePath, () => {
          // best-effort cleanup only
        });
      }
    }

    driver.profilePhoto = `/uploads/driver-profiles/${req.file.filename}`;
    await driver.save();

    res.status(200).json({
      success: true,
      message: "Profile photo updated successfully.",
      data: await buildDriverProfileData(driver, req),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to upload profile photo.",
      error: error.message,
    });
  }
};

/**
 * DELETE /api/driver/profile
 * Deletes logged-in driver account and personal profile data.
 */
const deleteDriverProfile = async (req, res) => {
  try {
    const driverId = req.user._id;
    const driver = await Driver.findById(driverId).select("profilePhoto +sessionVersion");

    if (!driver) {
      return res.status(404).json({
        success: false,
        message: "Driver not found.",
      });
    }

    await Promise.all([
      DriverNotification.deleteMany({ driverId }),
      Message.deleteMany({ senderId: driverId, senderType: "driver" }),
      ChatBlock.deleteMany({
        $or: [
          { blockerId: driverId, blockerType: "driver" },
          { blockedId: driverId, blockedType: "driver" },
        ],
      }),
      ChatReport.deleteMany({
        $or: [
          { reporterId: driverId, reporterType: "driver" },
          { reportedId: driverId, reportedType: "driver" },
        ],
      }),
    ]);

    await deleteDriverProfilePhotoFile(driver.profilePhoto);
    await Driver.deleteOne({ _id: driverId });

    return res.status(200).json({
      success: true,
      message: "Driver account and personal data deleted successfully.",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to delete account.",
      error: error.message,
    });
  }
};

const registerDriverFcmToken = async (req, res) => {
  try {
    const fcmToken = String(req.body?.fcmToken || "").trim();
    const expoPushToken = String(req.body?.expoPushToken || "").trim();
    if (!fcmToken && !expoPushToken) {
      return res.status(400).json({
        success: false,
        message: "fcmToken or expoPushToken is required.",
      });
    }

    await Driver.findByIdAndUpdate(req.user._id, {
      ...(fcmToken ? { fcmToken } : {}),
      ...(expoPushToken ? { expoPushToken } : {}),
    });
    return res.status(200).json({
      success: true,
      message: "Driver push token registered.",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to register driver push token.",
      error: error.message,
    });
  }
};

/**
 * GET /api/driver/manifest/:scheduleId
 * Fetch all confirmed passengers for a specific trip.
 */
const getManifest = async (req, res) => {
  try {
    const { scheduleId } = req.params;
    const driverId = req.user._id;

    const context = await resolveDriverJourneyContext(scheduleId, driverId);
    if (!context) {
      return res.status(404).json({
        success: false,
        message: "Journey not found for this driver.",
      });
    }
    if (context.schedule.isRecurring === true && !context.instance) {
      return res.status(400).json({
        success: false,
        message: "Select the exact dated journey before downloading its manifest.",
      });
    }
    if (
      [context.schedule.status, getEffectiveJourneyStatus(context.schedule, context.instance)]
        .some((status) => String(status || '').toUpperCase() === 'CANCELLED')
    ) {
      return res.status(409).json({
        success: false,
        message: "This journey has been cancelled. Its manifest is unavailable.",
      });
    }
    const scheduleObjectId = context.schedule._id;
    const manifestDate = context.instance?.plannedDepartureTime || new Date();
    const manifestDateKey = getIndiaDateKey(manifestDate);
    const manifestDirection = (booking) =>
      booking.entitlementVersion === 2 ? context.schedule.tripDirection || 'OUTBOUND'
        : getBookingDirectionForSchedule(booking, scheduleObjectId);

    const bookings = await Booking.find({
      ...buildJourneyPassScope(context.schedule, context.instance),
      bookingStatus: { $in: ["Confirmed", "Boarded"] },
      paymentStatus: "Completed",
    }).populate("customerId", "name phone");

    const manifest = selectJourneyBookings(bookings, context.schedule, context.instance).map((b) => {
      const activeSeats = (b.seatNumbers || []).filter(
        (s) => String(s?.status || '').toLowerCase() !== 'cancelled',
      );
      const direction = manifestDirection(b);
      const planType = String(b.planType || COMMUTE_PLAN_TYPES.ONE_WAY);
      return {
        bookingId: b._id,
        entitlementVersion: b.entitlementVersion || 1,
        rideReservationId: b.rideReservationId || null,
        reservationId: b.rideReservationId || null,
        sourceType: b.entitlementVersion === 2 ? 'RIDE_RESERVATION' : 'LEGACY_BOOKING',
        productLabel: b.productLabel || (b.planType === 'MONTHLY' ? 'Legacy Monthly' : ''),
        fundingType: b.fundingType || null,
        reservationState: b.reservationState || null,
        paymentStatus: b.paymentStatus,
        manifestVersion: 2,
        manifestExpiresAt: new Date(Date.now() + 15 * 60000),
        journeyInstanceId: context.instance?._id || null,
        scheduleId: scheduleObjectId,
        serviceDateKey: manifestDateKey,
        plannedDepartureTime: context.instance?.plannedDepartureTime || context.schedule.departureDate,
        plannedArrivalTime: context.instance?.plannedArrivalTime || context.schedule.arrivalDate,
        journeyStatus: context.instance?.status || context.schedule.status,
        actualArrivalTime: context.instance?.actualArrivalTime || context.schedule.actualEndTime || null,
        cancelledDirections: b.cancelledDirections || [],
        pnr: b.pnrNumber,
        planType,
        commuteDirection: b.commuteDirection,
        validFrom: b.validFrom,
        validUntil: b.validUntil,
        runningDaysSnapshot: b.runningDaysSnapshot || [],
        returnRunningDaysSnapshot: b.returnRunningDaysSnapshot || [],
        scanDirection: direction,
        boardingLogs: b.boardingLogs || [],
        seats: activeSeats.map((s) => s.seatNumber),
        passengers: activeSeats.map((s) => ({
          seatNumber: s.seatNumber,
          name: s.passengerName || `Passenger ${s.seatNumber}`,
          age: s.passengerAge,
          gender: s.passengerGender,
          phone: b.customerId?.phone,
          pnr: b.pnrNumber,
          seatPnr: s.pnr ?? null,
          seatQrCodeHash: s.qrCodeHash ?? null,
          seatStatus: s.status,
          bookingStatus: b.bookingStatus,
          boardingStatus: b.boardingStatus,
          totalAmount: b.totalAmount ?? null,
          transactionId: b.phonePeTransactionId || b.phonePeMerchantTransactionId || null,
          paymentMethod: b.paymentMethod || null,
          scannedToday: planType !== COMMUTE_PLAN_TYPES.ONE_WAY && hasBoardingLog({
            booking: b,
            dateKey: manifestDateKey,
            direction,
            journeyInstanceId: context.instance?._id,
            seatNumber: s.seatNumber,
          }),
          displaySeatStatus: s.status === "Confirmed" ? "Booked" : s.status,
        })),
        phone: b.customerId?.phone,
        boardingStatus: b.boardingStatus,
        boardingStop:
          direction === COMMUTE_DIRECTIONS.RETURN ? b.dropStop : b.boardingStop,
        dropStop:
          direction === COMMUTE_DIRECTIONS.RETURN ? b.boardingStop : b.dropStop,
      };
    }).filter((entry) => entry.passengers.length > 0);

    res.status(200).json({
      success: true,
      data: manifest,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch manifest.",
      error: error.message,
    });
  }
};

/**
 * POST /api/driver/scan-qr
 * Validates QR hash and updates boarding status.
 */
const scanQRCode = async (req, res) => {
  try {
    const payloadFromQr = parseTicketPayload(req.body?.qrData);
    const journeyRefId =
      req.body?.scheduleId ??
      req.body?.journeyInstanceId ??
      req.body?.tripId ??
      req.body?.journeyId ??
      payloadFromQr?.scheduleId;

    const qrCodeHash = req.body?.qrCodeHash ?? payloadFromQr?.qrCodeHash;
  const pnrNumberRaw = req.body?.pnrNumber ?? payloadFromQr?.pnrNumber;
  const pnrNumber = pnrNumberRaw ? String(pnrNumberRaw).trim().toUpperCase() : "";

    if (!journeyRefId) {
      return res.status(400).json({
        success: false,
        message: "Journey ID is required to validate ticket.",
      });
    }

    if (!qrCodeHash && !pnrNumber) {
      return res.status(400).json({
        success: false,
        message: "QR payload is invalid. Scan a valid QuickShuttle ticket.",
      });
    }

    const context = await resolveDriverJourneyContext(journeyRefId, req.user._id);
    if (!context) {
      return res.status(404).json({
        success: false,
        message: "Journey not found for this driver.",
      });
    }
    const schedule = context.schedule;
    const instance = context.instance;
    const scheduleId = schedule._id;
    if (schedule.isRecurring === true && !instance) {
      return res.status(400).json({
        success: false,
        message: 'Select the exact dated journey before scanning this ticket.',
      });
    }
    if (
      [schedule.status, getEffectiveJourneyStatus(schedule, instance)]
        .some((status) => String(status || '').toUpperCase() === 'CANCELLED')
    ) {
      return res.status(409).json({
        success: false,
        message: 'This journey has been cancelled. Tickets cannot be scanned.',
      });
    }

    const cleanHash = qrCodeHash ? String(qrCodeHash).trim() : null;
    const ticketIdentity = cleanHash
      ? {
          $or: [
            { qrCodeHash: cleanHash },
            { "seatNumbers.qrCodeHash": cleanHash },
          ],
        }
      : {
          $or: [
            { pnrNumber },
            { "seatNumbers.pnr": pnrNumber },
          ],
        };
    const bookingQuery = {
      $and: [buildJourneyPassScope(schedule, instance), ticketIdentity],
      bookingStatus: { $in: ["Confirmed", "Boarded"] },
      paymentStatus: "Completed",
    };

    // Find the booking with this ticket identity for this journey
    let booking = await Booking.findOne(bookingQuery);

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Invalid Ticket for this trip.",
      });
    }

    if (payloadFromQr?.scheduleId) {
      const qrSid = String(payloadFromQr.scheduleId);
      const validReferences = [
        schedule._id,
        instance?._id,
        journeyRefId,
        booking.scheduleId,
        booking.returnScheduleId,
      ].filter(Boolean).map(String);
      if (!validReferences.includes(qrSid)) {
        return res.status(400).json({
          success: false,
          message: "Ticket trip does not match this journey.",
        });
      }
    }

    // Determine if this is a per-seat scan
    const scannedSeat = cleanHash
      ? booking.seatNumbers.find((s) => s.qrCodeHash === cleanHash)
      : pnrNumber
        ? booking.seatNumbers.find((s) => s.pnr === pnrNumber)
        : null;
    if (scannedSeat?.status === "Cancelled") {
      return res.status(400).json({ success: false, message: "This seat ticket has been cancelled." });
    }

    const isPerSeatScan = Boolean(scannedSeat);
    const planType = String(booking.planType || COMMUTE_PLAN_TYPES.ONE_WAY);
    const scanDirection = getBookingDirectionForSchedule(booking, scheduleId);
    const offlineScannedAt = req.body?.offlineScannedAt
      ? new Date(req.body.offlineScannedAt)
      : null;
    const offlineContextMatches =
      offlineScannedAt &&
      !Number.isNaN(offlineScannedAt.getTime()) &&
      offlineScannedAt.getTime() <= Date.now() + 5 * 60 * 1000 &&
      String(req.body?.manifestBookingId || "") === String(booking._id) &&
      (!isPerSeatScan ||
        String(req.body?.manifestSeatNumber || "") === String(scannedSeat.seatNumber));
    const scanTime = offlineContextMatches ? offlineScannedAt : new Date();
    const journeyDeparture = instance?.plannedDepartureTime || schedule.departureDate;
    const scanError = getJourneyScanError({ instance, schedule, scanTime, offline: Boolean(offlineContextMatches) });
    if (scanError) return res.status(409).json({ success: false, message: scanError });
    if (booking.entitlementVersion === 2 && booking.rideReservationId) {
      const result = await require('../ridePlans/services/boarding').boardReservation({
        reservationId: booking.rideReservationId, journeyInstanceId: instance?._id,
        driverId: req.user._id, operationKey: req.body.operationKey || req.body.idempotencyKey,
        scannedAt: scanTime, offline: Boolean(offlineContextMatches),
      });
      return res.status(200).json({ success: true, message: result.alreadyBoarded ? 'Ticket already validated.' : 'Boarding confirmed.',
        data: { ...result, passengerCount: 1, bookingId: String(booking._id),
          seats: booking.seatNumbers.filter((seat) => seat.status !== 'Cancelled').map((seat) => seat.seatNumber),
          pnrNumber: booking.pnrNumber, journeyId: String(instance._id), entitlementVersion: 2 } });
    }
    if (!canUseBookingJourney(booking, scheduleId, journeyDeparture)) {
      return res.status(400).json({ success: false, message: "Ticket is not active for this journey direction and date." });
    }

    if (!scanDirection) {
      return res.status(400).json({
        success: false,
        message: "Ticket is not valid for this bus direction.",
      });
    }

    if (planType === COMMUTE_PLAN_TYPES.MONTHLY) {
      const passError = getMonthlyPassError({
        booking,
        date: new Date(journeyDeparture),
        direction: scanDirection,
      });
      if (passError) {
        return res.status(400).json({ success: false, message: passError });
      }
    }

    if ([COMMUTE_PLAN_TYPES.MONTHLY, COMMUTE_PLAN_TYPES.RETURN].includes(planType)) {
      const scanDateKey = getIndiaDateKey(journeyDeparture);
      const seatNumber = isPerSeatScan ? scannedSeat.seatNumber : null;
      if (hasBoardingLog({ booking, dateKey: scanDateKey, direction: scanDirection, seatNumber,
        journeyInstanceId: instance?._id })) {
        return res.status(400).json({
          success: false,
          message: `Ticket already scanned today for the ${scanDirection.toLowerCase()} trip.`,
          data: { alreadyScannedToday: true, planType, direction: scanDirection },
        });
      }

      const scannedAt = scanTime;
      const boardingLog = {
        date: scanDateKey,
        journeyInstanceId: instance?._id || null,
        scheduleId,
        direction: scanDirection,
        seatNumber,
        ticketPnr: isPerSeatScan ? scannedSeat.pnr : booking.pnrNumber,
        scannedAt,
        scannedByDriverId: req.user._id,
      };
      const claimed = await claimReusableBoarding({ booking, direction: scanDirection,
        dateKey: scanDateKey, seatNumber, log: boardingLog });
      if (!claimed) {
        return res.status(409).json({ success: false,
          message: "Ticket was already scanned or its entitlement changed. Refresh this journey.",
          data: { alreadyScannedToday: true, planType, direction: scanDirection } });
      }
      booking = claimed;

      if (planType === COMMUTE_PLAN_TYPES.RETURN) await completeReturnBoarding(booking);

      const boardedSeats = isPerSeatScan
        ? [scannedSeat]
        : booking.seatNumbers.filter((s) => s.status !== "Cancelled");
      const passengerCount = boardedSeats.length;
      try {
        const io = getIO();
        io.to(`journey_${journeyRefId}`).emit("ticket:validated", {
          journeyId: String(journeyRefId),
          bookingId: String(booking._id),
          pnrNumber: booking.pnrNumber,
          seats: boardedSeats.map((seat) => seat.seatNumber),
          planType,
          direction: scanDirection,
        });
      } catch {
        // Socket delivery is non-fatal after ticket validation.
      }
      return res.status(200).json({
        success: true,
        message: `${planType === COMMUTE_PLAN_TYPES.MONTHLY ? "Monthly pass" : "Return ticket"} validated for ${passengerCount} passenger${passengerCount > 1 ? "s" : ""}.`,
        data: {
          passengerCount,
          seats: boardedSeats.map((s) => s.seatNumber),
          passengerNames: boardedSeats.map((s) => s.passengerName || `Passenger ${s.seatNumber}`),
          bookingId: String(booking._id),
          pnrNumber: isPerSeatScan ? scannedSeat.pnr : booking.pnrNumber,
          seatPnr: isPerSeatScan ? scannedSeat.pnr : null,
          seatNumber: isPerSeatScan ? scannedSeat.seatNumber : null,
          boardedAt: scannedAt,
          journeyId: String(journeyRefId),
          scheduleId: String(scheduleId),
          planType,
          validUntil: booking.validUntil,
          direction: scanDirection,
          alreadyScannedToday: false,
          syncedStopIndex: null,
        },
      });
    }

    if (isPerSeatScan) {
      if (scannedSeat.status === "Boarded") {
        return res.status(400).json({
          success: false,
          message: `Seat ${scannedSeat.seatNumber} ticket already scanned.`,
        });
      }
    } else if (booking.ticketStatus === "Expired" || booking.boardingStatus === "Boarded") {
      return res.status(400).json({
        success: false,
        message: "Ticket expired: already scanned once.",
      });
    }

    // Update boarding status
    if (isPerSeatScan) {
      scannedSeat.status = "Boarded";
      booking.scannedAt = booking.scannedAt || new Date();
      // Board booking-level when all non-cancelled seats are boarded
      const allBoarded = booking.seatNumbers
        .filter((s) => s.status !== "Cancelled")
        .every((s) => s.status === "Boarded");
      if (allBoarded) {
        booking.boardingStatus = "Boarded";
        booking.bookingStatus = "Boarded";
        booking.ticketStatus = "Expired";
      }
    } else {
      booking.seatNumbers.forEach((s) => {
        if (s.status !== "Cancelled") s.status = "Boarded";
      });
      booking.boardingStatus = "Boarded";
      booking.bookingStatus = "Boarded";
      booking.ticketStatus = "Expired";
      booking.scannedAt = new Date();
    }
    await booking.save();

    try {
      const io = getIO();
      io.to(`journey_${journeyRefId}`).emit("ticket:validated", {
        journeyId: String(journeyRefId),
        bookingId: String(booking._id),
        pnrNumber: booking.pnrNumber,
        seats: booking.seatNumbers.map((s) => s.seatNumber),
      });
    } catch {
      // Socket emit failure should not block validation response.
    }

    const boardedSeats = isPerSeatScan
      ? [scannedSeat]
      : booking.seatNumbers.filter((s) => s.status !== "Cancelled");
    const passengerCount = boardedSeats.length;

    res.status(200).json({
      success: true,
      message: `Boarding confirmed for ${passengerCount} passenger${passengerCount > 1 ? "s" : ""}`,
      data: {
        passengerCount,
        seats: boardedSeats.map((s) => s.seatNumber),
        passengerNames: boardedSeats.map(
          (s) => s.passengerName || `Passenger ${s.seatNumber}`,
        ),
        bookingId: String(booking._id),
        pnrNumber: isPerSeatScan ? scannedSeat.pnr : booking.pnrNumber,
        seatPnr: isPerSeatScan ? scannedSeat.pnr : null,
        seatNumber: isPerSeatScan ? scannedSeat.seatNumber : null,
        boardedAt: booking.scannedAt,
        journeyId: String(journeyRefId),
        scheduleId: String(scheduleId),
        syncedStopIndex: null,
      },
    });
  } catch (error) {
    res.status(error.status || 500).json({
      success: false,
      message: "Scanning failed.",
      code: error.code,
      error: error.message,
    });
  }
};

/**
 * GET /api/driver/status
 * Returns current driver's online/offline state.
 */
const getDriverStatus = async (req, res) => {
  try {
    const driverId = req.user._id;
    const driver = await Driver.findById(driverId).select("isOnline");

    if (!driver) {
      return res.status(404).json({
        success: false,
        message: "Driver not found.",
      });
    }

    res.status(200).json({
      success: true,
      data: {
        driverId: String(driverId),
        isOnline: driver.isOnline === true,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch driver status.",
      error: error.message,
    });
  }
};

/** Updates the current driver's manually selected availability status. */
const toggleStatus = async (req, res) => {
  try {
    const driverId = req.user._id;
    const isOnline = req.body?.isOnline === true;
    const driver = await Driver.findByIdAndUpdate(
      driverId,
      {
        isOnline,
        "driverDetails.isAvailable": isOnline,
      },
      { returnDocument: "after" },
    ).select("isOnline");

    if (!driver) {
      return res.status(404).json({ success: false, message: "Driver not found." });
    }

    try {
      getIO().emit("driver:status_updated", {
        driverId: String(driverId),
        isOnline: driver.isOnline === true,
        source: "api/driver/toggle-status",
        updatedAt: new Date().toISOString(),
      });
    } catch (_socketError) {
      /* Status is persisted even if a socket broadcast is unavailable. */
    }

    return res.status(200).json({
      success: true,
      message: `Driver status set to ${isOnline ? "Online" : "Offline"}.`,
      data: { isOnline: driver.isOnline === true },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to update driver status.",
      error: error.message,
    });
  }
};

/**
 * PUT /api/driver/journey/:id/accept-duty
 * Driver accepts duty alert and transitions schedule duty state.
 */
const acceptDuty = async (req, res) => {
  try {
    const result = await acceptJourneyDuty(req.params?.id || req.params?.journey_id, req.user._id);
    if (result.status !== 200) {
      return res.status(result.status).json({ success: false, message: result.message,
        ...(result.code ? { code: result.code } : {}), ...(result.data ? { data: result.data } : {}) });
    }
    emitScheduleDutyStatusUpdated({ ...result.data, source: "api/driver/accept-duty" });
    return res.status(200).json({ success: true, message: "Duty accepted successfully.", data: result.data });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to accept duty.", error: error.message });
  }
};

/**
 * PUT /api/driver/journey/:journey_id/start
 * Marks a journey as Ongoing.
 */
const startJourney = async (req, res) => {
  try {
    const journey_id = req.params?.journey_id || req.params?.id;
    const driverId = req.user._id;
    const now = new Date();
    const context = await resolveDriverJourneyContext(journey_id, driverId, true);
    if (!context) {
      return res
        .status(404)
        .json({ success: false, message: "Journey not found or already started." });
    }
    const journey = context.schedule;
    const instance = context.instance;

    if (!instance) {
      await alignRecurringJourneyToNextOccurrence(journey, now);
    }

    const effectiveStatus = instance
      ? mapInstanceStatusToJourneyStatus(instance.status)
      : journey.status;
    if (effectiveStatus !== "SCHEDULED") {
      return res.status(403).json({
        success: false,
        message: "Journey is not ready to start from current state.",
      });
    }

    const departureMs = instance
      ? new Date(instance.plannedDepartureTime).getTime()
      : new Date(journey.departureDate).getTime();
    const nowMs = now.getTime();

    if (nowMs < departureMs) {
      return res.status(403).json({
        success: false,
        message: "Journey start is locked until departure time.",
      });
    }

    if (Number.isFinite(departureMs) && nowMs > departureMs + ACCEPTED_START_GRACE_MS) {
      if (instance) {
        instance.status = "CANCELLED";
        instance.dutyStatus = "CANCELLED_BY_SYSTEM";
        await instance.save();
      } else {
        journey.status = "CANCELLED";
        journey.dutyStatus = "CANCELLED_BY_SYSTEM";
      }
      await journey.save();

      emitScheduleDutyStatusUpdated({
        scheduleId: journey._id,
        journeyInstanceId: instance?._id || null,
        journeyStatus: "CANCELLED",
        driverId,
        dutyStatus: "CANCELLED_BY_SYSTEM",
        attemptCount: instance?.attemptCount ?? journey.attemptCount,
        lastAlertSentAt: instance?.lastAlertSentAt || journey.lastAlertSentAt,
        source: "api/driver/journey/start-expired",
      });

      try {
        const io = getIO();
        io.to(`driver_${driverId}`).emit("journey:auto_cancelled", {
          scheduleId: String(instance?._id || journey._id),
          ...(instance ? { journeyInstanceId: String(instance._id) } : {}),
          masterScheduleId: String(journey._id),
          journeyStatus: "CANCELLED",
          dutyStatus: "CANCELLED_BY_SYSTEM",
          reason: "Driver did not start within 8 hours after departure.",
          updatedAt: new Date().toISOString(),
        });
      } catch (_err) {
        /* best-effort */
      }

      return res.status(403).json({
        success: false,
        message:
          "Journey auto-cancelled because it was not started within 8 hours after departure.",
      });
    }

    const dutyState = String(instance?.dutyStatus || journey.dutyStatus || "PENDING");
    if (dutyState !== "ACCEPTED") {
      return res.status(403).json({
        success: false,
        message: "Journey start is locked until duty is accepted.",
      });
    }

    await completeOverdueJourneys({ now, driverId, busId: instance?.busId?._id || instance?.busId || journey.busId?._id || journey.busId });

    const activeConflict = await JourneyInstance.exists({
      ...(instance ? { _id: { $ne: instance._id } } : {}),
      status: "ONGOING",
      $or: [{ driverId }, { busId: instance?.busId?._id || instance?.busId || journey.busId?._id || journey.busId }],
    });
    if (activeConflict) {
      return res.status(409).json({ success: false, message: "Finish the ongoing trip assigned to this driver or bus before starting another." });
    }

    if (instance) {
      const transition = await JourneyInstance.updateOne(
        { _id: instance._id, driverId, status: "SCHEDULED", dutyStatus: "ACCEPTED" },
        { $set: { status: "ONGOING", actualDepartureTime: now } },
      );
      if (!transition.modifiedCount) {
        return res.status(409).json({ success: false, message: "Journey status changed. Refresh before starting." });
      }
      instance.status = "ONGOING";
      instance.actualDepartureTime = now;
      instance.dutyStatus = "ACCEPTED";
      journey.status = "IN_TRANSIT";
      journey.actualStartTime = now;
      journey.current_stop_index = 0;
      journey.crossedStops = [];
    } else {
      journey.status = "IN_TRANSIT";
      journey.actualStartTime = now;
    }
    await journey.save();

    emitScheduleDutyStatusUpdated({
      scheduleId: journey._id,
      journeyInstanceId: instance?._id || null,
      journeyStatus: instance ? instance.status : journey.status,
      driverId,
      dutyStatus: instance?.dutyStatus || journey.dutyStatus,
      attemptCount: instance?.attemptCount ?? journey.attemptCount,
      lastAlertSentAt: instance?.lastAlertSentAt || journey.lastAlertSentAt,
      source: "api/driver/journey/start",
    });

    void notifyJourneyStarted(journey, instance).catch((error) => {
      console.warn("Trip-start notifications unavailable:", error.message);
    });

    res.status(200).json({
      success: true,
      message: "Journey started successfully.",
      data: journey,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to start journey.",
      error: error.message,
    });
  }
};

/**
 * PUT /api/driver/journey/:id/cross-stop
 * Marks a stop as crossed with timestamp.
 */
const crossStop = async (req, res) => {
  try {
    const { id } = req.params;
    const { stop_index } = req.body;
    const driverId = req.user._id;

    if (!Number.isInteger(Number(stop_index))) {
      return res.status(400).json({
        success: false,
        message: "Valid stop_index is required.",
      });
    }

    const context = await resolveDriverJourneyContext(id, driverId);
    if (!context) {
      return res
        .status(404)
        .json({ success: false, message: "Schedule not found for this driver." });
    }
    const schedule = context.schedule;
    const instance = context.instance;

    const numericStopIndex = Number(stop_index);

    if (numericStopIndex < 0) {
      return res.status(400).json({
        success: false,
        message: "stop_index cannot be negative.",
      });
    }

    // Push to crossedStops array
    schedule.crossedStops.push({
      stop_index: numericStopIndex,
      crossed_at: new Date(),
    });

    schedule.current_stop_index = numericStopIndex;
    await schedule.save();
    if (instance) {
      instance.status = "ONGOING";
      await instance.save();
    }

    emitScheduleDutyStatusUpdated({
      scheduleId: schedule._id,
      journeyInstanceId: instance?._id || null,
      journeyStatus: instance ? instance.status : schedule.status,
      driverId,
      dutyStatus: instance?.dutyStatus || schedule.dutyStatus,
      attemptCount: instance?.attemptCount ?? schedule.attemptCount,
      lastAlertSentAt: instance?.lastAlertSentAt || schedule.lastAlertSentAt,
      source: "api/driver/journey/cross-stop",
    });

    res.status(200).json({
      success: true,
      message: `Milestone reached: Stop ${stop_index}`,
      data: schedule.crossedStops,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to mark stop as crossed.",
      error: error.message,
    });
  }
};

/**
 * PUT /api/driver/journey/:journey_id/end
 * Marks a journey as Completed and sets driver offline.
 */
const endJourney = async (req, res) => {
  try {
    const { journey_id } = req.params;
    const driverId = req.user._id;
    const context = await resolveDriverJourneyContext(journey_id, driverId);
    if (!context) {
      return res
        .status(404)
        .json({ success: false, message: "Journey not found for this driver." });
    }
    const journey = context.schedule;
    const instance = context.instance;
    if (String(instance?.status || journey.status).toUpperCase() === "COMPLETED") {
      return res.status(200).json({ success: true, message: "Journey already completed.",
        data: { journey, tripEarnings: 0 } });
    }
    const now = new Date();

    if (instance) {
      instance.status = "COMPLETED";
      instance.actualArrivalTime = now;
      instance.dutyStatus = "COMPLETED";
      await instance.save();
      journey.status = "ACTIVE";
      journey.actualEndTime = now;
    } else {
      journey.status = "COMPLETED";
      journey.dutyStatus = "COMPLETED";
      journey.actualEndTime = now;
    }
    await journey.save();

    const tripEarnings = 0;

    emitScheduleDutyStatusUpdated({
      scheduleId: journey._id,
      journeyInstanceId: instance?._id || null,
      journeyStatus: instance ? instance.status : journey.status,
      driverId,
      dutyStatus: instance?.dutyStatus || journey.dutyStatus,
      attemptCount: instance?.attemptCount ?? journey.attemptCount,
      lastAlertSentAt: instance?.lastAlertSentAt || journey.lastAlertSentAt,
      source: "api/driver/journey/end",
    });
    emitJourneyStatus(journey, instance, "COMPLETED");

    res.status(200).json({
      success: true,
      message: "Journey completed successfully.",
      data: { journey, tripEarnings },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to end journey.",
      error: error.message,
    });
  }
};

/**
 * GET /api/driver/earnings
 * Returns today's earnings, trip breakdown, week, month, and lifetime totals.
 * Uses all schedules assigned to the driver (not only JourneyInstance rows) and
 * successful payment amounts (Transaction) with wallet bookings as fallback.
 */
const getDriverEarnings = async (req, res) => {
  try {
    const days = await loadDriverEarningDays(req.user._id);
    const today = getIndiaDateKey();
    const weekStart = new Date(`${today}T00:00:00Z`);
    weekStart.setUTCDate(weekStart.getUTCDate() - 6);
    const weekKey = weekStart.toISOString().slice(0, 10);
    const sum = (predicate) => Math.round(days.filter((day) => day.date <= today && predicate(day.date))
      .reduce((total, day) => total + day.totalEarnings, 0) * 100) / 100;
    return res.status(200).json({ success: true, data: {
      totalEarnings: sum(() => true), todayEarnings: sum((date) => date === today),
      weekEarnings: sum((date) => date >= weekKey),
      monthEarnings: sum((date) => date.slice(0, 7) === today.slice(0, 7)),
      todayTrips: days.find((day) => day.date === today)?.trips || [],
    } });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

const getEarningsHistory = async (req, res) => {
  try {
    const page = Math.max(0, parseInt(req.query.page, 10) || 0);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const days = await loadDriverEarningDays(req.user._id);
    return res.status(200).json({ success: true,
      data: { days: days.slice(page * limit, (page + 1) * limit), total: days.length, page, limit } });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * GET /api/driver/today-journey
 * Returns today's Scheduled/Ongoing trips assigned to the logged-in driver.
 * Enriches each schedule with the confirmed booking count.
 */
const getTodayJourneys = async (req, res) => {
  try {
    const driverId = req.user._id;
    await cancelExpiredAcceptedJourneysForDriver(driverId).catch(() => null);

    const startOfDay = startOfServiceDay(new Date());
    const endOfDay = new Date(startOfDay.getTime() + 86400000 - 1);

    // Backfill next instances for existing recurring masters so "today" never stays empty
    // when recurring schedule exists but instances were not pre-generated earlier.
    const recurringMasters = await Schedule.find({
      ...ENABLED_SCHEDULE_FILTER,
      driverId,
      isRecurring: true,
      status: "ACTIVE",
    }).select("_id routeId busId driverId departureDate arrivalDate recurringDays validFrom validUntil status isEnabled tripType tripDirection pairedScheduleId");
    if (recurringMasters.length) {
      await Promise.all(
        recurringMasters.map((schedule) =>
          generateInstancesForSchedule(schedule, { windowDays: 7 }).catch(() => null),
        ),
      );
    }

    const oneOffToday = await Schedule.find({
      ...ENABLED_SCHEDULE_FILTER,
      driverId,
      isRecurring: { $ne: true },
      status: "ACTIVE",
      departureDate: { $gte: startOfDay, $lte: endOfDay },
    })
      .select("_id routeId busId driverId departureDate arrivalDate status isRecurring tripType tripDirection pairedScheduleId")
      .limit(200);

    if (oneOffToday.length) {
      await Promise.all(
        oneOffToday.map((doc) =>
          ensureOneOffJourneyInstanceForSchedule(doc).catch(() => null),
        ),
      );
    }

    const instances = await JourneyInstance.find({
      driverId,
      status: { $in: ["SCHEDULED", "ONGOING"] },
      $or: [
        { plannedDepartureTime: { $gte: startOfDay, $lte: endOfDay } },
        { status: "ONGOING" },
      ],
    })
      .populate("routeId")
      .populate("busId", "busName busNumber busType totalCapacity")
      .populate("scheduleId", "departureDate arrivalDate isRecurring recurringDays validFrom validUntil status isEnabled tripType tripDirection pairedScheduleId")
      .sort({ plannedDepartureTime: 1 });

    const masterActiveInstances = instances.filter((inst) => {
      const masterStatus = String(inst?.scheduleId?.status || "ACTIVE").toUpperCase();
      return isScheduleEnabled(inst.scheduleId) && !["INACTIVE", "CANCELLED"].includes(masterStatus);
    });
    const validInstances = dedupeInstancesByScheduleDate(masterActiveInstances);
    const bookings = await loadJourneyBookings(validInstances);

    const enriched = await Promise.all(
      validInstances.map(async (instance) => {
        const instanceObject =
          typeof instance?.toObject === "function" ? instance.toObject() : { ...instance };

        const bookingCount = selectJourneyBookings(bookings, instanceObject.scheduleId, instance).length;

        const pairedJourney = instanceObject.scheduleId?.tripType === TRIP_TYPES.ROUND_TRIP
          ? await resolvePairedDriverJourney(instanceObject.scheduleId, instance)
          : null;

        return {
          ...instanceObject,
          _id: instanceObject._id,
          journeyInstanceId: instanceObject._id,
          departureDate: instanceObject.plannedDepartureTime,
          arrivalDate: instanceObject.plannedArrivalTime,
          masterScheduleId: instanceObject.scheduleId?._id || instanceObject.scheduleId,
          tripType: instanceObject.scheduleId?.tripType || TRIP_TYPES.ONE_WAY,
          tripDirection:
            instanceObject.scheduleId?.tripDirection || TRIP_DIRECTIONS.OUTBOUND,
          pairedJourney,
          status:
            instanceObject.status === "ONGOING"
              ? "IN_TRANSIT"
              : instanceObject.status,
          bookingCount,
        };
      }),
    );

    res.status(200).json({ success: true, data: enriched });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch today's journeys.",
      error: error.message,
    });
  }
};

/**
 * GET /api/driver/history
 * Returns all Completed trips assigned to the logged-in driver, newest first.
 * Enriches each schedule with total booking count.
 */
const getJourneyHistory = async (req, res) => {
  try {
    const driverId = req.user._id;

    const schedules = await Schedule.find({ driverId, status: "COMPLETED" })
      .populate("routeId")
      .populate("busId", "busName busNumber busType totalCapacity")
      .sort({ departureDate: -1 });

    const enriched = await enrichSchedulesWithBookingCount(schedules, false);

    res.status(200).json({ success: true, data: enriched });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch journey history.",
      error: error.message,
    });
  }
};

/**
 * GET /api/driver/journeys?scope=upcoming|past
 * Returns journeys assigned to the logged-in driver.
 */
const getAssignedJourneys = async (req, res) => {
  try {
    const driverId = req.user._id;
    await cancelExpiredAcceptedJourneysForDriver(driverId).catch(() => null);
    const scope = String(req.query?.scope || "upcoming").toLowerCase();
    const normalizedScope = scope === "past" ? "past" : "upcoming";
    // Use the service-timezone (IST) start of day, not the server-local one.
    // On a UTC server, server-local midnight would drop early-morning IST trips
    // (e.g. a 3:41 AM IST departure is 22:11 UTC the previous day).
    const startOfDay = startOfServiceDay(new Date());
    const acceptedDutyLookback = new Date(Date.now() - ACCEPTED_START_GRACE_MS);

    const query =
      normalizedScope === "past"
        ? {
            driverId,
            $or: [
              { status: { $in: ["COMPLETED", "CANCELLED"] } },
              {
                plannedDepartureTime: { $lt: startOfDay },
                status: "SCHEDULED",
                dutyStatus: { $nin: ["ACCEPTED"] },
              },
            ],
          }
        : {
            driverId,
            status: { $in: ["SCHEDULED", "ONGOING"] },
            $or: [
              { plannedDepartureTime: { $gte: startOfDay } },
              { status: "ONGOING" },
              {
                status: "SCHEDULED",
                dutyStatus: "ACCEPTED",
                plannedDepartureTime: { $gte: acceptedDutyLookback },
              },
            ],
          };

    if (normalizedScope === "upcoming") {
      const recurringMasters = await Schedule.find({ ...ENABLED_SCHEDULE_FILTER, driverId, isRecurring: true, status: "ACTIVE" });
      await Promise.all(recurringMasters.map((schedule) => generateInstancesForSchedule(schedule).catch((error) => {
        console.warn(`Upcoming journey backfill failed for ${schedule._id}:`, error.message);
      })));
      const oneOffUpcoming = await Schedule.find({
        ...ENABLED_SCHEDULE_FILTER,
        driverId,
        isRecurring: { $ne: true },
        status: "ACTIVE",
        departureDate: { $gte: startOfDay },
      })
        .select("_id routeId busId driverId departureDate arrivalDate status isRecurring tripType tripDirection pairedScheduleId")
        .limit(500);

      if (oneOffUpcoming.length) {
        await Promise.all(
          oneOffUpcoming.map((doc) =>
            ensureOneOffJourneyInstanceForSchedule(doc).catch(() => null),
          ),
        );
      }
    }

    const instances = await JourneyInstance.find(query)
      .populate("routeId")
      .populate("busId", "busName busNumber busType totalCapacity")
      .populate(
        "scheduleId",
        "departureDate arrivalDate isRecurring recurringDays validFrom validUntil status isEnabled dutyStatus attemptCount lastAlertSentAt tripType tripDirection pairedScheduleId",
      )
      .sort({ plannedDepartureTime: normalizedScope === "past" ? -1 : 1 });

    const masterFilteredInstances = instances.filter((inst) => {
      if (inst.scheduleId == null) return false;
      if (normalizedScope === "past") return true;
      if (!isScheduleEnabled(inst.scheduleId)) return false;
      const masterStatus = String(inst?.scheduleId?.status || "ACTIVE").toUpperCase();
      return !["INACTIVE", "CANCELLED"].includes(masterStatus);
    });
    const responseInstances = dedupeInstancesByScheduleDate(masterFilteredInstances);
    const bookings = await loadJourneyBookings(responseInstances);

    const pairedScheduleCache = new Map();
    const journeys = await Promise.all(
      responseInstances.map(async (instance) => {
        const instanceObject =
          typeof instance?.toObject === "function" ? instance.toObject() : { ...instance };

        const schedId = instanceObject.scheduleId?._id || instanceObject.scheduleId;
        let resolvedDutyStatus = instanceObject.dutyStatus;
        let resolvedAttemptCount = Number(instanceObject.attemptCount) || 0;
        let resolvedLastAlertSentAt = instanceObject.lastAlertSentAt || null;
        const eligibleBookings = selectJourneyBookings(bookings, instanceObject.scheduleId, instance);
        const bookingCount = eligibleBookings.length;
        const passengerCount = eligibleBookings.reduce((total, booking) => total +
          booking.seatNumbers.filter((seat) => seat.status !== "Cancelled").length, 0);

        const pairedJourney = instanceObject.scheduleId?.tripType === TRIP_TYPES.ROUND_TRIP
          ? await resolvePairedDriverJourney(instanceObject.scheduleId, instance, pairedScheduleCache)
          : null;
        return {
          ...instanceObject,
          _id: instanceObject._id,
          journeyInstanceId: instanceObject._id,
          departureDate: instanceObject.plannedDepartureTime,
          arrivalDate: instanceObject.plannedArrivalTime,
          masterScheduleId: schedId,
          tripType: instanceObject.scheduleId?.tripType || TRIP_TYPES.ONE_WAY,
          tripDirection:
            instanceObject.scheduleId?.tripDirection || TRIP_DIRECTIONS.OUTBOUND,
          pairedJourney,
          status:
            instanceObject.status === "ONGOING"
              ? "IN_TRANSIT"
              : instanceObject.status,
          dutyStatus: resolvedDutyStatus,
          attemptCount: resolvedAttemptCount,
          lastAlertSentAt: resolvedLastAlertSentAt,
          bookingCount,
          passengerCount,
        };
      }),
    );
    const responseNow = new Date();
    const timedJourneys = journeys.map((journey) => ({
      ...journey,
      dutyAlertWindow: getJourneyDutyWindow(journey, responseNow),
    }));

    res.status(200).json({
      success: true,
      scope: normalizedScope,
      count: timedJourneys.length,
      serverNow: responseNow.toISOString(),
      data: timedJourneys,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch assigned journeys.",
      error: error.message,
    });
  }
};

/**
 * GET /api/driver/journey/:journey_id/details
 * Returns route + stop-wise pickup/drop summary + passenger manifest.
 */
const getJourneyDetails = async (req, res) => {
  try {
    const { journey_id } = req.params;
    const driverId = req.user._id;
    const context = await resolveDriverJourneyContext(journey_id, driverId, true);
    if (!context) {
      return res.status(404).json({
        success: false,
        message: "Journey not found for this driver.",
      });
    }
    const journeyDoc = context.schedule;
    const instance = context.instance;
    const data = await buildJourneyDetailPayload(journeyDoc, instance);
    if (instance) {
      let resolvedDutyStatus = instance.dutyStatus || data.journey.dutyStatus;
      let resolvedAttemptCount = Number(instance.attemptCount) || data.journey.attemptCount;
      let resolvedLastAlertSentAt = instance.lastAlertSentAt || data.journey.lastAlertSentAt;
      data.journey._id = String(instance._id);
      data.journey.masterScheduleId = String(journeyDoc._id);
      data.journey.departureDate = instance.plannedDepartureTime;
      data.journey.arrivalDate = instance.plannedArrivalTime;
      data.journey.status = getEffectiveJourneyStatus(journeyDoc, instance);
      data.journey.actualDepartureTime = instance.actualDepartureTime || null;
      data.journey.actualArrivalTime = instance.actualArrivalTime || null;
      data.journey.dutyStatus = resolvedDutyStatus;
      data.journey.attemptCount = resolvedAttemptCount;
      data.journey.lastAlertSentAt = resolvedLastAlertSentAt;
      data.journey.dutyAlertWindow = getJourneyDutyWindow(instance);

      const instanceDuty = String(
        resolvedDutyStatus || data.journey.dutyStatus || "",
      ).toUpperCase();
      const instanceDutyAcceptedAt =
        instanceDuty === "ACCEPTED"
          ? instance.updatedAt || data.journey.startGate?.dutyAcceptedAt || new Date()
          : null;
      data.journey.startGate = buildStartGate(
        instance.plannedDepartureTime,
        resolvedDutyStatus || data.journey.dutyStatus,
        instanceDutyAcceptedAt,
        data.journey.attemptCount,
      );

      // Instance row is the source of truth for per-day bus assignment (admin overrides).
      const instBus = instance.busId;
      if (
        instBus &&
        typeof instBus === "object" &&
        (instBus.busName || instBus.busNumber || instBus.totalCapacity != null)
      ) {
        data.journey.bus =
          typeof instBus.toObject === "function"
            ? instBus.toObject({ depopulate: false })
            : instBus;
      }
    }

    res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch journey details.",
      error: error.message,
    });
  }
};

const getJourneyNavigationRoute = async (req, res) => {
  const { journey_id } = req.params;
  const latitude = Number(req.body?.latitude ?? req.body?.lat);
  const longitude = Number(req.body?.longitude ?? req.body?.lng);

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return res.status(400).json({
      success: false,
      message: "Valid driver latitude and longitude are required.",
    });
  }

  const context = await resolveDriverJourneyContext(journey_id, req.user._id);
  if (!context) {
    return res.status(404).json({
      success: false,
      message: "Journey not found for this driver.",
    });
  }

  const instanceRoute = context.instance?.routeId;
  const route =
    instanceRoute && typeof instanceRoute === "object" && Array.isArray(instanceRoute.stops)
      ? instanceRoute
      : context.schedule?.routeId;
  const stops = Array.isArray(route?.stops) ? route.stops : [];
  if (!stops.length) {
    return res.status(422).json({
      success: false,
      message: "This journey does not have valid route stops.",
    });
  }

  const requestedIndex = Number(req.body?.targetStopIndex);
  const fallbackIndex = Math.max(0, Number(context.schedule?.current_stop_index) || 0);
  const targetStopIndex = Math.min(
    Number.isInteger(requestedIndex) && requestedIndex >= 0
      ? requestedIndex
      : fallbackIndex,
    stops.length - 1,
  );
  const target = stops[targetStopIndex];
  const targetLatitude = Number(target?.lat);
  const targetLongitude = Number(target?.lng);
  if (!Number.isFinite(targetLatitude) || !Number.isFinite(targetLongitude)) {
    return res.status(422).json({
      success: false,
      message: "The next stop does not have valid coordinates.",
    });
  }

  try {
    const navigation = await computeNavigationRoute(
      { lat: latitude, lng: longitude },
      { lat: targetLatitude, lng: targetLongitude },
    );
    return res.status(200).json({
      success: true,
      data: {
        ...navigation,
        targetStopIndex,
      },
    });
  } catch {
    return res.status(502).json({
      success: false,
      message: "Google navigation route is temporarily unavailable.",
    });
  }
};

/**
 * PUT /api/driver/journey/:journey_id/location
 * Updates driver's live location and emits socket updates to trip rooms.
 */
const updateJourneyLocation = async (req, res) => {
  try {
    const { journey_id } = req.params;
    const driverId = req.user._id;

    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    const speed = Number(req.body?.speed);
    const heading = Number(req.body?.heading);

    if (req.body?.lat == null || req.body?.lng == null || req.body.lat === "" || req.body.lng === "" ||
        !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return res.status(400).json({
        success: false,
        message: "Valid latitude and longitude are required.",
      });
    }

    const context = await resolveDriverJourneyContext(journey_id, driverId);
    if (!context) {
      return res.status(404).json({
        success: false,
        message: "Journey not found for this driver.",
      });
    }
    const journey = context.schedule;
    const instance = context.instance;

    const requestedFix = parseDriverLocation(req.body);
    if (!requestedFix) return res.status(400).json({ success: false, message: 'Waiting for an accurate device GPS location.' });
    if (!isActiveStatus(getEffectiveJourneyStatus(journey, instance))) {
      return res.status(200).json({ success: true, message: 'Journey is inactive. Location sharing stopped.', data: { trackingStopped: true } });
    }
    const saved = await persistJourneyLocation({ schedule: journey, instance, fix: requestedFix });
    const fix = saved.fix;
    if (!fix) return res.status(409).json({ success: false, message: 'A newer driver location is already available.' });
    if (saved.accepted && Number.isFinite(speed)) journey.current_speed = speed;
    if (saved.accepted && Number.isFinite(heading)) journey.current_heading = heading;

    if (saved.accepted && (Number.isFinite(speed) || Number.isFinite(heading))) {
      await Schedule.updateOne({ _id: journey._id }, { $set: {
        ...(Number.isFinite(speed) ? { current_speed: speed } : {}),
        ...(Number.isFinite(heading) ? { current_heading: heading } : {}),
      } });
    }
    const fixAge = Date.now() - new Date(fix.timestamp).getTime();
    const isCurrentFix = fix.isLive !== false && fixAge >= -30_000 && fixAge <= 30_000;
    const routeStops = instance?.routeId?.stops || journey?.routeId?.stops || [];
    const arrivedStop = isCurrentFix && getEffectiveJourneyStatus(journey, instance) === JOURNEY_STATUSES.IN_TRANSIT
      ? await maybeAdvanceStopProgressByLocation(journey, fix.lat, fix.lng, routeStops)
      : null;

    if (arrivedStop) {
      emitStopArrived({
        journeyId: journey_id,
        scheduleId: journey._id,
        ...arrivedStop,
        source: "auto_geofence",
        currentStopIndex: journey.current_stop_index,
        crossedStops: journey.crossedStops,
        status: getEffectiveJourneyStatus(journey, instance),
      });
    }

    const payload = {
      tripId: String(journey_id),
      journeyId: String(journey_id),
      journey_id: String(journey_id),
      scheduleId: String(journey._id),
      lat: fix.lat,
      lng: fix.lng,
      speed: Number.isFinite(speed) ? speed : null,
      heading: Number.isFinite(heading) ? heading : null,
      timestamp: fix.timestamp,
      accuracy: fix.accuracy,
      source: fix.source,
      current_stop_index: Number(journey.current_stop_index) || 0,
      crossedStops: journey.crossedStops,
    };

    if (saved.accepted) {
      emitLiveLocation([journey_id, journey._id], payload);
      sendPickupApproachAlerts({
        scheduleId: String(instance?._id || journey._id),
        busLat: fix.lat,
        busLng: fix.lng,
      }).catch((alertErr) =>
        console.warn("[Passenger ETA] pickup approach alert failed:", alertErr.message),
      );
      maybeNotifyLateForNextStop({ schedule: journey, instance }).catch((alertErr) =>
        console.warn("[Driver ETA] late stop alert failed:", alertErr.message),
      );
    }

    res.status(200).json({
      success: true,
      message: "Live location updated.",
      data: payload,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to update live location.",
      error: error.message,
    });
  }
};

/**
 * PUT /api/driver/journey/:journey_id/stop/arrived
 * Manual fallback to mark the current stop as arrived.
 */
const markStopArrived = async (req, res) => {
  try {
    const { journey_id } = req.params;
    const driverId = req.user._id;
    const context = await resolveDriverJourneyContext(journey_id, driverId);
    if (!context) {
      return res.status(404).json({ success: false, message: "Journey not found for this driver." });
    }
    const journey = context.schedule;
    const instance = context.instance;
    const routeStops = instance?.routeId?.stops || journey?.routeId?.stops || [];
    if (!routeStops.length) {
      return res.status(400).json({ success: false, message: "No route stops found for this journey." });
    }
    const currentStopIndex = resolveCurrentStopIndex(journey, routeStops);
    const requestedIndex = req.body?.stopIndex;
    const arrivedAtIndex = requestedIndex == null ? currentStopIndex : Number(requestedIndex);
    if (!Number.isInteger(arrivedAtIndex) || arrivedAtIndex < 0 || arrivedAtIndex >= routeStops.length || arrivedAtIndex > currentStopIndex) {
      return res.status(409).json({ success: false, message: "Stop progress changed. Refresh and mark the next stop." });
    }
    const alreadyArrived = buildCrossedStopIndexSet(journey.crossedStops).has(arrivedAtIndex);
    if (alreadyArrived && (arrivedAtIndex < routeStops.length - 1 || getEffectiveJourneyStatus(journey, instance) === "COMPLETED")) {
      return res.status(200).json({ success: true, autoCompleted: getEffectiveJourneyStatus(journey, instance) === "COMPLETED",
        data: { status: getEffectiveJourneyStatus(journey, instance), current_stop_index: journey.current_stop_index, crossedStops: journey.crossedStops, arrivedAtIndex } });
    }
    const effectiveStatus = getEffectiveJourneyStatus(journey, instance);
    if (!isActiveStatus(effectiveStatus)) {
      return res.status(400).json({ success: false, message: "Only active journeys can mark stop arrived." });
    }
    const isLastStop = arrivedAtIndex === routeStops.length - 1;
    const now = new Date();
    if (!alreadyArrived && !await recordStopArrival(journey, routeStops, arrivedAtIndex)) {
      return res.status(409).json({ success: false, message: "Stop progress changed. Refresh before marking arrival." });
    }
    if (isLastStop) {
      // Auto-complete on final stop arrival
      if (instance) {
        instance.status = "COMPLETED";
        instance.actualArrivalTime = now;
        instance.dutyStatus = "COMPLETED";
        journey.status = "ACTIVE"; // master schedule stays active for future trips
      } else {
        journey.status = "COMPLETED";
        journey.dutyStatus = "COMPLETED";
        journey.actualEndTime = now;
      }
    } else if (journey.status !== "EMERGENCY") {
      journey.status = "IN_TRANSIT";
    }

    await Schedule.updateOne({ _id: journey._id }, { $set: {
      status: journey.status,
      ...(isLastStop && !instance ? { dutyStatus: "COMPLETED", actualEndTime: now } : {}),
    } });
    if (instance && isLastStop) await instance.save();

    if (isLastStop) emitJourneyStatus(journey, instance, "COMPLETED");

    emitStopArrived({
      journeyId: journey_id,
      scheduleId: journey._id,
      stopIndex: arrivedAtIndex,
      stopName: getStopDisplayName(routeStops[arrivedAtIndex], arrivedAtIndex),
      source: "manual_override",
      currentStopIndex: journey.current_stop_index,
      crossedStops: journey.crossedStops,
      status: isLastStop ? "COMPLETED" : journey.status,
    });
    sendPickupArrivedAlerts({
      scheduleId: String(instance?._id || journey._id),
      arrivedStop: routeStops[arrivedAtIndex],
    }).catch((alertErr) =>
      console.warn("[Passenger ETA] pickup arrival alert failed:", alertErr.message),
    );

    emitScheduleDutyStatusUpdated({
      scheduleId: journey._id,
      journeyInstanceId: instance?._id || null,
      journeyStatus: instance ? instance.status : journey.status,
      driverId,
      dutyStatus: instance?.dutyStatus || journey.dutyStatus,
      attemptCount: instance?.attemptCount ?? journey.attemptCount,
      lastAlertSentAt: instance?.lastAlertSentAt || journey.lastAlertSentAt,
      source: "api/driver/journey/stop/arrived",
    });

    const arrivedStopName = getStopDisplayName(routeStops[arrivedAtIndex], arrivedAtIndex);

    return res.status(200).json({
      success: true,
      autoCompleted: isLastStop,
      message: isLastStop
        ? `Arrived at final stop "${arrivedStopName}". Journey completed.`
        : "Stop marked as arrived.",
      data: {
        status: isLastStop ? "COMPLETED" : journey.status,
        current_stop_index: journey.current_stop_index,
        crossedStops: journey.crossedStops,
        arrivedAtIndex,
        skippedStops: 0,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to mark stop as arrived.",
      error: error.message,
    });
  }
};

/**
 * PUT /api/driver/journey/:journey_id/resume
 * Transitions HALTED_AT_STOP → IN_TRANSIT when the driver departs from a stop.
 */
const resumeJourney = async (req, res) => {
  try {
    const { journey_id } = req.params;
    const driverId = req.user._id;
    const context = await resolveDriverJourneyContext(journey_id, driverId);
    if (!context) {
      return res.status(404).json({ success: false, message: "Journey not found." });
    }
    const journey = context.schedule;
    const instance = context.instance;

    if (journey.status !== "HALTED_AT_STOP") {
      return res.status(400).json({
        success: false,
        message: `Cannot resume from status "${journey.status}". Must be HALTED_AT_STOP.`,
      });
    }

    const routeStops = Array.isArray(journey?.routeId?.stops) ? journey.routeId.stops : [];
    const currentStopIndex = routeStops.length ? resolveCurrentStopIndex(journey, routeStops) : Number(journey.current_stop_index) || 0;
    const crossedSet = buildCrossedStopIndexSet(journey.crossedStops);
    if (!crossedSet.has(currentStopIndex)) {
      journey.crossedStops.push({ stop_index: currentStopIndex, crossed_at: new Date() });
    }
    if (routeStops.length) {
      journey.current_stop_index = Math.min(currentStopIndex + 1, routeStops.length - 1);
    }
    journey.status = "IN_TRANSIT";
    await journey.save();
    if (instance) {
      instance.status = "ONGOING";
      await instance.save();
    }

    emitScheduleDutyStatusUpdated({
      scheduleId: journey._id,
      journeyInstanceId: instance?._id || null,
      journeyStatus: instance ? instance.status : journey.status,
      driverId,
      dutyStatus: instance?.dutyStatus || journey.dutyStatus,
      attemptCount: instance?.attemptCount ?? journey.attemptCount,
      lastAlertSentAt: instance?.lastAlertSentAt || journey.lastAlertSentAt,
      source: "api/driver/journey/resume",
    });

    return res.status(200).json({
      success: true,
      message: "Journey resumed. Status: IN_TRANSIT.",
      data: {
        status: journey.status,
        current_stop_index: journey.current_stop_index,
        crossedStops: journey.crossedStops,
        departedStopIndex: currentStopIndex,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to resume.", error: error.message });
  }
};

/**
 * PUT /api/driver/journey/:journey_id/emergency
 * Toggles EMERGENCY status. If already EMERGENCY, reverts to IN_TRANSIT.
 */
const toggleEmergency = async (req, res) => {
  try {
    const { journey_id } = req.params;
    const driverId = req.user._id;
    const context = await resolveDriverJourneyContext(journey_id, driverId);
    if (!context) {
      return res.status(404).json({ success: false, message: "Journey not found." });
    }
    const journey = context.schedule;
    const instance = context.instance;

    if (journey.status === "EMERGENCY") {
      journey.status = "IN_TRANSIT";
    } else if (isActiveStatus(journey.status)) {
      journey.status = "EMERGENCY";
    } else {
      return res.status(400).json({
        success: false,
        message: `Cannot toggle emergency from status "${journey.status}".`,
      });
    }

    await journey.save();
    if (instance) {
      instance.status = mapJourneyStatusToInstanceStatus(journey.status);
      await instance.save();
    }

    emitScheduleDutyStatusUpdated({
      scheduleId: journey._id,
      journeyInstanceId: instance?._id || null,
      journeyStatus: instance ? instance.status : journey.status,
      driverId,
      dutyStatus: instance?.dutyStatus || journey.dutyStatus,
      attemptCount: instance?.attemptCount ?? journey.attemptCount,
      lastAlertSentAt: instance?.lastAlertSentAt || journey.lastAlertSentAt,
      source: "api/driver/journey/emergency",
    });

    const io = getIO();
    if (io) {
      [...new Set([journey_id, journey._id].filter(Boolean).map(String))].forEach((roomId) => {
        io.to(`journey_${roomId}`).emit("journey:status_changed", {
          journeyId: String(journey_id),
          status: journey.status,
          source: "api/driver/emergency",
        });
      });
    }

    return res.status(200).json({
      success: true,
      message: `Status changed to ${journey.status}.`,
      data: { status: journey.status },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to toggle emergency.", error: error.message });
  }
};

module.exports = {
  getDriverProfile,
  updateDriverProfile,
  sendDriverContactOtp,
  verifyDriverContactOtp,
  changeDriverPassword,
  uploadDriverProfilePhoto,
  deleteDriverProfile,
  registerDriverFcmToken,
  getManifest,
  scanQRCode,
  getDriverStatus,
  toggleStatus,
  acceptDuty,
  startJourney,
  endJourney,
  crossStop,
  getTodayJourneys,
  getJourneyHistory,
  getAssignedJourneys,
  getJourneyDetails,
  getJourneyNavigationRoute,
  updateJourneyLocation,
  markStopArrived,
  resumeJourney,
  toggleEmergency,
  getDriverEarnings,
  getEarningsHistory,
};
