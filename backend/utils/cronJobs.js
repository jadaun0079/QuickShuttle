const { ENABLED_SCHEDULE_FILTER, isScheduleEnabled } = require('./scheduleVisibility');
const cron = require("node-cron");
const JourneyInstance = require("../models/JourneyInstance");
const Schedule = require("../models/Schedule");
const { completeOverdueJourneys } = require("./completeOverdueJourneys");
const SystemSetting = require("../models/SystemSetting");
const {
  generateInstancesForSchedule,
} = require("./generateInstancesForSchedule");
const {
  getAdminVoiceCallStatus,
  makeAdminVoiceCall,
  makeAdminWhatsAppAlert,
} = require("./msg91Helper");
const {
  DUTY_ESCALATION_CHANNEL,
  isDutyEscalationChannel,
} = require('../constants/dutyEscalation');
const { createDriverNotification } = require("./driverNotificationHelper");
const {
  getDutyAlertResponseWindowSecs,
  getDutyAlertScheduledAt,
  getJourneyDutyWindow,
} = require("./dutyAlertWindow");

// ═══════════════════════════════════════════════════════════════════════════════
//  DUTY STATUS STATE MACHINE — Enterprise Fleet Alert Engine
// ═══════════════════════════════════════════════════════════════════════════════

const DUTY = Object.freeze({
  PENDING: "PENDING",
  ALERT_1: "ALERT_1",
  ALERT_2: "ALERT_2",
  ALERT_3: "ALERT_3",
  ESCALATED: "ESCALATED",
  ACCEPTED: "ACCEPTED",
  CANCELLED_BY_SYSTEM: "CANCELLED_BY_SYSTEM",
  COMPLETED: "COMPLETED",
});


const ALERT_1_TRIGGER_MIN = 30;
const ALERT_GAP_MIN = 2;
const RESPONSE_WINDOW_SECS = getDutyAlertResponseWindowSecs();
const ESCALATION_DELAY_MS = 20 * 1000;
const DUTY_ENGINE_INTERVAL_MS = 1000;
const MSG91_CONFIG_RETRY_MS = 5 * 60 * 1000;
const MSG91_TRANSIENT_RETRY_MS = ESCALATION_DELAY_MS;
const MSG91_CALL_CLAIM_TIMEOUT_MS = 45 * 1000;
const MSG91_CONFIG_ERROR_CODES = new Set([
  "MSG91_AUTH",
  "MSG91_CALLER_ID",
  "MSG91_CONFIG",
  "MSG91_FLOW",
  "MSG91_TEMPLATE",
]);

// T-15 Kill Switch: auto-cancel if journey never started
const KILL_SWITCH_MIN = 15;

const LOOKAHEAD_WINDOW_MIN = 180;
const LOOKBACK_WINDOW_MIN = 60;

const TERMINAL_STATUSES = [
  DUTY.ACCEPTED,
  DUTY.COMPLETED,
  DUTY.CANCELLED_BY_SYSTEM,
];
const ALERT_STATUSES = new Set([
  DUTY.ALERT_1,
  DUTY.ALERT_2,
  DUTY.ALERT_3,
  DUTY.ESCALATED,
]);
const PENDING_CALL_STATUSES = new Set([
  "initiated",
  "pending",
  "processing",
  "queued",
  "unknown",
]);

let isDutyCronRunning = false;
let isRecurringSyncRunning = false;
let lastRecurringSyncAt = 0;
let isStaleCleanupRunning = false;

const RECURRING_SYNC_INTERVAL_MS = 5 * 60 * 1000;
const RECURRING_INSTANCE_WINDOW_DAYS = 21;

// ─── Utility helpers ──────────────────────────────────────────────────────────

const toId = (v) => (v == null ? "" : String(v?._id ?? v));

const hasReachedBeforeDeparture = (departureDate, now, minutesBefore) =>
  now.getTime() >=
  new Date(departureDate).getTime() - minutesBefore * 60_000;

const routeLabel = (s) =>
  s?.routeId?.routeName ||
  `${s?.routeId?.source?.name || "Start"} → ${s?.routeId?.destination?.name || "End"}`;

const getScheduledAlertAt = (instance, attempt) =>
  getDutyAlertScheduledAt(
    instance?.plannedDepartureTime,
    attempt,
    ALERT_1_TRIGGER_MIN,
    ALERT_GAP_MIN,
  );

const shouldEscalateOfflineDriverAtFirstAlert = (instance) =>
  Boolean(instance?.driverId && instance.driverId.isOnline === false);

// ─── Socket emitters ──────────────────────────────────────────────────────────

const emitStatusUpdated = (instance, source) => {
  try {
    const { getIO } = require("./socket");
    const io = getIO();
    const masterId = toId(instance?.scheduleId);
    const instanceId = toId(instance?._id);
    if (!masterId || !instanceId) return;

    const payload = {
      scheduleId: masterId,
      journeyInstanceId: instanceId,
      journeyStatus: String(instance?.status || "SCHEDULED").toUpperCase(),
      driverId: toId(instance?.driverId),
      dutyStatus: String(instance?.dutyStatus || DUTY.PENDING),
      attemptCount: Number(instance?.attemptCount) || 0,
      lastAlertSentAt: instance?.lastAlertSentAt
        ? new Date(instance.lastAlertSentAt).toISOString()
        : null,
      source,
      updatedAt: new Date().toISOString(),
    };

    io.to("admin_room").emit("schedule:duty_status_updated", payload);
    io.emit("schedule:duty_status_updated", payload);
  } catch (_) {
    /* socket is best-effort */
  }
};

const syncRecurringJourneyInstances = async (now) => {
  const nowMs = now.getTime();
  if (isRecurringSyncRunning) return;
  if (nowMs - lastRecurringSyncAt < RECURRING_SYNC_INTERVAL_MS) return;

  isRecurringSyncRunning = true;
  try {
    const recurringMasters = await Schedule.find({
      ...ENABLED_SCHEDULE_FILTER,
      isRecurring: true,
      status: "ACTIVE",
    }).select(
      "_id routeId busId driverId departureDate arrivalDate recurringDays validFrom validUntil status",
    );

    if (!recurringMasters.length) {
      lastRecurringSyncAt = nowMs;
      return;
    }

    await Promise.all(
      recurringMasters.map((schedule) =>
        generateInstancesForSchedule(schedule, {
          windowDays: RECURRING_INSTANCE_WINDOW_DAYS,
          referenceDate: now,
        }).catch((err) => {
          console.error(
            `[CRON] Recurring instance generation failed for ${schedule._id}:`,
            err.message,
          );
          return null;
        }),
      ),
    );

    lastRecurringSyncAt = nowMs;
  } finally {
    isRecurringSyncRunning = false;
  }
};

const emitDutyAlert = (instance, attempt) => {
  const driverId = instance?.driverId?._id || instance?.driverId;
  if (!driverId) return false;
  const alertWindow = getJourneyDutyWindow(instance);
  if (!alertWindow.active) return false;

  try {
    const { getIO } = require("./socket");
    const io = getIO();
    const eventName = `duty:alert_${attempt}`;
    const payload = {
      scheduleId: instance._id,
      driverId,
      source: instance.routeId?.source?.name || "Starting Point",
      destination: instance.routeId?.destination?.name || "Destination",
      routeName: routeLabel(instance),
      busName: instance.busId?.busName || "Bus",
      busNumber: instance.busId?.busNumber || "Unknown",
      departureTime: instance.plannedDepartureTime,
      attempt,
      responseWindowSecs: alertWindow.responseWindowSecs,
      remainingResponseSecs: alertWindow.remainingSeconds,
      alertSentAt: alertWindow.alertSentAt,
      alertExpiresAt: alertWindow.alertExpiresAt,
      serverNow: alertWindow.serverNow,
    };

    io.to(`driver_${driverId}`).emit(eventName, payload);
    return true;
  } catch (_) {
    return false;
  }
};

const emitJourneyCancelled = (instance) => {
  try {
    const { getIO } = require("./socket");
    const io = getIO();
    const instanceId = toId(instance?._id);
    const masterId = toId(instance?.scheduleId);
    const driverId = instance?.driverId?._id || instance?.driverId;
    const adminPayload = {
      masterScheduleId: masterId,
      journeyInstanceId: instanceId,
      scheduleId: instanceId,
      journeyStatus: "CANCELLED",
      dutyStatus: DUTY.CANCELLED_BY_SYSTEM,
      reason: "T-15 Kill Switch: driver never started",
      updatedAt: new Date().toISOString(),
    };
    io.to("admin_room").emit("journey:auto_cancelled", adminPayload);
    if (driverId) {
      io.to(`driver_${driverId}`).emit("journey:auto_cancelled", {
        scheduleId: instanceId,
        message: "Journey was auto-cancelled because it was not started in time.",
      });
    }
  } catch (_) {
    /* best-effort */
  }
};

// ─── Persistence ──────────────────────────────────────────────────────────────

const persist = async (instance, patch, source) => {
  const prev = {
    dutyStatus: instance.dutyStatus,
    attemptCount: instance.attemptCount,
    lastAlertSentAt: instance.lastAlertSentAt?.getTime?.() ?? null,
  };

  for (const [k, v] of Object.entries(patch)) {
    instance[k] = v;
  }
  await instance.save();

  const changed =
    prev.dutyStatus !== instance.dutyStatus ||
    prev.attemptCount !== instance.attemptCount ||
    prev.lastAlertSentAt !== (instance.lastAlertSentAt?.getTime?.() ?? null);

  if (changed) emitStatusUpdated(instance, source);
};

const syncOneOffMasterDutyState = async (instance, patch) => {
  const masterScheduleId = instance?.scheduleId?._id || instance?.scheduleId;
  if (!masterScheduleId) return;

  const masterPatch = {};
  if (patch.dutyStatus !== undefined) masterPatch.dutyStatus = patch.dutyStatus;
  if (patch.attemptCount !== undefined) masterPatch.attemptCount = patch.attemptCount;
  if (patch.lastAlertSentAt !== undefined) {
    masterPatch.lastAlertSentAt = patch.lastAlertSentAt;
  }
  if (patch.status === "CANCELLED") masterPatch.status = "CANCELLED";
  if (!Object.keys(masterPatch).length) return;

  await Schedule.updateOne(
    {
      _id: masterScheduleId,
      isRecurring: { $ne: true },
      ...(patch.dutyStatus !== DUTY.ACCEPTED ? { dutyStatus: { $ne: DUTY.ACCEPTED } } : {}),
    },
    { $set: masterPatch },
  ).exec();
};

const claimInstanceTransition = async (instance, guard, patch, source) => {
  const updated = await JourneyInstance.findOneAndUpdate(
    { _id: instance._id, ...guard },
    { $set: patch },
    { returnDocument: "after" },
  ).exec();

  if (!updated) return false;

  for (const [k, v] of Object.entries(patch)) {
    instance[k] = v;
  }
  await syncOneOffMasterDutyState(instance, patch);
  emitStatusUpdated(instance, source);
  return true;
};

// ─── Admin escalation delivery ────────────────────────────────────────────────

const getDutyEscalationChannel = async () => {
  try {
    const settings = await SystemSetting.findOne()
      .select("dutyEscalationChannel")
      .lean();
    const channel = String(settings?.dutyEscalationChannel || "").toUpperCase();
    return isDutyEscalationChannel(channel)
      ? channel
      : DUTY_ESCALATION_CHANNEL.CALL;
  } catch (error) {
    console.error(
      `[CRON] Failed to load duty escalation channel; using CALL: ${error.message}`,
    );
    return DUTY_ESCALATION_CHANNEL.CALL;
  }
};

const formatDutyTime = (value) => {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Unknown";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: process.env.SERVICE_TIME_ZONE || "Asia/Kolkata",
    }).format(date);
  } catch (_) {
    return date.toISOString();
  }
};

const callOwner = async (instance, reason) => {
  const phone = String(process.env.ADMIN_PHONE_NUMBER || "").trim();
  if (!phone) {
    console.error("[CRON] ADMIN_PHONE_NUMBER is not configured; escalation call skipped.");
    return {
      success: false,
      pending: false,
      sid: null,
      status: "not-configured",
      errorCode: "MSG91_CONFIG",
      errorMessage: "ADMIN_PHONE_NUMBER is not configured.",
    };
  }
  return makeAdminVoiceCall(
    phone,
    instance?.driverId?.name || "Driver",
    instance?.busId?.busNumber || "Unknown",
    reason,
    routeLabel(instance),
  );
};

const messageOwner = async (instance, reason) => {
  const phone = String(
    process.env.ADMIN_WHATSAPP_NUMBER || process.env.ADMIN_PHONE_NUMBER || "",
  ).trim();
  if (!phone) {
    console.error(
      "[CRON] ADMIN_WHATSAPP_NUMBER is not configured; WhatsApp escalation skipped.",
    );
    return {
      success: false,
      pending: false,
      sid: null,
      status: "not-configured",
      errorCode: "MSG91_CONFIG",
      errorMessage: "ADMIN_WHATSAPP_NUMBER is not configured.",
    };
  }
  return makeAdminWhatsAppAlert(phone, {
    driverName: instance?.driverId?.name || "Driver",
    driverPhone: instance?.driverId?.phone || "Not available",
    busName: instance?.busId?.busName || "Unknown",
    busNumber: instance?.busId?.busNumber || "Unknown",
    busTiming: formatDutyTime(instance?.plannedDepartureTime),
    routeName: routeLabel(instance),
    reason,
  });
};

const attemptEscalationDelivery = async (
  instance,
  now,
  reason = "Driver did not accept duty within the 15-minute acceptance window",
) => {
  const staleClaimBefore = new Date(now.getTime() - MSG91_CALL_CLAIM_TIMEOUT_MS);
  const claimed = await JourneyInstance.findOneAndUpdate(
    {
      _id: instance._id,
      dutyStatus: { $nin: [DUTY.ACCEPTED, DUTY.COMPLETED] },
      $and: [
        {
          $or: [
            { escalationCallPlacedAt: null },
            { escalationCallSid: null },
          ],
        },
        {
          $or: [
            { escalationCallInFlightAt: null },
            { escalationCallInFlightAt: { $lte: staleClaimBefore } },
          ],
        },
        { $or: [{ escalationCallNextRetryAt: null }, { escalationCallNextRetryAt: { $lte: now } }] },
      ],
    },
    { $set: { escalationCallInFlightAt: now } },
    { returnDocument: "after" },
  ).exec();
  if (!claimed) return false;

  const channel = await getDutyEscalationChannel();
  const callAttemptCount = Number(instance.escalationCallAttemptCount) || 0;
  const currentStatus = String(instance.escalationCallStatus || "").toLowerCase();
  const hasPendingCall =
    channel === DUTY_ESCALATION_CHANNEL.CALL &&
    (!instance.escalationChannel ||
      instance.escalationChannel === DUTY_ESCALATION_CHANNEL.CALL) &&
    Boolean(instance.escalationCallSid) &&
    PENDING_CALL_STATUSES.has(currentStatus);
  const result = hasPendingCall
    ? await getAdminVoiceCallStatus(instance.escalationCallSid)
    : channel === DUTY_ESCALATION_CHANNEL.WHATSAPP
      ? await messageOwner(instance, reason)
      : await callOwner(instance, reason);
  const placed = result.success === true;
  const nextAttemptCount = hasPendingCall
    ? callAttemptCount
    : callAttemptCount + 1;
  const retryDelayMs = MSG91_CONFIG_ERROR_CODES.has(String(result.errorCode || ""))
    ? MSG91_CONFIG_RETRY_MS
    : MSG91_TRANSIENT_RETRY_MS;

  await persist(
    instance,
    {
      escalationCallAttemptCount: nextAttemptCount,
      escalationCallPlacedAt: placed ? now : null,
      escalationCallSid: result.sid || null,
      escalationCallStatus: result.status || null,
      escalationCallErrorCode: result.errorCode || null,
      escalationCallErrorMessage: result.errorMessage || null,
      escalationCallNextRetryAt: placed
        ? null
        : new Date(now.getTime() + retryDelayMs),
      escalationCallInFlightAt: null,
      escalationChannel: channel,
    },
    placed ? "cron/escalation-delivered" : "cron/escalation-retry",
  );
  return placed;
};

// ═══════════════════════════════════════════════════════════════════════════════
//  CORE STATE MACHINE — runs once per minute per eligible schedule
// ═══════════════════════════════════════════════════════════════════════════════

const notifyDutyAlert = async (instance, attempt) => {
  const driverId = instance?.driverId?._id || instance?.driverId;
  if (!driverId) return;
  const current = await JourneyInstance.findById(instance._id).lean();
  if (!current || !getJourneyDutyWindow(current).active) return;
  const instanceId = toId(instance._id);
  await createDriverNotification({
    driverId,
    type: "DUTY_ALERT",
    title: `Duty alert ${attempt}`,
    message: `${routeLabel(instance)} departs soon. Please accept your duty.`,
    scheduleId: instance._id,
    dedupeKey: `duty:${instanceId}:attempt:${attempt}`,
    meta: {
      scheduleId: instanceId,
      journeyInstanceId: instanceId,
      masterScheduleId: toId(instance.scheduleId),
      attempt,
      routeName: routeLabel(instance),
      departureAt: instance.plannedDepartureTime,
      action: "OPEN_DUTY",
    },
  });
};

const notifyAutoCancelled = async (instance, message) => {
  const driverId = instance?.driverId?._id || instance?.driverId;
  if (!driverId) return;
  const instanceId = toId(instance._id);
  await createDriverNotification({
    driverId,
    type: "TRIP_AUTO_CANCELLED",
    title: "Trip auto-cancelled",
    message,
    scheduleId: instance._id,
    dedupeKey: `auto-cancel:${instanceId}`,
    meta: {
      scheduleId: instanceId,
      journeyInstanceId: instanceId,
      masterScheduleId: toId(instance.scheduleId),
      routeName: routeLabel(instance),
      action: "OPEN_JOURNEY",
    },
  });
};

const processInstance = async (instance, now) => {
  if (instance?.scheduleId?.isEnabled === false) return;
  const status = String(instance.status || "");
  const duty = String(instance.dutyStatus || DUTY.PENDING);

  // ── Already terminal statuses ──────────────────────────────────────────────
  if (status === "COMPLETED" || status === "CANCELLED") {
    if (duty !== DUTY.COMPLETED && duty !== DUTY.CANCELLED_BY_SYSTEM) {
      await persist(
        instance,
        { dutyStatus: DUTY.COMPLETED },
        "cron/terminal",
      );
    }
    return;
  }

  if (status === "ONGOING" || status === "IN_TRANSIT" || status === "HALTED_AT_STOP") {
    if (duty !== DUTY.ACCEPTED && duty !== DUTY.COMPLETED) {
      await persist(instance, { dutyStatus: DUTY.ACCEPTED }, "cron/ongoing");
    }
    return;
  }

  if (status === "EMERGENCY") return;

  if (status !== "SCHEDULED") return;

  const masterScheduleRef = instance?.scheduleId?._id || instance?.scheduleId;
  if (masterScheduleRef && duty !== DUTY.ACCEPTED) {
    const masterSchedule = await Schedule.findById(masterScheduleRef)
      .select("dutyStatus isRecurring")
      .lean();
    if (
      masterSchedule?.isRecurring !== true &&
      String(masterSchedule?.dutyStatus || "").toUpperCase() === DUTY.ACCEPTED
    ) {
      await persist(instance, { dutyStatus: DUTY.ACCEPTED }, "cron/heal-accepted");
      return;
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  T-15 KILL SWITCH — auto-cancel only when duty was never accepted
  // ══════════════════════════════════════════════════════════════════════════
  if (
    hasReachedBeforeDeparture(instance.plannedDepartureTime, now, KILL_SWITCH_MIN) &&
    duty !== DUTY.ACCEPTED
  ) {
    const claimed = await claimInstanceTransition(
      instance,
      {
        status: "SCHEDULED",
        dutyStatus: { $ne: DUTY.ACCEPTED },
      },
      {
        status: "CANCELLED",
        dutyStatus: DUTY.CANCELLED_BY_SYSTEM,
      },
      "cron/kill-switch",
    );
    if (!claimed) return;
    emitJourneyCancelled(instance);
    await notifyAutoCancelled(
      instance,
      "This journey was auto-cancelled because duty was not accepted within 15 minutes.",
    );
    try {
      const { refundConfirmedBookingsForCancelledTrip } = require("./tripCancellationRefunds");
      await refundConfirmedBookingsForCancelledTrip(
        instance._id,
        "Trip auto-cancelled because driver did not accept duty on time.",
      );
    } catch (_) { /* ignore */ }
    await attemptEscalationDelivery(instance, now);
    return;
  }

  // ── Still far from departure — ensure PENDING / attempt ladder restart ────
  if (!hasReachedBeforeDeparture(instance.plannedDepartureTime, now, ALERT_1_TRIGGER_MIN)) {
    const attemptCount = Number(instance.attemptCount) || 0;
    if (ALERT_STATUSES.has(duty) || (duty === DUTY.PENDING && attemptCount > 0)) {
      await persist(
        instance,
        {
          dutyStatus: DUTY.PENDING,
          lastAlertSentAt: null,
          attemptCount: 0,
          escalationCallPlacedAt: null,
          escalationCallAttemptCount: 0,
          escalationCallSid: null,
          escalationCallStatus: null,
          escalationCallErrorCode: null,
          escalationCallErrorMessage: null,
          escalationCallNextRetryAt: null,
          escalationCallInFlightAt: null,
          escalationChannel: null,
        },
        "cron/reset",
      );
    }
    return;
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  ALERT LADDER — PENDING → ALERT_1 → ALERT_2 → ALERT_3 → ESCALATED
  // ══════════════════════════════════════════════════════════════════════════

  // Attempt 1 — T-30
  if (
    duty === DUTY.PENDING &&
    hasReachedBeforeDeparture(instance.plannedDepartureTime, now, ALERT_1_TRIGGER_MIN)
  ) {
    const alertSentAt = getScheduledAlertAt(instance, 1);
    if (!alertSentAt) return;
    const claimed = await claimInstanceTransition(
      instance,
      { status: "SCHEDULED", dutyStatus: DUTY.PENDING },
      { dutyStatus: DUTY.ALERT_1, lastAlertSentAt: alertSentAt, attemptCount: 1 },
      "cron/alert-1",
    );
    if (!claimed) return;
    if (getJourneyDutyWindow(instance, now).active) {
      emitDutyAlert(instance, 1);
      await notifyDutyAlert(instance, 1);
    }
    if (shouldEscalateOfflineDriverAtFirstAlert(instance)) {
      await attemptEscalationDelivery(
        instance,
        now,
        "Driver was offline at the first duty alert",
      );
    }
    return;
  }

  // Attempt 2 — T-28
  if (duty === DUTY.ALERT_1) {
    if (
      hasReachedBeforeDeparture(
        instance.plannedDepartureTime,
        now,
        ALERT_1_TRIGGER_MIN - ALERT_GAP_MIN,
      )
    ) {
      const alertSentAt = getScheduledAlertAt(instance, 2);
      if (!alertSentAt) return;
      const claimed = await claimInstanceTransition(
        instance,
        { status: "SCHEDULED", dutyStatus: DUTY.ALERT_1 },
        { dutyStatus: DUTY.ALERT_2, lastAlertSentAt: alertSentAt, attemptCount: 2 },
        "cron/alert-2",
      );
      if (!claimed) return;
      if (getJourneyDutyWindow(instance, now).active) {
        emitDutyAlert(instance, 2);
        await notifyDutyAlert(instance, 2);
      }
    }
    return;
  }

  // Attempt 3 — T-26
  if (duty === DUTY.ALERT_2) {
    if (
      hasReachedBeforeDeparture(
        instance.plannedDepartureTime,
        now,
        ALERT_1_TRIGGER_MIN - ALERT_GAP_MIN * 2,
      )
    ) {
      const alertSentAt = getScheduledAlertAt(instance, 3);
      if (!alertSentAt) return;
      const claimed = await claimInstanceTransition(
        instance,
        { status: "SCHEDULED", dutyStatus: DUTY.ALERT_2 },
        {
          dutyStatus: DUTY.ALERT_3,
          lastAlertSentAt: alertSentAt,
          attemptCount: 3,
          escalationCallPlacedAt: null,
          escalationCallAttemptCount: 0,
          escalationCallSid: null,
          escalationCallStatus: null,
          escalationCallErrorCode: null,
          escalationCallErrorMessage: null,
          escalationCallNextRetryAt: null,
          escalationCallInFlightAt: null,
          escalationChannel: null,
        },
        "cron/alert-3",
      );
      if (!claimed) return;
      if (getJourneyDutyWindow(instance, now).active) {
        emitDutyAlert(instance, 3);
        await notifyDutyAlert(instance, 3);
      }
    }
    return;
  }

  if (duty === DUTY.ALERT_3 && now.getTime() >=
      getScheduledAlertAt(instance, 3).getTime() + ESCALATION_DELAY_MS) {
    const claimed = await claimInstanceTransition(instance,
      { status: "SCHEDULED", dutyStatus: DUTY.ALERT_3 },
      { dutyStatus: DUTY.ESCALATED }, "cron/escalated");
    if (!claimed) return;
    await attemptEscalationDelivery(instance, now, "Driver missed all three duty alerts");
    return;
  }
  if (duty === DUTY.ESCALATED) {
    await attemptEscalationDelivery(instance, now, "Driver missed all three duty alerts");
  }
};

// ─── Main processing loop ─────────────────────────────────────────────────────

const processDutySchedules = async (now) => {
  const lookahead = new Date(now.getTime() + LOOKAHEAD_WINDOW_MIN * 60_000);
  const lookback = new Date(now.getTime() - LOOKBACK_WINDOW_MIN * 60_000);

  const instances = await JourneyInstance.find({
    plannedDepartureTime: { $gte: lookback, $lte: lookahead },
    dutyStatus: { $nin: TERMINAL_STATUSES },
    status: { $in: ["SCHEDULED", "ONGOING"] },
  })
    .populate("driverId", "name phone isOnline")
    .populate("routeId", "routeName source destination")
    .populate("busId", "busName busNumber")
    .populate("scheduleId", "isEnabled")
    .exec();

  await Promise.allSettled(
    instances.map((instance) =>
      processInstance(instance, now).catch((err) =>
        console.error(
          `[CRON] Error processing journey instance ${instance._id}:`,
          err.message,
        ),
      ),
    ),
  );
};

// ═══════════════════════════════════════════════════════════════════════════════
//  STALE TRIP CLEANUP — cancel past-SCHEDULED instances admin never started
// ═══════════════════════════════════════════════════════════════════════════════

// Grace period: 30 minutes after scheduled departure before we auto-cancel.
// This gives the cron kill-switch (T-15) a chance to run first via the duty engine.
const STALE_GRACE_MINUTES = 30;
const ACCEPTED_START_GRACE_MINUTES = 8 * 60;

/**
 * Bulk-cancels every JourneyInstance that is still SCHEDULED but whose
 * plannedDepartureTime is more than STALE_GRACE_MINUTES in the past.
 * Emits socket events so the admin dashboard updates in real-time.
 */
const cancelStaleScheduledInstances = async () => {
  if (isStaleCleanupRunning) return;
  isStaleCleanupRunning = true;
  try {
    const nowMs = Date.now();
    const unacceptedCutoff = new Date(nowMs - STALE_GRACE_MINUTES * 60_000);
    const acceptedCutoff = new Date(nowMs - ACCEPTED_START_GRACE_MINUTES * 60_000);

    const stale = await JourneyInstance.find({
      status: "SCHEDULED",
      dutyStatus: { $nin: [DUTY.COMPLETED, DUTY.CANCELLED_BY_SYSTEM] },
      $or: [
        {
          dutyStatus: { $ne: DUTY.ACCEPTED },
          plannedDepartureTime: { $lt: unacceptedCutoff },
        },
        {
          dutyStatus: DUTY.ACCEPTED,
          plannedDepartureTime: { $lt: acceptedCutoff },
        },
      ],
    })
      .select("_id scheduleId driverId plannedDepartureTime dutyStatus")
      .populate("scheduleId", "dutyStatus isRecurring isEnabled")
      .lean();

    const cancellable = stale.filter((instance) => {
      if (!isScheduleEnabled(instance.scheduleId)) return false;
      const instanceDuty = String(instance?.dutyStatus || "").toUpperCase();
      const scheduleDuty = String(instance?.scheduleId?.dutyStatus || "").toUpperCase();
      if (instanceDuty === DUTY.ACCEPTED) return true;
      if (instance?.scheduleId?.isRecurring === true) return true;
      return scheduleDuty !== DUTY.ACCEPTED;
    });

    if (!cancellable.length) return;

    const ids = cancellable.map((i) => i._id);
    await JourneyInstance.updateMany(
      { _id: { $in: ids } },
      { $set: { status: "CANCELLED", dutyStatus: DUTY.CANCELLED_BY_SYSTEM } },
    );

    // Emit socket notification for each cancelled instance
    cancellable.forEach((instance) => {
      try {
        const { getIO } = require("./socket");
        const io = getIO();
        const payload = {
          journeyInstanceId: toId(instance._id),
          masterScheduleId: toId(instance.scheduleId),
          journeyStatus: "CANCELLED",
          dutyStatus: DUTY.CANCELLED_BY_SYSTEM,
          reason: "Stale cleanup: trip passed without driver acceptance",
          updatedAt: new Date().toISOString(),
        };
        io.to("admin_room").emit("journey:auto_cancelled", payload);
        if (instance.driverId) {
          io.to(`driver_${toId(instance.driverId)}`).emit("journey:auto_cancelled", {
            scheduleId: toId(instance._id),
            message: "This journey was auto-cancelled because it was not started on time.",
          });
        }
      } catch (_) { /* socket is best-effort */ }
    });
    await Promise.allSettled(
      cancellable.map((instance) =>
        notifyAutoCancelled(
          instance,
          "This journey was auto-cancelled because it was not started on time.",
        ),
      ),
    );
    try {
      const { refundConfirmedBookingsForCancelledTrip } = require("./tripCancellationRefunds");
      await Promise.allSettled(
        cancellable.map((instance) =>
          refundConfirmedBookingsForCancelledTrip(
            instance._id,
            "Trip auto-cancelled: trip passed without driver acceptance.",
          ),
        ),
      );
    } catch (_) { /* ignore */ }

    console.log(`[CRON] Stale cleanup: cancelled ${cancellable.length} missed trip instance(s).`);
  } catch (err) {
    console.error("[CRON] Stale cleanup error:", err.message);
  } finally {
    isStaleCleanupRunning = false;
  }
};

// ─── Init ─────────────────────────────────────────────────────────────────────

const initCronJobs = () => {
  let completingOverdue = false;
  const runOverdueCleanup = async () => {
    if (completingOverdue) return;
    completingOverdue = true;
    try {
      await completeOverdueJourneys();
    } catch (error) {
      console.error("[CRON] Overdue journey completion failed:", error.message);
    } finally {
      completingOverdue = false;
    }
  };
  cron.schedule("* * * * *", runOverdueCleanup);
  setImmediate(runOverdueCleanup);
  // Every-minute: duty alerts only (lean — no heavy recurring sync)
  const runDutyEngine = async () => {
    if (isDutyCronRunning) return;
    isDutyCronRunning = true;
    try {
      await processDutySchedules(new Date());
    } catch (err) {
      console.error("[CRON] Duty engine error:", err.message);
    } finally {
      isDutyCronRunning = false;
    }
  };

  setInterval(runDutyEngine, DUTY_ENGINE_INTERVAL_MS);
  setImmediate(runDutyEngine);

  // Every 5 minutes: recurring instance generation (separate, not inside minute cron)
  cron.schedule("*/5 * * * *", async () => {
    try {
      await syncRecurringJourneyInstances(new Date());
    } catch (err) {
      console.error("[CRON] Recurring sync error:", err.message);
    }
  });

  // Nightly at 00:05 — cancel any stale trips the duty engine missed
  cron.schedule("* * * * *", () => cancelStaleScheduledInstances());
  cron.schedule("5 0 * * *", () => cancelStaleScheduledInstances());

  // Every 15 minutes — process trip-cancel refunds after the 24h hold window
  const runDeferredTripCancelRefunds = async () => {
    try {
      const {
        processDueTripCancellationRefunds,
      } = require("./tripCancellationRefunds");
      const results = await processDueTripCancellationRefunds({ limit: 50 });
      if (results.length) {
        console.log(
          `[CRON] Deferred trip-cancel refunds processed: ${results.length}`,
        );
      }
    } catch (err) {
      console.error("[CRON] Deferred trip-cancel refund error:", err.message);
    }
  };
  cron.schedule("*/15 * * * *", runDeferredTripCancelRefunds);
  setImmediate(runDeferredTripCancelRefunds);

  // Also run once on startup to clean up any backlog from previous server restarts
  setImmediate(() => cancelStaleScheduledInstances());

  console.log("[CRON] Duty alert engine initialized (1-second intervals).");
  console.log("[CRON] Recurring instance sync initialized (5-minute intervals).");
  console.log("[CRON] Stale-trip cleanup scheduled (1-minute intervals + nightly safety + startup).");
  console.log("[CRON] Deferred trip-cancel refunds scheduled (15-minute intervals + startup).");
};

module.exports = {
  initCronJobs,
  processInstance,
  shouldEscalateOfflineDriverAtFirstAlert,
  dutyTimeline: Object.freeze({
    alert1MinutesBefore: ALERT_1_TRIGGER_MIN,
    alert2MinutesBefore: ALERT_1_TRIGGER_MIN - ALERT_GAP_MIN,
    alert3MinutesBefore: ALERT_1_TRIGGER_MIN - ALERT_GAP_MIN * 2,
    escalationResponseWindowSeconds: ESCALATION_DELAY_MS / 1000,
  }),
};
