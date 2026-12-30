const DriverNotification = require("../models/DriverNotification");
const { createDriverNotification } = require("./driverNotificationHelper");

const LATE_STOP_GRACE_MINUTES = Math.max(
  1,
  Number(process.env.DRIVER_STOP_LATE_GRACE_MINUTES) || 5,
);

const toId = (value) => (value == null ? "" : String(value?._id || value));

const stopName = (stop, index) =>
  String(stop?.displayStopName || stop?.stopName || stop?.name || "").trim() ||
  `Stop ${Number(index) + 1}`;

const cumulativeMinutesToStop = (stops, targetIndex) =>
  stops.slice(0, targetIndex + 1).reduce((sum, stop, index) => {
    if (index === 0) return sum;
    return sum + Math.max(0, Math.round(Number(stop?.time_from_prev_mins) || 0));
  }, 0);

const resolveDeparture = (schedule, instance) =>
  instance?.plannedDepartureTime || schedule?.departureDate || null;

const maybeNotifyLateForNextStop = async ({ schedule, instance = null, now = new Date() }) => {
  const driverId = schedule?.driverId?._id || schedule?.driverId;
  const scheduleId = toId(schedule?._id);
  if (!driverId || !scheduleId) return null;

  const status = String(schedule?.status || instance?.status || "").toUpperCase();
  if (!["IN_TRANSIT", "HALTED_AT_STOP", "ONGOING"].includes(status)) return null;

  const stops = Array.isArray(schedule?.routeId?.stops) ? schedule.routeId.stops : [];
  if (stops.length < 2) return null;

  const currentIndex = Math.max(
    0,
    Math.min(Number(schedule?.current_stop_index) || 0, stops.length - 1),
  );
  if (currentIndex >= stops.length - 1) return null;

  const departure = resolveDeparture(schedule, instance);
  const depMs = departure ? new Date(departure).getTime() : NaN;
  if (!Number.isFinite(depMs)) return null;

  const expectedMs =
    depMs + cumulativeMinutesToStop(stops, currentIndex) * 60_000;
  const lateByMin = Math.floor((now.getTime() - expectedMs) / 60_000);
  if (lateByMin < LATE_STOP_GRACE_MINUTES) return null;

  const existing = await DriverNotification.findOne({
    driverId,
    type: "STOP_DELAYED",
    scheduleId,
    "meta.stopIndex": currentIndex,
  })
    .select("_id")
    .lean();
  if (existing) return null;

  const targetStopName = stopName(stops[currentIndex], currentIndex);
  return createDriverNotification({
    driverId,
    type: "STOP_DELAYED",
    title: "Stop delay reminder",
    message: `You are running about ${lateByMin} min late for ${targetStopName}. Please update progress safely.`,
    scheduleId,
    meta: {
      scheduleId,
      journeyInstanceId: toId(instance?._id),
      stopIndex: currentIndex,
      stopName: targetStopName,
      lateByMin,
      expectedAt: new Date(expectedMs).toISOString(),
      action: "OPEN_JOURNEY",
    },
  });
};

module.exports = {
  maybeNotifyLateForNextStop,
};
