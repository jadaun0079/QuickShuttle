/**
 * Modular Socket.IO service: driver rooms, trip/journey rooms, live location,
 * and duty alerts. `socket.js` re-exports this module for backward compatibility.
 */
let io;
let heartbeatTimer;
let redisClients = null;

const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const Booking = require("../models/Booking");
const Admin = require("../models/Admin");
const Schedule = require("../models/Schedule");
const { LIVE_LOCATION_STATUSES } = require("../constants/journeyStatus");
const JourneyInstance = require("../models/JourneyInstance");
const Driver = require("../models/Driver");
const Passenger = require("../models/Passenger");
const { parseDriverLocation, persistJourneyLocation, rememberJourneyLocation, getCachedJourneyLocation, markJourneyLocationOffline, clearJourneyLocations, expireJourneyLocations } = require("./journeyLocation");
const Message = require("../models/Message");
const ChatBlock = require("../models/ChatBlock");
const Announcement = require("../models/Announcement");
const { containsProhibitedChatContent } = require("./chatSafety");
const { buildSocketCorsOptions } = require("./corsConfig");
const {
  markDutyAccepted,
} = require("./dutyAlertState");
const {
  getDutyAlertResponseWindowSecs,
  getJourneyDutyWindow,
} = require("./dutyAlertWindow");
const { acceptJourneyDuty } = require("./acceptJourneyDuty");
const { sendPickupApproachAlerts } = require("./passengerTripAlertService");
const { buildJourneyEntitlementScope } = require("./bookingEntitlementScope");
const { CHAT_BOOKING_FIELDS, getBookingChatDrivers } = require('./bookingChatAccess');
const { getIndiaDayRange } = require("../constants/commutePlans");

const DB_SAVE_INTERVAL_MS = 60 * 1000;
const lastDbWriteByTrip = new Map();
const LIVE_BROADCAST_MIN_INTERVAL_MS = 3000;
const LIVE_BROADCAST_HEARTBEAT_MS = 5000;
const lastBroadcastAtByTrip = new Map();
const lastBroadcastPayloadByTrip = new Map();
const lastLiveUpdateAtByTrip = new Map();
const lastApproachAlertAtByTrip = new Map();
const LIVE_PAYLOAD_TTL_MS =
  Math.max(Number(process.env.LIVE_PAYLOAD_TTL_SECONDS) || 120, 30) * 1000;

const DUTY_STATUS = Object.freeze({
  PENDING: "PENDING",
  ALERT_1_SENT: "ALERT_1_SENT",
  ALERT_2_SENT: "ALERT_2_SENT",
  ACCEPTED: "ACCEPTED",
  ESCALATED: "ESCALATED",
  COMPLETED: "COMPLETED",
});
const DUTY_ALERT_REPLAYABLE = new Set(["ALERT_1", "ALERT_2", "ALERT_3"]);
const DUTY_STATUS_TO_ATTEMPT = Object.freeze({
  ALERT_1: 1,
  ALERT_2: 2,
  ALERT_3: 3,
});
const DUTY_ALERT_RESPONSE_WINDOW_SECS = getDutyAlertResponseWindowSecs();
const DUTY_ALERT_REPLAY_LOOKAHEAD_MINUTES =
  Number(process.env.DUTY_ALERT_REPLAY_LOOKAHEAD_MINUTES) || 180;
const DUTY_ALERT_REPLAY_LOOKBACK_MINUTES =
  Number(process.env.DUTY_ALERT_REPLAY_LOOKBACK_MINUTES) || 60;

const toJourneyRoom = (tripId) => `journey_${tripId}`;
const toTripRoom = (tripId) => `trip_${tripId}`;
const toChatRoom = (bookingId) => `chat_${bookingId}`;
const toAnnouncementStopRoom = (tripId, stopIndex) => `trip_${tripId}_stop_${stopIndex}`;

const decodeSocketToken = (token) => {
  return jwt.verify(String(token || ""), process.env.JWT_SECRET);
};

const loadSocketPrincipal = async (decoded) => {
  if (!decoded?.id || !decoded?.type) return null;

  if (decoded.type === "admin") {
    const admin = await Admin.findById(decoded.id)
      .select("_id isActive adminRole +sessionVersion")
      .lean();
    if (!admin || admin.isActive !== true) return null;

    const tokenSessionVersion = Number.isFinite(Number(decoded.sv))
      ? Number(decoded.sv)
      : 0;
    const dbSessionVersion = Number(admin.sessionVersion) || 0;
    if (tokenSessionVersion !== dbSessionVersion) return null;

    return {
      userId: String(admin._id),
      userType: "admin",
      adminRole: admin.adminRole,
      sessionVersion: dbSessionVersion,
    };
  }

  if (decoded.type === "driver") {
    const driver = await Driver.findById(decoded.id)
      .select("_id isActive +sessionVersion")
      .lean();
    if (!driver || driver.isActive !== true) return null;

    const tokenSessionVersion = Number.isFinite(Number(decoded.sv))
      ? Number(decoded.sv)
      : 0;
    const dbSessionVersion = Number(driver.sessionVersion) || 0;
    if (tokenSessionVersion !== dbSessionVersion) return null;

    return {
      userId: String(driver._id),
      userType: "driver",
      sessionVersion: dbSessionVersion,
    };
  }

  if (decoded.type === "passenger") {
    const passenger = await Passenger.findById(decoded.id)
      .select("_id isActive +sessionVersion")
      .lean();
    if (!passenger || passenger.isActive !== true) return null;

    const tokenSessionVersion = Number.isFinite(Number(decoded.sv))
      ? Number(decoded.sv)
      : 0;
    const dbSessionVersion = Number(passenger.sessionVersion) || 0;
    if (tokenSessionVersion !== dbSessionVersion) return null;

    return {
      userId: String(passenger._id),
      userType: "passenger",
      sessionVersion: dbSessionVersion,
    };
  }

  return null;
};

const canJoinJourneyRoom = async ({ userType, userId, scheduleId }) => {
  if (!scheduleId || !mongoose.Types.ObjectId.isValid(scheduleId)) return false;

  if (userType === "admin") {
    return true;
  }

  let instance = await JourneyInstance.findById(scheduleId)
    .select("scheduleId driverId plannedDepartureTime")
    .lean();
  const masterScheduleId = instance?.scheduleId || scheduleId;

  if (userType === "driver") {
    if (instance) return String(instance.driverId || "") === String(userId);
    return Boolean(await Schedule.exists({ _id: masterScheduleId, driverId: userId }));
  }

  if (userType === "passenger") {
    if (!instance) {
      const schedule = await Schedule.findById(masterScheduleId)
        .select("isRecurring")
        .lean();
      if (schedule?.isRecurring) {
        instance = await JourneyInstance.findOne({
          scheduleId: masterScheduleId,
          status: "ONGOING",
        })
          .sort({ plannedDepartureTime: -1 })
          .select("_id scheduleId plannedDepartureTime")
          .lean();
        if (!instance) {
          const today = getIndiaDayRange(new Date());
          if (today) {
            instance = await JourneyInstance.findOne({
              scheduleId: masterScheduleId,
              status: "SCHEDULED",
              plannedDepartureTime: { $gte: today.start, $lte: today.end },
            })
              .sort({ plannedDepartureTime: 1 })
              .select("_id scheduleId plannedDepartureTime")
              .lean();
          }
        }
      }
    }
    const booking = await Booking.findOne({
      ...buildJourneyEntitlementScope({
        scheduleId: masterScheduleId,
        journeyInstanceId: instance?._id || null,
        entitlementDate: instance?.plannedDepartureTime || null,
      }),
      customerId: userId,
      bookingStatus: { $in: ["Confirmed", "Boarded"] },
      paymentStatus: "Completed",
    })
      .select("_id")
      .lean();
    return Boolean(booking);
  }

  return false;
};

const parseTripId = (payload) =>
  payload?.tripId ?? payload?.journeyId ?? payload?.journey_id;

const parseLivePayload = (payload) => {
  const tripId = parseTripId(payload);
  const fix = parseDriverLocation(payload);
  const speed = Number(payload?.speed);
  const heading = Number(payload?.heading);

  if (!tripId || !fix) return null;

  return {
    tripId: String(tripId),
    ...fix,
    speed: Number.isNaN(speed) ? null : speed,
    heading: Number.isNaN(heading) ? null : heading,
  };
};

const shouldPersistNow = (tripId) => {
  const now = Date.now();
  const last = lastDbWriteByTrip.get(tripId) || 0;
  if (now - last < DB_SAVE_INTERVAL_MS) return false;
  lastDbWriteByTrip.set(tripId, now);
  return true;
};

const persistCurrentLocation = async (live, force = false) => {
  if (!force && !shouldPersistNow(live.tripId)) return;
  try {
    const instance = await JourneyInstance.findById(live.tripId).select("scheduleId").lean();
    await persistJourneyLocation({ schedule: { _id: instance?.scheduleId || live.tripId }, instance, fix: live });
  } catch (error) {
    console.error(
      `⚠️ Failed location snapshot for trip ${live.tripId}:`,
      error.message,
    );
  }
};

const ensureTripTracking = (socket) => {
  if (!socket.data.trackedTripIds) {
    socket.data.trackedTripIds = new Set();
  }
  return socket.data.trackedTripIds;
};

const joinTripRooms = (socket, tripId) => {
  const id = String(tripId);
  socket.join(toTripRoom(id));
  socket.join(toJourneyRoom(id));
  ensureTripTracking(socket).add(id);
};

const leaveTripRooms = (socket, tripId) => {
  const id = String(tripId);
  socket.leave(toTripRoom(id));
  socket.leave(toJourneyRoom(id));
  ensureTripTracking(socket)?.delete(id);
};

const cleanupSocketSubscriptions = (socket) => {
  const tracked = socket.data?.trackedTripIds;
  if (tracked && tracked.size) {
    for (const id of [...tracked]) {
      leaveTripRooms(socket, id);
    }
    tracked.clear();
  }
  if (socket.data?.driverRoomId) {
    try {
      socket.leave(socket.data.driverRoomId);
    } catch {
      /* ignore */
    }
    socket.data.driverRoomId = undefined;
  }
};

const emitTripLocationNow = (live) => {
  const payload = {
    tripId: live.tripId,
    journeyId: live.tripId,
    journey_id: live.tripId,
    ...(live.scheduleId ? { scheduleId: String(live.scheduleId) } : {}),
    lat: live.lat,
    lng: live.lng,
    speed: live.speed,
    heading: live.heading,
    timestamp: live.timestamp,
    accuracy: live.accuracy ?? null,
    source: live.source || "legacy",
    location_is_live: live.isLive !== false,
  };

  const roomIds = [...new Set([live.tripId, live.scheduleId].filter(Boolean).map(String))];
  roomIds.forEach((roomId) => {
    io.to(toTripRoom(roomId)).emit("bus_location_moved", payload);
    io.to(toJourneyRoom(roomId)).emit("bus_location_moved", payload);
    io.to(toJourneyRoom(roomId)).emit("bus_location_updated", payload);
  });
  lastBroadcastAtByTrip.set(live.tripId, Date.now());
  lastBroadcastPayloadByTrip.set(live.tripId, payload);
};

const broadcastTripLocation = (live) => {
  const now = Date.now();
  const previous = getCachedJourneyLocation(live.tripId);
  if (previous && new Date(previous.timestamp).getTime() > new Date(live.timestamp).getTime()) return false;
  const snapshot = rememberJourneyLocation(live.tripId, live.scheduleId, live);
  lastBroadcastPayloadByTrip.set(live.tripId, live);
  lastLiveUpdateAtByTrip.set(live.tripId, now);
  emitTripLocationNow({ ...live, ...snapshot });
  if (now - (lastApproachAlertAtByTrip.get(live.tripId) || 0) >= LIVE_BROADCAST_MIN_INTERVAL_MS) {
    lastApproachAlertAtByTrip.set(live.tripId, now);
    sendPickupApproachAlerts({
      scheduleId: live.tripId || live.scheduleId,
      busLat: live.lat,
      busLng: live.lng,
    }).catch((err) => console.warn("[ETA] pickup approach alert failed:", err.message));
  }
  return true;
};

const emitDutyStatusUpdated = ({
  scheduleId,
  journeyInstanceId = null,
  journeyStatus = null,
  driverId,
  dutyStatus,
  attemptCount,
  lastAlertSentAt,
  source,
}) => {
  if (!io || !scheduleId) return;

  const payload = {
    scheduleId: String(scheduleId),
    ...(journeyInstanceId ? { journeyInstanceId: String(journeyInstanceId) } : {}),
    ...(journeyStatus
      ? { journeyStatus: String(journeyStatus).trim().toUpperCase() }
      : {}),
    driverId: driverId ? String(driverId) : null,
    dutyStatus: String(dutyStatus || DUTY_STATUS.PENDING),
    attemptCount: Number(attemptCount) || 0,
    lastAlertSentAt: lastAlertSentAt
      ? new Date(lastAlertSentAt).toISOString()
      : null,
    source: source || "socket",
    updatedAt: new Date().toISOString(),
  };

  io.to("admin_room").emit("schedule:duty_status_updated", payload);
  io.emit("schedule:duty_status_updated", payload);
};

const replayPendingDutyAlertsForDriver = async (driverId) => {
  if (!io || !driverId) return;
  const now = new Date();
  const lookback = new Date(
    now.getTime() - DUTY_ALERT_REPLAY_LOOKBACK_MINUTES * 60_000,
  );
  const lookahead = new Date(
    now.getTime() + DUTY_ALERT_REPLAY_LOOKAHEAD_MINUTES * 60_000,
  );

  const pending = await JourneyInstance.find({
    driverId,
    status: "SCHEDULED",
    dutyStatus: { $in: Array.from(DUTY_ALERT_REPLAYABLE) },
    plannedDepartureTime: { $gte: lookback, $lte: lookahead },
    lastAlertSentAt: {
      $gt: new Date(now.getTime() - DUTY_ALERT_RESPONSE_WINDOW_SECS * 1000),
      $lte: now,
    },
  })
    .populate("routeId", "routeName source destination")
    .populate("busId", "busName busNumber")
    .sort({ plannedDepartureTime: 1 })
    .limit(5)
    .lean();

  pending.forEach((instance) => {
    const alertWindow = getJourneyDutyWindow(instance, now);
    if (!alertWindow.active) return;

    const dutyStatus = String(instance?.dutyStatus || "").toUpperCase();
    const attempt =
      DUTY_STATUS_TO_ATTEMPT[dutyStatus] ||
      Math.max(1, Math.min(Number(instance?.attemptCount) || 1, 3));
    const payload = {
      scheduleId: String(instance?._id),
      driverId: String(driverId),
      source: instance?.routeId?.source?.name || "Starting Point",
      destination: instance?.routeId?.destination?.name || "Destination",
      routeName:
        instance?.routeId?.routeName ||
        `${instance?.routeId?.source?.name || "Start"} → ${instance?.routeId?.destination?.name || "End"}`,
      busName: instance?.busId?.busName || "Bus",
      busNumber: instance?.busId?.busNumber || "Unknown",
      departureTime: instance?.plannedDepartureTime,
      attempt,
      responseWindowSecs: alertWindow.responseWindowSecs,
      remainingResponseSecs: alertWindow.remainingSeconds,
      alertSentAt: alertWindow.alertSentAt,
      alertExpiresAt: alertWindow.alertExpiresAt,
      serverNow: alertWindow.serverNow,
      replayed: true,
    };
    io.to(`driver_${driverId}`).emit(`duty:alert_${attempt}`, payload);
  });
};

const initSocket = (server) => {
  const { Server } = require("socket.io");

  io = new Server(server, {
    cors: buildSocketCorsOptions(),
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake?.auth?.token;
      if (!token) {
        return next(new Error("Unauthorized socket: token missing."));
      }

      const decoded = decodeSocketToken(token);
      const principal = await loadSocketPrincipal(decoded);
      if (!principal) {
        return next(new Error("Unauthorized socket: invalid token."));
      }

      socket.data.userId = principal.userId;
      socket.data.userType = principal.userType;
      socket.data.sessionVersion = principal.sessionVersion;
      socket.data.adminRole = principal.adminRole;
      return next();
    } catch {
      return next(new Error("Unauthorized socket: authentication failed."));
    }
  });

  heartbeatTimer = setInterval(() => {
    if (!io) return;
    expireJourneyLocations();
    const now = Date.now();
    for (const [tripId, payload] of lastBroadcastPayloadByTrip.entries()) {
      const lastLiveUpdate = lastLiveUpdateAtByTrip.get(tripId) || 0;
      if (now - lastLiveUpdate > LIVE_PAYLOAD_TTL_MS) {
        lastBroadcastAtByTrip.delete(tripId);
        lastBroadcastPayloadByTrip.delete(tripId);
        lastLiveUpdateAtByTrip.delete(tripId);
        lastApproachAlertAtByTrip.delete(tripId);
        continue;
      }
      const lastAt = lastBroadcastAtByTrip.get(tripId) || 0;
      if (now - lastAt < LIVE_BROADCAST_HEARTBEAT_MS) continue;
      emitTripLocationNow({
        tripId,
        scheduleId: payload.scheduleId || null,
        ...(getCachedJourneyLocation(tripId) || payload),
        speed: Number(payload.speed),
        heading: Number(payload.heading),
      });
    }
  }, LIVE_BROADCAST_HEARTBEAT_MS);
  heartbeatTimer.unref?.();

  io.on("connection", (socket) => {
    if (socket.data.userType === "admin") {
      socket.join("admin_room");
    }

    if (socket.data.userType === "passenger") {
      const passengerId = String(socket.data.userId || "");
      if (passengerId) {
        const room = `passenger_${passengerId}`;
        socket.join(room);
        socket.data.passengerRoomId = room;
      }
    }

    socket.on("admin:join", () => {
      if (socket.data.userType !== "admin") {
        socket.emit("socket:error", {
          message: "Only admin users can join admin room.",
          code: "ADMIN_ONLY",
        });
        return;
      }

      socket.join("admin_room");
    });

    socket.on("join_trip_room", async (payload) => {
      const tripId =
        typeof payload === "string" ? payload : parseTripId(payload);
      if (!tripId) return;

      const allowed = await canJoinJourneyRoom({
        userType: socket.data.userType,
        userId: socket.data.userId,
        scheduleId: String(tripId),
      });

      if (!allowed) {
        socket.emit("socket:error", {
          message: "Access denied for this journey room.",
          code: "ROOM_ACCESS_DENIED",
        });
        return;
      }

      joinTripRooms(socket, String(tripId));
      const snapshot = getCachedJourneyLocation(tripId);
      if (snapshot) socket.emit("bus_location_updated", snapshot);
    });

    socket.on("leave_trip_room", (payload) => {
      const tripId =
        typeof payload === "string" ? payload : parseTripId(payload);
      if (!tripId) return;
      leaveTripRooms(socket, String(tripId));
    });

    socket.on("join_journey_room", async (journeyId) => {
      if (!journeyId) return;

      const allowed = await canJoinJourneyRoom({
        userType: socket.data.userType,
        userId: socket.data.userId,
        scheduleId: String(journeyId),
      });

      if (!allowed) {
        socket.emit("socket:error", {
          message: "Access denied for this journey room.",
          code: "ROOM_ACCESS_DENIED",
        });
        return;
      }

      joinTripRooms(socket, String(journeyId));
      const snapshot = getCachedJourneyLocation(journeyId);
      if (snapshot) socket.emit("bus_location_updated", snapshot);
    });
    socket.on("leave_journey_room", (journeyId) => {
      if (!journeyId) return;
      leaveTripRooms(socket, String(journeyId));
    });

    socket.on("driver:join", async (driverId) => {
      if (!driverId) return;

      if (socket.data.userType !== "driver") {
        socket.emit("socket:error", {
          message: "Only drivers can join driver room.",
          code: "DRIVER_ONLY",
        });
        return;
      }

      const normalizedDriverId = String(driverId);
      if (normalizedDriverId !== String(socket.data.userId)) {
        socket.emit("socket:error", {
          message: "Driver identity mismatch.",
          code: "DRIVER_ID_MISMATCH",
        });
        return;
      }

      const room = `driver_${normalizedDriverId}`;
      socket.join(room);
      socket.data.driverRoomId = room;
      replayPendingDutyAlertsForDriver(normalizedDriverId).catch((err) => {
        console.warn(
          `[SOCKET] Failed duty alert replay for ${normalizedDriverId}:`,
          err.message,
        );
      });

      try {
        const driver = await Driver.findById(normalizedDriverId)
          .select("isOnline")
          .exec();

        if (!driver) return;

        socket.emit("driver:status_updated", {
          driverId: normalizedDriverId,
          isOnline: driver.isOnline === true,
          source: "socket/driver:join",
          updatedAt: new Date().toISOString(),
        });
      } catch (statusErr) {
        console.warn(
          `[SOCKET] Failed to sync driver status on join for ${normalizedDriverId}:`,
          statusErr.message,
        );
      }
    });

    socket.on("driver:status:request", async (payload) => {
      const driverId =
        typeof payload === "string" ? payload : payload?.driverId;
      if (!driverId) return;

      const normalizedDriverId = String(driverId);

      try {
        const driver = await Driver.findById(normalizedDriverId)
          .select("isOnline")
          .exec();

        if (!driver) return;

        socket.emit("driver:status_updated", {
          driverId: normalizedDriverId,
          isOnline: driver.isOnline === true,
          source: "socket/driver:status:request",
          updatedAt: new Date().toISOString(),
        });
      } catch (statusErr) {
        console.warn(
          `[SOCKET] Failed to handle driver:status:request for ${normalizedDriverId}:`,
          statusErr.message,
        );
      }
    });

    socket.on("duty:accepted", async (payload) => {
      const refId = String(payload?.scheduleId || "");
      if (!refId) return;
      if (socket.data.userType !== "driver" ||
        (payload?.driverId && String(payload.driverId) !== String(socket.data.userId))) {
        socket.emit("socket:error", { message: "Only the assigned driver can accept duty." });
        return;
      }
      try {
        const result = await acceptJourneyDuty(refId, socket.data.userId);
        if (result.status !== 200) {
          socket.emit("socket:error", { message: result.message, code: result.code });
          return;
        }
        markDutyAccepted(result.data.journeyId, new Date());
        emitDutyStatusUpdated({ ...result.data, source: "socket/duty:accepted" });
        io.to("admin_room").emit("duty:driver_accepted", result.data);
      } catch (error) {
        socket.emit("socket:error", { message: "Failed to accept duty. Please try again." });
      }
    });

    socket.on("duty:missed", (payload) => {
      const { scheduleId, driverId, attempt } = payload ?? {};
      if (!scheduleId) return;

      if (socket.data.userType !== "driver") {
        socket.emit("socket:error", {
          message: "Only drivers can report a missed duty alert.",
          code: "DRIVER_ONLY_DUTY_MISSED",
        });
        return;
      }

      if (driverId && String(driverId) !== String(socket.data.userId)) {
        socket.emit("socket:error", {
          message: "Driver identity mismatch while reporting missed duty.",
          code: "DRIVER_ID_MISMATCH",
        });
        return;
      }

      console.log(
        `[SOCKET] duty:missed signal received - driver: ${driverId}, schedule: ${scheduleId}, attempt: ${attempt ?? "n/a"}`,
      );

      // Escalation timing and MSG91 idempotency are owned by the duty engine.
    });

    const processLocationUpdate = async (data) => {
      if (socket.data.userType !== "driver") {
        socket.emit("socket:error", {
          message: "Only drivers can send live location.",
          code: "DRIVER_ONLY_LOCATION",
        });
        return;
      }

      const live = parseLivePayload(data);
      if (!live) return;

      const tracked = ensureTripTracking(socket);
      if (!tracked.has(String(live.tripId))) {
        socket.emit("socket:error", {
          message: "Join authorized journey room before sending location.",
          code: "ROOM_NOT_JOINED",
        });
        return;
      }

      const allowed = await canJoinJourneyRoom({
        userType: socket.data.userType,
        userId: socket.data.userId,
        scheduleId: String(live.tripId),
      });
      if (!allowed) {
        socket.emit("socket:error", {
          message: "Access denied for this journey location stream.",
          code: "LOCATION_ACCESS_DENIED",
        });
        return;
      }

      const instance = await JourneyInstance.findById(live.tripId).select("scheduleId status").lean();
      const journeyStatus = instance?.status || (await Schedule.findById(live.tripId).select("status").lean())?.status;
      if (!LIVE_LOCATION_STATUSES.includes(journeyStatus)) return;
      if (instance?.scheduleId) live.scheduleId = String(instance.scheduleId);

      if (!broadcastTripLocation(live)) return;
      socket.data.liveJourneys ||= {};
      socket.data.liveJourneys[live.tripId] = live.scheduleId || live.tripId;
      await persistCurrentLocation(live);
    };
    const onLocationUpdate = (data) => processLocationUpdate(data).catch((error) => {
      console.warn("[LOCATION] Socket GPS update failed:", error.message);
      socket.emit("socket:error", { code: "LOCATION_UPDATE_FAILED", message: "Unable to update location. Please try again." });
    });

    socket.on("driver_location_update", onLocationUpdate);
    socket.on("driver_update_location", onLocationUpdate);

    // ─── Module 14: In-App Chat ───
    socket.on("join_chat_room", async (payload) => {
      const bookingId = typeof payload === "string" ? payload : payload?.bookingId;
      if (!bookingId) return;

      try {
        const booking = await Booking.findById(bookingId)
          .select(CHAT_BOOKING_FIELDS)
          .lean();

        if (!booking) {
          socket.emit("socket:error", { message: "Booking not found.", code: "CHAT_BOOKING_NOT_FOUND" });
          return;
        }

        const isPassenger = socket.data.userType === "passenger" && String(booking.customerId) === socket.data.userId;
        const driverIds = await getBookingChatDrivers(booking);
        const isDriver = socket.data.userType === "driver" && driverIds.includes(String(socket.data.userId));
        const isAdmin = socket.data.userType === "admin";

        if (!isPassenger && !isDriver && !isAdmin) {
          socket.emit("socket:error", { message: "Not a participant.", code: "CHAT_ACCESS_DENIED" });
          return;
        }

        socket.join(toChatRoom(String(bookingId)));
      } catch (err) {
        console.warn("[CHAT] join_chat_room error:", err.message);
      }
    });

    socket.on("send_message", async (payload) => {
      const { bookingId, text } = payload || {};
      if (!bookingId || !text) return;

      try {
        const booking = await Booking.findById(bookingId)
          .select(CHAT_BOOKING_FIELDS)
          .lean();

        if (!booking) return;

        const isPassenger = socket.data.userType === "passenger" && String(booking.customerId) === socket.data.userId;
        const driverIds = await getBookingChatDrivers(booking);
        const isDriver = socket.data.userType === "driver" && driverIds.includes(String(socket.data.userId));

        if (!isPassenger && !isDriver) {
          socket.emit("socket:error", { message: "Not a chat participant.", code: "CHAT_SEND_DENIED" });
          return;
        }

        const normalizedText = String(text).trim().slice(0, 1000);
        if (!normalizedText) return;
        if (containsProhibitedChatContent(normalizedText)) {
          socket.emit("socket:error", {
            message: "This message cannot be sent because it may violate the chat safety rules.",
            code: "CHAT_CONTENT_REJECTED",
          });
          return;
        }
        if (await ChatBlock.exists({
          $or: [
            {
              blockerId: booking.customerId,
              blockerType: "passenger",
              blockedId: { $in: isDriver ? [socket.data.userId] : driverIds },
              blockedType: "driver",
            },
            {
              blockerId: { $in: isDriver ? [socket.data.userId] : driverIds },
              blockerType: "driver",
              blockedId: booking.customerId,
              blockedType: "passenger",
            },
          ],
        })) {
          socket.emit("socket:error", {
            message: "Messaging is blocked for this booking.",
            code: "CHAT_BLOCKED",
          });
          return;
        }

        const message = await Message.create({
          bookingId,
          senderId: socket.data.userId,
          senderType: socket.data.userType,
          text: normalizedText,
        });

        io.to([`passenger_${booking.customerId}`, ...driverIds.map((id) => `driver_${id}`)])
          .emit("message:new", message.toObject());
      } catch (err) {
        console.warn("[CHAT] send_message error:", err.message);
      }
    });

    // ─── Module 15: Announcement Broadcasts ───
    socket.on("join_announcement_rooms", async (payload) => {
      const { tripId, stopIndex } = payload || {};
      if (!tripId) return;

      socket.join(toTripRoom(String(tripId)));
      if (stopIndex !== undefined && stopIndex !== null) {
        socket.join(toAnnouncementStopRoom(String(tripId), Number(stopIndex)));
      }
    });

    socket.on("send_announcement", async (payload) => {
      const { tripId, targetAudience, stopName, stopIndex, messageTemplate } = payload || {};
      if (!tripId || !targetAudience || !messageTemplate) return;

      if (socket.data.userType !== "driver") {
        socket.emit("socket:error", { message: "Only drivers can send announcements.", code: "DRIVER_ONLY_ANNOUNCEMENT" });
        return;
      }

      try {
        const announcement = await Announcement.create({
          tripId,
          driverId: socket.data.userId,
          targetAudience,
          stopName: stopName || null,
          stopIndex: stopIndex !== undefined ? Number(stopIndex) : null,
          messageTemplate: String(messageTemplate).trim().slice(0, 500),
          sentAt: new Date(),
        });

        const emitPayload = announcement.toObject();

        if (targetAudience === "ALL_PASSENGERS") {
          io.to(toTripRoom(String(tripId))).emit("announcement:new", emitPayload);
          io.to(toJourneyRoom(String(tripId))).emit("announcement:new", emitPayload);
        } else if (targetAudience === "SPECIFIC_STOP" && stopIndex !== undefined) {
          io.to(toAnnouncementStopRoom(String(tripId), Number(stopIndex))).emit("announcement:new", emitPayload);
        }

        socket.emit("announcement:sent", { success: true, announcement: emitPayload });
      } catch (err) {
        console.warn("[ANNOUNCEMENT] send_announcement error:", err.message);
        socket.emit("socket:error", { message: "Failed to send announcement.", code: "ANNOUNCEMENT_SEND_FAILED" });
      }
    });

    socket.on("mark_messages_read", async (payload) => {
      const { bookingId } = payload || {};
      if (!bookingId) return;

      try {
        await Message.updateMany(
          { bookingId, senderId: { $ne: socket.data.userId }, readAt: null },
          { readAt: new Date() }
        );
        io.to(toChatRoom(String(bookingId))).emit("messages:read", { bookingId, readBy: socket.data.userId });
      } catch (err) {
        console.warn("[CHAT] mark_messages_read error:", err.message);
      }
    });

    socket.on("disconnect", async () => {
      cleanupSocketSubscriptions(socket);
      for (const tripId of Object.keys(socket.data.liveJourneys || {})) {
        try {
          if (!io) return;
          const remaining = await io.in(toJourneyRoom(tripId)).fetchSockets();
          if (remaining.some((peer) => peer.data.userType === "driver" && String(peer.data.userId) === String(socket.data.userId) && peer.data.liveJourneys?.[tripId])) continue;
          const snapshot = markJourneyLocationOffline(tripId);
          if (!snapshot || !io) continue;
          const status = { journeyId: tripId, scheduleId: snapshot.scheduleId, timestamp: snapshot.timestamp, location_is_live: false };
          for (const id of new Set([tripId, snapshot.scheduleId])) io.to(toJourneyRoom(id)).emit("driver_location_status", status);
          await persistCurrentLocation(snapshot, true);
        } catch (error) {
          console.warn("[SOCKET] Failed to retain offline driver location:", error.message);
        }
      }
    });
  });

  return io;
};

const configureSocketAdapter = async () => {
  const redisUrl = String(process.env.REDIS_URL || "").trim();
  if (!redisUrl || !io) return false;

  let pubClient;
  let subClient;
  try {
    const { createAdapter } = require("@socket.io/redis-adapter");
    const { createClient } = require("redis");
    pubClient = createClient({ url: redisUrl });
    subClient = pubClient.duplicate();

    let redisErrorLogged = false;
    const onRedisError = (error) => {
      if (redisErrorLogged) return;
      redisErrorLogged = true;
      console.error(`[SOCKET] Redis adapter error: ${error.message}`);
    };
    pubClient.on("error", onRedisError);
    subClient.on("error", onRedisError);

    await Promise.all([pubClient.connect(), subClient.connect()]);
    io.adapter(createAdapter(pubClient, subClient));
    redisClients = { pubClient, subClient };
    console.log("[SOCKET] Redis adapter connected.");
    return true;
  } catch (error) {
    await Promise.allSettled([
      pubClient?.isOpen ? pubClient.quit() : Promise.resolve(),
      subClient?.isOpen ? subClient.quit() : Promise.resolve(),
    ]);
    if (String(process.env.REDIS_REQUIRED || "").toLowerCase() === "true") {
      throw error;
    }
    console.warn(`[SOCKET] Redis adapter unavailable: ${error.message}`);
    return false;
  }
};

const closeSocketService = async () => {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = undefined;
  }
  lastDbWriteByTrip.clear();
  lastBroadcastAtByTrip.clear();
  lastBroadcastPayloadByTrip.clear();
  lastLiveUpdateAtByTrip.clear();
  lastApproachAlertAtByTrip.clear();
  clearJourneyLocations();

  const clients = redisClients;
  redisClients = null;
  if (io) {
    const socketInstance = io;
    io = undefined;
    await new Promise((resolve) => socketInstance.close(resolve));
  }
  if (clients) {
    await Promise.allSettled([
      clients.pubClient.isOpen ? clients.pubClient.quit() : Promise.resolve(),
      clients.subClient.isOpen ? clients.subClient.quit() : Promise.resolve(),
    ]);
  }
};

const getIO = () => {
  if (!io) {
    throw new Error(
      "Socket.IO has not been initialized. Call initSocket(server) first.",
    );
  }
  return io;
};

const emitToDriver = (driverId, event, data) => {
  try {
    const instance = getIO();
    instance.to(`driver_${driverId}`).emit(event, data);
  } catch (err) {
    console.warn(`[SOCKET] emitToDriver failed for ${driverId}:`, err.message);
  }
};

const emitToPassenger = (passengerId, event, data) => {
  try {
    const instance = getIO();
    instance.to(`passenger_${passengerId}`).emit(event, data);
  } catch (err) {
    console.warn(`[SOCKET] emitToPassenger failed for ${passengerId}:`, err.message);
  }
};

module.exports = {
  closeSocketService,
  configureSocketAdapter,
  emitDutyStatusUpdated,
  emitToDriver,
  emitToPassenger,
  getIO,
  initSocket,
};
