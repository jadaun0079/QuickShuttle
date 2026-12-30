export const weekDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const weekDayByIndex = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const SELECTED_INSTANCE_STORAGE_KEY = "quickshuttle:selectedScheduleInstances";

const scheduleCreatedTime = (schedule) => {
  const time = new Date(schedule.createdAt ?? "").getTime();
  if (Number.isFinite(time)) return time;
  const id = String(schedule._id || "");
  return /^[a-f\d]{24}$/i.test(id) ? Number.parseInt(id.slice(0, 8), 16) * 1000 : 0;
};

export const sortSchedulesForDisplay = (schedules) => [...schedules].sort((a, b) =>
  Number(a.isEnabled === false) - Number(b.isEnabled === false) ||
  scheduleCreatedTime(b) - scheduleCreatedTime(a),
);

export const loadSelectedInstanceMap = () => {
  try {
    const raw =
      typeof window !== "undefined"
        ? window.localStorage.getItem(SELECTED_INSTANCE_STORAGE_KEY)
        : "";
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed?.dateKey === getNowDateInput() && parsed?.selections
      ? parsed.selections
      : {};
  } catch {
    return {};
  }
};

export const saveSelectedInstanceMap = (value) => {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      SELECTED_INSTANCE_STORAGE_KEY,
      JSON.stringify({ dateKey: getNowDateInput(), selections: value || {} }),
    );
  } catch {
    /* best-effort only */
  }
};

export const getInstanceDateKey = (instance) => {
  if (instance?.serviceDateKey) return instance.serviceDateKey;
  const rawValue = instance?.plannedDepartureTime || instance?.date;
  if (!rawValue) return "";
  const dateObj = new Date(rawValue);
  if (Number.isNaN(dateObj.getTime())) return "";
  return getServiceDateKeyClient(dateObj);
};

export const getInstanceFreshnessMs = (instance) => {
  const candidateValues = [
    instance?.updatedAt,
    instance?.createdAt,
    instance?.plannedDepartureTime,
    instance?.date,
  ];
  for (const value of candidateValues) {
    if (!value) continue;
    const time = new Date(value).getTime();
    if (!Number.isNaN(time)) return time;
  }
  return 0;
};

export const dedupeInstancesByDate = (instances) => {
  if (!Array.isArray(instances) || instances.length === 0) return [];

  const byDate = new Map();
  instances.forEach((instance) => {
    const dateKey = getInstanceDateKey(instance);
    if (!dateKey) return;

    const existing = byDate.get(dateKey);
    if (!existing) {
      byDate.set(dateKey, instance);
      return;
    }

    if (getInstanceFreshnessMs(instance) >= getInstanceFreshnessMs(existing)) {
      byDate.set(dateKey, instance);
    }
  });

  return Array.from(byDate.values()).sort((a, b) => {
    const aTime = new Date(a?.date || a?.plannedDepartureTime).getTime();
    const bTime = new Date(b?.date || b?.plannedDepartureTime).getTime();
    const safeA = Number.isNaN(aTime) ? Number.MAX_SAFE_INTEGER : aTime;
    const safeB = Number.isNaN(bTime) ? Number.MAX_SAFE_INTEGER : bTime;
    return safeA - safeB;
  });
};

export const statusStyles = {
  SCHEDULED: "bg-primary/10 text-primary border-primary/20",
  IN_TRANSIT: "bg-chart-4/10 text-chart-4 border-chart-4/20",
  ONGOING: "bg-chart-4/10 text-chart-4 border-chart-4/20",
  HALTED_AT_STOP: "bg-amber-500/10 text-amber-600 border-amber-500/20",
  COMPLETED: "bg-seat-seater/10 text-seat-seater border-seat-seater/20",
  CANCELLED: "bg-destructive/10 text-destructive border-destructive/20",
  EMERGENCY: "bg-red-600/10 text-red-700 border-red-600/20",
  NO_TRIP_TODAY: "bg-slate-100 text-slate-600 border-slate-300",
};

export const statusLabels = {
  SCHEDULED: "Scheduled",
  IN_TRANSIT: "In Transit",
  ONGOING: "In Transit",
  HALTED_AT_STOP: "At Stop",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  EMERGENCY: "Emergency",
  NO_TRIP_TODAY: "No trip today",
};

export const dutyStatusStyles = {
  PENDING: "bg-slate-100 text-slate-700 border-slate-300",
  ALERT_1: "bg-amber-100 text-amber-700 border-amber-300",
  ALERT_2: "bg-orange-100 text-orange-700 border-orange-300",
  ALERT_3: "bg-red-100 text-red-800 border-red-400",
  ESCALATED: "bg-red-200 text-red-900 border-red-500",
  ACCEPTED: "bg-emerald-100 text-emerald-700 border-emerald-300",
  CANCELLED_BY_SYSTEM: "bg-rose-100 text-rose-700 border-rose-300",
  COMPLETED: "bg-blue-100 text-blue-700 border-blue-300",
  NO_TRIP_TODAY: "bg-slate-100 text-slate-500 border-slate-300",
};

export const normalizeDutyStatus = (value) => {
  const normalized = String(value || "PENDING")
    .trim()
    .toUpperCase();
  return normalized || "PENDING";
};

export const formatDutyStatusLabel = (value) =>
  normalizeDutyStatus(value).split("_").join(" ");

export const SERVICE_TIME_ZONE = "Asia/Kolkata";

export const getServiceDateKeyClient = (value = new Date()) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SERVICE_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) return "";
  return `${year}-${month}-${day}`;
};

export const getWeekdayShortInServiceZone = (value = new Date()) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: SERVICE_TIME_ZONE,
    weekday: "short",
  }).format(date);
};

export const getMsUntilNextServiceMidnight = () => {
  const now = new Date();
  const todayKey = getServiceDateKeyClient(now);
  const match = todayKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return 60 * 1000;
  // Approximate next IST midnight by walking forward until date key changes.
  let cursor = now.getTime();
  for (let i = 0; i < 48 * 60; i += 1) {
    cursor += 60 * 1000;
    if (getServiceDateKeyClient(new Date(cursor)) !== todayKey) {
      return Math.max(1000, cursor - now.getTime());
    }
  }
  return 60 * 60 * 1000;
};

export const toLocalDateInputValue = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const localMidnightValue = new Date(
    date.getTime() - date.getTimezoneOffset() * 60000,
  );
  return localMidnightValue.toISOString().split("T")[0];
};

export const getNowDateInput = () => {
  return toLocalDateInputValue(new Date());
};

export const getNowTimeInput = () => {
  const now = new Date();
  return now.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
};

export const getOneHourLaterTimeInput = () => {
  const later = new Date(Date.now() + 60 * 60 * 1000);
  return later.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
};

export const getOneHourLaterDateInput = () => {
  return toLocalDateInputValue(new Date(Date.now() + 60 * 60 * 1000));
};

export const getDefaultReturnScheduleForm = () => ({
  busId: "",
  driverId: "",
  departureDate: getNowDateInput(),
  departureTime: "",
  arrivalDate: getNowDateInput(),
  arrivalTime: "",
});
