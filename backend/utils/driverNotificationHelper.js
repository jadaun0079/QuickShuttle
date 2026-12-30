const DriverNotification = require("../models/DriverNotification");
const Driver = require("../models/Driver");
const { emitToDriver } = require("./socketService");
const { sendPushToDriver } = require("./fcmService");
const { formatDriverPushCopy } = require("./pushCopyFormatter");

const endpointLabel = (ep) => {
  if (!ep || typeof ep !== "object") return "";
  return String(ep.displayStopName || ep.name || "").trim();
};

const buildJourneyMeta = (schedule, route) => {
  const r = route || schedule?.routeId;
  const routeName = r?.routeName ? String(r.routeName) : "Trip";
  const fromLabel = endpointLabel(r?.source);
  const toLabel = endpointLabel(r?.destination);
  const journeyLine =
    fromLabel && toLabel ? `${fromLabel} → ${toLabel}` : routeName;
  return {
    scheduleId: schedule?._id ? String(schedule._id) : null,
    routeName,
    fromLabel,
    toLabel,
    journeyLine,
    departureAt: schedule?.departureDate || null,
    arrivalAt: schedule?.arrivalDate || null,
    status: schedule?.status || null,
    isRecurring: Boolean(schedule?.isRecurring),
    recurringDays: Array.isArray(schedule?.recurringDays) ? schedule.recurringDays : [],
  };
};

const formatDeparture = (d) => {
  if (!d) return "";
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
};

const formatShortDateTime = (d) => {
  
  if (!d) return "";
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
};

const statusLabel = (value) => {
  const raw = String(value || "")
    .trim()
    .toUpperCase();
  const map = {
    SCHEDULED: "Scheduled",
    ONGOING: "In Transit",
    COMPLETED: "Completed",
    CANCELLED: "Cancelled",
    ACTIVE: "Active",
    INACTIVE: "Inactive",
  };
  return map[raw] || (raw ? `${raw[0]}${raw.slice(1).toLowerCase()}` : "");
};

const timeValue = (value) => {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
};

const shouldRefreshExistingDutyAlert = (existing, next) => {
  if (next.type !== "DUTY_ALERT") return false;
  return (
    timeValue(existing?.meta?.departureAt) !== timeValue(next.meta?.departureAt) ||
    String(existing?.title || "") !== next.title ||
    String(existing?.message || "") !== next.message
  );
};

const refreshExistingDutyAlert = async (existing, next) => {
  if (!shouldRefreshExistingDutyAlert(existing, next)) return null;
  return DriverNotification.findByIdAndUpdate(
    existing._id,
    {
      $set: {
        title: next.title,
        message: next.message,
        scheduleId: next.scheduleId || null,
        meta: next.meta,
        read: false,
      },
    },
    { returnDocument: "after" },
  );
};

/**
 * Persist one in-app notification and push a lightweight socket hint to the driver.
 */
const createDriverNotification = async ({
  driverId,
  type,
  title,
  message,
  scheduleId,
  meta,
  dedupeKey,
}) => {
  if (!driverId) return null;
  const id = String(driverId);
  const normalizedDedupeKey = dedupeKey ? String(dedupeKey).trim() : "";
  const next = {
    type,
    title: String(title || "Update").slice(0, 200),
    message: String(message || "").slice(0, 2000),
    scheduleId: scheduleId || null,
    meta: meta && typeof meta === "object" ? meta : {},
  };
  let doc;
  if (normalizedDedupeKey) {
    const existing = await DriverNotification.findOne({
      driverId: id,
      dedupeKey: normalizedDedupeKey,
    });
    if (existing) {
      doc = await refreshExistingDutyAlert(existing, next);
      if (!doc) return existing;
    }

    if (!doc) {
      const legacyQuery = {
        driverId: id,
        type,
        scheduleId: scheduleId || null,
      };
      if (type === "DUTY_ALERT" && meta?.attempt != null) {
        legacyQuery["meta.attempt"] = Number(meta.attempt);
      }
      const legacyExisting = await DriverNotification.findOneAndUpdate(
        legacyQuery,
        { $set: { dedupeKey: normalizedDedupeKey } },
        { sort: { createdAt: -1 }, returnDocument: "after" },
      );
      if (legacyExisting) {
        doc = await refreshExistingDutyAlert(legacyExisting, next);
        if (!doc) return legacyExisting;
      }
    }
  }

  if (!doc) {
    try {
      doc = await DriverNotification.create({
        driverId: id,
        type,
        title: next.title,
        message: next.message,
        scheduleId: next.scheduleId,
        dedupeKey: normalizedDedupeKey || null,
        meta: next.meta,
        read: false,
      });
    } catch (error) {
      if (normalizedDedupeKey && error?.code === 11000) {
        return DriverNotification.findOne({
          driverId: id,
          dedupeKey: normalizedDedupeKey,
        });
      }
      throw error;
    }
  }
  try {
    const unread = await DriverNotification.countDocuments({
      driverId: id,
      read: false,
    });
    emitToDriver(id, "driver:notification", {
      notificationId: String(doc._id),
      notification: {
        _id: String(doc._id),
        type,
        title: doc.title,
        message: doc.message,
        scheduleId: doc.scheduleId ? String(doc.scheduleId) : "",
        meta: doc.meta || {},
        read: false,
        createdAt: doc.createdAt,
      },
      type,
      title: doc.title,
      unreadCount: unread,
    });
  } catch (_e) {
    /* best-effort */
  }
  try {
    const driver = await Driver.findById(id).select("+fcmToken +expoPushToken").lean();
    const pushCopy = formatDriverPushCopy({
      type,
      title: doc.title,
      message: doc.message,
      meta: doc.meta || meta || {},
    });
    const pushResult = await sendPushToDriver(driver?.fcmToken, {
      title: pushCopy.title,
      body: pushCopy.body,
      subtitle: pushCopy.subtitle,
      data: {
        scope: "driver",
        channelId: "driver-alerts",
        notificationId: String(doc._id),
        type,
        scheduleId: doc.scheduleId ? String(doc.scheduleId) : "",
        journeyInstanceId: meta?.journeyInstanceId || "",
        routeName: meta?.routeName || "",
        action: meta?.action || "",
        deepLink: meta?.deepLink || "quickshuttledriverapp://notifications",
      },
      expoPushToken: driver?.expoPushToken || "",
    });
    if (pushResult?.shouldDeleteToken) {
      await Driver.updateOne({ _id: id }, { $unset: { fcmToken: "" } });
    }
    if (pushResult?.shouldDeleteExpoToken) {
      await Driver.updateOne({ _id: id }, { $unset: { expoPushToken: "" } });
    }
  } catch (_e) {
    /* push is best-effort */
  }
  return doc;
};

const assignmentKindLabel = (schedule) => {
  if (schedule?.isRecurring) return "Recurring trip";
  return "One-time trip";
};

const notifyTripAssigned = async (schedule, routeDoc) => {
  const driverId = schedule?.driverId?._id || schedule?.driverId;
  if (!driverId) return;
  const meta = buildJourneyMeta(schedule, routeDoc);
  const dep = formatDeparture(schedule?.departureDate);
  const kind = assignmentKindLabel(schedule);
  await createDriverNotification({
    driverId,
    type: "TRIP_ASSIGNED",
    title: "New trip assigned",
    message: `${meta.journeyLine}${dep ? ` · Departs ${dep}` : ""} (${kind}).`,
    scheduleId: schedule._id,
    meta: { ...meta, assignmentKind: "new", action: "OPEN_DUTY" },
  });
};

const notifyTripRescheduled = async (schedule, routeDoc) => {
  const driverId = schedule?.driverId?._id || schedule?.driverId;
  if (!driverId) return;
  const meta = buildJourneyMeta(schedule, routeDoc);
  const dep = formatDeparture(schedule?.departureDate);
  await createDriverNotification({
    driverId,
    type: "TRIP_RESCHEDULED",
    title: "Trip rescheduled",
    message: `${meta.journeyLine}${dep ? ` · New departure ${dep}` : ""}.`,
    scheduleId: schedule._id,
    meta: { ...meta, assignmentKind: "rescheduled", action: "OPEN_JOURNEY" },
  });
};

const notifyTripUnassigned = async (driverId, schedule, routeDoc, reason) => {
  if (!driverId) return;
  const meta = buildJourneyMeta(schedule, routeDoc);
  await createDriverNotification({
    driverId,
    type: "TRIP_UNASSIGNED",
    title: "Removed from trip",
    message: `${meta.journeyLine}. ${reason || "You are no longer assigned to this trip."}`,
    scheduleId: schedule?._id,
    meta: { ...meta, reason: reason || null, action: "OPEN_JOURNEY_LIST" },
  });
};

const notifyTripCancelled = async (driverId, schedule, routeDoc, reason) => {
  if (!driverId) return;
  const meta = buildJourneyMeta(schedule, routeDoc);
  const dep = formatDeparture(schedule?.departureDate);
  await createDriverNotification({
    driverId,
    type: "TRIP_CANCELLED",
    title: "Trip cancelled",
    message: `${meta.journeyLine}${dep ? ` (${dep})` : ""}. ${reason || "This trip has been cancelled."}`,
    scheduleId: schedule?._id,
    meta: {
      ...meta,
      reason: reason || "Cancelled by admin.",
      cancelledAt: new Date().toISOString(),
      action: "OPEN_JOURNEY_LIST",
    },
  });
};

const notifyTripUpdated = async (schedule, routeDoc, hint) => {
  const driverId = schedule?.driverId?._id || schedule?.driverId;
  if (!driverId) return;
  const meta = buildJourneyMeta(schedule, routeDoc);
  await createDriverNotification({
    driverId,
    type: "TRIP_UPDATED",
    title: "Trip details updated",
    message: hint || `${meta.journeyLine} was updated. Check departure time and route.`,
    scheduleId: schedule._id,
    meta: { ...meta, action: "OPEN_JOURNEY" },
  });
};

const notifyTripReassigned = async (driverId, schedule, routeDoc) => {
  const meta = buildJourneyMeta(schedule, routeDoc);
  const dep = formatDeparture(schedule?.departureDate);
  const kind = assignmentKindLabel(schedule);
  await createDriverNotification({
    driverId,
    type: "TRIP_REASSIGNED",
    title: "Trip assigned to you",
    message: `${meta.journeyLine}${dep ? ` · Departs ${dep}` : ""} (${kind}).`,
    scheduleId: schedule._id,
    meta: { ...meta, assignmentKind: "reassigned", action: "OPEN_DUTY" },
  });
};

/**
 * After admin updates a schedule: driver change, cancel, or metadata edits.
 * @param {object} options
 * @param {string} [options.cancelReason] - when status becomes CANCELLED
 */
const handleScheduleUpdateNotifications = async (before, after, options = {}) => {
  if (!before || !after) return;
  const oldDriver = before.driverId?._id || before.driverId;
  const newDriver = after.driverId?._id || after.driverId;
  const oldDriverStr = oldDriver ? String(oldDriver) : "";
  const newDriverStr = newDriver ? String(newDriver) : "";

  const wasCancelled =
    String(after.status || "").toUpperCase() === "CANCELLED" &&
    String(before.status || "").toUpperCase() !== "CANCELLED";

  if (wasCancelled) {
    const reason =
      options.cancelReason ||
      after.cancelReason ||
      after.cancellationReason ||
      before.cancelReason ||
      "Cancelled by admin.";
    const driverToNotify =
      newDriverStr ||
      oldDriverStr ||
      String(after.driverId?._id || after.driverId || before.driverId?._id || before.driverId || "");
    if (driverToNotify) {
      await notifyTripCancelled(driverToNotify, after, after.routeId, String(reason));
    }
    return;
  }

  if (oldDriverStr && newDriverStr && oldDriverStr !== newDriverStr) {
    await notifyTripUnassigned(
      oldDriverStr,
      before,
      before.routeId || after.routeId,
      "Trip reassigned to another driver.",
    );
    await notifyTripReassigned(newDriverStr, after, after.routeId);
    return;
  }

  if (newDriverStr && !oldDriverStr) {
    await notifyTripAssigned(after, after.routeId);
    return;
  }

  const depChanged =
    new Date(before.departureDate || 0).getTime() !==
    new Date(after.departureDate || 0).getTime();
  const arrChanged =
    new Date(before.arrivalDate || 0).getTime() !==
    new Date(after.arrivalDate || 0).getTime();
  const statusChanged =
    String(before.status || "").toUpperCase() !==
    String(after.status || "").toUpperCase();
  const busChanged =
    String(before.busId?._id || before.busId || "") !==
    String(after.busId?._id || after.busId || "");
  const routeChanged =
    String(before.routeId?._id || before.routeId || "") !==
    String(after.routeId?._id || after.routeId || "");

  if (newDriverStr && (depChanged || arrChanged || statusChanged || busChanged || routeChanged)) {
    const parts = [];
    if (depChanged) {
      parts.push(`Departure: ${formatShortDateTime(before.departureDate)} -> ${formatShortDateTime(after.departureDate)}`);
    }
    if (arrChanged) {
      parts.push(`Arrival: ${formatShortDateTime(before.arrivalDate)} -> ${formatShortDateTime(after.arrivalDate)}`);
    }
    if (statusChanged) {
      parts.push(`Status: ${statusLabel(before.status)} -> ${statusLabel(after.status)}`);
    }
    if (busChanged) {
      parts.push("Bus assignment updated.");
    }
    if (routeChanged) {
      parts.push("Route updated.");
    }
    await notifyTripUpdated(
      after,
      after.routeId,
      parts.length
        ? `Trip update: ${parts.join(" ")}`
        : `Updated schedule: ${formatDeparture(after.departureDate)}.`,
    );
  }
};

module.exports = {
  buildJourneyMeta,
  createDriverNotification,
  notifyTripAssigned,
  notifyTripReassigned,
  notifyTripRescheduled,
  notifyTripCancelled,
  notifyTripUnassigned,
  notifyTripUpdated,
  handleScheduleUpdateNotifications,
};
